package core

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// ErrInvalidQuery 表示只读查询参数违反合法性约束（如负分页、超长关键词或非法排序字段）。
var ErrInvalidQuery = errors.New("invalid query parameter")

const (
	DefaultSearchLimit   = 20
	MaxSearchLimit       = 100
	DefaultTagLimit      = 50
	MaxTagLimit          = 100
	MaxQueryTextRunes    = 256
	MaxFormatFilters     = 50
	MaxFormatLen         = 32
	MaxResourceIDFilters = 1000

	DefaultMapMaxNodes     = 200
	MaxMapMaxNodes         = 500
	DefaultMapMaxEdges     = 500
	MaxMapMaxEdges         = 2000
	DefaultMapMaxResources = 50
	MaxMapMaxResources     = 100
)

// SearchResourcesQuery 描述资源库分页检索条件。
type SearchResourcesQuery struct {
	Query                   string
	Tags                    []string
	TagMatchMode            string // "" / "and" (default) | "or"
	ExcludeTags             []string
	UntaggedOnly            bool
	Kind                    string   // "" | "image" | "video" | "audio" | "document" | "json" | "archive" | "web" | "file"
	Kinds                   []string // 可选多选资源类型，与 Kind 取去重并集
	Formats                 []string
	SourceType              storage.SourceType
	SourceTypePreferredOnly bool
	Origin                  storage.IngestionOrigin
	Origins                 []storage.IngestionOrigin // 可选多选入库方式，与 Origin 取去重并集
	ExtensionID             string                    // 可选按扩展 ID 精确过滤
	Available               *bool
	GalleryOnly             bool
	ResourceIDs             []string
	PreserveResourceIDOrder bool
	SortBy                  string // "created_at" (default) | "updated_at" | "title" | "tag_name" | "size_bytes"
	SortOrder               string // "desc" (default) | "asc"
	Limit                   int
	Offset                  int
	NoItems                 bool // 为 true 时仅统计 Total，不装配 Items
}

// SearchResourcesResult 是分页检索的装配结果。
type SearchResourcesResult struct {
	Items []ResourceView
	Total int
}

// ListTagsQuery 描述语义标签分页、前缀与关联资源计数范围过滤条件。
type ListTagsQuery struct {
	Prefix           string
	MinResourceCount *int
	MaxResourceCount *int
	Limit            int
	Offset           int
}

// TagWithCount 表示语义标签及其当前关联的资源数。
type TagWithCount struct {
	Tag           Tag
	ResourceCount int
}

// ListTagsResult 是标签分页列表的返回结果。
type ListTagsResult struct {
	Items []TagWithCount
	Total int
}

// GlobalMapOptions 控制全局图谱的确定性截断上限。
type GlobalMapOptions struct {
	MaxNodes int
	MaxEdges int
}

// BoundedGlobalMap 为带截断标记的全局图谱视图。
type BoundedGlobalMap struct {
	GlobalMap
	Truncated bool
}

// LocalMapOptions 控制局部图谱的相邻节点与关联资源截断上限。
type LocalMapOptions struct {
	MaxNodes     int
	MaxResources int
}

// BoundedLocalMap 为带截断标记的局部图谱视图。
type BoundedLocalMap struct {
	LocalMap
	Truncated bool
}

// NormalizeSearchTags 统一规范化检索/排除标签列表：跳过纯空白项，对非空非法标签报错，并去重保序。
func NormalizeSearchTags(raw []string) ([]string, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	normalized := make([]string, 0, len(raw))
	seen := make(map[string]struct{}, len(raw))
	for _, item := range raw {
		if strings.TrimSpace(item) == "" {
			continue
		}
		name, err := normalize.TagName(item)
		if err != nil {
			return nil, fmt.Errorf("%w: invalid tag name %q: %v", ErrInvalidQuery, item, err)
		}
		if name == "" {
			continue
		}
		if _, dup := seen[name]; dup {
			continue
		}
		seen[name] = struct{}{}
		normalized = append(normalized, name)
	}
	return normalized, nil
}

