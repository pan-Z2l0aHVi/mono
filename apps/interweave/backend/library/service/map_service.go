package service

import (
	"context"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core/maplayout"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/media"
)

// 作为 Wails 外观呈现 Map 能力，纯语义规则由 core 承载，2D 布局由 maplayout 并发计算。
type MapService struct {
	core        *core.Library
	urls        media.URLBuilder
	layoutCache *maplayout.Cache
}

// 保持外观与产品规则解耦。
func NewMapService(c *core.Library, opts ...ServiceOption) *MapService {
	cfg := resolveServiceConfig(opts...)
	return &MapService{
		core:        c,
		urls:        cfg.urls,
		layoutCache: maplayout.NewCache(),
	}
}

// 用标签共现提供全局主题地形与预计算布局，并保留未连通资源的可见性。
func (s *MapService) GetGlobalMap(ctx context.Context) (*GlobalMapDTO, error) {
	graph, err := s.core.GetTagGraph(ctx)
	if err != nil {
		return nil, err
	}

	nodeInputs := make([]maplayout.NodeInput, len(graph.TagNodes))
	for i, n := range graph.TagNodes {
		nodeInputs[i] = maplayout.NodeInput{
			TagID:         n.TagID,
			ResourceCount: n.ResourceCount,
		}
	}
	edgeInputs := make([]maplayout.EdgeInput, len(graph.TagEdges))
	for i, e := range graph.TagEdges {
		edgeInputs[i] = maplayout.EdgeInput{
			SourceTagID: e.SourceTagID,
			TargetTagID: e.TargetTagID,
			Weight:      e.Weight,
		}
	}

	layoutRes, err := s.layoutCache.Compute(ctx, nodeInputs, edgeInputs)
	if err != nil {
		return nil, err
	}

	dto := &GlobalMapDTO{
		UnconnectedCount:   graph.UnconnectedCount,
		TotalResourceCount: graph.TotalResourceCount,
		Bounds: MapBoundsDTO{
			MinX: layoutRes.Bounds.MinX,
			MaxX: layoutRes.Bounds.MaxX,
			MinY: layoutRes.Bounds.MinY,
			MaxY: layoutRes.Bounds.MaxY,
		},
		TopologyHash: layoutRes.TopologyHash,
	}
	dto.TagNodes = mapped(graph.TagNodes, func(n core.TagAggregate) TagNodeDTO {
		node := toTagNodeDTO(n)
		if pos, ok := layoutRes.Nodes[n.TagID]; ok {
			node.X = pos.X
			node.Y = pos.Y
			node.Degree = pos.Degree
			node.ComponentID = pos.ComponentID
			node.ComponentHash = pos.ComponentHash
			node.Isolated = pos.Isolated
		}
		return node
	})
	dto.TagEdges = mapped(graph.TagEdges, toTagEdgeDTO)
	return dto, nil
}

// 局部探索只围绕用户当前选择的主题展开（全量返回，兼容既有调用方）。
func (s *MapService) GetLocalMap(ctx context.Context, tagID string) (*LocalMapDTO, error) {
	return s.GetLocalMapPage(ctx, tagID, 0, 0)
}

// GetLocalMapPage 分页返回围绕单个主题的资源列表与共现标签；limit <= 0 表示返回全部。
func (s *MapService) GetLocalMapPage(ctx context.Context, tagID string, limit, offset int) (*LocalMapDTO, error) {
	m, err := s.core.GetLocalMapPage(ctx, tagID, limit, offset)
	if err != nil {
		return nil, err
	}

	dto := &LocalMapDTO{
		FocusedTag: tagToDTO(m.FocusedTag),
		Total:      m.Total,
		HasMore:    m.HasMore,
	}
	dto.Resources = mapped(m.Resources, func(v core.ResourceView) ResourceDTO {
		return *resourceViewToDTOWithURLs(&v, s.urls)
	})
	dto.CooccurringTags = mapped(m.CooccurringTags, toTagNodeDTO)
	return dto, nil
}

// GetBridgeResources 分页返回同时拥有两个标签的桥接资源。
func (s *MapService) GetBridgeResources(ctx context.Context, tagAID, tagBID string, limit, offset int) (*BridgeResourcesDTO, error) {
	b, err := s.core.GetBridgeResources(ctx, tagAID, tagBID, limit, offset)
	if err != nil {
		return nil, err
	}

	dto := &BridgeResourcesDTO{
		TagA:    tagToDTO(b.TagA),
		TagB:    tagToDTO(b.TagB),
		Total:   b.Total,
		HasMore: b.HasMore,
	}
	dto.Resources = mapped(b.Resources, func(v core.ResourceView) ResourceDTO {
		return *resourceViewToDTOWithURLs(&v, s.urls)
	})
	return dto, nil
}

// ListUnconnectedResources 分页返回没有任何标签归属的未标记资源。
func (s *MapService) ListUnconnectedResources(ctx context.Context, limit, offset int) (*UnconnectedResourcesDTO, error) {
	u, err := s.core.ListUnconnectedResources(ctx, limit, offset)
	if err != nil {
		return nil, err
	}

	dto := &UnconnectedResourcesDTO{
		Total:   u.Total,
		HasMore: u.HasMore,
	}
	dto.Resources = mapped(u.Resources, func(v core.ResourceView) ResourceDTO {
		return *resourceViewToDTOWithURLs(&v, s.urls)
	})
	return dto, nil
}
