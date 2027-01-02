package storage

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

// 收敛 tags 表的读写与行扫描，向服务层隐藏 SQL 细节。
type TagStore struct{}

// 标签展示色与受保护标记不在 tags 表里，所有标签读取都左连接补齐。
// COALESCE 让缺色行退化为无色而不是扫描失败：补色是写路径按需发生的事，
// 读路径不该为了自愈而写库。
const tagSelect = `
	SELECT t.id, t.name, COALESCE(c.color, ''), CASE WHEN pt.tag_id IS NOT NULL THEN 1 ELSE 0 END, t.created_at
	FROM tags t
	LEFT JOIN tag_colors c ON c.name = t.name
	LEFT JOIN protected_tags pt ON pt.tag_id = t.id
`

// 以标准名称读取标签，供同名复用；不存在时返回 ErrTagNotFound。
func (TagStore) GetByName(ctx context.Context, q Queryer, name string) (TagModel, error) {
	row := q.QueryRowContext(ctx, tagSelect+`
		WHERE t.name = ?
	`, name)
	tag, err := scanTag(row)
	if errors.Is(err, sql.ErrNoRows) {
		return TagModel{}, ErrTagNotFound
	}
	return tag, err
}

// 以稳定身份读取标签。
func (TagStore) Get(ctx context.Context, q Queryer, id string) (TagModel, error) {
	row := q.QueryRowContext(ctx, tagSelect+`
		WHERE t.id = ?
	`, id)
	tag, err := scanTag(row)
	if errors.Is(err, sql.ErrNoRows) {
		return TagModel{}, ErrTagNotFound
	}
	return tag, err
}

// 为新建标签持久化稳定身份。
func (TagStore) Insert(ctx context.Context, q Queryer, tag TagModel) error {
	_, err := q.ExecContext(ctx, `
		INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)
	`, tag.ID, tag.Name, tag.CreatedAt)
	return err
}

// 为标签确定展示色；同名标签在其存在期间保持原色。
// 覆盖会让存续中的标签改色，因此这里只补不写；标签被删除或孤儿清理时会同步删色，重建即重新掷色。
func (TagStore) EnsureColor(ctx context.Context, q Queryer, name string, color TagColor) error {
	_, err := q.ExecContext(ctx, `
		INSERT OR IGNORE INTO tag_colors (name, color) VALUES (?, ?)
	`, name, color)
	return err
}

// Protect 为标签注册系统级只读保护（如 RSS 订阅或扩展专属标签）。
func (TagStore) Protect(ctx context.Context, q Queryer, p ProtectedTagModel) error {
	_, err := q.ExecContext(ctx, `
		INSERT INTO protected_tags (tag_id, owner_kind, owner_id, owner_scope, created_at)
		VALUES (?, ?, ?, ?, ?)
	`, p.TagID, p.OwnerKind, p.OwnerID, p.OwnerScope, p.CreatedAt)
	return err
}

// GetProtection 查询指定标签的保护元数据；未受保护时返回 false。
func (TagStore) GetProtection(ctx context.Context, q Queryer, tagID string) (ProtectedTagModel, bool, error) {
	var p ProtectedTagModel
	err := q.QueryRowContext(ctx, `
		SELECT tag_id, owner_kind, owner_id, owner_scope, created_at
		FROM protected_tags
		WHERE tag_id = ?
	`, tagID).Scan(&p.TagID, &p.OwnerKind, &p.OwnerID, &p.OwnerScope, &p.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return ProtectedTagModel{}, false, nil
	}
	if err != nil {
		return ProtectedTagModel{}, false, err
	}
	return p, true, nil
}

// UnprotectByOwner 移除指定归属者下的全部标签保护记录（系统退订或卸载时调用）。
func (TagStore) UnprotectByOwner(ctx context.Context, q Queryer, ownerKind string, ownerID string) error {
	_, err := q.ExecContext(ctx, `
		DELETE FROM protected_tags WHERE owner_kind = ? AND owner_id = ?
	`, ownerKind, ownerID)
	return err
}

// UnprotectByOwnerScope 移除指定归属者与作用域下的标签保护记录。
func (TagStore) UnprotectByOwnerScope(ctx context.Context, q Queryer, ownerKind string, ownerID string, ownerScope string) error {
	_, err := q.ExecContext(ctx, `
		DELETE FROM protected_tags WHERE owner_kind = ? AND owner_id = ? AND owner_scope = ?
	`, ownerKind, ownerID, ownerScope)
	return err
}