// NormalizeSearchResourceIDs 校验并归一化资源 ID 筛选列表：
// 先拦截原始上限防 DoS，再逐项去空白并拒绝空元素，最后保序去重。
func NormalizeSearchResourceIDs(raw []string) ([]string, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	if len(raw) > MaxResourceIDFilters {
		return nil, fmt.Errorf("%w: resourceIds exceeds maximum of %d items", ErrInvalidQuery, MaxResourceIDFilters)
	}
	normalized := make([]string, 0, len(raw))
	seen := make(map[string]struct{}, len(raw))
	for _, item := range raw {
		trimmed := strings.TrimSpace(item)
		if trimmed == "" {
			return nil, fmt.Errorf("%w: resourceIds entry cannot be empty", ErrInvalidQuery)
		}
		if _, dup := seen[trimmed]; dup {
			continue
		}
		seen[trimmed] = struct{}{}
		normalized = append(normalized, trimmed)
	}
	return normalized, nil
}

// NormalizeSearchFormats 规范化扩展名筛选列表（去空白与前导 '.'、转小写、去重并校验长度与字符）。
func NormalizeSearchFormats(raw []string) ([]string, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	if len(raw) > MaxFormatFilters {
		return nil, fmt.Errorf("%w: formats exceeds maximum of %d items", ErrInvalidQuery, MaxFormatFilters)
	}
	normalized := make([]string, 0, len(raw))
	seen := make(map[string]struct{}, len(raw))
	for _, item := range raw {
		trimmed := strings.TrimSpace(item)
		trimmed = strings.TrimLeft(trimmed, ".")
		trimmed = strings.ToLower(trimmed)
		if trimmed == "" {
			return nil, fmt.Errorf("%w: format entry cannot be empty", ErrInvalidQuery)
		}
		if len(trimmed) > MaxFormatLen || strings.ContainsAny(trimmed, "/\\ \t\r\n") {
			return nil, fmt.Errorf("%w: invalid format %q", ErrInvalidQuery, item)
		}
		if _, dup := seen[trimmed]; dup {
			continue
		}
		seen[trimmed] = struct{}{}
		normalized = append(normalized, trimmed)
	}
	return normalized, nil
}

// IsValidResourceKind 校验资源展示类型是否在闭集枚举内。
func IsValidResourceKind(kind string) bool {
	switch storage.ResourceKind(kind) {
	case storage.ResourceKindImage,
		storage.ResourceKindVideo,
		storage.ResourceKindAudio,
		storage.ResourceKindDocument,
		storage.ResourceKindArchive,
		storage.ResourceKindWeb,
		storage.ResourceKindJSON,
		storage.ResourceKindFile:
		return true
	default:
		return false
	}
}

// NormalizeSearchOrigins 校验并归一化单选 origin 与多选 origins：
// origin 纯空白视作未传，非空非法返回 ErrInvalidQuery；
// origins 中任何空元素或非法入库方式均返回 ErrInvalidQuery；
// 按出现顺序去重合并为非 nil slice，若恰有 1 项则回填 normalizedOrigin，否则为空字符串。
func NormalizeSearchOrigins(origin storage.IngestionOrigin, origins []storage.IngestionOrigin) (storage.IngestionOrigin, []storage.IngestionOrigin, error) {
	normalized := make([]storage.IngestionOrigin, 0, len(origins)+1)
	seen := make(map[storage.IngestionOrigin]struct{}, len(origins)+1)

	originTrimmed := storage.IngestionOrigin(strings.ToLower(strings.TrimSpace(string(origin))))
	if originTrimmed != "" {
		if !storage.IsValidIngestionOrigin(originTrimmed) {
			return "", nil, fmt.Errorf("%w: unsupported origin %q", ErrInvalidQuery, origin)
		}
		seen[originTrimmed] = struct{}{}
		normalized = append(normalized, originTrimmed)
	}

	for _, item := range origins {
		trimmed := storage.IngestionOrigin(strings.ToLower(strings.TrimSpace(string(item))))
		if trimmed == "" {
			return "", nil, fmt.Errorf("%w: origin entry cannot be empty", ErrInvalidQuery)
		}
		if !storage.IsValidIngestionOrigin(trimmed) {
			return "", nil, fmt.Errorf("%w: unsupported origin %q", ErrInvalidQuery, item)
		}
		if _, dup := seen[trimmed]; dup {
			continue
		}
		seen[trimmed] = struct{}{}
		normalized = append(normalized, trimmed)
	}

	if len(normalized) == 1 {
		return normalized[0], normalized, nil
	}
	return "", normalized, nil
}

