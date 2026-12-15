package maplayout

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sort"
	"sync/atomic"
	"testing"
	"time"
)

func buildRichUniverseInput() UniverseInput {
	stars := []StarInput{
		{TagID: "tag-design"},
		{TagID: "tag-canvas"},
		{TagID: "tag-layout"},
		{TagID: "tag-wails"},
		{TagID: "tag-go"},
		{TagID: "tag-huge"},
		{TagID: "tag-single-a"},
		{TagID: "tag-single-b"},
		{TagID: "tag-empty"}, // 0 资源空标签不应入图
	}

	resources := make([]ResourceInput, 0, 180)
	seq := 1
	add := func(tags []string, count int) {
		for i := 0; i < count; i++ {
			resources = append(resources, ResourceInput{
				ResourceID: fmt.Sprintf("res-%04d", seq),
				CreatedAt:  int64(1700000000 + seq*10),
				TagIDs:     tags,
			})
			seq++
		}
	}

	// 三星系统
	add([]string{"tag-design"}, 7)
	add([]string{"tag-canvas"}, 9)
	add([]string{"tag-layout"}, 6)
	add([]string{"tag-design", "tag-canvas"}, 4)
	add([]string{"tag-canvas", "tag-layout"}, 3)
	add([]string{"tag-design", "tag-canvas", "tag-layout"}, 2)

	// 双星系统
	add([]string{"tag-wails"}, 6)
	add([]string{"tag-go"}, 7)
	add([]string{"tag-wails", "tag-go"}, 8)

	// 单星系（含 40 份资源大标签）
	add([]string{"tag-huge"}, 40)
	add([]string{"tag-single-a"}, 5)
	add([]string{"tag-single-b"}, 1)

	// 80 颗无标签彗星（不截断）
	add(nil, 80)

	return UniverseInput{
		Stars:     stars,
		Resources: resources,
	}
}

func waitClosed(t *testing.T, ch <-chan struct{}, label string) {
	t.Helper()
	select {
	case <-ch:
	case <-time.After(3 * time.Second):
		t.Fatalf("timed out waiting for %s", label)
	}
}

func waitValue[T any](t *testing.T, ch <-chan T, label string) T {
	t.Helper()
	select {
	case v := <-ch:
		return v
	case <-time.After(3 * time.Second):
		t.Fatalf("timed out waiting for %s", label)
		var zero T
		return zero
	}
}

func waitCondition(t *testing.T, cond func() bool, diag func() string, label string) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s (%s)", label, diag())
		}
		time.Sleep(time.Millisecond)
	}
}

func TestComputeUniverse_EmptyAndCometsOnly(t *testing.T) {
	empty, err := ComputeUniverse(context.Background(), UniverseInput{})
	if err != nil {
		t.Fatalf("empty ComputeUniverse failed: %v", err)
	}
	if empty.Systems == nil || empty.Stars == nil || empty.Planets == nil || empty.Comets == nil || empty.GravityLinks == nil {
		t.Fatalf("expected non-nil slices for empty universe")
	}
	if empty.TopologyHash == "" {
		t.Fatalf("expected non-empty topology hash")
	}
	if empty.Bounds != (UniverseBounds{}) {
		t.Fatalf("expected zero bounds for empty universe, got %+v", empty.Bounds)
	}

	cometsOnlyInput := UniverseInput{
		Resources: []ResourceInput{
			{ResourceID: "c-1", CreatedAt: 100},
			{ResourceID: "c-2", CreatedAt: 200},
			{ResourceID: "c-3", CreatedAt: 300},
		},
	}
	cometsOnly, err := ComputeUniverse(context.Background(), cometsOnlyInput)
	if err != nil {
		t.Fatalf("comets-only ComputeUniverse failed: %v", err)
	}
	if len(cometsOnly.Stars) != 0 || len(cometsOnly.Planets) != 0 || len(cometsOnly.Comets) != 3 {
		t.Fatalf("unexpected counts: stars=%d planets=%d comets=%d", len(cometsOnly.Stars), len(cometsOnly.Planets), len(cometsOnly.Comets))
	}
	if cometsOnly.Bounds.MaxX <= 0 || cometsOnly.Bounds.MinX >= 0 {
		t.Fatalf("expected non-zero symmetric bounds for comets-only universe, got %+v", cometsOnly.Bounds)
	}
}

