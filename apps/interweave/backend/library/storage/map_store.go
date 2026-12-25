package storage

import (
	"context"
	"sort"
)

// 收敛 Map 推导所需的聚合查询，保持派生逻辑与业务层解耦。
type MapStore struct{}

// 统计没有任何标签归属的 Resource 数量，保留未连通资源的可见性。
func (MapStore) CountUnconnected(ctx context.Context, q Queryer) (int, error) {
	var count int
	err := q.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM resources r
		WHERE NOT EXISTS (SELECT 1 FROM taggings tg WHERE tg.resource_id = r.id)
	`).Scan(&count)
	return count, err
}

// 按直接归属数量返回主题节点，排除零引用标签，同时左连接 tag_colors 带回展示色。
func (MapStore) TagNodes(ctx context.Context, q Queryer) ([]TagAggregate, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT t.id, t.name, COALESCE(tc.color, '') AS color, COUNT(tg.resource_id) AS res_count
		FROM tags t
		INNER JOIN taggings tg ON tg.tag_id = t.id
		LEFT JOIN tag_colors tc ON tc.name = t.name
		GROUP BY t.id, t.name, tc.color
		HAVING res_count > 0
		ORDER BY res_count DESC, t.id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanTagAggregate)
}

// 返回可追溯到共享资源的标签共现关系。
// 计数用 COUNT(*) 而非 COUNT(DISTINCT resource_id)：taggings 主键是 (resource_id, tag_id)，
// 对固定的标签对，每个 resource_id 在连接结果中至多出现一次，两种计数恒等，
// COUNT(*) 免去一次临时 B-Tree 去重排序。
func (MapStore) TagEdges(ctx context.Context, q Queryer) ([]TagEdgeAggregate, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT tg1.tag_id, tg2.tag_id, COUNT(*) as weight
		FROM taggings tg1
		INNER JOIN taggings tg2 ON tg1.resource_id = tg2.resource_id AND tg1.tag_id < tg2.tag_id
		GROUP BY tg1.tag_id, tg2.tag_id
		ORDER BY weight DESC, tg1.tag_id ASC, tg2.tag_id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanTagEdge)
}

// 统计直接拥有某标签的 Resource 总数。
func (MapStore) CountResourcesByTag(ctx context.Context, q Queryer, tagID string) (int, error) {
	var count int
	err := q.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM taggings WHERE tag_id = ?
	`, tagID).Scan(&count)
	return count, err
}

// 按纳入时间（同时间按 id 决胜）返回直接拥有某标签的 Resource ID，作为局部探索的资源范围。
func (MapStore) ResourceIDsByTag(ctx context.Context, q Queryer, tagID string) ([]string, error) {
	return (MapStore{}).ResourceIDsByTagPage(ctx, q, tagID, 0, 0)
}

// 按纳入时间（同时间按 id 决胜）分页返回直接拥有某标签的 Resource ID；limit <= 0 表示返回全部。
func (MapStore) ResourceIDsByTagPage(ctx context.Context, q Queryer, tagID string, limit, offset int) ([]string, error) {
	if offset < 0 {
		offset = 0
	}
	if limit <= 0 {
		rows, err := q.QueryContext(ctx, `
			SELECT r.id
			FROM resources r
			INNER JOIN taggings tg ON tg.resource_id = r.id
			WHERE tg.tag_id = ?
			ORDER BY r.created_at DESC, r.id DESC
		`, tagID)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		return collectRows(rows, scanString)
	}
	rows, err := q.QueryContext(ctx, `
		SELECT r.id
		FROM resources r
		INNER JOIN taggings tg ON tg.resource_id = r.id
		WHERE tg.tag_id = ?
		ORDER BY r.created_at DESC, r.id DESC
		LIMIT ? OFFSET ?
	`, tagID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanString)
}

// 统计同时拥有两个标签的桥接 Resource 总数。
func (MapStore) CountResourcesByTagPair(ctx context.Context, q Queryer, tagAID, tagBID string) (int, error) {
	var count int
	err := q.QueryRowContext(ctx, `
		SELECT COUNT(*)
		FROM taggings tg1
		INNER JOIN taggings tg2 ON tg1.resource_id = tg2.resource_id
		WHERE tg1.tag_id = ? AND tg2.tag_id = ?
	`, tagAID, tagBID).Scan(&count)
	return count, err
}

