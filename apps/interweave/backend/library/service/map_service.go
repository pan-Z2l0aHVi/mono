package service

import (
	"context"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core/maplayout"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// 作为 Wails 外观呈现 Map 能力，纯语义规则由 core 承载，2D 星系几何由 maplayout 并发计算与缓存。
type MapService struct {
	core          *core.Library
	urls          assets.URLBuilder
	universeCache *maplayout.UniverseCache
}

// 保持外观与产品规则解耦。
func NewMapService(c *core.Library, opts ...ServiceOption) *MapService {
	cfg := resolveServiceConfig(opts...)
	return &MapService{
		core:          c,
		urls:          cfg.urls,
		universeCache: maplayout.NewUniverseCache(),
	}
}

// GetUniverse 返回完整星系图视图：单只读事务读取纯语义拓扑，经结构哈希缓存计算静态几何与轨道参数，
// 并将最新标签名/颜色与资源标题/缩略图/可用性覆写到缓存几何上返回。
func (s *MapService) GetUniverse(ctx context.Context) (*UniverseDTO, error) {
	topo, err := s.core.GetResourceTagTopology(ctx)
	if err != nil {
		return nil, err
	}

	starInputs := make([]maplayout.StarInput, len(topo.TagNodes))
	tagMetaByID := make(map[string]core.TagAggregate, len(topo.TagNodes))
	for i, n := range topo.TagNodes {
		starInputs[i] = maplayout.StarInput{TagID: n.TagID}
		tagMetaByID[n.TagID] = n
	}

	resInputs := make([]maplayout.ResourceInput, len(topo.Resources))
	resMetaByID := make(map[string]core.ResourceTopologyItem, len(topo.Resources))
	for i, r := range topo.Resources {
		resInputs[i] = maplayout.ResourceInput{
			ResourceID: r.ID,
			CreatedAt:  r.CreatedAt,
			TagIDs:     r.TagIDs,
		}
		resMetaByID[r.ID] = r
	}

	layoutRes, err := s.universeCache.Compute(ctx, maplayout.UniverseInput{
		Stars:     starInputs,
		Resources: resInputs,
	})
	if err != nil {
		return nil, err
	}

	systems := make([]StarSystemDTO, len(layoutRes.Systems))
	for i, sys := range layoutRes.Systems {
		systems[i] = StarSystemDTO{
			ID:               sys.ID,
			MultiStar:        sys.MultiStar,
			ArmIndex:         sys.ArmIndex,
			SpiralT:          sys.SpiralT,
			CenterX:          sys.CenterX,
			CenterY:          sys.CenterY,
			OrbitRadius:      sys.OrbitRadius,
			InitialAngle:     sys.InitialAngle,
			AngularSpeed:     sys.AngularSpeed,
			CoreAngularSpeed: sys.CoreAngularSpeed,
			BoundingRadius:   sys.BoundingRadius,
			StarIDs:          nonNilStrings(sys.StarIDs),
		}
	}

	stars := make([]StarDTO, len(layoutRes.Stars))
	for i, st := range layoutRes.Stars {
		meta := tagMetaByID[st.TagID]
		color := meta.Color
		if color == "" {
			color = storage.TagColorGray
		}
		stars[i] = StarDTO{
			TagID:          st.TagID,
			NodeID:         st.NodeID,
			Name:           meta.Name,
			Color:          color,
			SystemID:       st.SystemID,
			X:              st.X,
			Y:              st.Y,
			LocalX:         st.LocalX,
			LocalY:         st.LocalY,
			Radius:         st.Radius,
			EnvelopeRadius: st.EnvelopeRadius,
			TiltAngle:      st.TiltAngle,
			Degree:         st.Degree,
			ResourceCount:  st.ResourceCount,
			TopPriority:    st.TopPriority,
		}
	}

	nodes := make([]StarNodeDTO, len(layoutRes.Nodes))
	for i, node := range layoutRes.Nodes {
		nodes[i] = StarNodeDTO{
			ID:             node.ID,
			SystemID:       node.SystemID,
			ParentID:       node.ParentID,
			Kind:           node.Kind,
			StarID:         node.StarID,
			LeftID:         node.LeftID,
			RightID:        node.RightID,
			Mass:           node.Mass,
			EnvelopeRadius: node.EnvelopeRadius,
			LocalX:         node.LocalX,
			LocalY:         node.LocalY,
			AngularSpeed:   node.AngularSpeed,
			X:              node.X,
			Y:              node.Y,
		}
	}

	planets := make([]PlanetDTO, len(layoutRes.Planets))
	for i, pl := range layoutRes.Planets {
		meta := resMetaByID[pl.ResourceID]
		planets[i] = PlanetDTO{
			ResourceID:   pl.ResourceID,
			Title:        meta.Title,
			Kind:         meta.Kind,
			ThumbnailURL: topologyThumbnailURL(meta, s.urls),
			Available:    meta.Available,
			SystemID:     pl.SystemID,
			AnchorNodeID: pl.AnchorNodeID,
			StarIDs:      nonNilStrings(pl.StarIDs),
			Shared:       pl.Shared,
			X:            pl.X,
			Y:            pl.Y,
			Radius:       pl.Radius,
			Orbit: OrbitDTO{
				Kind:         string(pl.Orbit.Kind),
				SemiMajor:    pl.Orbit.SemiMajor,
				SemiMinor:    pl.Orbit.SemiMinor,
				FocusShift:   pl.Orbit.FocusShift,
				Rotation:     pl.Orbit.Rotation,
				InitialPhase: pl.Orbit.InitialPhase,
				AngularSpeed: pl.Orbit.AngularSpeed,
			},
		}
	}

	comets := make([]CometDTO, len(layoutRes.Comets))
	for i, cm := range layoutRes.Comets {
		meta := resMetaByID[cm.ResourceID]
		comets[i] = CometDTO{
			ResourceID:   cm.ResourceID,
			Title:        meta.Title,
			Kind:         meta.Kind,
			ThumbnailURL: topologyThumbnailURL(meta, s.urls),
			Available:    meta.Available,
			X:            cm.X,
			Y:            cm.Y,
			Radius:       cm.Radius,
			TailAngle:    cm.TailAngle,
			Orbit: OrbitDTO{
				Kind:         string(cm.Orbit.Kind),
				SemiMajor:    cm.Orbit.SemiMajor,
				SemiMinor:    cm.Orbit.SemiMinor,
				FocusShift:   cm.Orbit.FocusShift,
				Rotation:     cm.Orbit.Rotation,
				InitialPhase: cm.Orbit.InitialPhase,
				AngularSpeed: cm.Orbit.AngularSpeed,
			},
		}
	}

	gravityLinks := make([]GravityLinkDTO, len(layoutRes.GravityLinks))
	for i, gl := range layoutRes.GravityLinks {
		gravityLinks[i] = GravityLinkDTO{
			SourceTagID: gl.SourceTagID,
			TargetTagID: gl.TargetTagID,
			SystemID:    gl.SystemID,
			Weight:      gl.Weight,
		}
	}

	return &UniverseDTO{
		Systems:               systems,
		Stars:                 stars,
		Nodes:                 nodes,
		Planets:               planets,
		Comets:                comets,
		GravityLinks:          gravityLinks,
		SystemsEnvelopeRadius: layoutRes.SystemsEnvelopeRadius,
		MaxSpiralT:            layoutRes.MaxSpiralT,
		GalacticAngularSpeed:  layoutRes.GalacticAngularSpeed,
		TotalResourceCount:    len(topo.Resources),
		Bounds: UniverseBoundsDTO{
			MinX: layoutRes.Bounds.MinX,
			MaxX: layoutRes.Bounds.MaxX,
			MinY: layoutRes.Bounds.MinY,
			MaxY: layoutRes.Bounds.MaxY,
		},
		TopologyHash: layoutRes.TopologyHash,
	}, nil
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
	dto.CooccurringTags = mapped(m.CooccurringTags, toCooccurringTagDTO)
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