func TestComputeUniverse_DeterministicRegardlessOfInputOrder(t *testing.T) {
	inA := buildRichUniverseInput()
	// 倒序打乱输入
	inB := UniverseInput{
		Stars:     make([]StarInput, len(inA.Stars)),
		Resources: make([]ResourceInput, len(inA.Resources)),
	}
	for i := range inA.Stars {
		inB.Stars[len(inA.Stars)-1-i] = inA.Stars[i]
	}
	for i := range inA.Resources {
		r := inA.Resources[len(inA.Resources)-1-i]
		revTags := make([]string, len(r.TagIDs))
		for j := range r.TagIDs {
			revTags[len(r.TagIDs)-1-j] = r.TagIDs[j]
		}
		r.TagIDs = revTags
		inB.Resources[i] = r
	}

	resA, err := ComputeUniverse(context.Background(), inA)
	if err != nil {
		t.Fatalf("ComputeUniverse(inA) failed: %v", err)
	}
	resB, err := ComputeUniverse(context.Background(), inB)
	if err != nil {
		t.Fatalf("ComputeUniverse(inB) failed: %v", err)
	}

	if resA.TopologyHash != resB.TopologyHash {
		t.Fatalf("hash mismatch: %s vs %s", resA.TopologyHash, resB.TopologyHash)
	}
	if len(resA.Stars) != len(resB.Stars) || len(resA.Planets) != len(resB.Planets) || len(resA.Comets) != len(resB.Comets) {
		t.Fatalf("entity count mismatch")
	}
	for i := range resA.Stars {
		if resA.Stars[i] != resB.Stars[i] {
			t.Fatalf("star[%d] mismatch: %+v vs %+v", i, resA.Stars[i], resB.Stars[i])
		}
	}
	for i := range resA.Planets {
		if resA.Planets[i].ResourceID != resB.Planets[i].ResourceID ||
			resA.Planets[i].X != resB.Planets[i].X ||
			resA.Planets[i].Y != resB.Planets[i].Y ||
			resA.Planets[i].Orbit != resB.Planets[i].Orbit {
			t.Fatalf("planet[%d] mismatch: %+v vs %+v", i, resA.Planets[i], resB.Planets[i])
		}
	}
	for i := range resA.Comets {
		if resA.Comets[i] != resB.Comets[i] {
			t.Fatalf("comet[%d] mismatch: %+v vs %+v", i, resA.Comets[i], resB.Comets[i])
		}
	}
}

