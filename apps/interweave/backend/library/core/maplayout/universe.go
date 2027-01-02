package maplayout

import (
	"context"
	"math"
	"sync"
)

// universeInflight 表示同一星系结构哈希正在进行的共享布局任务，使用引用计数隔离调用方取消。
type universeInflight struct {
	done    chan struct{}
	cancel  context.CancelFunc
	waiters int
	res     *UniverseLayout
	err     error
}

// cachedSystemIndex 为缓存中的全量布局维护按星系分片的行星索引与实体归属查询表，
// 支撑按需星系行星切片与搜索定位在 O(1)/O(k) 内完成。
type cachedSystemIndex struct {
	planetsBySystem   map[int][]PlanetLayout
	planetSystemByID  map[string]int
	starSystemByTagID map[string]int
}

func buildCachedSystemIndex(res *UniverseLayout) *cachedSystemIndex {
	idx := &cachedSystemIndex{
		planetsBySystem:   make(map[int][]PlanetLayout, len(res.Systems)),
		planetSystemByID:  make(map[string]int, len(res.Planets)),
		starSystemByTagID: make(map[string]int, len(res.Stars)),
	}
	for _, st := range res.Stars {
		idx.starSystemByTagID[st.TagID] = st.SystemID
	}
	for _, pl := range res.Planets {
		idx.planetsBySystem[pl.SystemID] = append(idx.planetsBySystem[pl.SystemID], pl)
		idx.planetSystemByID[pl.ResourceID] = pl.SystemID
	}
	return idx
}

// UniverseCache 按 64 位结构哈希维护单槽位星系布局内存缓存，并对同哈希并发请求执行取消隔离合并。
type UniverseCache struct {
	mu        sync.Mutex
	lastHash  string
	lastRes   *UniverseLayout
	lastIndex *cachedSystemIndex
	running   map[string]*universeInflight
	computeFn func(context.Context, UniverseInput) (*UniverseLayout, error)
}

// NewUniverseCache 创建一个新的星系布局单槽位缓存实例（默认计算完整行星与彗星轨道）。
func NewUniverseCache() *UniverseCache {
	return NewUniverseCacheWithOptions(ComputeOptions{})
}

// NewUniverseCacheWithOptions 按指定 ComputeOptions 创建星系布局单槽位缓存实例。
func NewUniverseCacheWithOptions(opts ComputeOptions) *UniverseCache {
	return &UniverseCache{
		running: make(map[string]*universeInflight),
		computeFn: func(ctx context.Context, input UniverseInput) (*UniverseLayout, error) {
			return ComputeUniverseWithOptions(ctx, input, opts)
		},
	}
}

// LastHash 返回当前缓存槽位中已就绪的拓扑哈希；冷缓存时返回空字符串。
func (c *UniverseCache) LastHash() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.lastHash
}

// GetCachedSystemPlanets 按 topologyHash 从当前缓存槽位中切出指定 systemIDs 下的行星列表（支持分页/截断）。
// 若缓存未命中或 topologyHash 与当前缓存不一致，返回 ok=false，调用方据此判断是否冷缓存或拓扑已过期。
func (c *UniverseCache) GetCachedSystemPlanets(
	topologyHash string,
	systemIDs []int,
	limit, offset int,
) (planets []PlanetLayout, total int, hasMore bool, ok bool) {
	c.mu.Lock()
	defer c.mu.Unlock()

	if c.lastRes == nil || c.lastIndex == nil || topologyHash == "" || c.lastHash != topologyHash {
		return nil, 0, false, false
	}

	if offset < 0 {
		offset = 0
	}

	// 按请求顺序去重 systemIDs 并先统计总量，避免大星系分页时分配全量中间切片。
	seen := make(map[int]struct{}, len(systemIDs))
	uniqueIDs := make([]int, 0, len(systemIDs))
	for _, sid := range systemIDs {
		if _, dup := seen[sid]; dup {
			continue
		}
		seen[sid] = struct{}{}
		uniqueIDs = append(uniqueIDs, sid)
		total += len(c.lastIndex.planetsBySystem[sid])
	}

	if total == 0 || offset >= total {
		return []PlanetLayout{}, total, false, true
	}

	remaining := total - offset
	want := remaining
	if limit > 0 && limit < want {
		want = limit
	}
	planets = make([]PlanetLayout, 0, want)

	skipped := 0
	for _, sid := range uniqueIDs {
		if len(planets) >= want {
			break
		}
		bucket := c.lastIndex.planetsBySystem[sid]
		if len(bucket) == 0 {
			continue
		}
		if skipped+len(bucket) <= offset {
			skipped += len(bucket)
			continue
		}
		start := 0
		if skipped < offset {
			start = offset - skipped
			skipped = offset
		}
		need := want - len(planets)
		end := start + need
		if end > len(bucket) {
			end = len(bucket)
		}
		planets = append(planets, bucket[start:end]...)
	}

	hasMore = offset+len(planets) < total
	return planets, total, hasMore, true
}