// ListProtectedByOwner 列出指定归属者下的全部受保护标签记录。
func (TagStore) ListProtectedByOwner(ctx context.Context, q Queryer, ownerKind string, ownerID string) ([]ProtectedTagModel, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT tag_id, owner_kind, owner_id, owner_scope, created_at
		FROM protected_tags
		WHERE owner_kind = ? AND owner_id = ?
		ORDER BY created_at ASC, tag_id ASC
	`, ownerKind, ownerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, func(sc rowScanner) (ProtectedTagModel, error) {
		var p ProtectedTagModel
		err := sc.Scan(&p.TagID, &p.OwnerKind, &p.OwnerID, &p.OwnerScope, &p.CreatedAt)
		return p, err
	})
}

// IsProtected 查询指定标签是否处于受保护状态。
func (TagStore) IsProtected(ctx context.Context, q Queryer, tagID string) (bool, error) {
	var exists int
	err := q.QueryRowContext(ctx, `
		SELECT EXISTS(SELECT 1 FROM protected_tags WHERE tag_id = ?)
	`, tagID).Scan(&exists)
	return exists != 0, err
}

// 为库里尚无颜色的标签各补一个颜色。存量库在升级后第一次启动时走这条路，
// 之后每次启动都是幂等重放（OR IGNORE 全部命中），已确定的颜色不会变。
// 一次补完而不是等下次打标再补：后者会让用户看到「半灰的库 + 偶尔跳色的标签」。
func (TagStore) BackfillTagColors(ctx context.Context, q Queryer) error {
	// 读完再写：同连接上边遍历结果集边写会与 SQLite 的语句状态冲突。
	missing, err := func() ([]string, error) {
		rows, qErr := q.QueryContext(ctx, `
			SELECT t.name FROM tags t
			LEFT JOIN tag_colors c ON c.name = t.name
			WHERE c.name IS NULL
		`)
		if qErr != nil {
			return nil, qErr
		}
		defer rows.Close()
		var names []string
		for rows.Next() {
			var name string
			if scanErr := rows.Scan(&name); scanErr != nil {
				return nil, scanErr
			}
			names = append(names, name)
		}
		if rErr := rows.Err(); rErr != nil {
			return nil, rErr
		}
		return names, nil
	}()
	if err != nil {
		return err
	}

	for _, name := range missing {
		if err := (TagStore{}).EnsureColor(ctx, q, name, RandomTagColor()); err != nil {
			return err
		}
	}
	return nil
}

// 按名称排序读取前 limit 个标签，作为空查询时的建议。
func (TagStore) List(ctx context.Context, q Queryer, limit int) ([]TagModel, error) {
	rows, err := q.QueryContext(ctx, tagSelect+`
		ORDER BY t.name ASC LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanTag)
}

// 按名称模糊匹配读取前 limit 个标签，作为用户输入时的建议。
func (TagStore) SearchByName(ctx context.Context, q Queryer, likePattern string, limit int) ([]TagModel, error) {
	rows, err := q.QueryContext(ctx, tagSelect+`
		WHERE t.name LIKE ? ESCAPE '\'
		ORDER BY t.name ASC LIMIT ?
	`, likePattern, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanTag)
}

// TagCountModel 表示标签及其当前关联的资源总数。
type TagCountModel struct {
	Tag           TagModel
	ResourceCount int
}

// 批量读取多个 Resource 的标签并按资源分组，各自保持归属时间顺序；
// 内部按 locationQueryBatch 分块，供批量视图装配避免逐资源查询。
func (TagStore) TagsByResources(ctx context.Context, q Queryer, resourceIDs []string) (map[string][]TagModel, error) {
	result := make(map[string][]TagModel, len(resourceIDs))
	if len(resourceIDs) == 0 {
		return result, nil
	}
	type tagRow struct {
		resourceID string
		tag        TagModel
	}
	items, err := queryChunks(resourceIDs, func(chunk []string) ([]tagRow, error) {
		args := make([]any, len(chunk))
		for i, id := range chunk {
			args[i] = id
		}
		rows, qErr := q.QueryContext(ctx, `
			SELECT tg.resource_id, t.id, t.name, COALESCE(c.color, ''), CASE WHEN pt.tag_id IS NOT NULL THEN 1 ELSE 0 END, t.created_at
			FROM tags t
			INNER JOIN taggings tg ON tg.tag_id = t.id
			LEFT JOIN tag_colors c ON c.name = t.name
			LEFT JOIN protected_tags pt ON pt.tag_id = t.id
			WHERE tg.resource_id IN (`+placeholders(len(chunk))+`)
			ORDER BY tg.resource_id ASC, tg.created_at ASC, t.id ASC
		`, args...)
		if qErr != nil {
			return nil, qErr
		}
		defer rows.Close()
		return collectRows(rows, func(sc rowScanner) (tagRow, error) {
			var r tagRow
			var protectedInt int
			err := sc.Scan(&r.resourceID, &r.tag.ID, &r.tag.Name, &r.tag.Color, &protectedInt, &r.tag.CreatedAt)
			r.tag.Protected = protectedInt != 0
			return r, err
		})
	})
	if err != nil {
		return nil, err
	}
	for _, item := range items {
		result[item.resourceID] = append(result[item.resourceID], item.tag)
	}
	return result, nil
}