// NormalizeSearchKinds 校验并归一化单选 kind 与多选 kinds：
// kind 纯空白视作未传，非空非法返回 ErrInvalidQuery；
// kinds 中任何空元素或非法类型均返回 ErrInvalidQuery；
// 按出现顺序去重合并为非 nil slice，若恰有 1 项则回填 normalizedKind，否则为空字符串。
func NormalizeSearchKinds(kind string, kinds []string) (string, []string, error) {
	normalized := make([]string, 0, len(kinds)+1)
	seen := make(map[string]struct{}, len(kinds)+1)

	kindTrimmed := strings.ToLower(strings.TrimSpace(kind))
	if kindTrimmed != "" {
		if !IsValidResourceKind(kindTrimmed) {
			return "", nil, fmt.Errorf("%w: unsupported kind %q", ErrInvalidQuery, kind)
		}
		seen[kindTrimmed] = struct{}{}
		normalized = append(normalized, kindTrimmed)
	}

	for _, item := range kinds {
		trimmed := strings.ToLower(strings.TrimSpace(item))
		if trimmed == "" {
			return "", nil, fmt.Errorf("%w: kind entry cannot be empty", ErrInvalidQuery)
		}
		if !IsValidResourceKind(trimmed) {
			return "", nil, fmt.Errorf("%w: unsupported kind %q", ErrInvalidQuery, item)
		}
		if _, dup := seen[trimmed]; dup {
			continue
		}
		seen[trimmed] = struct{}{}
		normalized = append(normalized, trimmed)
	}

	normalizedKind := ""
	if len(normalized) == 1 {
		normalizedKind = normalized[0]
	}
	return normalizedKind, normalized, nil
}

// ExtractSourceFormat 提取单个 Source 的小写扩展名（不含 '.'），URL 会先去除 query/hash 并裁剪尾斜杠。
func ExtractSourceFormat(source storage.SourceModel) string {
	location := source.Location
	if location == "" {
		return ""
	}
	p := location
	if source.Type == storage.SourceTypeURL {
		if parsed, err := url.Parse(location); err == nil {
			p = strings.TrimRight(parsed.Path, "/")
		} else {
			if idx := strings.IndexAny(location, "?#"); idx >= 0 {
				p = location[:idx]
			}
			p = strings.TrimRight(p, "/")
		}
	}
	lastSep := strings.LastIndexAny(p, "/\\")
	base := p
	if lastSep >= 0 {
		base = p[lastSep+1:]
	}
	dot := strings.LastIndexByte(base, '.')
	if dot <= 0 || dot == len(base)-1 {
		return ""
	}
	return strings.ToLower(base[dot+1:])
}

func selectPreferredSource(sources []storage.SourceModel) *storage.SourceModel {
	for i := range sources {
		if sources[i].IsPreferred {
			return &sources[i]
		}
	}
	if len(sources) > 0 {
		return &sources[0]
	}
	return nil
}

func isGalleryRenderable(kind storage.ResourceKind, sources []storage.SourceModel) bool {
	if kind != storage.ResourceKindImage && kind != storage.ResourceKindVideo && kind != storage.ResourceKindAudio {
		return false
	}
	anyAvail := false
	for i := range sources {
		if sources[i].Available {
			anyAvail = true
			break
		}
	}
	if !anyAvail {
		return false
	}
	if kind == storage.ResourceKindImage || kind == storage.ResourceKindVideo {
		pref := selectPreferredSource(sources)
		if pref == nil || pref.Width <= 0 || pref.Height <= 0 {
			return false
		}
	}
	return true
}

// NormalizedSearchQuery 保存经领域校验与归一化后的资源搜索条件，供搜索服务与 MCP 共享单一事实源。
type NormalizedSearchQuery struct {
	Query        string
	Tags         []string
	TagMatchMode string
	ExcludeTags  []string
	UntaggedOnly bool
	Kind         string
	Kinds        []string
	Formats      []string
	SourceType   storage.SourceType
	Origin       storage.IngestionOrigin
	Origins      []storage.IngestionOrigin
	ExtensionID  string
	Available    *bool
	ResourceIDs  []string
	SortBy       string
	SortOrder    string
}