// LookupSystemID 根据缓存的星系索引查找资源所属星系 ID（先按 resourceID 精确命中，再按 tagIDs 兜底）。
// 未命中或缓存为空时返回 (-1, false)。
func (c *UniverseCache) LookupSystemID(resourceID string, tagIDs []string) (int, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.lastIndex == nil {
		return -1, false
	}
	if sid, ok := c.lastIndex.planetSystemByID[resourceID]; ok {
		return sid, true
	}
	for _, tid := range tagIDs {
		if sid, ok := c.lastIndex.starSystemByTagID[tid]; ok {
			return sid, true
		}
	}
	return -1, false
}

// Compute 返回与输入结构对应的确定性星系布局；同哈希命中单槽缓存直接返回，
// 并发到达的同哈希请求共享单次计算，并在单个调用方取消 ctx 时不连坐其他并发等待者；
// 仅当全部等待者均取消时才中断后台计算。
func (c *UniverseCache) Compute(ctx context.Context, input UniverseInput) (*UniverseLayout, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	hash := UniverseTopologyHash(input)

	c.mu.Lock()
	if c.lastRes != nil && c.lastHash == hash {
		res := c.lastRes
		c.mu.Unlock()
		return res, nil
	}

	call, exists := c.running[hash]
	if !exists {
		workCtx, workCancel := context.WithCancel(context.WithoutCancel(ctx))
		call = &universeInflight{
			done:    make(chan struct{}),
			cancel:  workCancel,
			waiters: 1,
		}
		c.running[hash] = call
		computeFn := c.computeFn
		c.mu.Unlock()

		go func() {
			defer workCancel()
			res, err := computeFn(workCtx, input)

			var idx *cachedSystemIndex
			if err == nil && res != nil {
				idx = buildCachedSystemIndex(res)
			}

			c.mu.Lock()
			call.res = res
			call.err = err
			close(call.done)
			delete(c.running, hash)
			if err == nil && res != nil {
				c.lastHash = hash
				c.lastRes = res
				c.lastIndex = idx
			}
			c.mu.Unlock()
		}()
	} else {
		call.waiters++
		c.mu.Unlock()
	}

	select {
	case <-call.done:
		return call.res, call.err
	case <-ctx.Done():
		c.mu.Lock()
		call.waiters--
		if call.waiters == 0 {
			call.cancel()
		}
		c.mu.Unlock()
		return nil, ctx.Err()
	}
}

// ComputeUniverse 执行确定性星系几何排布：
// 恒星 log1p 缩放 + S 型 1 行星 1 椭圆轨 + 包络感知多星核 + P 型环多星大椭圆轨 +
// 银河三旋臂排布 + 360° 深空外环全量彗星。
func ComputeUniverse(ctx context.Context, input UniverseInput) (*UniverseLayout, error) {
	return ComputeUniverseWithOptions(ctx, input, ComputeOptions{})
}

