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
	// IngestionOrigin 非空时按派生入库方式过滤："manual" | "sync_folder" | "rss" | "extension"（单值兼容字段）。
	IngestionOrigin IngestionOrigin
	// IngestionOrigins 非空时按派生入库方式多选并集过滤，与 IngestionOrigin 合并去重。
	IngestionOrigins []IngestionOrigin
	// ExtensionID 非空时按 extension_resource_origins.extension_id 独立过滤（不受 origins 全选跳过影响）。
	ExtensionID string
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

	originSet := make(map[IngestionOrigin]struct{}, len(filter.IngestionOrigins)+1)
	var originConditions []string
	appendOrigin := func(origin IngestionOrigin) {
		if _, dup := originSet[origin]; dup {
			return
		}
		switch origin {
		case IngestionOriginSyncFolder:
			originSet[origin] = struct{}{}
			originConditions = append(originConditions, `EXISTS (
				SELECT 1 FROM sync_resource_meta sm
				WHERE sm.resource_id = r.id
			)`)
		case IngestionOriginRSS:
			originSet[origin] = struct{}{}
			originConditions = append(originConditions, `NOT EXISTS (
				SELECT 1 FROM sync_resource_meta sm
				WHERE sm.resource_id = r.id
			) AND EXISTS (
				SELECT 1 FROM rss_resource_meta rm
				WHERE rm.resource_id = r.id
			)`)
		case IngestionOriginExtension:
			originSet[origin] = struct{}{}
			originConditions = append(originConditions, `NOT EXISTS (
				SELECT 1 FROM sync_resource_meta sm
				WHERE sm.resource_id = r.id
			) AND NOT EXISTS (
				SELECT 1 FROM rss_resource_meta rm
				WHERE rm.resource_id = r.id
			) AND EXISTS (
				SELECT 1 FROM extension_resource_origins eo
				WHERE eo.resource_id = r.id
			)`)
		case IngestionOriginManual:
			originSet[origin] = struct{}{}
			originConditions = append(originConditions, `NOT EXISTS (
				SELECT 1 FROM sync_resource_meta sm
				WHERE sm.resource_id = r.id
			) AND NOT EXISTS (
				SELECT 1 FROM rss_resource_meta rm
				WHERE rm.resource_id = r.id
			) AND NOT EXISTS (
				SELECT 1 FROM extension_resource_origins eo
				WHERE eo.resource_id = r.id
			)`)
		}
	}
	appendOrigin(filter.IngestionOrigin)
	for _, origin := range filter.IngestionOrigins {
		appendOrigin(origin)
	}
	if len(originSet) > 0 && len(originSet) < len(allIngestionOrigins) {
		conditions = append(conditions, `(`+strings.Join(originConditions, ` OR `)+`)`)
	}

	if filter.ExtensionID != "" {
		conditions = append(conditions, `EXISTS (
			SELECT 1 FROM extension_resource_origins eo
			WHERE eo.resource_id = r.id AND eo.extension_id = ?
		)`)
		args = append(args, filter.ExtensionID)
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
		querySQL = fmt.Sprintf("%s%s ORDER BY %s", resourceSelect, whereClause, orderClause)
	} else {
		querySQL = fmt.Sprintf("%s%s ORDER BY %s LIMIT ? OFFSET ?", resourceSelect, whereClause, orderClause)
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
