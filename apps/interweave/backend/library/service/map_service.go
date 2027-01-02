package service

import (
	"context"
	"strings"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/assets"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core/maplayout"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

const (
	mapPlanetMetaBatchSize = 500
	defaultMapSearchLimit  = 20
	maxMapSearchLimit      = 50
)

// 作为 Wails 外观呈现 Map 能力，纯语义规则由 core 承载，2D 星系几何由 maplayout 并发计算与缓存。
type MapService struct {
	core          *core.Library
	urls          assets.URLBuilder
	universeCache *maplayout.UniverseCache
	skeletonCache *maplayout.UniverseCache
}

// 保持外观与产品规则解耦。
func NewMapService(c *core.Library, opts ...ServiceOption) *MapService {
	cfg := resolveServiceConfig(opts...)
	return &MapService{
		core:          c,
		urls:          cfg.urls,
		universeCache: maplayout.NewUniverseCache(),
		skeletonCache: maplayout.NewUniverseCacheWithOptions(maplayout.ComputeOptions{SkipComets: true}),
	}
}

// GetUniverse 返回完整星系图视图：单只读事务读取纯语义拓扑，经结构哈希缓存计算静态几何与轨道参数，
// 并将最新标签名/颜色与资源标题/缩略图/可用性覆写到缓存几何上返回。
func (s *MapService) GetUniverse(ctx context.Context) (*UniverseDTO, error) {
	topo, layoutRes, tagMetaByID, resMetaByID, err := s.computeLayoutWithTopology(ctx, s.universeCache)
	if err != nil {
		return nil, err
	}

	systems := mapStarSystemDTOs(layoutRes.Systems)
	stars := mapStarDTOs(layoutRes.Stars, tagMetaByID)
	nodes := mapStarNodeDTOs(layoutRes.Nodes)
	gravityLinks := mapGravityLinkDTOs(layoutRes.GravityLinks)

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
			Orbit:        mapOrbitDTO(pl.Orbit),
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
			Orbit:        mapOrbitDTO(cm.Orbit),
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
		Bounds:                mapUniverseBoundsDTO(layoutRes.Bounds),
		TopologyHash:          layoutRes.TopologyHash,
	}, nil
}

// GetUniverseSkeleton 仅返回星系骨架（星系、恒星、层级树节点、引力线与宇宙边界/计数），
// 不下发全量行星与彗星列表；同时在服务端缓存槽位中建立按星系分片的行星索引供后续按需拉取。
func (s *MapService) GetUniverseSkeleton(ctx context.Context) (*UniverseSkeletonDTO, error) {
	topo, layoutRes, tagMetaByID, _, err := s.computeLayoutWithTopology(ctx, s.skeletonCache)
	if err != nil {
		return nil, err
	}

	return &UniverseSkeletonDTO{
		Systems:               mapStarSystemDTOs(layoutRes.Systems),
		Stars:                 mapStarDTOs(layoutRes.Stars, tagMetaByID),
		Nodes:                 mapStarNodeDTOs(layoutRes.Nodes),
		GravityLinks:          mapGravityLinkDTOs(layoutRes.GravityLinks),
		SystemsEnvelopeRadius: layoutRes.SystemsEnvelopeRadius,
		MaxSpiralT:            layoutRes.MaxSpiralT,
		GalacticAngularSpeed:  layoutRes.GalacticAngularSpeed,
		TotalResourceCount:    len(topo.Resources),
		TotalCometCount:       layoutRes.TotalCometCount,
		Bounds:                mapUniverseBoundsDTO(layoutRes.Bounds),
		TopologyHash:          layoutRes.TopologyHash,
	}, nil
}