// 分页返回同时拥有两个标签的桥接 Resource ID；limit <= 0 表示返回全部。
func (MapStore) ResourceIDsByTagPairPage(ctx context.Context, q Queryer, tagAID, tagBID string, limit, offset int) ([]string, error) {
	if offset < 0 {
		offset = 0
	}
	if limit <= 0 {
		rows, err := q.QueryContext(ctx, `
			SELECT r.id
			FROM resources r
			INNER JOIN taggings tg1 ON tg1.resource_id = r.id AND tg1.tag_id = ?
			INNER JOIN taggings tg2 ON tg2.resource_id = r.id AND tg2.tag_id = ?
			ORDER BY r.created_at DESC, r.id DESC
		`, tagAID, tagBID)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		return collectRows(rows, scanString)
	}
	rows, err := q.QueryContext(ctx, `
		SELECT r.id
		FROM resources r
		INNER JOIN taggings tg1 ON tg1.resource_id = r.id AND tg1.tag_id = ?
		INNER JOIN taggings tg2 ON tg2.resource_id = r.id AND tg2.tag_id = ?
		ORDER BY r.created_at DESC, r.id DESC
		LIMIT ? OFFSET ?
	`, tagAID, tagBID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanString)
}

// 分页返回没有任何标签归属的未标记 Resource ID；limit <= 0 表示返回全部。
func (MapStore) UnconnectedResourceIDsPage(ctx context.Context, q Queryer, limit, offset int) ([]string, error) {
	if offset < 0 {
		offset = 0
	}
	if limit <= 0 {
		rows, err := q.QueryContext(ctx, `
			SELECT r.id
			FROM resources r
			WHERE NOT EXISTS (SELECT 1 FROM taggings tg WHERE tg.resource_id = r.id)
			ORDER BY r.created_at DESC, r.id DESC
		`)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		return collectRows(rows, scanString)
	}
	rows, err := q.QueryContext(ctx, `
		SELECT r.id
		FROM resources r
		WHERE NOT EXISTS (SELECT 1 FROM taggings tg WHERE tg.resource_id = r.id)
		ORDER BY r.created_at DESC, r.id DESC
		LIMIT ? OFFSET ?
	`, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanString)
}

// 返回与当前主题共享 Resource 的相邻标签，排除主题自身，带回展示色。
// COUNT(*) 与 COUNT(DISTINCT tg2.resource_id) 恒等的理由同 TagEdges：taggings 主键
// 保证同一 (resource_id, tag_id) 只有一行。
func (MapStore) CooccurringTags(ctx context.Context, q Queryer, tagID string) ([]TagAggregate, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT t.id, t.name, COALESCE(tc.color, '') AS color, COUNT(*) as weight
		FROM taggings tg1
		INNER JOIN taggings tg2 ON tg1.resource_id = tg2.resource_id
		INNER JOIN tags t ON t.id = tg2.tag_id
		LEFT JOIN tag_colors tc ON tc.name = t.name
		WHERE tg1.tag_id = ? AND tg2.tag_id != ?
		GROUP BY t.id, t.name, tc.color
		ORDER BY weight DESC, t.id ASC
	`, tagID, tagID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanTagAggregate)
}

func scanTagAggregate(sc rowScanner) (TagAggregate, error) {
	var n TagAggregate
	var color string
	err := sc.Scan(&n.TagID, &n.Name, &color, &n.ResourceCount)
	n.Color = TagColor(color)
	return n, err
}

func scanTagEdge(sc rowScanner) (TagEdgeAggregate, error) {
	var e TagEdgeAggregate
	err := sc.Scan(&e.SourceTagID, &e.TargetTagID, &e.Weight)
	return e, err
}

// ResourceTopologyRows 按确定性顺序（created_at ASC, id ASC）一次性读取全量资源的轻量元数据与首选 Source，
// 供单只读事务构造全局拓扑快照，避免逐资源 N+1 查询或磁盘探测。
func (MapStore) ResourceTopologyRows(ctx context.Context, q Queryer) ([]ResourceTopologyRow, error) {
	rows, err := q.QueryContext(ctx, `
		WITH ranked_sources AS (
			SELECT
				id,
				resource_id,
				type,
				location,
				metadata_json,
				updated_at,
				available,
				ROW_NUMBER() OVER (
					PARTITION BY resource_id
					ORDER BY is_preferred DESC, order_index ASC, id ASC
				) AS rn
			FROM sources
		)
		SELECT
			r.id,
			r.title,
			r.created_at,
			CASE WHEN s.id IS NOT NULL THEN 1 ELSE 0 END AS has_source,
			COALESCE(s.id, '') AS source_id,
			COALESCE(s.type, '') AS source_type,
			COALESCE(s.location, '') AS source_location,
			COALESCE(s.metadata_json, '') AS source_metadata_json,
			COALESCE(s.updated_at, 0) AS source_updated_at,
			COALESCE(s.available, 1) AS source_available
		FROM resources r
		LEFT JOIN ranked_sources s ON s.resource_id = r.id AND s.rn = 1
		ORDER BY r.created_at ASC, r.id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return collectRows(rows, scanResourceTopologyRow)
}