// ListWithCounts 分页返回标签及关联资源数，支持前缀过滤，按引用数降序 + 名称升序确定性排列。
func (s TagStore) ListWithCounts(ctx context.Context, q Queryer, prefixLike string, limit int, offset int) ([]TagCountModel, int, error) {
	return s.ListWithCountsFiltered(ctx, q, prefixLike, nil, nil, limit, offset)
}

// ListWithCountsFiltered 分页返回标签及关联资源数，支持前缀过滤与 SQL HAVING 计数范围下推（minCount/maxCount 均为闭区间）。
func (TagStore) ListWithCountsFiltered(ctx context.Context, q Queryer, prefixLike string, minCount *int, maxCount *int, limit int, offset int) ([]TagCountModel, int, error) {
	whereClause := ""
	var whereArgs []any
	if prefixLike != "" {
		whereClause = ` WHERE t.name LIKE ? ESCAPE '\'`
		whereArgs = append(whereArgs, prefixLike)
	}

	var havingConditions []string
	var havingArgs []any
	if minCount != nil {
		havingConditions = append(havingConditions, `COUNT(tg.resource_id) >= ?`)
		havingArgs = append(havingArgs, *minCount)
	}
	if maxCount != nil {
		havingConditions = append(havingConditions, `COUNT(tg.resource_id) <= ?`)
		havingArgs = append(havingArgs, *maxCount)
	}
	havingClause := ""
	if len(havingConditions) > 0 {
		havingClause = " HAVING " + strings.Join(havingConditions, " AND ")
	}

	var total int
	if len(havingConditions) == 0 {
		if err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM tags t"+whereClause, whereArgs...).Scan(&total); err != nil {
			return nil, 0, err
		}
	} else {
		countSQL := `
			SELECT COUNT(*) FROM (
				SELECT t.id
				FROM tags t
				LEFT JOIN taggings tg ON tg.tag_id = t.id` + whereClause + `
				GROUP BY t.id` + havingClause + `
			)
		`
		countArgs := append(append([]any{}, whereArgs...), havingArgs...)
		if err := q.QueryRowContext(ctx, countSQL, countArgs...).Scan(&total); err != nil {
			return nil, 0, err
		}
	}
	if total == 0 || offset >= total {
		return []TagCountModel{}, total, nil
	}

	querySQL := `
		SELECT t.id, t.name, COALESCE(c.color, ''), CASE WHEN pt.tag_id IS NOT NULL THEN 1 ELSE 0 END, t.created_at, COUNT(tg.resource_id) AS res_count
		FROM tags t
		LEFT JOIN tag_colors c ON c.name = t.name
		LEFT JOIN protected_tags pt ON pt.tag_id = t.id
		LEFT JOIN taggings tg ON tg.tag_id = t.id` + whereClause + `
		GROUP BY t.id, t.name, c.color, pt.tag_id, t.created_at` + havingClause + `
		ORDER BY res_count DESC, t.name ASC, t.id ASC
		LIMIT ? OFFSET ?
	`
	queryArgs := make([]any, 0, len(whereArgs)+len(havingArgs)+2)
	queryArgs = append(queryArgs, whereArgs...)
	queryArgs = append(queryArgs, havingArgs...)
	queryArgs = append(queryArgs, limit, offset)
	rows, err := q.QueryContext(ctx, querySQL, queryArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	items := make([]TagCountModel, 0)
	for rows.Next() {
		var item TagCountModel
		var protectedInt int
		if err := rows.Scan(&item.Tag.ID, &item.Tag.Name, &item.Tag.Color, &protectedInt, &item.Tag.CreatedAt, &item.ResourceCount); err != nil {
			return nil, 0, err
		}
		item.Tag.Protected = protectedInt != 0
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return items, total, nil
}

func scanTag(sc rowScanner) (TagModel, error) {
	var tag TagModel
	var protectedInt int
	err := sc.Scan(&tag.ID, &tag.Name, &tag.Color, &protectedInt, &tag.CreatedAt)
	tag.Protected = protectedInt != 0
	return tag, err
}

// DeleteColor 按标签名称清理展示色记录。
func (TagStore) DeleteColor(ctx context.Context, q Queryer, name string) error {
	_, err := q.ExecContext(ctx, `DELETE FROM tag_colors WHERE name = ?`, name)
	return err
}

// PruneOrphans 清理所有不再被任何资源引用且未受保护的孤儿标签及其孤立展示色，返回清理的标签行数。
func (TagStore) PruneOrphans(ctx context.Context, q Queryer) (int64, error) {
	res, err := q.ExecContext(ctx, `
		DELETE FROM tags
		WHERE NOT EXISTS (SELECT 1 FROM taggings tg WHERE tg.tag_id = tags.id)
		  AND NOT EXISTS (SELECT 1 FROM protected_tags pt WHERE pt.tag_id = tags.id)
	`)
	if err != nil {
		return 0, err
	}
	pruned, err := res.RowsAffected()
	if err != nil {
		return 0, err
	}
	if _, err := q.ExecContext(ctx, `
		DELETE FROM tag_colors
		WHERE NOT EXISTS (SELECT 1 FROM tags t WHERE t.name = tag_colors.name)
	`); err != nil {
		return 0, err
	}
	return pruned, nil
}

// Delete 删除单个标签行；不存在时返回 ErrTagNotFound。
func (TagStore) Delete(ctx context.Context, q Queryer, id string) error {
	res, err := q.ExecContext(ctx, `DELETE FROM tags WHERE id = ?`, id)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrTagNotFound
	}
	return nil
}

