package core

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// ErrInvalidQuery 表示只读查询参数违反合法性约束（如负分页、超长关键词或非法排序字段）。
var ErrInvalidQuery = errors.New("invalid query parameter")

const (
	DefaultSearchLimit = 20
	MaxSearchLimit     = 100
	DefaultTagLimit    = 50
	MaxTagLimit        = 100
	MaxQueryTextRunes  = 256

	DefaultMapMaxNodes     = 200
	MaxMapMaxNodes         = 500
	DefaultMapMaxEdges     = 500
	MaxMapMaxEdges         = 2000
	DefaultMapMaxResources = 50
	MaxMapMaxResources     = 100
)

// SearchResourcesQuery 描述资源库分页检索条件。
type SearchResourcesQuery struct {
	Query      string
	Tags       []string
	SourceType storage.SourceType
	Available  *bool
	SortBy     string
	SortOrder  string
	Limit      int
	Offset     int
}

// SearchResourcesResult 是分页检索的装配结果。
type SearchResourcesResult struct {
	Items []ResourceView
	Total int
}

// ListTagsQuery 描述语义标签分页与前缀过滤条件。
type ListTagsQuery struct {
	Prefix string
	Limit  int
	Offset int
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

// SearchResources 按组合条件分页检索资源（零写副作用），适用于前端筛选与 MCP 只读查询。
func (s *Library) SearchResources(ctx context.Context, query SearchResourcesQuery) (SearchResourcesResult, error) {
	if query.Limit < 0 || query.Offset < 0 {
		return SearchResourcesResult{}, fmt.Errorf("%w: limit and offset must be non-negative", ErrInvalidQuery)
	}
	limit := query.Limit
	if limit == 0 {
		limit = DefaultSearchLimit
	} else if limit > MaxSearchLimit {
		limit = MaxSearchLimit
	}

	keyword := strings.TrimSpace(query.Query)
	if utf8.RuneCountInString(keyword) > MaxQueryTextRunes {
		return SearchResourcesResult{}, fmt.Errorf("%w: query exceeds %d characters", ErrInvalidQuery, MaxQueryTextRunes)
	}
	keywordLike := ""
	if keyword != "" {
		keywordLike = "%" + escapeLike(keyword) + "%"
	}

	var normalizedTags []string
	seenTags := make(map[string]struct{}, len(query.Tags))
	for _, raw := range query.Tags {
		name, err := normalize.TagName(raw)
		if err != nil || name == "" {
			continue
		}
		if _, dup := seenTags[name]; dup {
			continue
		}
		seenTags[name] = struct{}{}
		normalizedTags = append(normalizedTags, name)
	}

	if query.SourceType != "" && query.SourceType != storage.SourceTypeFile && query.SourceType != storage.SourceTypeURL {
		return SearchResourcesResult{}, fmt.Errorf("%w: unsupported sourceType %q", ErrInvalidQuery, query.SourceType)
	}

	sortBy := strings.TrimSpace(query.SortBy)
	if sortBy == "" {
		sortBy = "created_at"
	}
	switch sortBy {
	case "created_at", "updated_at", "title":
	default:
		return SearchResourcesResult{}, fmt.Errorf("%w: unsupported sortBy %q", ErrInvalidQuery, sortBy)
	}

	sortOrder := strings.ToLower(strings.TrimSpace(query.SortOrder))
	var sortDesc bool
	switch sortOrder {
	case "", "desc":
		sortDesc = true
	case "asc":
		sortDesc = false
	default:
		return SearchResourcesResult{}, fmt.Errorf("%w: unsupported sortOrder %q", ErrInvalidQuery, query.SortOrder)
	}

	if err := ctx.Err(); err != nil {
		return SearchResourcesResult{}, err
	}

	models, total, err := s.resources.Search(ctx, s.db.SqlDB(), storage.ResourceSearchFilter{
		KeywordLike: keywordLike,
		TagNames:    normalizedTags,
		SourceType:  query.SourceType,
		Available:   query.Available,
		SortColumn:  sortBy,
		SortDesc:    sortDesc,
		Limit:       limit,
		Offset:      query.Offset,
	})
	if err != nil {
		return SearchResourcesResult{}, err
	}
	if len(models) == 0 {
		return SearchResourcesResult{Items: []ResourceView{}, Total: total}, nil
	}

	views, err := s.views.assembleMany(ctx, s.db.SqlDB(), models)
	if err != nil {
		return SearchResourcesResult{}, err
	}
	return SearchResourcesResult{Items: views, Total: total}, nil
}

// ListTags 分页返回语义标签及关联资源计数，支持前缀过滤。
func (s *Library) ListTags(ctx context.Context, query ListTagsQuery) (ListTagsResult, error) {
	if query.Limit < 0 || query.Offset < 0 {
		return ListTagsResult{}, fmt.Errorf("%w: limit and offset must be non-negative", ErrInvalidQuery)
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

	rows, total, err := s.tags.ListWithCounts(ctx, s.db.SqlDB(), prefixLike, limit, query.Offset)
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

	totalResources, err := s.resources.Count(ctx, s.db.SqlDB())
	if err != nil {
		return nil, err
	}
	unconnected, err := s.mapQueries.CountUnconnected(ctx, s.db.SqlDB())
	if err != nil {
		return nil, err
	}

	rawNodes, err := s.mapQueries.TagNodesBounded(ctx, s.db.SqlDB(), maxNodes+1)
	if err != nil {
		return nil, err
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
		return nil, err
	}

	nodeIDs := make([]string, len(nodes))
	for i, n := range nodes {
		nodeIDs[i] = n.TagID
	}

	rawEdges, err := s.mapQueries.TagEdgesForNodes(ctx, s.db.SqlDB(), nodeIDs, maxEdges+1)
	if err != nil {
		return nil, err
	}
	edges := rawEdges
	if len(edges) > maxEdges {
		truncated = true
		edges = edges[:maxEdges]
	}
	if edges == nil {
		edges = []TagEdge{}
	}

	return &BoundedGlobalMap{
		GlobalMap: GlobalMap{
			TagNodes:           nodes,
			TagEdges:           edges,
			UnconnectedCount:   unconnected,
			TotalResourceCount: totalResources,
		},
		Truncated: truncated,
	}, nil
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

	focused, err := s.tags.Get(ctx, s.db.SqlDB(), tagID)
	if err != nil {
		return nil, mapNotFound(err)
	}

	rawResIDs, err := s.mapQueries.ResourceIDsByTagBounded(ctx, s.db.SqlDB(), tagID, maxResources+1)
	if err != nil {
		return nil, err
	}
	truncated := false
	resIDs := rawResIDs
	if len(resIDs) > maxResources {
		truncated = true
		resIDs = resIDs[:maxResources]
	}

	if err := ctx.Err(); err != nil {
		return nil, err
	}

	resList, err := s.views.assembleByIDs(ctx, s.db.SqlDB(), resIDs)
	if err != nil {
		return nil, err
	}
	if resList == nil {
		resList = []ResourceView{}
	}

	rawCooccurring, err := s.mapQueries.CooccurringTagsBounded(ctx, s.db.SqlDB(), tagID, maxNodes+1)
	if err != nil {
		return nil, err
	}
	cooccurring := rawCooccurring
	if len(cooccurring) > maxNodes {
		truncated = true
		cooccurring = cooccurring[:maxNodes]
	}
	if cooccurring == nil {
		cooccurring = []TagAggregate{}
	}

	return &BoundedLocalMap{
		LocalMap: LocalMap{
			FocusedTag:      focused,
			Resources:       resList,
			CooccurringTags: cooccurring,
		},
		Truncated: truncated,
	}, nil
}