func TestComputeUniverse_ZeroOverlapAndInvariants(t *testing.T) {
	in := buildRichUniverseInput()
	res, err := ComputeUniverse(context.Background(), in)
	if err != nil {
		t.Fatalf("ComputeUniverse failed: %v", err)
	}

	// 1. 零资源空标签不入图（8 颗活跃恒星，98 颗行星，80 颗彗星）。
	if len(res.Stars) != 8 {
		t.Fatalf("expected 8 active stars (excluding tag-empty), got %d", len(res.Stars))
	}
	for _, s := range res.Stars {
		if s.TagID == "tag-empty" {
			t.Fatalf("empty tag must not appear in stars")
		}
	}
	if len(res.Planets) != 98 {
		t.Fatalf("expected 98 planets (no folding/truncation), got %d", len(res.Planets))
	}
	if len(res.Comets) != 80 {
		t.Fatalf("expected 80 comets (no truncation), got %d", len(res.Comets))
	}

	// 2. 恒星半径比严格 ≤ 3×，每个星系恰有 1 颗 TopPriority 主星。
	minR, maxR := math.Inf(1), math.Inf(-1)
	topBySys := make(map[int]int)
	for _, s := range res.Stars {
		if s.Radius < minR {
			minR = s.Radius
		}
		if s.Radius > maxR {
			maxR = s.Radius
		}
		if s.TopPriority {
			topBySys[s.SystemID]++
		}
	}
	if maxR/minR > 3.0 {
		t.Fatalf("star radius ratio exceeds 3x: min=%f max=%f ratio=%f", minR, maxR, maxR/minR)
	}
	for _, sys := range res.Systems {
		if topBySys[sys.ID] != 1 {
			t.Fatalf("system %d expected exactly 1 TopPriority star, got %d", sys.ID, topBySys[sys.ID])
		}
	}

	// 3. 验证轨道重合特性：S 型与 P 型均存在多行星共享同一椭圆轨道，且同轨行星共享相同角速度。
	type orbitGroupKey struct {
		kind     OrbitKind
		owner    string
		semiMaj  int64
		semiMin  int64
		focus    int64
		rotation int64
	}
	orbitGroups := make(map[orbitGroupKey][]PlanetLayout)
	for _, p := range res.Planets {
		owner := fmt.Sprintf("sys:%d", p.SystemID)
		if p.Orbit.Kind == OrbitKindExclusive && len(p.StarIDs) > 0 {
			owner = "star:" + p.StarIDs[0]
		}
		key := orbitGroupKey{
			kind:     p.Orbit.Kind,
			owner:    owner,
			semiMaj:  int64(math.Round(p.Orbit.SemiMajor * 100)),
			semiMin:  int64(math.Round(p.Orbit.SemiMinor * 100)),
			focus:    int64(math.Round(p.Orbit.FocusShift * 100)),
			rotation: int64(math.Round(p.Orbit.Rotation * 10000)),
		}
		orbitGroups[key] = append(orbitGroups[key], p)
	}
	hasCoOrbitalS, hasCoOrbitalP := false, false
	for key, group := range orbitGroups {
		if len(group) >= 2 {
			if key.kind == OrbitKindExclusive {
				hasCoOrbitalS = true
			} else {
				hasCoOrbitalP = true
			}
			for _, p := range group[1:] {
				if p.Orbit.AngularSpeed != group[0].Orbit.AngularSpeed {
					t.Fatalf("co-orbital planets %s and %s must share angular speed: %f != %f",
						group[0].ResourceID, p.ResourceID, group[0].Orbit.AngularSpeed, p.Orbit.AngularSpeed)
				}
			}
		}
	}
	if !hasCoOrbitalS || !hasCoOrbitalP {
		t.Fatalf("expected coinciding orbits for both S-type and P-type planets, got S=%v P=%v", hasCoOrbitalS, hasCoOrbitalP)
	}

	// 4. 在 t=0 及未来任意公转时刻，全宇宙所有天体按可视外缘半径（含微观加粗外环色带与恒星柔晕）保持至少 minBodyClearance 净空且落入 Bounds 内。
	type body struct {
		id   string
		x    float64
		y    float64
		r    float64
		visR float64
	}
	sysByID := make(map[int]StarSystemLayout, len(res.Systems))
	for _, sys := range res.Systems {
		sysByID[sys.ID] = sys
	}
	for _, tSec := range []float64{0, 17.5, 142.0, 999.0, 5000.0} {
		bodies := make([]body, 0, len(res.Stars)+len(res.Planets)+len(res.Comets))
		starPos := make(map[string][2]float64, len(res.Stars))
		sysPos := make(map[int][2]float64, len(res.Systems))

		for _, sys := range res.Systems {
			ang := sys.InitialAngle + sys.AngularSpeed*tSec
			cx := math.Cos(ang) * sys.OrbitRadius
			cy := math.Sin(ang) * sys.OrbitRadius
			sysPos[sys.ID] = [2]float64{cx, cy}
		}
		for _, s := range res.Stars {
			sc := sysPos[s.SystemID]
			rx, ry := rotate2D(s.LocalX, s.LocalY, sysByID[s.SystemID].CoreAngularSpeed*tSec)
			sx, sy := sc[0]+rx, sc[1]+ry
			starPos[s.TagID] = [2]float64{sx, sy}
			bodies = append(bodies, body{id: s.TagID, x: sx, y: sy, r: s.Radius, visR: s.Radius * starVisualHaloFactor})
		}
		for _, p := range res.Planets {
			var theta float64
			if p.Orbit.Kind == OrbitKindExclusive && p.Orbit.SemiMajor > 0 && math.Abs(p.Orbit.FocusShift) > 1e-6 {
				e := p.Orbit.FocusShift / p.Orbit.SemiMajor
				m0 := p.Orbit.InitialPhase + e*math.Sin(p.Orbit.InitialPhase)
				theta = solveKeplerEccentricAnomalyForTest(m0+p.Orbit.AngularSpeed*tSec, e)
			} else {
				theta = p.Orbit.InitialPhase + p.Orbit.AngularSpeed*tSec
			}
			ex := p.Orbit.FocusShift + math.Cos(theta)*p.Orbit.SemiMajor
			ey := math.Sin(theta) * p.Orbit.SemiMinor
			cosR, sinR := math.Cos(p.Orbit.Rotation), math.Sin(p.Orbit.Rotation)
			lx, ly := ex*cosR-ey*sinR, ex*sinR+ey*cosR
			var origin [2]float64
			if p.Orbit.Kind == OrbitKindExclusive {
				origin = starPos[p.StarIDs[0]]
			} else {
				origin = sysPos[p.SystemID]
			}
			px, py := origin[0]+lx, origin[1]+ly
			visR := planetVisualRadius
			if p.Shared {
				visR = sharedPlanetVisualRadius
			}
			bodies = append(bodies, body{id: p.ResourceID, x: px, y: py, r: p.Radius, visR: visR})
		}
		for _, c := range res.Comets {
			ang := c.InitialAngle + c.AngularSpeed*tSec
			cx, cy := math.Cos(ang)*c.OrbitRadius, math.Sin(ang)*c.OrbitRadius
			bodies = append(bodies, body{id: c.ResourceID, x: cx, y: cy, r: c.Radius, visR: cometVisualRadius})
		}

		for i := 0; i < len(bodies); i++ {
			b := bodies[i]
			if b.x-b.visR < res.Bounds.MinX || b.x+b.visR > res.Bounds.MaxX || b.y-b.visR < res.Bounds.MinY || b.y+b.visR > res.Bounds.MaxY {
				t.Fatalf("t=%.1f body %s (%f,%f visR=%f) out of bounds %+v", tSec, b.id, b.x, b.y, b.visR, res.Bounds)
			}
			for j := i + 1; j < len(bodies); j++ {
				d := math.Hypot(bodies[i].x-bodies[j].x, bodies[i].y-bodies[j].y)
				minSafe := bodies[i].visR + bodies[j].visR + minBodyClearance - 0.5
				if d < minSafe {
					t.Fatalf("t=%.1f insufficient clearance between %s and %s: dist=%.2f < visR1+visR2+clearance=%.2f",
						tSec, bodies[i].id, bodies[j].id, d, minSafe)
				}
			}
		}
	}
}