// Rename 重命名标签并同步迁移其展示色，保留原 id 与 created_at。
func (TagStore) Rename(ctx context.Context, q Queryer, id string, oldName string, newName string) error {
	res, err := q.ExecContext(ctx, `UPDATE tags SET name = ? WHERE id = ?`, newName, id)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrTagNotFound
	}
	if oldName != newName {
		if _, err := q.ExecContext(ctx, `UPDATE OR IGNORE tag_colors SET name = ? WHERE name = ?`, newName, oldName); err != nil {
			return err
		}
		if _, err := q.ExecContext(ctx, `DELETE FROM tag_colors WHERE name = ?`, oldName); err != nil {
			return err
		}
	}
	return nil
}

// ListResourceIDsByTag 列出当前绑定到指定标签的所有 resource_id。
func (TagStore) ListResourceIDsByTag(ctx context.Context, q Queryer, tagID string) ([]string, error) {
	rows, err := q.QueryContext(ctx, `SELECT resource_id FROM taggings WHERE tag_id = ?`, tagID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var rid string
		if err := rows.Scan(&rid); err != nil {
			return nil, err
		}
		ids = append(ids, rid)
	}
	return ids, rows.Err()
}

// DeleteTaggingsByTag 解除指定标签在全部资源上的挂载，返回受影响行数。
func (TagStore) DeleteTaggingsByTag(ctx context.Context, q Queryer, tagID string) (int64, error) {
	res, err := q.ExecContext(ctx, `DELETE FROM taggings WHERE tag_id = ?`, tagID)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// ReassignTaggings 把 sourceTagID 的全部挂载原子迁移到 targetTagID（已挂载目标标签的资源自动去重）。
func (TagStore) ReassignTaggings(ctx context.Context, q Queryer, sourceTagID string, targetTagID string) (int64, error) {
	res, err := q.ExecContext(ctx, `
		INSERT OR IGNORE INTO taggings (resource_id, tag_id, created_at)
		SELECT resource_id, ?, created_at FROM taggings WHERE tag_id = ?
	`, targetTagID, sourceTagID)
	if err != nil {
		return 0, err
	}
	inserted, err := res.RowsAffected()
	if err != nil {
		return 0, err
	}
	if _, err := q.ExecContext(ctx, `DELETE FROM taggings WHERE tag_id = ?`, sourceTagID); err != nil {
		return 0, err
	}
	return inserted, nil
}