// NormalizeSearchQuery 校验并归一化搜索筛选条件，确保 MCP 与 core 共用同一套领域规则。
func NormalizeSearchQuery(query SearchResourcesQuery) (NormalizedSearchQuery, error) {
	keyword := strings.TrimSpace(query.Query)
	if utf8.RuneCountInString(keyword) > MaxQueryTextRunes {
		return NormalizedSearchQuery{}, fmt.Errorf("%w: query exceeds %d characters", ErrInvalidQuery, MaxQueryTextRunes)
	}

	normalizedTags, err := NormalizeSearchTags(query.Tags)
	if err != nil {
		return NormalizedSearchQuery{}, err
	}
	if normalizedTags == nil {
		normalizedTags = []string{}
	}
	normalizedExcludeTags, err := NormalizeSearchTags(query.ExcludeTags)
	if err != nil {
		return NormalizedSearchQuery{}, err
	}
	if normalizedExcludeTags == nil {
		normalizedExcludeTags = []string{}
	}

	tagMatchMode := strings.ToLower(strings.TrimSpace(query.TagMatchMode))
	switch tagMatchMode {
	case "", "and":
		tagMatchMode = "and"
	case "or":
	default:
		return NormalizedSearchQuery{}, fmt.Errorf("%w: unsupported tagMatchMode %q", ErrInvalidQuery, query.TagMatchMode)
	}

	if query.UntaggedOnly && len(normalizedTags) > 0 {
		return NormalizedSearchQuery{}, fmt.Errorf("%w: untaggedOnly cannot be combined with tags", ErrInvalidQuery)
	}
	if len(normalizedTags) > 0 && len(normalizedExcludeTags) > 0 {
		excludeSet := make(map[string]struct{}, len(normalizedExcludeTags))
		for _, t := range normalizedExcludeTags {
			excludeSet[t] = struct{}{}
		}
		for _, t := range normalizedTags {
			if _, conflict := excludeSet[t]; conflict {
				return NormalizedSearchQuery{}, fmt.Errorf("%w: tag %q cannot appear in both tags and excludeTags", ErrInvalidQuery, t)
			}
		}
	}

	kindFilter, normalizedKinds, err := NormalizeSearchKinds(query.Kind, query.Kinds)
	if err != nil {
		return NormalizedSearchQuery{}, err
	}

	normalizedFormats, err := NormalizeSearchFormats(query.Formats)
	if err != nil {
		return NormalizedSearchQuery{}, err
	}
	if normalizedFormats == nil {
		normalizedFormats = []string{}
	}

	normalizedResourceIDs, err := NormalizeSearchResourceIDs(query.ResourceIDs)
	if err != nil {
		return NormalizedSearchQuery{}, err
	}
	if normalizedResourceIDs == nil {
		normalizedResourceIDs = []string{}
	}

	sourceType := storage.SourceType(strings.ToLower(strings.TrimSpace(string(query.SourceType))))
	if sourceType != "" && sourceType != storage.SourceTypeFile && sourceType != storage.SourceTypeURL {
		return NormalizedSearchQuery{}, fmt.Errorf("%w: unsupported sourceType %q", ErrInvalidQuery, query.SourceType)
	}

	normalizedOrigin, normalizedOrigins, err := NormalizeSearchOrigins(query.Origin, query.Origins)
	if err != nil {
		return NormalizedSearchQuery{}, err
	}

	sortBy := strings.ToLower(strings.TrimSpace(query.SortBy))
	if sortBy == "" {
		sortBy = "created_at"
	}
	switch sortBy {
	case "created_at", "updated_at", "title", "tag_name", "size_bytes":
	default:
		return NormalizedSearchQuery{}, fmt.Errorf("%w: unsupported sortBy %q", ErrInvalidQuery, query.SortBy)
	}

	sortOrder := strings.ToLower(strings.TrimSpace(query.SortOrder))
	switch sortOrder {
	case "", "desc":
		sortOrder = "desc"
	case "asc":
	default:
		return NormalizedSearchQuery{}, fmt.Errorf("%w: unsupported sortOrder %q", ErrInvalidQuery, query.SortOrder)
	}

	var avail *bool
	if query.Available != nil {
		v := *query.Available
		avail = &v
	}

	return NormalizedSearchQuery{
		Query:        keyword,
		Tags:         normalizedTags,
		TagMatchMode: tagMatchMode,
		ExcludeTags:  normalizedExcludeTags,
		UntaggedOnly: query.UntaggedOnly,
		Kind:         kindFilter,
		Kinds:        normalizedKinds,
		Formats:      normalizedFormats,
		SourceType:   sourceType,
		Origin:       normalizedOrigin,
		Origins:      normalizedOrigins,
		ExtensionID:  strings.TrimSpace(query.ExtensionID),
		Available:    avail,
		ResourceIDs:  normalizedResourceIDs,
		SortBy:       sortBy,
		SortOrder:    sortOrder,
	}, nil
}

