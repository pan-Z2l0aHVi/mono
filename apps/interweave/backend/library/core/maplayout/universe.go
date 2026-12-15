package maplayout

import (
	"context"
	"encoding/binary"
	"fmt"
	"hash/fnv"
	"math"
	"sort"
	"sync"
)

// StarInput 是星系布局中单颗候选恒星（标签）的标识输入；
// 恒星关联资源数与恒星间共现引力均由 Resources 的归属关系唯一确定性推导。
type StarInput struct {
	TagID string
}

// ResourceInput 是星系布局中单份资源的结构输入（含确定性轨道排序所需的 CreatedAt 与有序 TagIDs）。
// TagIDs 为空表示彗星（Comet），长度为 1 表示专属行星（S 型），≥2 表示共享行星（P 型）。
type ResourceInput struct {
	ResourceID string
	CreatedAt  int64
	TagIDs     []string
}

// UniverseInput 是星系图确定性布局计算的完整结构输入（不含标题、颜色、缩略图等元数据）。
// Stars 非空时用于限定合法标签集合（0 资源空标签仍自动排除）；恒星计数与引力边均由 Resources 推导。
type UniverseInput struct {
	Stars     []StarInput
	Resources []ResourceInput
}

// OrbitKind 区分天体的椭圆轨道类型（专属行星、共享行星、跨星系彗星）。
type OrbitKind string

const (
	OrbitKindExclusive OrbitKind = "exclusive"
	OrbitKindShared    OrbitKind = "shared"
	OrbitKindComet     OrbitKind = "comet"
)

// OrbitParams 描述单颗天体的静态开普勒椭圆轨道参数；前端仅按连续公转时钟做三角求值。
type OrbitParams struct {
	Kind         OrbitKind
	SemiMajor    float64
	SemiMinor    float64
	FocusShift   float64
	Rotation     float64
	InitialPhase float64
	AngularSpeed float64
}

// StarLayout 是单颗恒星在宇宙世界坐标系中的静态几何参数。
type StarLayout struct {
	TagID          string
	SystemID       int
	X              float64
	Y              float64
	LocalX         float64
	LocalY         float64
	Radius         float64
	EnvelopeRadius float64
	TiltAngle      float64
	Degree         int
	ResourceCount  int
	TopPriority    bool
}

// PlanetLayout 是单颗行星（专属或共享）在宇宙世界坐标系中的初始位置与轨道参数。
type PlanetLayout struct {
	ResourceID string
	SystemID   int
	StarIDs    []string
	Shared     bool
	X          float64
	Y          float64
	Radius     float64
	Orbit      OrbitParams
}

// CometLayout 是单颗无标签资源绕银心黑洞高偏心大椭圆轨道的初始位置与轨道参数。
type CometLayout struct {
	ResourceID string
	X          float64
	Y          float64
	Radius     float64
	TailAngle  float64
	Orbit      OrbitParams
}

// GravityLinkLayout 是恒星间共现引力线的拓扑与星系归属。
type GravityLinkLayout struct {
	SourceTagID string
	TargetTagID string
	SystemID    int
	Weight      int
}

// StarSystemLayout 是单个星系（连通分量）在银河三旋臂上的锚点与包络参数。
type StarSystemLayout struct {
	ID               int
	MultiStar        bool
	ArmIndex         int
	SpiralT          float64
	CenterX          float64
	CenterY          float64
	OrbitRadius      float64
	InitialAngle     float64
	AngularSpeed     float64
	CoreAngularSpeed float64
	BoundingRadius   float64
	StarIDs          []string
}

// UniverseBounds 是包含全部星系与深空外环彗星的全宇宙世界包围盒。
type UniverseBounds struct {
	MinX float64
	MaxX float64
	MinY float64
	MaxY float64
}

// UniverseLayout 是一次确定性星系布局计算的完整输出。
type UniverseLayout struct {
	Systems               []StarSystemLayout
	Stars                 []StarLayout
	Planets               []PlanetLayout
	Comets                []CometLayout
	GravityLinks          []GravityLinkLayout
	SystemsEnvelopeRadius float64
	MaxSpiralT            float64
	GalacticAngularSpeed  float64
	Bounds                UniverseBounds
	TopologyHash          string
}

const (
	starMinRadius            = 22.0
	starMaxRadius            = 32.0
	starVisualHaloFactor     = 1.28
	planetRadius             = 13.0
	sharedPlanetRadius       = 14.0
	planetVisualRadius       = 22.0 // 含微观加粗外环色带与外缘挖空
	sharedPlanetVisualRadius = 24.0 // 含微观共享行星加粗外环色带与外缘挖空
	cometRadius              = 12.0
	cometVisualRadius        = 15.0
	minBodyClearance         = 18.0 // 任意两天体可视外缘间保底净空距离
	sCoOrbitalMinDist        = 2*planetVisualRadius + minBodyClearance + 14.0
	pCoOrbitalMinDist        = 2*sharedPlanetVisualRadius + minBodyClearance + 16.0
	labelSafeBand            = 28.0
	ellipseAspect            = 0.72
	focusEcc                 = 0.16
	orbitStep                = 92.0 // 相邻 S 型轨道最小间距 >= 0.70*92 = 64.4 > 2*22+18
	pOrbitStep               = 88.0 // 相邻 P 型轨道最小间距 >= 0.78*88 = 68.64 > 2*24+18
	pAspect                  = 0.78
	innerCorridor            = 48.0
	systemGap                = 145.0
	singleStarGap            = 220.0
	galacticCoreVoid         = 210.0
	cometBasePureEnvR        = 620.0
	cometPureMinPeri         = 140.0
	cometMinEcc              = 0.48
	cometMaxEcc              = 0.72
	cometFloorEcc            = 0.20
	cometMaxExtraMargin      = 1800.0
	cometMaxCountExtraMargin = 600.0
	cometMaxPeriLinearV      = 140.0
	cometMinAngularSpeed     = 0.012
	cometPhaseSearchSteps    = 64
	numSpiralArms            = 3
	spiralR0                 = 320.0
	spiralK                  = 0.34
	galacticAngularSpeed     = -0.008
	coreMinAngularSpeed      = 0.005
	coreMaxAngularSpeed      = 0.032
)