func TestUniverseTopologyHash_Invariants(t *testing.T) {
	base := UniverseInput{
		Stars: []StarInput{{TagID: "t1"}},
		Resources: []ResourceInput{
			{ResourceID: "r1", CreatedAt: 100, TagIDs: []string{"t1"}},
			{ResourceID: "c1", CreatedAt: 200},
		},
	}
	hBase := UniverseTopologyHash(base)

	// 1. 仅增加 0 资源空标签不影响哈希。
	withEmptyTag := UniverseInput{
		Stars:     []StarInput{{TagID: "t1"}, {TagID: "t-empty"}},
		Resources: base.Resources,
	}
	if h := UniverseTopologyHash(withEmptyTag); h != hBase {
		t.Fatalf("empty tag should not change hash: %s vs %s", h, hBase)
	}

	// 2. 新增无标签彗星必须改变哈希。
	withNewComet := UniverseInput{
		Stars: base.Stars,
		Resources: append(append([]ResourceInput(nil), base.Resources...), ResourceInput{
			ResourceID: "c2", CreatedAt: 300,
		}),
	}
	if h := UniverseTopologyHash(withNewComet); h == hBase {
		t.Fatalf("adding comet must change topology hash")
	}

	// 3. 给彗星打标（彗星→行星流转）必须改变哈希。
	taggedComet := UniverseInput{
		Stars: base.Stars,
		Resources: []ResourceInput{
			{ResourceID: "r1", CreatedAt: 100, TagIDs: []string{"t1"}},
			{ResourceID: "c1", CreatedAt: 200, TagIDs: []string{"t1"}},
		},
	}
	if h := UniverseTopologyHash(taggedComet); h == hBase {
		t.Fatalf("tagging comet must change topology hash")
	}
}

