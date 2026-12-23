package storage

import (
	"context"
	"fmt"
	"strings"
)

// ResourceSearchFilter 描述持久化层的资源检索条件，供 core 组合复杂只读查询。
type ResourceSearchFilter struct {
	// KeywordLike 为已转义的 LIKE 模式（如 "%foo%"），空字符串表示不按关键词过滤。
	// 匹配标题、备注、标签名及任意 Source 路径。
	KeywordLike string
	// TagNames 要求资源匹配的语义标签标准名；具体语义由 TagMatchMode 控制（默认 "and"）。
	TagNames []string
	// TagMatchMode 控制 TagNames 的匹配逻辑："and"（默认，全部命中）或 "or"（任一命中）。
	TagMatchMode string
	// ExcludeTagNames 要求资源不得包含其中任一标准标签名。
	ExcludeTagNames []string
	// UntaggedOnly 为 true 时仅返回没有任何语义标签的资源。
	UntaggedOnly bool
	// SourceType 非空时要求资源包含该类型的非空 Source。
	SourceType SourceType
	// SourceTypePreferredOnly 为 true 时 SourceType 仅匹配首选 Source（画廊语义）；否则匹配任意 Source。
	SourceTypePreferredOnly bool
	// Available 非 nil 时按聚合可用性过滤：true 表示至少一个 Source 可用，false 表示无可用 Source。
	Available *bool
	// SortColumn 仅允许 "created_at" | "updated_at" | "title" | "tag_name"（由调用方规范化）。
	SortColumn string
	// SortDesc 为 true 时降序，false 时升序。
	SortDesc bool
	// NoLimit 为 true 时忽略 Limit/Offset 返回全部满足 SQL 条件的候选行（供 Go 层派生精筛）。
	NoLimit bool
	Limit   int
	Offset  int
}

// TagCountModel 表示标签及其当前关联的资源总数。
type TagCountModel struct {
	Tag           TagModel
	ResourceCount int
}