// GetUniverseSystemPlanets 从已缓存的星系布局中按 systemIDs 切出专属与共享行星并补齐轻量资源元数据。
// 若前端传入的 topologyHash 与服务端缓存不一致，返回 Stale=true 供前端静默重拉骨架；
// limit > 0 时按 offset/limit 分页或截断，避免超大单星系一次下发过多行星。
func (s *MapService) GetUniverseSystemPlanets(
	ctx context.Context,
	topologyHash string,
	systemIDs []int,
	limit, offset int,
) (*UniverseSystemPlanetsDTO, error) {
	planetLayouts, total, hasMore, ok := s.skeletonCache.GetCachedSystemPlanets(topologyHash, systemIDs, limit, offset)
	if !ok {
		// 冷缓存时先构建一次骨架布局再校验，避免服务刚启动时误判为过期。
		if s.skeletonCache.LastHash() == "" {
			if _, _, _, _, err := s.computeLayoutWithTopology(ctx, s.skeletonCache); err != nil {
				return nil, err
			}
			planetLayouts, total, hasMore, ok = s.skeletonCache.GetCachedSystemPlanets(topologyHash, systemIDs, limit, offset)
		}
		if !ok {
			return &UniverseSystemPlanetsDTO{
				TopologyHash: s.skeletonCache.LastHash(),
				Stale:        true,
				SystemIDs:    nonNilInts(systemIDs),
				Planets:      []PlanetDTO{},
				Total:        0,
				HasMore:      false,
			}, nil
		}
	}

	resourceIDs := make([]string, len(planetLayouts))
	for i, pl := range planetLayouts {
		resourceIDs[i] = pl.ResourceID
	}
	viewByID, err := s.fetchResourceViewsBatched(ctx, resourceIDs)
	if err != nil {
		return nil, err
	}

	planets := make([]PlanetDTO, 0, len(planetLayouts))
	for _, pl := range planetLayouts {
		view, found := viewByID[pl.ResourceID]
		if !found {
			continue
		}
		available, thumbURL := resourceViewMapMeta(view, s.urls)
		planets = append(planets, PlanetDTO{
			ResourceID:   pl.ResourceID,
			Title:        view.Resource.Title,
			Kind:         view.Kind,
			ThumbnailURL: thumbURL,
			Available:    available,
			SystemID:     pl.SystemID,
			AnchorNodeID: pl.AnchorNodeID,
			StarIDs:      nonNilStrings(pl.StarIDs),
			Shared:       pl.Shared,
			X:            pl.X,
			Y:            pl.Y,
			Radius:       pl.Radius,
			Orbit:        mapOrbitDTO(pl.Orbit),
		})
	}

	return &UniverseSystemPlanetsDTO{
		TopologyHash: topologyHash,
		Stale:        false,
		SystemIDs:    nonNilInts(systemIDs),
		Planets:      planets,
		Total:        total,
		HasMore:      hasMore,
	}, nil
}

// GetUntaggedResources 分页返回无标签（未分类）资源列表，支撑外环星尘带点击后在抽屉内浏览。
func (s *MapService) GetUntaggedResources(ctx context.Context, limit, offset int) (*UntaggedResourcesDTO, error) {
	if offset < 0 {
		offset = 0
	}
	page, err := s.core.SearchResources(ctx, core.SearchResourcesQuery{
		UntaggedOnly: true,
		Limit:        limit,
		Offset:       offset,
	})
	if err != nil {
		return nil, err
	}
	resources := mapped(page.Items, func(v core.ResourceView) ResourceDTO {
		return *resourceViewToDTOWithURLs(&v, s.urls)
	})
	return &UntaggedResourcesDTO{
		Resources: resources,
		Total:     page.Total,
		HasMore:   offset+len(resources) < page.Total,
	}, nil
}