var goldenAngle = math.Pi * (3 - math.Sqrt(5))

type normalizedUniverse struct {
	activeStarIDs []string
	resources     []ResourceInput
}

// normalizeUniverseInput 过滤零资源空标签与重复归属，产出与输入顺序无关的规范化结构。
func normalizeUniverseInput(input UniverseInput) normalizedUniverse {
	declaredStars := make(map[string]struct{}, len(input.Stars))
	for _, s := range input.Stars {
		if s.TagID != "" {
			declaredStars[s.TagID] = struct{}{}
		}
	}
	filterDeclared := len(declaredStars) > 0

	// 按 ResourceID 去重并排序，保证哈希与布局完全确定。
	resByID := make(map[string]ResourceInput, len(input.Resources))
	for _, r := range input.Resources {
		if r.ResourceID == "" {
			continue
		}
		validSet := make(map[string]struct{}, len(r.TagIDs))
		validTags := make([]string, 0, len(r.TagIDs))
		for _, tid := range r.TagIDs {
			if tid == "" {
				continue
			}
			if filterDeclared {
				if _, ok := declaredStars[tid]; !ok {
					continue
				}
			}
			if _, dup := validSet[tid]; dup {
				continue
			}
			validSet[tid] = struct{}{}
			validTags = append(validTags, tid)
		}
		sort.Strings(validTags)
		resByID[r.ResourceID] = ResourceInput{
			ResourceID: r.ResourceID,
			CreatedAt:  r.CreatedAt,
			TagIDs:     validTags,
		}
	}

	resources := make([]ResourceInput, 0, len(resByID))
	activeSet := make(map[string]struct{}, len(declaredStars))
	for _, r := range resByID {
		resources = append(resources, r)
		for _, tid := range r.TagIDs {
			activeSet[tid] = struct{}{}
		}
	}
	sort.Slice(resources, func(i, j int) bool {
		return resources[i].ResourceID < resources[j].ResourceID
	})

	activeStarIDs := make([]string, 0, len(activeSet))
	for tid := range activeSet {
		activeStarIDs = append(activeStarIDs, tid)
	}
	sort.Strings(activeStarIDs)

	return normalizedUniverse{
		activeStarIDs: activeStarIDs,
		resources:     resources,
	}
}

// UniverseTopologyHash 计算 64 位 FNV-1a 结构哈希作为星系布局缓存键。
// 仅纳入有资源标签的有序 tag_id 集合，以及全量资源（含无标签彗星）的有序 resource_id、
// 不可变 created_at 与有序归属 tag_ids；标题、备注、缩略图、可用性、标签名与颜色变更不影响哈希。
func UniverseTopologyHash(input UniverseInput) string {
	norm := normalizeUniverseInput(input)
	return hashNormalizedUniverse(norm)
}

func hashNormalizedUniverse(norm normalizedUniverse) string {
	h := fnv.New64a()
	var buf [8]byte
	for _, tid := range norm.activeStarIDs {
		_, _ = h.Write([]byte{'S'})
		_, _ = h.Write([]byte(tid))
		_, _ = h.Write([]byte{0})
	}
	for _, r := range norm.resources {
		_, _ = h.Write([]byte{'R'})
		_, _ = h.Write([]byte(r.ResourceID))
		_, _ = h.Write([]byte{0})
		binary.LittleEndian.PutUint64(buf[:], uint64(r.CreatedAt))
		_, _ = h.Write(buf[:])
		binary.LittleEndian.PutUint64(buf[:], uint64(len(r.TagIDs)))
		_, _ = h.Write(buf[:])
		for _, tid := range r.TagIDs {
			_, _ = h.Write([]byte{'T'})
			_, _ = h.Write([]byte(tid))
			_, _ = h.Write([]byte{0})
		}
	}
	return fmt.Sprintf("%016x", h.Sum64())
}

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

func fnv32a(s string) uint32 {
	h := fnv.New32a()
	_, _ = h.Write([]byte(s))
	return h.Sum32()
}

func spiralPoint(armIdx int, t float64) (x, y, r, ang float64) {
	r = spiralR0 * math.Exp(spiralK*t)
	ang = (float64(armIdx)*2*math.Pi)/float64(numSpiralArms) + t
	x = math.Cos(ang) * r
	y = math.Sin(ang) * r
	return x, y, r, ang
}