func TestUniverseCache_HitAndCancellationIsolation(t *testing.T) {
	input := UniverseInput{
		Stars: []StarInput{{TagID: "t1"}},
		Resources: []ResourceInput{
			{ResourceID: "r1", CreatedAt: 100, TagIDs: []string{"t1"}},
		},
	}
	hash := UniverseTopologyHash(input)

	// 1. 验证单槽缓存命中与并发取消隔离：调用方 A 取消不得连坐调用方 B。
	cache := NewUniverseCache()
	started := make(chan struct{})
	release := make(chan struct{})
	var calls atomic.Int32
	cache.computeFn = func(ctx context.Context, in UniverseInput) (*UniverseLayout, error) {
		calls.Add(1)
		close(started)
		select {
		case <-release:
			return ComputeUniverse(ctx, in)
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}

	ctxA, cancelA := context.WithCancel(context.Background())
	errChA := make(chan error, 1)
	go func() {
		_, err := cache.Compute(ctxA, input)
		errChA <- err
	}()

	waitClosed(t, started, "caller A computeFn start")

	type resB struct {
		layout *UniverseLayout
		err    error
	}
	resChB := make(chan resB, 1)
	go func() {
		l, err := cache.Compute(context.Background(), input)
		resChB <- resB{layout: l, err: err}
	}()

	waitCondition(
		t,
		func() bool {
			cache.mu.Lock()
			defer cache.mu.Unlock()
			call := cache.running[hash]
			return call != nil && call.waiters >= 2
		},
		func() string {
			cache.mu.Lock()
			defer cache.mu.Unlock()
			w := 0
			if call := cache.running[hash]; call != nil {
				w = call.waiters
			}
			return fmt.Sprintf("waiters=%d calls=%d", w, calls.Load())
		},
		"caller B to join singleflight waiters",
	)

	cancelA()
	if errA := waitValue(t, errChA, "caller A cancellation"); !errors.Is(errA, context.Canceled) {
		t.Fatalf("expected caller A to receive context.Canceled, got %v", errA)
	}

	close(release)
	gotB := waitValue(t, resChB, "caller B layout result")
	if gotB.err != nil || gotB.layout == nil {
		t.Fatalf("expected caller B to succeed after A canceled, got layout=%v err=%v", gotB.layout, gotB.err)
	}
	if calls.Load() != 1 {
		t.Fatalf("expected singleflight computeFn to run once, got %d", calls.Load())
	}

	// 再次同哈希请求直接命中单槽缓存。
	cached, err := cache.Compute(context.Background(), input)
	if err != nil || cached != gotB.layout {
		t.Fatalf("expected cache hit returning same pointer")
	}
	if calls.Load() != 1 {
		t.Fatalf("expected cache hit without recompute, got calls=%d", calls.Load())
	}

	// 2. 验证全部等待者均取消时，底层共享计算会被及时取消。
	cache2 := NewUniverseCache()
	started2 := make(chan struct{})
	workCanceled := make(chan struct{})
	cache2.computeFn = func(ctx context.Context, in UniverseInput) (*UniverseLayout, error) {
		close(started2)
		<-ctx.Done()
		close(workCanceled)
		return nil, ctx.Err()
	}
	ctxOnly, cancelOnly := context.WithCancel(context.Background())
	errOnly := make(chan error, 1)
	go func() {
		_, err := cache2.Compute(ctxOnly, input)
		errOnly <- err
	}()
	waitClosed(t, started2, "cache2 computeFn start")
	cancelOnly()
	if err := waitValue(t, errOnly, "sole caller cancellation"); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
	waitClosed(t, workCanceled, "shared workCtx cancellation")
}

func TestComputeUniverse_PlanetAngularSpeedsHaveRandomVariation(t *testing.T) {
	in := buildRichUniverseInput()
	res, err := ComputeUniverse(context.Background(), in)
	if err != nil {
		t.Fatalf("ComputeUniverse failed: %v", err)
	}

	uniqueAbsSpeeds := make(map[float64]struct{}, len(res.Planets))
	distinctOrbits := make(map[string]struct{}, len(res.Planets))
	var (
		hasPos, hasNeg        bool
		hugePrograde, hugeRet = 0, 0
		hugeMainSpin          = 1.0 // FNV-1a("tag-huge:star-spin") = 0x0a775884 (even)
		minAll, maxAll        = math.MaxFloat64, 0.0
		minP, maxP            = math.MaxFloat64, 0.0
		pCount                = 0
	)
	for _, p := range res.Planets {
		w := p.Orbit.AngularSpeed
		absW := math.Abs(w)
		if absW < 1e-4 {
			t.Fatalf("planet %s angular speed magnitude too small: %f", p.ResourceID, w)
		}
		if w > 0 {
			hasPos = true
		} else {
			hasNeg = true
		}
		if absW < minAll {
			minAll = absW
		}
		if absW > maxAll {
			maxAll = absW
		}
		linV := absW * p.Orbit.SemiMajor
		if p.Orbit.Kind == OrbitKindExclusive {
			if absW > 0.16+1e-6 || linV > 28.0+1e-6 {
				t.Fatalf("S-type planet %s exceeded cap: |w|=%f linV=%f (a=%f)", p.ResourceID, absW, linV, p.Orbit.SemiMajor)
			}
			if len(p.StarIDs) == 1 && p.StarIDs[0] == "tag-huge" {
				if w*hugeMainSpin > 0 {
					hugePrograde++
				} else {
					hugeRet++
				}
			}
		} else {
			pCount++
			if absW < minP {
				minP = absW
			}
			if absW > maxP {
				maxP = absW
			}
			if absW > 0.060+1e-6 || linV > 24.0+1e-6 {
				t.Fatalf("P-type planet %s exceeded cap: |w|=%f linV=%f (a=%f)", p.ResourceID, absW, linV, p.Orbit.SemiMajor)
			}
		}
		uniqueAbsSpeeds[absW] = struct{}{}
		owner := fmt.Sprintf("sys:%d", p.SystemID)
		if p.Orbit.Kind == OrbitKindExclusive && len(p.StarIDs) > 0 {
			owner = "star:" + p.StarIDs[0]
		}
		distinctOrbits[fmt.Sprintf("%s:%s:%.2f:%.2f:%.2f:%.4f", p.Orbit.Kind, owner, p.Orbit.SemiMajor, p.Orbit.SemiMinor, p.Orbit.FocusShift, p.Orbit.Rotation)] = struct{}{}
	}
	if !hasPos || !hasNeg {
		t.Fatalf("expected both prograde/retrograde (positive and negative) orbital directions, hasPos=%v hasNeg=%v", hasPos, hasNeg)
	}
	// 允许同轨多行星共享角速度，但所有独立轨道环仍需保持丰富的三档速度差异
	if len(distinctOrbits) >= len(res.Planets) {
		t.Fatalf("expected co-orbital packing to reduce distinct orbits below planet count (%d vs %d)", len(distinctOrbits), len(res.Planets))
	}
	if len(uniqueAbsSpeeds) < len(distinctOrbits)-2 {
		t.Fatalf("expected diverse angular speeds across distinct orbits, got %d unique out of %d orbits", len(uniqueAbsSpeeds), len(distinctOrbits))
	}
	if maxAll/minAll < 3.5 {
		t.Fatalf("expected strong overall speed spread >= 3.5x, got %.2fx (min=%f max=%f)", maxAll/minAll, minAll, maxAll)
	}
	// 单盘内（tag-huge 40 颗 S 型行星）需同时体现“多数顺盘 + 少数捕获逆行”
	if hugePrograde <= hugeRet || hugeRet == 0 {
		t.Fatalf("expected tag-huge disk to have majority prograde and minority retrograde, got prograde=%d retrograde=%d", hugePrograde, hugeRet)
	}
	if pCount < 2 {
		t.Fatalf("expected >= 2 P-type planets in rich fixture, got %d", pCount)
	}
	if maxP/minP < 3.5 {
		t.Fatalf("expected strong P-type speed spread >= 3.5x, got %.2fx (min=%f max=%f)", maxP/minP, minP, maxP)
	}
}

func TestComputeUniverse_CosmologyRotationAndMultiRingComets(t *testing.T) {
	rich, err := ComputeUniverse(context.Background(), buildRichUniverseInput())
	if err != nil {
		t.Fatalf("ComputeUniverse(rich) failed: %v", err)
	}
	if rich.GalacticAngularSpeed >= 0 {
		t.Fatalf("expected negative (trailing spiral) galactic angular speed, got %f", rich.GalacticAngularSpeed)
	}
	for _, sys := range rich.Systems {
		if sys.AngularSpeed != rich.GalacticAngularSpeed {
			t.Fatalf("system %d angular speed %f != galactic %f", sys.ID, sys.AngularSpeed, rich.GalacticAngularSpeed)
		}
	}

	// 专用纯彗星夹具：90 颗无标签资源触发 >= 3 环，验证逐环较差自转、尾迹朝向与长时零重叠
	cometRes := make([]ResourceInput, 90)
	for i := range cometRes {
		cometRes[i] = ResourceInput{
			ResourceID: fmt.Sprintf("comet-%03d", i+1),
			CreatedAt:  int64(1700000000 + i),
		}
	}
	res, err := ComputeUniverse(context.Background(), UniverseInput{Resources: cometRes})
	if err != nil {
		t.Fatalf("ComputeUniverse(comets) failed: %v", err)
	}
	if len(res.Comets) != 90 {
		t.Fatalf("expected 90 comets, got %d", len(res.Comets))
	}

	cometInnerR := res.SystemsEnvelopeRadius + cometBeltMargin
	ringSpeed := make(map[int]float64)
	for _, c := range res.Comets {
		if c.AngularSpeed >= 0 {
			t.Fatalf("comet %s expected negative angular speed (matching galaxy), got %f", c.ResourceID, c.AngularSpeed)
		}
		wantTail := c.InitialAngle + math.Pi*0.22
		if math.Abs(c.TailAngle-wantTail) > 1e-9 {
			t.Fatalf("comet %s tailAngle=%f, want %f", c.ResourceID, c.TailAngle, wantTail)
		}
		ringIdx := int(math.Round((c.OrbitRadius - cometInnerR) / cometRingStep))
		if prev, ok := ringSpeed[ringIdx]; ok {
			if prev != c.AngularSpeed {
				t.Fatalf("comets on same ring %d must share angular speed (%f != %f)", ringIdx, prev, c.AngularSpeed)
			}
		} else {
			ringSpeed[ringIdx] = c.AngularSpeed
		}
	}

	rings := make([]int, 0, len(ringSpeed))
	for r := range ringSpeed {
		rings = append(rings, r)
	}
	sort.Ints(rings)
	if len(rings) < 3 {
		t.Fatalf("expected >= 3 comet rings, got %d (%v)", len(rings), rings)
	}
	for i := 1; i < len(rings); i++ {
		if math.Abs(ringSpeed[rings[i]]) >= math.Abs(ringSpeed[rings[i-1]]) {
			t.Fatalf("expected outer comet ring %d (|w|=%f) slower than inner ring %d (|w|=%f)",
				rings[i], math.Abs(ringSpeed[rings[i]]), rings[i-1], math.Abs(ringSpeed[rings[i-1]]))
		}
	}

	// 长时（含 t=5000 跨环超车）零重叠与包围盒不变式
	for _, tSec := range []float64{0, 17.5, 142.0, 999.0, 5000.0} {
		xs := make([]float64, len(res.Comets))
		ys := make([]float64, len(res.Comets))
		for i, c := range res.Comets {
			ang := c.InitialAngle + c.AngularSpeed*tSec
			xs[i] = math.Cos(ang) * c.OrbitRadius
			ys[i] = math.Sin(ang) * c.OrbitRadius
			if xs[i]-c.Radius < res.Bounds.MinX || xs[i]+c.Radius > res.Bounds.MaxX ||
				ys[i]-c.Radius < res.Bounds.MinY || ys[i]+c.Radius > res.Bounds.MaxY {
				t.Fatalf("t=%.1f comet %s out of bounds", tSec, c.ResourceID)
			}
		}
		for i := 0; i < len(res.Comets); i++ {
			for j := i + 1; j < len(res.Comets); j++ {
				d := math.Hypot(xs[i]-xs[j], ys[i]-ys[j])
				if d < res.Comets[i].Radius+res.Comets[j].Radius-0.5 {
					t.Fatalf("t=%.1f overlap between comets %s and %s: dist=%.2f", tSec, res.Comets[i].ResourceID, res.Comets[j].ResourceID, d)
				}
			}
		}
	}
}

func rotate2D(x, y, ang float64) (float64, float64) {
	if ang == 0 {
		return x, y
	}
	cosA, sinA := math.Cos(ang), math.Sin(ang)
	return x*cosA - y*sinA, x*sinA + y*cosA
}

func solveKeplerEccentricAnomalyForTest(meanAnomaly, ecc float64) float64 {
	if ecc == 0 {
		return meanAnomaly
	}
	e := clampFloat(ecc, -0.95, 0.95)
	twoPi := 2 * math.Pi
	m := meanAnomaly - twoPi*math.Round(meanAnomaly/twoPi)
	E := m
	for i := 0; i < 4; i++ {
		f := E + e*math.Sin(E) - m
		fp := 1 + e*math.Cos(E)
		E -= f / fp
	}
	return E
}

func TestComputeUniverse_MultiStarCoreRotationAndKeplerInvariants(t *testing.T) {
	rich, err := ComputeUniverse(context.Background(), buildRichUniverseInput())
	if err != nil {
		t.Fatalf("ComputeUniverse(rich) failed: %v", err)
	}

	starByID := make(map[string]StarLayout, len(rich.Stars))
	for _, s := range rich.Stars {
		starByID[s.TagID] = s
	}
	minPInnerBySys := make(map[int]float64)
	for _, p := range rich.Planets {
		if p.Orbit.Kind != OrbitKindShared {
			continue
		}
		inner := p.Orbit.SemiMinor - p.Radius
		if prev, ok := minPInnerBySys[p.SystemID]; !ok || inner < prev {
			minPInnerBySys[p.SystemID] = inner
		}
	}

	multiCount := 0
	singleCount := 0
	for _, sys := range rich.Systems {
		if !sys.MultiStar {
			singleCount++
			if sys.CoreAngularSpeed != 0 {
				t.Fatalf("single-star system %d expected CoreAngularSpeed=0, got %f", sys.ID, sys.CoreAngularSpeed)
			}
			continue
		}
		multiCount++
		absW := math.Abs(sys.CoreAngularSpeed)
		if absW < coreMinAngularSpeed-1e-9 || absW > coreMaxAngularSpeed+1e-9 {
			t.Fatalf("multi-star system %d CoreAngularSpeed=%f out of [%f, %f]", sys.ID, sys.CoreAngularSpeed, coreMinAngularSpeed, coreMaxAngularSpeed)
		}

		// 验证多星系统主旋向与独立计算的预期系统盘旋向一致
		minTagID := sys.StarIDs[0]
		for _, tid := range sys.StarIDs[1:] {
			if tid < minTagID {
				minTagID = tid
			}
		}
		expectedSpinByMinTag := map[string]float64{
			"tag-canvas": 1.0, // FNV-1a("tag-canvas:system-spin") = 0x98029b60 (even)
			"tag-go":     1.0, // FNV-1a("tag-go:system-spin") = 0xe1db1b5e (even)
		}
		wantSpin, ok := expectedSpinByMinTag[minTagID]
		if !ok {
			t.Fatalf("unexpected multi-star minTagID %q in fixture", minTagID)
		}
		if sys.CoreAngularSpeed*wantSpin <= 0 {
			t.Fatalf("multi-star system %d CoreAngularSpeed=%f does not match expected spin=%f", sys.ID, sys.CoreAngularSpeed, wantSpin)
		}

		// 验证任意时刻多星刚体互绕：恒星间距恒定且包络严格保持在 P 型内边界与系统包络内
		pInner, hasP := minPInnerBySys[sys.ID]
		for _, tSec := range []float64{12.5, 137.0, 2500.0} {
			ang := sys.CoreAngularSpeed * tSec
			for _, sid := range sys.StarIDs {
				st := starByID[sid]
				rx, ry := rotate2D(st.LocalX, st.LocalY, ang)
				extent := math.Hypot(rx, ry) + st.EnvelopeRadius
				if extent > sys.BoundingRadius+1e-6 {
					t.Fatalf("system %d star %s rotated extent %.3f exceeds BoundingRadius %.3f at t=%.1f", sys.ID, sid, extent, sys.BoundingRadius, tSec)
				}
				if hasP && extent >= pInner {
					t.Fatalf("system %d star %s rotated extent %.3f violates P-type inner boundary %.3f at t=%.1f", sys.ID, sid, extent, pInner, tSec)
				}
			}
		}
		for i := 0; i < len(sys.StarIDs); i++ {
			for j := i + 1; j < len(sys.StarIDs); j++ {
				sa := starByID[sys.StarIDs[i]]
				sb := starByID[sys.StarIDs[j]]
				d0 := math.Hypot(sa.LocalX-sb.LocalX, sa.LocalY-sb.LocalY)
				for _, tSec := range []float64{12.5, 137.0, 2500.0} {
					ang := sys.CoreAngularSpeed * tSec
					ax, ay := rotate2D(sa.LocalX, sa.LocalY, ang)
					bx, by := rotate2D(sb.LocalX, sb.LocalY, ang)
					dt := math.Hypot(ax-bx, ay-by)
					if math.Abs(dt-d0) > 1e-9 {
						t.Fatalf("system %d stars %s-%s distance drifted at t=%.1f: %.9f vs %.9f", sys.ID, sa.TagID, sb.TagID, tSec, dt, d0)
					}
				}
			}
		}
	}
	if multiCount < 2 || singleCount < 2 {
		t.Fatalf("expected >=2 multi-star and >=2 single-star systems, got multi=%d single=%d", multiCount, singleCount)
	}

	// 验证负旋向多星系统（FNV-1a("tag-a:system-spin") = 0x3152d7ab, odd -> -1.0），防止旋向退化为恒正
	negRes, err := ComputeUniverse(context.Background(), UniverseInput{
		Stars: []StarInput{{TagID: "tag-a"}, {TagID: "tag-b"}},
		Resources: []ResourceInput{
			{ResourceID: "ab-1", CreatedAt: 100, TagIDs: []string{"tag-a", "tag-b"}},
		},
	})
	if err != nil {
		t.Fatalf("ComputeUniverse(negSpin) failed: %v", err)
	}
	if len(negRes.Systems) != 1 || negRes.Systems[0].CoreAngularSpeed >= 0 {
		t.Fatalf("expected negative CoreAngularSpeed for tag-a multi-star system, got %+v", negRes.Systems)
	}

	// 验证星核越大互绕角速度单调不增
	if math.Abs(coreMutualAngularSpeed(600, 1)) >= math.Abs(coreMutualAngularSpeed(300, 1)) {
		t.Fatalf("expected larger innerCoreR to rotate slower than smaller innerCoreR")
	}
}