// SearchMapResources 为星图搜索栏提供轻量后端资源检索（避免前端维护全量 10 万条搜索候选数组），
// 并附带命中的所属星系 ID（或 Untagged 标记）供前端飞跃定位与按需加载。
func (s *MapService) SearchMapResources(ctx context.Context, query string, limit int) ([]MapSearchResourceDTO, error) {
	trimmed := strings.TrimSpace(query)
	if trimmed == "" {
		return []MapSearchResourceDTO{}, nil
	}
	if limit <= 0 {
		limit = defaultMapSearchLimit
	}
	if limit > maxMapSearchLimit {
		limit = maxMapSearchLimit
	}

	page, err := s.core.SearchResources(ctx, core.SearchResourcesQuery{
		Query:  trimmed,
		Limit:  limit,
		Offset: 0,
	})
	if err != nil {
		return nil, err
	}

	results := make([]MapSearchResourceDTO, 0, len(page.Items))
	for _, view := range page.Items {
		starIDs := make([]string, 0, len(view.Tags))
		for _, tag := range view.Tags {
			starIDs = append(starIDs, tag.ID)
		}
		untagged := len(starIDs) == 0
		systemID := -1
		if !untagged {
			if sid, ok := s.skeletonCache.LookupSystemID(view.Resource.ID, starIDs); ok {
				systemID = sid
			}
		}
		available, thumbURL := resourceViewMapMeta(view, s.urls)
		results = append(results, MapSearchResourceDTO{
			ResourceID:   view.Resource.ID,
			Title:        view.Resource.Title,
			Kind:         view.Kind,
			ThumbnailURL: thumbURL,
			Available:    available,
			SystemID:     systemID,
			StarIDs:      starIDs,
			Untagged:     untagged,
		})
	}
	return results, nil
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

func (s *MapService) computeLayoutWithTopology(
	ctx context.Context,
	cache *maplayout.UniverseCache,
) (
	*core.ResourceTagTopology,
	*maplayout.UniverseLayout,
	map[string]core.TagAggregate,
	map[string]core.ResourceTopologyItem,
	error,
) {
	topo, err := s.core.GetResourceTagTopology(ctx)
	if err != nil {
		return nil, nil, nil, nil, err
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

	layoutRes, err := cache.Compute(ctx, maplayout.UniverseInput{
		Stars:     starInputs,
		Resources: resInputs,
	})
	if err != nil {
		return nil, nil, nil, nil, err
	}
	return topo, layoutRes, tagMetaByID, resMetaByID, nil
}

func (s *MapService) fetchResourceViewsBatched(ctx context.Context, ids []string) (map[string]core.ResourceView, error) {
	viewByID := make(map[string]core.ResourceView, len(ids))
	for start := 0; start < len(ids); start += mapPlanetMetaBatchSize {
		end := start + mapPlanetMetaBatchSize
		if end > len(ids) {
			end = len(ids)
		}
		batch, err := s.core.GetResourcesByIDs(ctx, ids[start:end])
		if err != nil {
			return nil, err
		}
		for _, v := range batch {
			viewByID[v.Resource.ID] = v
		}
	}
	return viewByID, nil
}

func resourceViewMapMeta(view core.ResourceView, urls assets.URLBuilder) (available bool, thumbnailURL string) {
	if len(view.Sources) == 0 {
		return true, ""
	}
	pref := view.Sources[0]
	for _, src := range view.Sources {
		if src.IsPreferred {
			pref = src
			break
		}
	}
	available = pref.Available
	if pref.ID != "" &&
		(pref.Type == storage.SourceTypeFile || pref.Type == storage.SourceTypeURL) &&
		core.ThumbnailAllowed(view.Kind, pref.Location) {
		thumbnailURL = versionedThumbnailURL(urls.SourceThumbnailURL(pref.ID), pref.UpdatedAt)
	}
	return available, thumbnailURL
}

func nonNilInts(items []int) []int {
	if items == nil {
		return []int{}
	}
	return items
}

func mapStarSystemDTOs(systems []maplayout.StarSystemLayout) []StarSystemDTO {
	out := make([]StarSystemDTO, len(systems))
	for i, sys := range systems {
		out[i] = StarSystemDTO{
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
	return out
}

func mapStarDTOs(stars []maplayout.StarLayout, tagMetaByID map[string]core.TagAggregate) []StarDTO {
	out := make([]StarDTO, len(stars))
	for i, st := range stars {
		meta := tagMetaByID[st.TagID]
		color := meta.Color
		if color == "" {
			color = storage.TagColorGray
		}
		out[i] = StarDTO{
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
	return out
}

func mapStarNodeDTOs(nodes []maplayout.StarNodeLayout) []StarNodeDTO {
	out := make([]StarNodeDTO, len(nodes))
	for i, node := range nodes {
		out[i] = StarNodeDTO{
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
	return out
}

func mapGravityLinkDTOs(links []maplayout.GravityLinkLayout) []GravityLinkDTO {
	out := make([]GravityLinkDTO, len(links))
	for i, gl := range links {
		out[i] = GravityLinkDTO{
			SourceTagID: gl.SourceTagID,
			TargetTagID: gl.TargetTagID,
			SystemID:    gl.SystemID,
			Weight:      gl.Weight,
		}
	}
	return out
}

func mapOrbitDTO(o maplayout.OrbitParams) OrbitDTO {
	return OrbitDTO{
		Kind:         string(o.Kind),
		SemiMajor:    o.SemiMajor,
		SemiMinor:    o.SemiMinor,
		FocusShift:   o.FocusShift,
		Rotation:     o.Rotation,
		InitialPhase: o.InitialPhase,
		AngularSpeed: o.AngularSpeed,
	}
}

func mapUniverseBoundsDTO(b maplayout.UniverseBounds) UniverseBoundsDTO {
	return UniverseBoundsDTO{
		MinX: b.MinX,
		MaxX: b.MaxX,
		MinY: b.MinY,
		MaxY: b.MaxY,
	}
}