// AllTaggingsOrdered 一次性按 (resource_id ASC, tag_id ASC) 读取全量资源与标签归属关系。
func (MapStore) AllTaggingsOrdered(ctx context.Context, q Queryer) (map[string][]string, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT resource_id, tag_id
		FROM taggings
		ORDER BY resource_id ASC, tag_id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := make(map[string][]string)
	for rows.Next() {
		var resourceID, tagID string
		if err := rows.Scan(&resourceID, &tagID); err != nil {
			return nil, err
		}
		result[resourceID] = append(result[resourceID], tagID)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return result, nil
}

func scanResourceTopologyRow(sc rowScanner) (ResourceTopologyRow, error) {
	var row ResourceTopologyRow
	var hasSource int
	var sourceType string
	var available int
	err := sc.Scan(
		&row.ID,
		&row.Title,
		&row.CreatedAt,
		&hasSource,
		&row.PreferredSourceID,
		&sourceType,
		&row.PreferredLocation,
		&row.PreferredMetadataJSON,
		&row.PreferredUpdatedAt,
		&available,
	)
	row.HasPreferredSource = hasSource != 0
	row.PreferredSourceType = SourceType(sourceType)
	row.Available = available != 0
	return row, err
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
// 从 SQL 层保证零悬空边与确定性截断；当 allowedTagIDs 超过半批上限时自动分块防参数溢出。
func (MapStore) TagEdgesForNodes(ctx context.Context, q Queryer, allowedTagIDs []string, limit int) ([]TagEdgeAggregate, error) {
	if len(allowedTagIDs) == 0 || limit <= 0 {
		return []TagEdgeAggregate{}, nil
	}
	halfBatch := max(1, locationQueryBatch/2)
	if len(allowedTagIDs) <= halfBatch {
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

	// 去重并按 tg1.tag_id 分块：tg1.tag_id < tg2.tag_id 确保每条无向边仅归属唯一分块，零重复。
	allowedSet := make(map[string]struct{}, len(allowedTagIDs))
	uniqueIDs := make([]string, 0, len(allowedTagIDs))
	for _, id := range allowedTagIDs {
		if _, dup := allowedSet[id]; !dup {
			allowedSet[id] = struct{}{}
			uniqueIDs = append(uniqueIDs, id)
		}
	}
	var allEdges []TagEdgeAggregate
	for _, chunk := range chunkValues(uniqueIDs, locationQueryBatch) {
		args := make([]any, len(chunk))
		for i, id := range chunk {
			args[i] = id
		}
		part, err := func() ([]TagEdgeAggregate, error) {
			rows, qErr := q.QueryContext(ctx, `
				SELECT tg1.tag_id, tg2.tag_id, COUNT(*) AS weight
				FROM taggings tg1
				INNER JOIN taggings tg2 ON tg1.resource_id = tg2.resource_id AND tg1.tag_id < tg2.tag_id
				WHERE tg1.tag_id IN (`+placeholders(len(chunk))+`)
				GROUP BY tg1.tag_id, tg2.tag_id
			`, args...)
			if qErr != nil {
				return nil, qErr
			}
			defer rows.Close()
			return collectRows(rows, scanTagEdge)
		}()
		if err != nil {
			return nil, err
		}
		for _, e := range part {
			if _, ok := allowedSet[e.TargetTagID]; ok {
				allEdges = append(allEdges, e)
			}
		}
	}
	sort.Slice(allEdges, func(i, j int) bool {
		if allEdges[i].Weight != allEdges[j].Weight {
			return allEdges[i].Weight > allEdges[j].Weight
		}
		if allEdges[i].SourceTagID != allEdges[j].SourceTagID {
			return allEdges[i].SourceTagID < allEdges[j].SourceTagID
		}
		return allEdges[i].TargetTagID < allEdges[j].TargetTagID
	})
	if len(allEdges) > limit {
		allEdges = allEdges[:limit]
	}
	if allEdges == nil {
		return []TagEdgeAggregate{}, nil
	}
	return allEdges, nil
}

// ResourceIDsByTagBounded 按纳入时间降序 + id 降序返回拥有指定标签的前 limit 个 Resource ID（与 ResourceIDsByTagPage 一致）。
func (MapStore) ResourceIDsByTagBounded(ctx context.Context, q Queryer, tagID string, limit int) ([]string, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT r.id
		FROM resources r
		INNER JOIN taggings tg ON tg.resource_id = r.id
		WHERE tg.tag_id = ?
		ORDER BY r.created_at DESC, r.id DESC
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