// Search 按组合条件分页查询 Resource，并返回符合条件的总记录数。
func (ResourceStore) Search(ctx context.Context, q Queryer, filter ResourceSearchFilter) ([]ResourceModel, int, error) {
	var conditions []string
	var args []any

	if filter.KeywordLike != "" {
		conditions = append(conditions, `(
			LOWER(r.title) LIKE LOWER(?) ESCAPE '\'
			OR LOWER(r.note) LIKE LOWER(?) ESCAPE '\'
			OR EXISTS (
				SELECT 1 FROM sources s
				WHERE s.resource_id = r.id AND LOWER(s.location) LIKE LOWER(?) ESCAPE '\'
			)
			OR EXISTS (
				SELECT 1 FROM taggings tg
				INNER JOIN tags t ON t.id = tg.tag_id
				WHERE tg.resource_id = r.id AND LOWER(t.name) LIKE LOWER(?) ESCAPE '\'
			)
		)`)
		args = append(args, filter.KeywordLike, filter.KeywordLike, filter.KeywordLike, filter.KeywordLike)
	}

	if filter.UntaggedOnly {
		conditions = append(conditions, `NOT EXISTS (
			SELECT 1 FROM taggings tg
			WHERE tg.resource_id = r.id
		)`)
	} else if len(filter.TagNames) > 0 {
		if filter.TagMatchMode == "or" {
			ph := placeholders(len(filter.TagNames))
			conditions = append(conditions, `EXISTS (
				SELECT 1 FROM taggings tg
				INNER JOIN tags t ON t.id = tg.tag_id
				WHERE tg.resource_id = r.id AND t.name IN (`+ph+`)
			)`)
			for _, tagName := range filter.TagNames {
				args = append(args, tagName)
			}
		} else {
			for _, tagName := range filter.TagNames {
				conditions = append(conditions, `EXISTS (
					SELECT 1 FROM taggings tg
					INNER JOIN tags t ON t.id = tg.tag_id
					WHERE tg.resource_id = r.id AND t.name = ?
				)`)
				args = append(args, tagName)
			}
		}
	}

	if len(filter.ExcludeTagNames) > 0 {
		ph := placeholders(len(filter.ExcludeTagNames))
		conditions = append(conditions, `NOT EXISTS (
			SELECT 1 FROM taggings tg
			INNER JOIN tags t ON t.id = tg.tag_id
			WHERE tg.resource_id = r.id AND t.name IN (`+ph+`)
		)`)
		for _, tagName := range filter.ExcludeTagNames {
			args = append(args, tagName)
		}
	}

	if filter.SourceType != "" {
		if filter.SourceTypePreferredOnly {
			conditions = append(conditions, `EXISTS (
				SELECT 1 FROM sources s
				WHERE s.resource_id = r.id AND s.is_preferred = 1 AND s.type = ? AND s.location != ''
			)`)
		} else {
			conditions = append(conditions, `EXISTS (
				SELECT 1 FROM sources s
				WHERE s.resource_id = r.id AND s.type = ? AND s.location != ''
			)`)
		}
		args = append(args, string(filter.SourceType))
	}

	if filter.Available != nil {
		if *filter.Available {
			conditions = append(conditions, `EXISTS (
				SELECT 1 FROM sources s
				WHERE s.resource_id = r.id AND s.available = 1
			)`)
		} else {
			conditions = append(conditions, `NOT EXISTS (
				SELECT 1 FROM sources s
				WHERE s.resource_id = r.id AND s.available = 1
			)`)
		}
	}

	whereClause := ""
	if len(conditions) > 0 {
		whereClause = " WHERE " + strings.Join(conditions, " AND ")
	}

	var total int
	countSQL := "SELECT COUNT(*) FROM resources r" + whereClause
	if err := q.QueryRowContext(ctx, countSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	if total == 0 {
		return []ResourceModel{}, total, nil
	}
	if !filter.NoLimit && (filter.Limit <= 0 || filter.Offset >= total) {
		return []ResourceModel{}, total, nil
	}

	dir := "DESC"
	if !filter.SortDesc {
		dir = "ASC"
	}

	orderClause := fmt.Sprintf("r.created_at %s, r.id ASC", dir)
	switch filter.SortColumn {
	case "updated_at":
		orderClause = fmt.Sprintf("r.updated_at %s, r.id ASC", dir)
	case "title":
		orderClause = fmt.Sprintf("LOWER(r.title) %s, r.id ASC", dir)
	case "tag_name":
		orderClause = fmt.Sprintf(
			"COALESCE((SELECT MIN(LOWER(t.name)) FROM taggings tg INNER JOIN tags t ON t.id = tg.tag_id WHERE tg.resource_id = r.id), '') %s, LOWER(r.title) %s, r.id ASC",
			dir, dir,
		)
	}

	var querySQL string
	queryArgs := append([]any{}, args...)
	if filter.NoLimit {
		querySQL = fmt.Sprintf(
			"SELECT r.id, r.title, r.note, CASE WHEN m.resource_id IS NULL THEN 1 ELSE 0 END, r.created_at, r.updated_at FROM resources r LEFT JOIN sync_resource_meta m ON m.resource_id = r.id%s ORDER BY %s",
			whereClause, orderClause,
		)
	} else {
		querySQL = fmt.Sprintf(
			"SELECT r.id, r.title, r.note, CASE WHEN m.resource_id IS NULL THEN 1 ELSE 0 END, r.created_at, r.updated_at FROM resources r LEFT JOIN sync_resource_meta m ON m.resource_id = r.id%s ORDER BY %s LIMIT ? OFFSET ?",
			whereClause, orderClause,
		)
		queryArgs = append(queryArgs, filter.Limit, filter.Offset)
	}

	rows, err := q.QueryContext(ctx, querySQL, queryArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	items, err := collectRows(rows, scanResource)
	if err != nil {
		return nil, 0, err
	}
	return items, total, nil
}

// ListWithCounts 分页返回标签及关联资源数，支持前缀过滤，按引用数降序 + 名称升序确定性排列。
func (TagStore) ListWithCounts(ctx context.Context, q Queryer, prefixLike string, limit int, offset int) ([]TagCountModel, int, error) {
	whereClause := ""
	var args []any
	if prefixLike != "" {
		whereClause = ` WHERE t.name LIKE ? ESCAPE '\'`
		args = append(args, prefixLike)
	}

	var total int
	if err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM tags t"+whereClause, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	if total == 0 || offset >= total {
		return []TagCountModel{}, total, nil
	}

	querySQL := `
		SELECT t.id, t.name, COALESCE(c.color, ''), t.created_at, COUNT(tg.resource_id) AS res_count
		FROM tags t
		LEFT JOIN tag_colors c ON c.name = t.name
		LEFT JOIN taggings tg ON tg.tag_id = t.id` + whereClause + `
		GROUP BY t.id, t.name, c.color, t.created_at
		ORDER BY res_count DESC, t.name ASC, t.id ASC
		LIMIT ? OFFSET ?
	`
	queryArgs := append(append([]any{}, args...), limit, offset)
	rows, err := q.QueryContext(ctx, querySQL, queryArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	items := make([]TagCountModel, 0)
	for rows.Next() {
		var item TagCountModel
		if err := rows.Scan(&item.Tag.ID, &item.Tag.Name, &item.Tag.Color, &item.Tag.CreatedAt, &item.ResourceCount); err != nil {
			return nil, 0, err
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return items, total, nil
}

// TagNodesBounded 按关联资源数降序 + tagID 升序返回前 limit 个非零引用标签节点。
func (MapStore) TagNodesBounded(ctx context.Context, q Queryer, limit int) ([]TagAggregate, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT t.id, t.name, COALESCE(tc.color, '') AS color, COUNT(tg.resource_id) AS res_count
		FROM tags t
		INNER JOIN taggings tg ON tg.tag_id = t.id
		LEFT JOIN tag_colors tc ON tc.name = t.name
		GROUP BY t.id, t.name, tc.color
		HAVING res_count > 0
		ORDER BY res_count DESC, t.id ASC
		LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanTagAggregate)
}

// TagEdgesForNodes 返回两端均位于 allowedTagIDs 内的共现边，按权重降序 + 端点升序最多返回 limit 条，
// 从 SQL 层保证零悬空边与确定性截断。
func (MapStore) TagEdgesForNodes(ctx context.Context, q Queryer, allowedTagIDs []string, limit int) ([]TagEdgeAggregate, error) {
	if len(allowedTagIDs) == 0 || limit <= 0 {
		return []TagEdgeAggregate{}, nil
	}
	ph := placeholders(len(allowedTagIDs))
	args := make([]any, 0, len(allowedTagIDs)*2+1)
	for _, id := range allowedTagIDs {
		args = append(args, id)
	}
	for _, id := range allowedTagIDs {
		args = append(args, id)
	}
	args = append(args, limit)

	rows, err := q.QueryContext(ctx, `
		SELECT tg1.tag_id, tg2.tag_id, COUNT(*) AS weight
		FROM taggings tg1
		INNER JOIN taggings tg2 ON tg1.resource_id = tg2.resource_id AND tg1.tag_id < tg2.tag_id
		WHERE tg1.tag_id IN (`+ph+`) AND tg2.tag_id IN (`+ph+`)
		GROUP BY tg1.tag_id, tg2.tag_id
		ORDER BY weight DESC, tg1.tag_id ASC, tg2.tag_id ASC
		LIMIT ?
	`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanTagEdge)
}

// ResourceIDsByTagBounded 按纳入时间降序 + id 升序返回拥有指定标签的前 limit 个 Resource ID。
func (MapStore) ResourceIDsByTagBounded(ctx context.Context, q Queryer, tagID string, limit int) ([]string, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT r.id
		FROM resources r
		INNER JOIN taggings tg ON tg.resource_id = r.id
		WHERE tg.tag_id = ?
		ORDER BY r.created_at DESC, r.id ASC
		LIMIT ?
	`, tagID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanString)
}

// CooccurringTagsBounded 按共现权重降序 + tagID 升序返回前 limit 个相邻标签。
func (MapStore) CooccurringTagsBounded(ctx context.Context, q Queryer, tagID string, limit int) ([]TagAggregate, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT t.id, t.name, COALESCE(tc.color, '') AS color, COUNT(*) AS weight
		FROM taggings tg1
		INNER JOIN taggings tg2 ON tg1.resource_id = tg2.resource_id
		INNER JOIN tags t ON t.id = tg2.tag_id
		LEFT JOIN tag_colors tc ON tc.name = t.name
		WHERE tg1.tag_id = ? AND tg2.tag_id != ?
		GROUP BY t.id, t.name, tc.color
		ORDER BY weight DESC, t.id ASC
		LIMIT ?
	`, tagID, tagID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanTagAggregate)
}