// SearchResources 按组合条件分页检索资源（零写副作用），适用于前端筛选与 MCP 只读查询。
func (s *Library) SearchResources(ctx context.Context, query SearchResourcesQuery) (SearchResourcesResult, error) {
	if query.Limit < 0 || query.Offset < 0 {
		return SearchResourcesResult{}, fmt.Errorf("%w: limit and offset must be non-negative", ErrInvalidQuery)
	}
	limit := query.Limit
	if !query.NoItems {
		if limit == 0 {
			limit = DefaultSearchLimit
		} else if limit > MaxSearchLimit {
			limit = MaxSearchLimit
		}
	} else {
		limit = 0
	}

	norm, err := NormalizeSearchQuery(query)
	if err != nil {
		return SearchResourcesResult{}, err
	}
	keywordLike := ""
	if norm.Query != "" {
		keywordLike = "%" + escapeLike(norm.Query) + "%"
	}
	normalizedTags := norm.Tags
	normalizedExcludeTags := norm.ExcludeTags
	tagMatchMode := norm.TagMatchMode
	normalizedKinds := norm.Kinds
	normalizedFormats := norm.Formats
	sortBy := norm.SortBy
	sortDesc := norm.SortOrder == "desc"
	query.SourceType = norm.SourceType

	if err := ctx.Err(); err != nil {
		return SearchResourcesResult{}, err
	}

	needsGoFilter := len(normalizedKinds) > 0 || len(normalizedFormats) > 0 || len(norm.ResourceIDs) > 0 || query.GalleryOnly || sortBy == "size_bytes"
	if !needsGoFilter {
		models, total, err := s.resources.Search(ctx, s.db.SqlDB(), storage.ResourceSearchFilter{
			KeywordLike:             keywordLike,
			TagNames:                normalizedTags,
			TagMatchMode:            tagMatchMode,
			ExcludeTagNames:         normalizedExcludeTags,
			UntaggedOnly:            query.UntaggedOnly,
			SourceType:              query.SourceType,
			SourceTypePreferredOnly: query.SourceTypePreferredOnly,
			IngestionOrigin:         norm.Origin,
			IngestionOrigins:        norm.Origins,
			ExtensionID:             norm.ExtensionID,
			Available:               query.Available,
			SortColumn:              sortBy,
			SortDesc:                sortDesc,
			Limit:                   limit,
			Offset:                  query.Offset,
		})
		if err != nil {
			return SearchResourcesResult{}, err
		}
		if query.NoItems || len(models) == 0 {
			return SearchResourcesResult{Items: []ResourceView{}, Total: total}, nil
		}

		views, err := s.views.assembleMany(ctx, s.db.SqlDB(), models)
		if err != nil {
			return SearchResourcesResult{}, err
		}
		return SearchResourcesResult{Items: views, Total: total}, nil
	}

	// 轻量 Go 派生精筛路径：严禁在过滤/排序阶段调用 assembleResourceViews 或磁盘探针。
	sqlAvailable := query.Available
	if query.GalleryOnly && sqlAvailable == nil {
		availTrue := true
		sqlAvailable = &availTrue
	}
	sqlSortCol := sortBy
	if sqlSortCol == "size_bytes" {
		sqlSortCol = "created_at"
	}

	var result SearchResourcesResult
	err = s.db.WithReadTx(ctx, func(tx *sql.Tx) error {
		candidates, _, err := s.resources.Search(ctx, tx, storage.ResourceSearchFilter{
			KeywordLike:             keywordLike,
			TagNames:                normalizedTags,
			TagMatchMode:            tagMatchMode,
			ExcludeTagNames:         normalizedExcludeTags,
			UntaggedOnly:            query.UntaggedOnly,
			SourceType:              query.SourceType,
			SourceTypePreferredOnly: query.SourceTypePreferredOnly,
			IngestionOrigin:         norm.Origin,
			IngestionOrigins:        norm.Origins,
			ExtensionID:             norm.ExtensionID,
			Available:               sqlAvailable,
			SortColumn:              sqlSortCol,
			SortDesc:                sortDesc,
			NoLimit:                 true,
		})
		if err != nil {
			return err
		}
		if len(candidates) == 0 {
			result = SearchResourcesResult{Items: []ResourceView{}, Total: 0}
			return nil
		}

		var kindSet map[string]struct{}
		if len(normalizedKinds) > 0 {
			kindSet = make(map[string]struct{}, len(normalizedKinds))
			for _, k := range normalizedKinds {
				kindSet[k] = struct{}{}
			}
		}

		var formatSet map[string]struct{}
		if len(normalizedFormats) > 0 {
			formatSet = make(map[string]struct{}, len(normalizedFormats))
			for _, f := range normalizedFormats {
				formatSet[f] = struct{}{}
			}
		}

		var idRank map[string]int
		if len(norm.ResourceIDs) > 0 {
			idRank = make(map[string]int, len(norm.ResourceIDs))
			for idx, id := range norm.ResourceIDs {
				idRank[id] = idx
			}
		}

		candidateIDs := make([]string, len(candidates))
		for i, c := range candidates {
			candidateIDs[i] = c.ID
		}
		sourcesByResource, err := s.sources.ListByResources(ctx, tx, candidateIDs)
		if err != nil {
			return err
		}

		type matchedCandidate struct {
			model     storage.ResourceModel
			preferred *storage.SourceModel
		}
		matched := make([]matchedCandidate, 0, len(candidates))
		for _, c := range candidates {
			if err := ctx.Err(); err != nil {
				return err
			}
			sources := sourcesByResource[c.ID]
			pref := selectPreferredSource(sources)
			var kind storage.ResourceKind
			if pref != nil {
				kind = ResourceKindForSource(*pref)
			} else {
				kind = storage.ResourceKindFile
			}

			if idRank != nil {
				if _, ok := idRank[c.ID]; !ok {
					continue
				}
			}
			if query.GalleryOnly && !isGalleryRenderable(kind, sources) {
				continue
			}
			if kindSet != nil {
				if _, ok := kindSet[string(kind)]; !ok {
					continue
				}
			}
			if formatSet != nil {
				if pref == nil {
					continue
				}
				fmtStr := ExtractSourceFormat(*pref)
				if fmtStr == "" {
					continue
				}
				if _, ok := formatSet[fmtStr]; !ok {
					continue
				}
			}
			matched = append(matched, matchedCandidate{model: c, preferred: pref})
		}

		total := len(matched)
		if query.NoItems || total == 0 || query.Offset >= total {
			result = SearchResourcesResult{Items: []ResourceView{}, Total: total}
			return nil
		}

		if query.PreserveResourceIDOrder && idRank != nil {
			sort.SliceStable(matched, func(i, j int) bool {
				return idRank[matched[i].model.ID] < idRank[matched[j].model.ID]
			})
		} else if sortBy == "size_bytes" {
			fileSourceIDs := make([]string, 0, len(matched))
			for _, m := range matched {
				if m.preferred != nil && m.preferred.Type == storage.SourceTypeFile && m.preferred.Available {
					fileSourceIDs = append(fileSourceIDs, m.preferred.ID)
				}
			}
			fpStore := storage.FingerprintStore{}
			sizeBySourceID, err := fpStore.ListSizesBySourceIDs(ctx, tx, fileSourceIDs)
			if err != nil {
				return err
			}

			sizeOf := func(m matchedCandidate) int64 {
				if m.preferred == nil || m.preferred.Type != storage.SourceTypeFile || !m.preferred.Available {
					return -1
				}
				if sz, ok := sizeBySourceID[m.preferred.ID]; ok {
					return sz
				}
				return -1
			}

			sort.SliceStable(matched, func(i, j int) bool {
				sa, sb := sizeOf(matched[i]), sizeOf(matched[j])
				var cmp int
				if sa < sb {
					cmp = -1
				} else if sa > sb {
					cmp = 1
				} else {
					ta := strings.ToLower(matched[i].model.Title)
					tb := strings.ToLower(matched[j].model.Title)
					cmp = strings.Compare(ta, tb)
				}
				if cmp == 0 {
					return matched[i].model.ID < matched[j].model.ID
				}
				if sortDesc {
					return cmp > 0
				}
				return cmp < 0
			})
		}

		end := min(query.Offset+limit, total)
		pageModels := make([]storage.ResourceModel, end-query.Offset)
		for i, m := range matched[query.Offset:end] {
			pageModels[i] = m.model
		}

		views, err := s.views.assembleManyWithSources(ctx, tx, pageModels, sourcesByResource)
		if err != nil {
			return err
		}
		result = SearchResourcesResult{Items: views, Total: total}
		return nil
	})
	if err != nil {
		return SearchResourcesResult{}, err
	}
	return result, nil
}