func clampFloat(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

type orbitSpeedProfile struct {
	refA         float64
	baseSpeed    float64
	minBaseSpeed float64
	maxOmega     float64
	maxLinearV   float64
}

var (
	sTypeOrbitSpeed = orbitSpeedProfile{
		refA:         120.0,
		baseSpeed:    0.35,
		minBaseSpeed: 0.040,
		maxOmega:     0.75,
		maxLinearV:   135.0,
	}
	pTypeOrbitSpeed = orbitSpeedProfile{
		refA:         260.0,
		baseSpeed:    0.20,
		minBaseSpeed: 0.022,
		maxOmega:     0.30,
		maxLinearV:   115.0,
	}
)

func keplerBaseSpeed(semiMajor float64, profile orbitSpeedProfile) float64 {
	if semiMajor <= 0 {
		return profile.minBaseSpeed
	}
	raw := profile.baseSpeed * math.Pow(profile.refA/semiMajor, 1.15)
	if raw < profile.minBaseSpeed {
		return profile.minBaseSpeed
	}
	return raw
}

// planetSpeedJitter 基于资源 ID 生成确定性的三档非均匀公转速度差异倍率：
// 慢档 30% [0.35, 0.60]、中档 40% [0.85, 1.35]、快档 30% [1.75, 2.40]，
// 拉开相邻轨道转速层次并避免大量行星堆叠在均值附近。
func planetSpeedJitter(resourceID string) float64 {
	unit := float64(fnv32a(resourceID+":orbit-speed")) / float64(math.MaxUint32)
	switch {
	case unit < 0.30:
		return 0.35 + (unit/0.30)*0.25
	case unit < 0.70:
		return 0.85 + ((unit-0.30)/0.40)*0.50
	default:
		return 1.75 + ((unit-0.70)/0.30)*0.65
	}
}

// coreMutualAngularSpeed 按多星核包络半径与星系主旋向计算低速稳定的质心互绕角速度。
// 星核半径越大角速度越慢，并钳制在 [0.005, 0.032] rad/s 内，避免小双星过快或大星团静止。
func coreMutualAngularSpeed(innerCoreR float64, systemSpin float64) float64 {
	if innerCoreR <= 0 {
		return coreMinAngularSpeed * systemSpin
	}
	speed := clampFloat(0.024*math.Pow(320.0/innerCoreR, 1.15), coreMinAngularSpeed, coreMaxAngularSpeed)
	return speed * systemSpin
}

// spinDirection 基于稳定拓扑标识确定性分配原行星盘主旋向（+1 顺时针 / -1 逆时针）。
func spinDirection(seed string) float64 {
	if fnv32a(seed)%2 == 0 {
		return 1.0
	}
	return -1.0
}

// planetIsRetrograde 基于独立盐值以约 10% 概率判定捕获逆行天体。
func planetIsRetrograde(resourceID string) bool {
	return float64(fnv32a(resourceID+":orbit-retrograde"))/float64(math.MaxUint32) < 0.10
}

// planetAngularSpeed 组合开普勒基速保底、三档分层倍率与角速度/线速度双上限，
// 并结合原行星盘主旋向与捕获逆行判定输出带符号角速度。
func planetAngularSpeed(semiMajor float64, profile orbitSpeedProfile, resourceID string, mainSpin float64) float64 {
	base := keplerBaseSpeed(semiMajor, profile)
	upper := profile.maxOmega
	if semiMajor > 0 {
		upper = math.Min(profile.maxOmega, profile.maxLinearV/semiMajor)
	}
	speed := math.Max(1e-4, math.Min(base*planetSpeedJitter(resourceID), upper))
	dir := mainSpin
	if planetIsRetrograde(resourceID) {
		dir = -dir
	}
	return speed * dir
}

// solveKeplerEccentricAnomaly 使用最多 8 步 Newton 迭代（|f| < 1e-12 早停）求解 M = E + e·sin(E)，
// 确保高达 e=0.72 的高偏心彗星轨道与前端 kinematics.ts 精度完全一致。
func solveKeplerEccentricAnomaly(meanAnomaly, ecc float64) float64 {
	if ecc == 0 {
		return meanAnomaly
	}
	twoPi := 2 * math.Pi
	m := meanAnomaly - twoPi*math.Round(meanAnomaly/twoPi)
	E := m
	for i := 0; i < 8; i++ {
		f := E + ecc*math.Sin(E) - m
		if math.Abs(f) < 1e-12 {
			break
		}
		fp := 1 + ecc*math.Cos(E)
		E -= f / fp
	}
	return E
}

// maxCoOrbitalCount 精确求取椭圆轨上等平近点角/等相位间隔排布时，
// 保证任意时刻（含 S 型远星点减速段；P 型传 ecc=0 退化为匀速）相邻共轨行星弦长 >= minDist 的最大容量。
func maxCoOrbitalCount(a, b, ecc, minDist float64) int {
	if a <= 0 || b <= 0 || minDist <= 0 {
		return 1
	}
	perimeter := math.Pi * (3*(a+b) - math.Sqrt((3*a+b)*(a+3*b)))
	upper := int(math.Floor(perimeter / minDist))
	if upper < 1 {
		return 1
	}
	const samples = 64
	best := 1
	for n := 2; n <= upper; n++ {
		deltaM := (2 * math.Pi) / float64(n)
		ok := true
		for s := 0; s < samples; s++ {
			m1 := (float64(s) * 2 * math.Pi) / float64(samples)
			m2 := m1 + deltaM
			e1 := solveKeplerEccentricAnomaly(m1, ecc)
			e2 := solveKeplerEccentricAnomaly(m2, ecc)
			dx := a * (math.Cos(e2) - math.Cos(e1))
			dy := b * (math.Sin(e2) - math.Sin(e1))
			if math.Hypot(dx, dy) < minDist {
				ok = false
				break
			}
		}
		if ok {
			best = n
		} else {
			break
		}
	}
	return best
}

func compareResourceOrder(a, b ResourceInput) bool {
	if a.CreatedAt != b.CreatedAt {
		return a.CreatedAt < b.CreatedAt
	}
	return a.ResourceID < b.ResourceID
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

	type starWork struct {
		tagID            string
		resourceCount    int
		exclusivePlanets []ResourceInput
		radius           float64
		envRadius        float64
		tiltAngle        float64
		localX           float64
		localY           float64
		worldX           float64
		worldY           float64
		systemID         int
		degree           int
		topPriority      bool
		sPlanets         []PlanetLayout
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
	type pairKey struct{ a, b string }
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

	// 2. 恒星 log1p 缩放（严格钳制在 [starMinRadius, starMaxRadius]，比值 ≤ 3×）。
	if len(stars) > 0 {
		minLog := math.Inf(1)
		maxLog := math.Inf(-1)
		for _, sw := range stars {
			lv := math.Log1p(float64(sw.resourceCount))
			if lv < minLog {
				minLog = lv
			}
			if lv > maxLog {
				maxLog = lv
			}
		}
		logSpan := maxLog - minLog
		for _, sw := range stars {
			if logSpan <= 1e-9 {
				sw.radius = starMinRadius
			} else {
				ratio := (math.Log1p(float64(sw.resourceCount)) - minLog) / logSpan
				sw.radius = starMinRadius + ratio*(starMaxRadius-starMinRadius)
			}
		}
	}

	// 3. 为每颗恒星排布 S 型专属椭圆轨道（允许同轨多行星重合轨道，同轨同速等平近点角防碰撞，按 CreatedAt ASC, ResourceID ASC 确定性排序）。
	for _, sw := range stars {
		sort.Slice(sw.exclusivePlanets, func(i, j int) bool {
			return compareResourceOrder(sw.exclusivePlanets[i], sw.exclusivePlanets[j])
		})
		starVisR := sw.radius * starVisualHaloFactor
		minEnv := starVisR + labelSafeBand + 20.0
		if len(sw.exclusivePlanets) == 0 {
			sw.envRadius = minEnv
			continue
		}
		baseA := (starVisR + labelSafeBand + planetVisualRadius + minBodyClearance) / (1.0 - focusEcc)
		maxExtent := minEnv
		cosR := math.Cos(sw.tiltAngle)
		sinR := math.Sin(sw.tiltAngle)
		starSpin := spinDirection(sw.tagID + ":star-spin")
		sw.sPlanets = make([]PlanetLayout, 0, len(sw.exclusivePlanets))

		for idx, ringIdx := 0, 0; idx < len(sw.exclusivePlanets); ringIdx++ {
			a := baseA + float64(ringIdx)*orbitStep
			b := a * ellipseAspect
			fShift := a * focusEcc
			safeCap := maxCoOrbitalCount(a, b, focusEcc, sCoOrbitalMinDist)
			desiredCap := 2 + ringIdx
			capOnRing := safeCap
			if desiredCap < capOnRing {
				capOnRing = desiredCap
			}
			if capOnRing < 1 {
				capOnRing = 1
			}
			take := len(sw.exclusivePlanets) - idx
			if take > capOnRing {
				take = capOnRing
			}

			// 同轨行星共享同一角速度与均匀平近点角间隔，保证任意时刻都不相撞
			ringSeed := sw.exclusivePlanets[idx].ResourceID
			ringSpeed := planetAngularSpeed(a, sTypeOrbitSpeed, ringSeed, starSpin)
			baseM := -math.Pi*0.35 + float64(ringIdx)*goldenAngle*1.15
			deltaM := (2 * math.Pi) / float64(take)

			for slot := 0; slot < take; slot++ {
				res := sw.exclusivePlanets[idx+slot]
				m0 := baseM + float64(slot)*deltaM
				theta := solveKeplerEccentricAnomaly(m0, focusEcc)
				ex := fShift + math.Cos(theta)*a
				ey := math.Sin(theta) * b
				localX := ex*cosR - ey*sinR
				localY := ex*sinR + ey*cosR
				sw.sPlanets = append(sw.sPlanets, PlanetLayout{
					ResourceID: res.ResourceID,
					StarIDs:    []string{sw.tagID},
					Shared:     false,
					X:          localX,
					Y:          localY,
					Radius:     planetRadius,
					Orbit: OrbitParams{
						Kind:         OrbitKindExclusive,
						SemiMajor:    a,
						SemiMinor:    b,
						FocusShift:   fShift,
						Rotation:     sw.tiltAngle,
						InitialPhase: theta,
						AngularSpeed: ringSpeed,
					},
				})
			}
			extent := a*(1.0+focusEcc) + planetVisualRadius + 24.0
			if extent > maxExtent {
				maxExtent = extent
			}
			idx += take
		}
		sw.envRadius = maxExtent
	}

	// 4. 构建恒星间引力邻接与连通分量（StarSystem）。
	starIdxByID := make(map[string]int, len(stars))
	for i, sw := range stars {
		starIdxByID[sw.tagID] = i
	}
	parent := make([]int, len(stars))
	for i := range parent {
		parent[i] = i
	}
	var find func(int) int
	find = func(x int) int {
		for parent[x] != x {
			parent[x] = parent[parent[x]]
			x = parent[x]
		}
		return x
	}
	union := func(a, b int) {
		ra, rb := find(a), find(b)
		if ra != rb {
			if ra < rb {
				parent[rb] = ra
			} else {
				parent[ra] = rb
			}
		}
	}

	gravityKeys := make([]pairKey, 0, len(pairWeights))
	for pk := range pairWeights {
		gravityKeys = append(gravityKeys, pk)
	}
	sort.Slice(gravityKeys, func(i, j int) bool {
		if gravityKeys[i].a != gravityKeys[j].a {
			return gravityKeys[i].a < gravityKeys[j].a
		}
		return gravityKeys[i].b < gravityKeys[j].b
	})

	for _, pk := range gravityKeys {
		u := starIdxByID[pk.a]
		v := starIdxByID[pk.b]
		stars[u].degree++
		stars[v].degree++
		union(u, v)
	}

	compStarsMap := make(map[int][]*starWork)
	for i, sw := range stars {
		r := find(i)
		compStarsMap[r] = append(compStarsMap[r], sw)
	}

	type systemWork struct {
		id               int
		minTagID         string
		multiStar        bool
		stars            []*starWork
		shared           []ResourceInput
		pPlanets         []PlanetLayout
		links            []GravityLinkLayout
		armIndex         int
		spiralT          float64
		centerX          float64
		centerY          float64
		coreAngularSpeed float64
		boundingR        float64
	}

	compRoots := make([]int, 0, len(compStarsMap))
	for r := range compStarsMap {
		compRoots = append(compRoots, r)
	}
	sort.Ints(compRoots)

	systems := make([]*systemWork, 0, len(compRoots))
	systemByRoot := make(map[int]*systemWork, len(compRoots))
	for _, r := range compRoots {
		cStars := compStarsMap[r]
		sort.Slice(cStars, func(i, j int) bool {
			if cStars[i].resourceCount != cStars[j].resourceCount {
				return cStars[i].resourceCount > cStars[j].resourceCount
			}
			return cStars[i].tagID < cStars[j].tagID
		})
		minID := cStars[0].tagID
		for _, sw := range cStars[1:] {
			if sw.tagID < minID {
				minID = sw.tagID
			}
		}
		cStars[0].topPriority = true
		sys := &systemWork{
			minTagID:  minID,
			multiStar: len(cStars) >= 2,
			stars:     cStars,
		}
		systems = append(systems, sys)
		systemByRoot[r] = sys
	}

	for _, res := range sharedResources {
		r := find(starIdxByID[res.TagIDs[0]])
		systemByRoot[r].shared = append(systemByRoot[r].shared, res)
	}
	for _, pk := range gravityKeys {
		r := find(starIdxByID[pk.a])
		systemByRoot[r].links = append(systemByRoot[r].links, GravityLinkLayout{
			SourceTagID: pk.a,
			TargetTagID: pk.b,
			Weight:      pairWeights[pk],
		})
	}

	// 5. 星系内部几何：单星系直接居中，多星系执行包络感知 FR + 硬分离 + P 型环多星大椭圆轨道。
	for _, sys := range systems {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if !sys.multiStar {
			sys.stars[0].localX = 0
			sys.stars[0].localY = 0
			sys.boundingR = sys.stars[0].envRadius
			continue
		}

		m := len(sys.stars)
		avgEnv := 0.0
		for _, sw := range sys.stars {
			avgEnv += sw.envRadius
		}
		avgEnv /= float64(m)

		for i, sw := range sys.stars {
			ang := (float64(i) * 2 * math.Pi) / float64(m)
			if m != 2 {
				ang -= math.Pi / 2
			}
			initR := avgEnv*1.35 + 60.0
			sw.localX = math.Cos(ang) * initR
			sw.localY = math.Sin(ang) * initR
		}

		for iter := 0; iter < 140; iter++ {
			if iter%16 == 0 {
				if err := ctx.Err(); err != nil {
					return nil, err
				}
			}
			for _, l := range sys.links {
				sa := starByID[l.SourceTagID]
				sb := starByID[l.TargetTagID]
				dx := sb.localX - sa.localX
				dy := sb.localY - sa.localY
				dist := math.Hypot(dx, dy)
				if dist < 1e-6 {
					dist = 1
					dx = 1
					dy = 0
				}
				target := sa.envRadius + sb.envRadius + innerCorridor
				diff := (dist - target) * 0.14
				ux, uy := dx/dist, dy/dist
				sa.localX += ux * diff * 0.5
				sa.localY += uy * diff * 0.5
				sb.localX -= ux * diff * 0.5
				sb.localY -= uy * diff * 0.5
			}
			for i := 0; i < m; i++ {
				for j := i + 1; j < m; j++ {
					sa, sb := sys.stars[i], sys.stars[j]
					dx := sb.localX - sa.localX
					dy := sb.localY - sa.localY
					dist := math.Hypot(dx, dy)
					if dist < 1e-4 {
						dx = 0.1 * float64((i%3)-1)
						dy = 0.1 * float64((j%3)-1)
						if dx == 0 && dy == 0 {
							dx = 0.1
						}
						dist = math.Hypot(dx, dy)
					}
					minD := sa.envRadius + sb.envRadius + innerCorridor
					if dist < minD {
						push := (minD - dist) * 0.55
						ux, uy := dx/dist, dy/dist
						sa.localX -= ux * push
						sa.localY -= uy * push
						sb.localX += ux * push
						sb.localY += uy * push
					}
				}
			}
		}

		// 最终硬分离收口，确保任意两颗恒星的专属轨道包络绝对零相交。
		for pass := 0; pass < 40; pass++ {
			moved := false
			for i := 0; i < m; i++ {
				for j := i + 1; j < m; j++ {
					sa, sb := sys.stars[i], sys.stars[j]
					dx := sb.localX - sa.localX
					dy := sb.localY - sa.localY
					dist := math.Hypot(dx, dy)
					if dist < 1e-4 {
						dx, dy, dist = 1, 0, 1
					}
					minD := sa.envRadius + sb.envRadius + innerCorridor
					if dist < minD-1e-3 {
						push := (minD-dist)*0.5 + 0.5
						ux, uy := dx/dist, dy/dist
						sa.localX -= ux * push
						sa.localY -= uy * push
						sb.localX += ux * push
						sb.localY += uy * push
						moved = true
					}
				}
			}
			if !moved {
				break
			}
		}

		var sumX, sumY float64
		for _, sw := range sys.stars {
			sumX += sw.localX
			sumY += sw.localY
		}
		meanX, meanY := sumX/float64(m), sumY/float64(m)
		innerCoreR := 0.0
		for _, sw := range sys.stars {
			sw.localX -= meanX
			sw.localY -= meanY
			ext := math.Hypot(sw.localX, sw.localY) + sw.envRadius
			if ext > innerCoreR {
				innerCoreR = ext
			}
		}

		// P 型环多星大椭圆轨道（允许同轨多共享行星重合轨道，同轨同速等相位防碰撞，按归属恒星数 ASC、CreatedAt ASC、ResourceID ASC 确定性排序）。
		sort.Slice(sys.shared, func(i, j int) bool {
			if len(sys.shared[i].TagIDs) != len(sys.shared[j].TagIDs) {
				return len(sys.shared[i].TagIDs) < len(sys.shared[j].TagIDs)
			}
			return compareResourceOrder(sys.shared[i], sys.shared[j])
		})

		majorTilt := -0.14
		if m == 2 {
			majorTilt = math.Atan2(sys.stars[1].localY-sys.stars[0].localY, sys.stars[1].localX-sys.stars[0].localX)
		}
		cosT := math.Cos(majorTilt)
		sinT := math.Sin(majorTilt)
		minB := innerCoreR + sharedPlanetVisualRadius + minBodyClearance + 24.0
		baseA := minB / pAspect
		maxExtent := innerCoreR

		systemSpin := spinDirection(sys.minTagID + ":system-spin")
		sys.coreAngularSpeed = coreMutualAngularSpeed(innerCoreR, systemSpin)
		sys.pPlanets = make([]PlanetLayout, 0, len(sys.shared))
		for idx, ringIdx := 0, 0; idx < len(sys.shared); ringIdx++ {
			a := baseA + float64(ringIdx)*pOrbitStep
			b := a * pAspect
			safeCap := maxCoOrbitalCount(a, b, 0, pCoOrbitalMinDist)
			desiredCap := 3 + ringIdx
			capOnRing := safeCap
			if desiredCap < capOnRing {
				capOnRing = desiredCap
			}
			if capOnRing < 1 {
				capOnRing = 1
			}
			take := len(sys.shared) - idx
			if take > capOnRing {
				take = capOnRing
			}

			ringSeed := sys.shared[idx].ResourceID
			ringSpeed := planetAngularSpeed(a, pTypeOrbitSpeed, ringSeed, systemSpin)
			baseTheta := -math.Pi*0.42 + float64(ringIdx)*goldenAngle*1.18
			deltaTheta := (2 * math.Pi) / float64(take)

			for slot := 0; slot < take; slot++ {
				res := sys.shared[idx+slot]
				theta := baseTheta + float64(slot)*deltaTheta
				ex := math.Cos(theta) * a
				ey := math.Sin(theta) * b
				px := ex*cosT - ey*sinT
				py := ex*sinT + ey*cosT
				starIDs := make([]string, len(res.TagIDs))
				copy(starIDs, res.TagIDs)
				sys.pPlanets = append(sys.pPlanets, PlanetLayout{
					ResourceID: res.ResourceID,
					StarIDs:    starIDs,
					Shared:     true,
					X:          px,
					Y:          py,
					Radius:     sharedPlanetRadius,
					Orbit: OrbitParams{
						Kind:         OrbitKindShared,
						SemiMajor:    a,
						SemiMinor:    b,
						FocusShift:   0,
						Rotation:     majorTilt,
						InitialPhase: theta,
						AngularSpeed: ringSpeed,
					},
				})
			}
			ext := a + sharedPlanetVisualRadius + 28.0
			if ext > maxExtent {
				maxExtent = ext
			}
			idx += take
		}
		sys.boundingR = maxExtent
	}

	// 6. 银河三旋臂排布（围绕中心不可见黑洞 (0,0)：多星系优先内旋臂，单星系排布在外围旋臂并拉大留白）。
	sort.Slice(systems, func(i, j int) bool {
		if systems[i].multiStar != systems[j].multiStar {
			return systems[i].multiStar
		}
		if math.Abs(systems[i].boundingR-systems[j].boundingR) > 1e-6 {
			return systems[i].boundingR > systems[j].boundingR
		}
		return systems[i].minTagID < systems[j].minTagID
	})

	armCursors := [numSpiralArms]float64{0.4, 0.4, 0.4}
	placed := make([]*systemWork, 0, len(systems))
	maxSpiralT := 4.2

	for idx, sys := range systems {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		sys.id = idx + 1
		gap := singleStarGap
		minT := 3.2
		if sys.multiStar {
			gap = systemGap
			minT = 0.5
		}

		bestArm := 0
		for a := 1; a < numSpiralArms; a++ {
			if armCursors[a] < armCursors[bestArm] {
				bestArm = a
			}
		}

		t := math.Max(armCursors[bestArm], minT)
		for {
			px, py, pr, _ := spiralPoint(bestArm, t)
			ok := pr >= galacticCoreVoid+sys.boundingR
			if ok {
				for _, other := range placed {
					otherGap := singleStarGap
					if other.multiStar {
						otherGap = systemGap
					}
					needed := sys.boundingR + other.boundingR + math.Max(gap, otherGap)
					if math.Hypot(px-other.centerX, py-other.centerY) < needed {
						ok = false
						break
					}
				}
			}
			if ok {
				sys.armIndex = bestArm
				sys.spiralT = t
				sys.centerX = px
				sys.centerY = py
				placed = append(placed, sys)
				armCursors[bestArm] = t + 0.55
				if t+1.15 > maxSpiralT {
					maxSpiralT = t + 1.15
				}
				break
			}
			t += 0.04
		}
	}

	// 7. 组装世界坐标下的星系、恒星、行星与引力线输出。
	systemsEnvelopeR := 260.0
	for _, sys := range placed {
		envDist := math.Hypot(sys.centerX, sys.centerY) + sys.boundingR
		if envDist > systemsEnvelopeR {
			systemsEnvelopeR = envDist
		}
		starIDs := make([]string, len(sys.stars))
		for i, sw := range sys.stars {
			sw.systemID = sys.id
			sw.worldX = sys.centerX + sw.localX
			sw.worldY = sys.centerY + sw.localY
			starIDs[i] = sw.tagID
			out.Stars = append(out.Stars, StarLayout{
				TagID:          sw.tagID,
				SystemID:       sys.id,
				X:              sw.worldX,
				Y:              sw.worldY,
				LocalX:         sw.localX,
				LocalY:         sw.localY,
				Radius:         sw.radius,
				EnvelopeRadius: sw.envRadius,
				TiltAngle:      sw.tiltAngle,
				Degree:         sw.degree,
				ResourceCount:  sw.resourceCount,
				TopPriority:    sw.topPriority,
			})
			for _, pl := range sw.sPlanets {
				pl.SystemID = sys.id
				pl.X = sw.worldX + pl.X
				pl.Y = sw.worldY + pl.Y
				out.Planets = append(out.Planets, pl)
			}
		}
		for _, pl := range sys.pPlanets {
			pl.SystemID = sys.id
			pl.X = sys.centerX + pl.X
			pl.Y = sys.centerY + pl.Y
			out.Planets = append(out.Planets, pl)
		}
		for _, gl := range sys.links {
			gl.SystemID = sys.id
			out.GravityLinks = append(out.GravityLinks, gl)
		}
		out.Systems = append(out.Systems, StarSystemLayout{
			ID:               sys.id,
			MultiStar:        sys.multiStar,
			ArmIndex:         sys.armIndex,
			SpiralT:          sys.spiralT,
			CenterX:          sys.centerX,
			CenterY:          sys.centerY,
			OrbitRadius:      math.Hypot(sys.centerX, sys.centerY),
			InitialAngle:     math.Atan2(sys.centerY, sys.centerX),
			AngularSpeed:     galacticAngularSpeed,
			CoreAngularSpeed: sys.coreAngularSpeed,
			BoundingRadius:   sys.boundingR,
			StarIDs:          starIDs,
		})
	}

	// 8. 跨多恒星系高偏心开普勒大椭圆彗星（以中心黑洞 (0,0) 为焦点，全量常驻，按 CreatedAt ASC, ResourceID ASC 确定性排布）。
	sort.Slice(cometResources, func(i, j int) bool {
		return compareResourceOrder(cometResources[i], cometResources[j])
	})
	baseEnvR := systemsEnvelopeR
	minPeri := galacticCoreVoid * 0.85
	if len(out.Stars) == 0 {
		if cometBasePureEnvR > baseEnvR {
			baseEnvR = cometBasePureEnvR
		}
		minPeri = cometPureMinPeri
	}

	// 按星系归组行星用于 t=0 静态防重叠的包围圆粗筛，控制千级天体耗时。
	type systemPlanetBucket struct {
		centerX float64
		centerY float64
		coarseR float64
		planets []PlanetLayout
	}
	bucketBySysID := make(map[int]*systemPlanetBucket, len(out.Systems))
	systemBuckets := make([]*systemPlanetBucket, 0, len(out.Systems))
	maxPlanetClearance := sharedPlanetVisualRadius + cometVisualRadius + minBodyClearance
	for _, sys := range out.Systems {
		b := &systemPlanetBucket{
			centerX: sys.CenterX,
			centerY: sys.CenterY,
			coarseR: sys.BoundingRadius + maxPlanetClearance,
		}
		bucketBySysID[sys.ID] = b
		systemBuckets = append(systemBuckets, b)
	}
	for _, pl := range out.Planets {
		if b := bucketBySysID[pl.SystemID]; b != nil {
			b.planets = append(b.planets, pl)
		}
	}

	cometOuterR := 0.0
	twoPi := 2 * math.Pi
	for idx, c := range cometResources {
		if idx%16 == 0 {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
		}
		hApo := float64(fnv32a(c.ResourceID+":comet-apo")) / float64(math.MaxUint32)
		hEcc := float64(fnv32a(c.ResourceID+":comet-ecc")) / float64(math.MaxUint32)
		hRot := float64(fnv32a(c.ResourceID+":comet-rot")) / float64(math.MaxUint32)
		hPhase := float64(fnv32a(c.ResourceID+":comet-phase")) / float64(math.MaxUint32)
		hSpeed := float64(fnv32a(c.ResourceID+":comet-speed")) / float64(math.MaxUint32)

		// 混合远日点约束：中小宇宙按比例外扩，大宇宙以绝对增量封顶，防止击穿 ABSOLUTE_MIN_ZOOM。
		ratio := 0.12 + hApo*0.43
		baseExtra := math.Min(baseEnvR*ratio, cometMaxExtraMargin)
		countExtra := math.Min(float64(idx)*6.0, cometMaxCountExtraMargin)
		rApo := math.Max(baseEnvR+baseExtra+countExtra, minPeri+260.0)

		e := cometMinEcc + hEcc*(cometMaxEcc-cometMinEcc)
		if rApo*(1.0-e)/(1.0+e) < minPeri {
			e = clampFloat((rApo-minPeri)/(rApo+minPeri), cometFloorEcc, cometMaxEcc)
		}
		a := rApo / (1.0 + e)
		b := a * math.Sqrt(math.Max(1e-6, 1.0-e*e))
		fShift := a * e

		rotation := math.Mod(float64(idx)*goldenAngle+(hRot-0.5)*0.65, twoPi)
		if rotation < 0 {
			rotation += twoPi
		}
		cosR := math.Cos(rotation)
		sinR := math.Sin(rotation)

		dir := spinDirection(c.ResourceID + ":comet-spin")
		periFactor := math.Sqrt((1.0 + e) / (1.0 - e))
		upperOmega := math.Max(1e-4, cometMaxPeriLinearV/(a*periFactor))
		effectiveMinOmega := math.Min(cometMinAngularSpeed, upperOmega)
		rawOmega := (0.028 + hSpeed*(0.075-0.028)) * math.Pow(900.0/math.Max(a, 300.0), 0.55)
		omega := clampFloat(rawOmega, effectiveMinOmega, upperOmega) * dir

		// t=0 全天体有界静态防重叠：沿 [0, 2π) 探测 64 个候选平近点角，全冲突时取最大真实净空兜底。
		seedM := math.Mod(float64(idx)*goldenAngle*1.37+hPhase*twoPi, twoPi)
		bestTheta := solveKeplerEccentricAnomaly(seedM, e)
		bestX, bestY := 0.0, 0.0
		bestClearance := math.Inf(-1)

		for step := 0; step < cometPhaseSearchSteps; step++ {
			m := seedM + (float64(step)*twoPi)/float64(cometPhaseSearchSteps)
			theta := solveKeplerEccentricAnomaly(m, e)
			ex := fShift + math.Cos(theta)*a
			ey := math.Sin(theta) * b
			cx := ex*cosR - ey*sinR
			cy := ex*sinR + ey*cosR

			minClear := math.Inf(1)
			for _, st := range out.Stars {
				req := st.Radius*starVisualHaloFactor + cometVisualRadius + minBodyClearance
				dx := cx - st.X
				dy := cy - st.Y
				distSq := dx*dx + dy*dy
				clear := math.Sqrt(distSq) - req
				if clear < minClear {
					minClear = clear
				}
			}
			for _, sb := range systemBuckets {
				bdx := cx - sb.centerX
				bdy := cy - sb.centerY
				if bdx*bdx+bdy*bdy > sb.coarseR*sb.coarseR {
					continue
				}
				for _, pl := range sb.planets {
					pVisR := planetVisualRadius
					if pl.Shared {
						pVisR = sharedPlanetVisualRadius
					}
					req := pVisR + cometVisualRadius + minBodyClearance
					dx := cx - pl.X
					dy := cy - pl.Y
					clear := math.Sqrt(dx*dx+dy*dy) - req
					if clear < minClear {
						minClear = clear
					}
				}
			}
			cometReq := 2*cometVisualRadius + minBodyClearance
			for _, prev := range out.Comets {
				dx := cx - prev.X
				dy := cy - prev.Y
				clear := math.Sqrt(dx*dx+dy*dy) - cometReq
				if clear < minClear {
					minClear = clear
				}
			}

			if minClear >= 0 {
				bestTheta = theta
				bestX = cx
				bestY = cy
				break
			}
			if minClear > bestClearance {
				bestClearance = minClear
				bestTheta = theta
				bestX = cx
				bestY = cy
			}
		}

		// 初始彗尾指向 t=0 椭圆瞬时速度的反切线方向。
		vxLocal := -a * math.Sin(bestTheta) * dir
		vyLocal := b * math.Cos(bestTheta) * dir
		vxWorld := vxLocal*cosR - vyLocal*sinR
		vyWorld := vxLocal*sinR + vyLocal*cosR
		tailAngle := math.Atan2(-vyWorld, -vxWorld)

		out.Comets = append(out.Comets, CometLayout{
			ResourceID: c.ResourceID,
			X:          bestX,
			Y:          bestY,
			Radius:     cometRadius,
			TailAngle:  tailAngle,
			Orbit: OrbitParams{
				Kind:         OrbitKindComet,
				SemiMajor:    a,
				SemiMinor:    b,
				FocusShift:   fShift,
				Rotation:     rotation,
				InitialPhase: bestTheta,
				AngularSpeed: omega,
			},
		})
		if ext := rApo + cometRadius + 60.0; ext > cometOuterR {
			cometOuterR = ext
		}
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
