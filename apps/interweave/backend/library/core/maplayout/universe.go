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

// UniverseCache 按 64 位结构哈希维护单槽位星系布局内存缓存，并对同哈希并发请求执行取消隔离合并。
type UniverseCache struct {
	mu        sync.Mutex
	lastHash  string
	lastRes   *UniverseLayout
	running   map[string]*universeInflight
	computeFn func(context.Context, UniverseInput) (*UniverseLayout, error)
}

// NewUniverseCache 创建一个新的星系布局单槽位缓存实例。
func NewUniverseCache() *UniverseCache {
	return &UniverseCache{
		running:   make(map[string]*universeInflight),
		computeFn: ComputeUniverse,
	}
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

			c.mu.Lock()
			call.res = res
			call.err = err
			close(call.done)
			delete(c.running, hash)
			if err == nil && res != nil {
				c.lastHash = hash
				c.lastRes = res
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
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	norm := normalizeUniverseInput(input)
	hash := hashNormalizedUniverse(norm)

	out := &UniverseLayout{
		Systems:              make([]StarSystemLayout, 0),
		Stars:                make([]StarLayout, 0),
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
			for i := 0; i < len(r.TagIDs); i++ {
				for j := i + 1; j < len(r.TagIDs); j++ {
					pairWeights[pairKey{a: r.TagIDs[i], b: r.TagIDs[j]}]++
				}
			}
		}
	}

	// 2–3. 恒星 log1p 缩放与 S 型专属独立椭圆轨道排布。
	scaleStarRadii(stars)
	layoutExclusiveOrbits(stars)

	// 4–7. 连通分量星系构建、星系内部几何、银河三旋臂排布与世界坐标输出组装。
	systems := buildStarSystems(stars, sharedResources, pairWeights)
	if err := layoutSystemInternals(ctx, systems, starByID); err != nil {
		return nil, err
	}
	placed, maxSpiralT, err := placeSystemsOnSpiralArms(ctx, systems)
	if err != nil {
		return nil, err
	}
	systemsEnvelopeR := assembleSystemsOutput(placed, out)

	// 8. 跨多恒星系高偏心开普勒大椭圆彗星排布。
	cometOuterR, err := layoutComets(ctx, cometResources, out, systemsEnvelopeR)
	if err != nil {
		return nil, err
	}

	worldR := systemsEnvelopeR + 80.0
	if len(out.Comets) > 0 && cometOuterR > worldR {
		worldR = cometOuterR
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