// ListTags 分页返回语义标签及关联资源计数，支持前缀过滤。
func (s *Library) ListTags(ctx context.Context, query ListTagsQuery) (ListTagsResult, error) {
	if query.Limit < 0 || query.Offset < 0 {
		return ListTagsResult{}, fmt.Errorf("%w: limit and offset must be non-negative", ErrInvalidQuery)
	}
	if query.MinResourceCount != nil && *query.MinResourceCount < 0 {
		return ListTagsResult{}, fmt.Errorf("%w: minResourceCount must be non-negative", ErrInvalidQuery)
	}
	if query.MaxResourceCount != nil && *query.MaxResourceCount < 0 {
		return ListTagsResult{}, fmt.Errorf("%w: maxResourceCount must be non-negative", ErrInvalidQuery)
	}
	if query.MinResourceCount != nil && query.MaxResourceCount != nil && *query.MinResourceCount > *query.MaxResourceCount {
		return ListTagsResult{}, fmt.Errorf("%w: minResourceCount cannot exceed maxResourceCount", ErrInvalidQuery)
	}
	limit := query.Limit
	if limit == 0 {
		limit = DefaultTagLimit
	} else if limit > MaxTagLimit {
		limit = MaxTagLimit
	}

	prefix := strings.TrimSpace(query.Prefix)
	if utf8.RuneCountInString(prefix) > MaxQueryTextRunes {
		return ListTagsResult{}, fmt.Errorf("%w: prefix exceeds %d characters", ErrInvalidQuery, MaxQueryTextRunes)
	}
	prefixLike := ""
	if prefix != "" {
		normPrefix, err := normalize.TagName(prefix)
		if err != nil {
			return ListTagsResult{}, fmt.Errorf("%w: invalid tag prefix", ErrInvalidQuery)
		}
		prefixLike = escapeLike(normPrefix) + "%"
	}

	if err := ctx.Err(); err != nil {
		return ListTagsResult{}, err
	}

	rows, total, err := s.tags.ListWithCountsFiltered(ctx, s.db.SqlDB(), prefixLike, query.MinResourceCount, query.MaxResourceCount, limit, query.Offset)
	if err != nil {
		return ListTagsResult{}, err
	}
	items := make([]TagWithCount, len(rows))
	for i, row := range rows {
		items[i] = TagWithCount{
			Tag:           row.Tag,
			ResourceCount: row.ResourceCount,
		}
	}
	return ListTagsResult{Items: items, Total: total}, nil
}