// ComputeUniverseWithOptions 执行确定性星系几何排布，并支持通过 ComputeOptions 跳过逐颗彗星轨道计算。
func ComputeUniverseWithOptions(ctx context.Context, input UniverseInput, opts ComputeOptions) (*UniverseLayout, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	norm := normalizeUniverseInput(input)
	hash := hashNormalizedUniverse(norm)

	out := &UniverseLayout{
		Systems:              make([]StarSystemLayout, 0),
		Stars:                make([]StarLayout, 0),
		Nodes:                make([]StarNodeLayout, 0),
		Planets:              make([]PlanetLayout, 0),
		Comets:               make([]CometLayout, 0),
		GravityLinks:         make([]GravityLinkLayout, 0),
		GalacticAngularSpeed: galacticAngularSpeed,
		TopologyHash:         hash,
	}
	if len(norm.activeStarIDs) == 0 && len(norm.resources) == 0 {
		return out, nil
	}

	starByID := make(map[string]*starWork, len(norm.activeStarIDs))
	stars := make([]*starWork, 0, len(norm.activeStarIDs))
	for _, tid := range norm.activeStarIDs {
		h := fnv32a(tid)
		sw := &starWork{
			tagID:     tid,
			tiltAngle: (float64(h%360)/360.0)*math.Pi*0.35 - 0.18,
			systemID:  -1,
		}
		starByID[tid] = sw
		stars = append(stars, sw)
	}

	// 1. 分类资源：彗星（0 标签）、专属行星（1 标签）、共享行星（≥2 标签），并累计恒星间引力权重。
	pairWeights := make(map[pairKey]int)
	sharedResources := make([]ResourceInput, 0)
	cometResources := make([]ResourceInput, 0)

	for _, r := range norm.resources {
		switch len(r.TagIDs) {
		case 0:
			cometResources = append(cometResources, r)
		case 1:
			sw := starByID[r.TagIDs[0]]
			sw.resourceCount++
			sw.exclusivePlanets = append(sw.exclusivePlanets, r)
		default:
			sharedResources = append(sharedResources, r)
			for _, tid := range r.TagIDs {
				starByID[tid].resourceCount++
			}
			addCoOccurrenceEdges(r.TagIDs, pairWeights)
		}
	}
	out.TotalCometCount = len(cometResources)

	// 2–3. 恒星 log1p 缩放与 S 型专属独立椭圆轨道排布。
	scaleStarRadii(stars)
	layoutExclusiveOrbits(stars)

	// 4–7. 连通分量星系构建、星系内部几何、银河三旋臂排布与世界坐标输出组装。
	systems := buildStarSystems(stars, sharedResources, pairWeights)
	if err := layoutSystemInternals(ctx, systems); err != nil {
		return nil, err
	}
	placed, maxSpiralT, err := placeSystemsOnSpiralArms(ctx, systems)
	if err != nil {
		return nil, err
	}
	systemsEnvelopeR := assembleSystemsOutput(placed, out)

	worldR := systemsEnvelopeR + 80.0
	if opts.SkipComets {
		// 骨架模式不逐颗计算彗星轨道，但为静态外环星尘带预留外围世界包围盒。
		if len(cometResources) > 0 {
			baseEnv := systemsEnvelopeR
			if baseEnv < cometBasePureEnvR {
				baseEnv = cometBasePureEnvR
			}
			bandOuterR := baseEnv + 360.0
			if bandOuterR > worldR {
				worldR = bandOuterR
			}
		}
	} else {
		// 8. 跨多恒星系高偏心开普勒大椭圆彗星排布。
		cometOuterR, err := layoutComets(ctx, cometResources, out, systemsEnvelopeR)
		if err != nil {
			return nil, err
		}
		if len(out.Comets) > 0 && cometOuterR > worldR {
			worldR = cometOuterR
		}
	}

	out.SystemsEnvelopeRadius = systemsEnvelopeR
	out.MaxSpiralT = maxSpiralT
	out.Bounds = UniverseBounds{
		MinX: -worldR,
		MaxX: worldR,
		MinY: -worldR,
		MaxY: worldR,
	}

	return out, nil
}