// GetGlobalMapBounded 返回确定性截断后的全局标签关系图谱，确保所有返回边的两端均在返回节点集内（零悬空边）。
func (s *Library) GetGlobalMapBounded(ctx context.Context, opts GlobalMapOptions) (*BoundedGlobalMap, error) {
	if opts.MaxNodes < 0 || opts.MaxEdges < 0 {
		return nil, fmt.Errorf("%w: maxNodes and maxEdges must be non-negative", ErrInvalidQuery)
	}
	maxNodes := opts.MaxNodes
	if maxNodes == 0 {
		maxNodes = DefaultMapMaxNodes
	} else if maxNodes > MaxMapMaxNodes {
		maxNodes = MaxMapMaxNodes
	}
	maxEdges := opts.MaxEdges
	if maxEdges == 0 {
		maxEdges = DefaultMapMaxEdges
	} else if maxEdges > MaxMapMaxEdges {
		maxEdges = MaxMapMaxEdges
	}

	if err := ctx.Err(); err != nil {
		return nil, err
	}

	var out *BoundedGlobalMap
	err := s.db.WithReadTx(ctx, func(tx *sql.Tx) error {
		totalResources, err := s.resources.Count(ctx, tx)
		if err != nil {
			return err
		}
		unconnected, err := s.mapQueries.CountUnconnected(ctx, tx)
		if err != nil {
			return err
		}

		rawNodes, err := s.mapQueries.TagNodesBounded(ctx, tx, maxNodes+1)
		if err != nil {
			return err
		}
		truncated := false
		nodes := rawNodes
		if len(nodes) > maxNodes {
			truncated = true
			nodes = nodes[:maxNodes]
		}
		if nodes == nil {
			nodes = []TagAggregate{}
		}

		if err := ctx.Err(); err != nil {
			return err
		}

		nodeIDs := make([]string, len(nodes))
		for i, n := range nodes {
			nodeIDs[i] = n.TagID
		}

		rawEdges, err := s.mapQueries.TagEdgesForNodes(ctx, tx, nodeIDs, maxEdges+1)
		if err != nil {
			return err
		}
		edges := rawEdges
		if len(edges) > maxEdges {
			truncated = true
			edges = edges[:maxEdges]
		}
		if edges == nil {
			edges = []TagEdge{}
		}

		out = &BoundedGlobalMap{
			GlobalMap: GlobalMap{
				TagNodes:           nodes,
				TagEdges:           edges,
				UnconnectedCount:   unconnected,
				TotalResourceCount: totalResources,
			},
			Truncated: truncated,
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// GetLocalMapBounded 返回确定性截断后的局部标签探索视图（相邻标签与关联资源均在 SQL 层截断）。
func (s *Library) GetLocalMapBounded(ctx context.Context, tagID string, opts LocalMapOptions) (*BoundedLocalMap, error) {
	if strings.TrimSpace(tagID) == "" {
		return nil, fmt.Errorf("%w: tagId is required", ErrInvalidQuery)
	}
	if opts.MaxNodes < 0 || opts.MaxResources < 0 {
		return nil, fmt.Errorf("%w: maxNodes and maxResources must be non-negative", ErrInvalidQuery)
	}
	maxNodes := opts.MaxNodes
	if maxNodes == 0 {
		maxNodes = DefaultMapMaxNodes
	} else if maxNodes > MaxMapMaxNodes {
		maxNodes = MaxMapMaxNodes
	}
	maxResources := opts.MaxResources
	if maxResources == 0 {
		maxResources = DefaultMapMaxResources
	} else if maxResources > MaxMapMaxResources {
		maxResources = MaxMapMaxResources
	}

	if err := ctx.Err(); err != nil {
		return nil, err
	}

	var out *BoundedLocalMap
	err := s.db.WithReadTx(ctx, func(tx *sql.Tx) error {
		focused, err := s.tags.Get(ctx, tx, tagID)
		if err != nil {
			return mapNotFound(err)
		}

		rawResIDs, err := s.mapQueries.ResourceIDsByTagBounded(ctx, tx, tagID, maxResources+1)
		if err != nil {
			return err
		}
		truncated := false
		resIDs := rawResIDs
		if len(resIDs) > maxResources {
			truncated = true
			resIDs = resIDs[:maxResources]
		}

		if err := ctx.Err(); err != nil {
			return err
		}

		resList, err := s.views.assembleByIDs(ctx, tx, resIDs)
		if err != nil {
			return err
		}
		if resList == nil {
			resList = []ResourceView{}
		}

		rawCooccurring, err := s.mapQueries.CooccurringTagsBounded(ctx, tx, tagID, maxNodes+1)
		if err != nil {
			return err
		}
		cooccurring := rawCooccurring
		if len(cooccurring) > maxNodes {
			truncated = true
			cooccurring = cooccurring[:maxNodes]
		}
		if cooccurring == nil {
			cooccurring = []TagAggregate{}
		}

		out = &BoundedLocalMap{
			LocalMap: LocalMap{
				FocusedTag:      focused,
				Resources:       resList,
				CooccurringTags: cooccurring,
			},
			Truncated: truncated,
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}
