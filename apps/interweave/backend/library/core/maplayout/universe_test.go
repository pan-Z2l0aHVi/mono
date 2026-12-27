package maplayout

import (
	"context"
	"errors"
	"fmt"
	"math"
	"math/rand"
	"sync/atomic"
	"testing"
	"time"
)

const (
	// 与前端 metrics.ts computeMicroPlanetRingMetrics 保持同步：
	// S 型 = 7.5*0.92 + 2.4 = 9.3；P 型 = 8.0*0.92 + 2.8 = 10.16。
	testSMicroOuterR = 9.3
	testPMicroOuterR = 10.16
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

	// 3. 验证全量独立椭圆轨道特性：1 行星独占 1 轨，不共轨；且近恒星轨道间距大于远轨道间距。
	type orbitGroupKey struct {
		kind     OrbitKind
		owner    string
		semiMaj  int64
		semiMin  int64
		focus    int64
		rotation int64
	}
	orbitSet := make(map[orbitGroupKey]string, len(res.Planets))
	hugeOrbits := make([]OrbitParams, 0, 40)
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
		if prev, exists := orbitSet[key]; exists {
			t.Fatalf("expected every planet to have an independent orbit, but %s and %s share %+v", prev, p.ResourceID, key)
		}
		orbitSet[key] = p.ResourceID
		if p.Orbit.Kind == OrbitKindExclusive && len(p.StarIDs) > 0 && p.StarIDs[0] == "tag-huge" {
			hugeOrbits = append(hugeOrbits, p.Orbit)
		}
	}
	if len(hugeOrbits) >= 12 {
		innerGap := hugeOrbits[1].SemiMajor - hugeOrbits[0].SemiMajor
		outerGap := hugeOrbits[len(hugeOrbits)-1].SemiMajor - hugeOrbits[len(hugeOrbits)-2].SemiMajor
		if outerGap >= innerGap {
			t.Fatalf("expected outer orbits to be more compact than inner orbits: innerGap=%.2f outerGap=%.2f", innerGap, outerGap)
		}
	}

	// 4. 在 t=0 及未来任意公转时刻，恒星与 S/P 行星按本体外环安全半径保持零碰撞、跨星系不重叠且落入 Bounds 内。
	type body struct {
		id   string
		x    float64
		y    float64
		r    float64
		visR float64
		sys  int
		star bool
	}
	sysByID := make(map[int]StarSystemLayout, len(res.Systems))
	for _, sys := range res.Systems {
		sysByID[sys.ID] = sys
	}
	for _, tSec := range []float64{0, 17.5, 142.0, 999.0, 5000.0} {
		bodies := make([]body, 0, len(res.Stars)+len(res.Planets)+len(res.Comets))
		sysPos, nodePos, starPos := hierarchyPositionsAt(res, tSec)
		for _, s := range res.Stars {
			sp := starPos[s.TagID]
			sx, sy := sp[0], sp[1]
			bodies = append(bodies, body{id: s.TagID, x: sx, y: sy, r: s.Radius, visR: s.Radius * starVisualHaloFactor, sys: s.SystemID, star: true})
		}
		for _, p := range res.Planets {
			var theta float64
			if p.Orbit.Kind == OrbitKindExclusive && p.Orbit.SemiMajor > 0 && math.Abs(p.Orbit.FocusShift) > 1e-6 {
				e := p.Orbit.FocusShift / p.Orbit.SemiMajor
				m0 := p.Orbit.InitialPhase + e*math.Sin(p.Orbit.InitialPhase)
				theta = solveKeplerEccentricAnomaly(m0+p.Orbit.AngularSpeed*tSec, e)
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
				if np, ok := nodePos[p.AnchorNodeID]; ok {
					origin = np
				} else {
					origin = sysPos[p.SystemID]
				}
			}
			px, py := origin[0]+lx, origin[1]+ly
			visR := testSMicroOuterR
			if p.Shared {
				visR = testPMicroOuterR
			}
			bodies = append(bodies, body{id: p.ResourceID, x: px, y: py, r: p.Radius, visR: visR, sys: p.SystemID})
		}
		// 跨星系包围圆两两零重叠
		for i := 0; i < len(res.Systems); i++ {
			for j := i + 1; j < len(res.Systems); j++ {
				sa, sb := res.Systems[i], res.Systems[j]
				pa, pb := sysPos[sa.ID], sysPos[sb.ID]
				if d := math.Hypot(pa[0]-pb[0], pa[1]-pb[1]); d < sa.BoundingRadius+sb.BoundingRadius {
					t.Fatalf("t=%.1f systems %d and %d overlap: dist=%.2f < sumR=%.2f", tSec, sa.ID, sb.ID, d, sa.BoundingRadius+sb.BoundingRadius)
				}
			}
		}
		// 恒星之间、同星系内行星之间全时刻严格零碰撞且全部天体不越界
		for i := 0; i < len(bodies); i++ {
			b := bodies[i]
			if b.x-b.visR < res.Bounds.MinX || b.x+b.visR > res.Bounds.MaxX || b.y-b.visR < res.Bounds.MinY || b.y+b.visR > res.Bounds.MaxY {
				t.Fatalf("t=%.1f body %s (%f,%f visR=%f) out of bounds %+v", tSec, b.id, b.x, b.y, b.visR, res.Bounds)
			}
			for j := i + 1; j < len(bodies); j++ {
				if bodies[i].sys != bodies[j].sys && !(bodies[i].star && bodies[j].star) {
					continue
				}
				d := math.Hypot(bodies[i].x-bodies[j].x, bodies[i].y-bodies[j].y)
				minSafe := bodies[i].visR + bodies[j].visR + 1.0
				if d < minSafe {
					t.Fatalf("t=%.1f collision between %s and %s: dist=%.2f < %.2f",
						tSec, bodies[i].id, bodies[j].id, d, minSafe)
				}
			}
		}

		// 彗星：全时刻落入全宇宙包围盒；t=0 静态画面与全部恒星、S/P 行星及其他彗星保持最小净空
		cometBodies := make([]body, 0, len(res.Comets))
		for _, c := range res.Comets {
			e := c.Orbit.FocusShift / c.Orbit.SemiMajor
			m0 := c.Orbit.InitialPhase + e*math.Sin(c.Orbit.InitialPhase)
			theta := solveKeplerEccentricAnomaly(m0+c.Orbit.AngularSpeed*tSec, e)
			ex := c.Orbit.FocusShift + math.Cos(theta)*c.Orbit.SemiMajor
			ey := math.Sin(theta) * c.Orbit.SemiMinor
			cosR, sinR := math.Cos(c.Orbit.Rotation), math.Sin(c.Orbit.Rotation)
			cx, cy := ex*cosR-ey*sinR, ex*sinR+ey*cosR
			if cx-cometVisualRadius < res.Bounds.MinX || cx+cometVisualRadius > res.Bounds.MaxX ||
				cy-cometVisualRadius < res.Bounds.MinY || cy+cometVisualRadius > res.Bounds.MaxY {
				t.Fatalf("t=%.1f comet %s (%f,%f) out of bounds %+v", tSec, c.ResourceID, cx, cy, res.Bounds)
			}
			cometBodies = append(cometBodies, body{id: c.ResourceID, x: cx, y: cy, r: c.Radius, visR: cometVisualRadius})
		}
		if tSec == 0 {
			for i, cb := range cometBodies {
				for _, ob := range bodies {
					d := math.Hypot(cb.x-ob.x, cb.y-ob.y)
					minSafe := cb.visR + ob.visR + minBodyClearance - 0.5
					if d < minSafe {
						t.Fatalf("t=0 comet %s overlaps %s: dist=%.2f < %.2f", cb.id, ob.id, d, minSafe)
					}
				}
				for j := i + 1; j < len(cometBodies); j++ {
					d := math.Hypot(cb.x-cometBodies[j].x, cb.y-cometBodies[j].y)
					minSafe := cb.visR + cometBodies[j].visR + minBodyClearance - 0.5
					if d < minSafe {
						t.Fatalf("t=0 comet %s overlaps comet %s: dist=%.2f < %.2f", cb.id, cometBodies[j].id, d, minSafe)
					}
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
		hasPos, hasNeg bool
		minAll, maxAll = math.MaxFloat64, 0.0
		pCount         = 0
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
			if absW > sTypeOrbitSpeed.maxOmega+1e-6 || linV > sTypeOrbitSpeed.maxLinearV+1e-6 {
				t.Fatalf("S-type planet %s exceeded cap: |w|=%f linV=%f (a=%f)", p.ResourceID, absW, linV, p.Orbit.SemiMajor)
			}
		} else {
			pCount++
			if absW > pTypeOrbitSpeed.maxOmega+1e-6 || linV > pTypeOrbitSpeed.maxLinearV+1e-6 {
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
	// 全量独立轨道：每颗行星独占 1 条轨道且公转速度差异范围显著拉大
	if len(distinctOrbits) != len(res.Planets) {
		t.Fatalf("expected 1 independent orbit per planet, got %d distinct orbits for %d planets", len(distinctOrbits), len(res.Planets))
	}
	if len(uniqueAbsSpeeds) < len(distinctOrbits)-2 {
		t.Fatalf("expected diverse angular speeds across distinct orbits, got %d unique out of %d orbits", len(uniqueAbsSpeeds), len(distinctOrbits))
	}
	if maxAll <= math.Abs(res.GalacticAngularSpeed)*10 {
		t.Fatalf("expected planets to orbit significantly faster than slow galactic rotation, got maxPlanet=%f galactic=%f", maxAll, res.GalacticAngularSpeed)
	}
	if maxAll/minAll < 5.0 {
		t.Fatalf("expected enlarged speed spread >= 5.0x across independent orbits, got %.2fx (min=%f max=%f)", maxAll/minAll, minAll, maxAll)
	}
	if pCount < 2 {
		t.Fatalf("expected >= 2 P-type planets in rich fixture, got %d", pCount)
	}
}

func TestComputeUniverse_PlanetAngularSpeedsSpanTwentyFoldWithinEachSystem(t *testing.T) {
	res, err := ComputeUniverse(context.Background(), buildRichUniverseInput())
	if err != nil {
		t.Fatalf("ComputeUniverse failed: %v", err)
	}
	planetsBySystem := make(map[int][]PlanetLayout)
	multiPlanetSystems := 0
	for _, p := range res.Planets {
		planetsBySystem[p.SystemID] = append(planetsBySystem[p.SystemID], p)
	}
	for sysID, planets := range planetsBySystem {
		if len(planets) < 2 {
			continue
		}
		multiPlanetSystems++
		minAbs, maxAbs := math.MaxFloat64, 0.0
		for _, p := range planets {
			absW := math.Abs(p.Orbit.AngularSpeed)
			if absW < minAbs {
				minAbs = absW
			}
			if absW > maxAbs {
				maxAbs = absW
			}
		}
		ratio := maxAbs / minAbs
		if math.Abs(ratio-planetSystemSpeedSpread) > 1e-6 {
			t.Fatalf("system %d expected within-system speed spread %.1fx, got %.4fx (min=%f max=%f)",
				sysID, planetSystemSpeedSpread, ratio, minAbs, maxAbs)
		}
		// 同一时间窗内，最快行星公转圈数应恰为最慢行星的 20 倍。
		const windowSeconds = 10.0
		fastRevolutions := maxAbs * windowSeconds / (2 * math.Pi)
		slowRevolutions := minAbs * windowSeconds / (2 * math.Pi)
		if got := fastRevolutions / slowRevolutions; math.Abs(got-planetSystemSpeedSpread) > 1e-6 {
			t.Fatalf("system %d expected fastest planet to complete %.1fx more orbits than slowest, got %.4fx",
				sysID, planetSystemSpeedSpread, got)
		}
	}
	if multiPlanetSystems == 0 {
		t.Fatal("expected at least one multi-planet system in rich fixture")
	}
}

func TestComputeUniverse_CosmologyRotationAndEllipticalComets(t *testing.T) {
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

	// 验证高偏心率 e=0.72 下生产开普勒求解器残差 < 1e-12
	for step := -64; step <= 64; step++ {
		m := (float64(step) / 64.0) * math.Pi
		E := solveKeplerEccentricAnomaly(m, cometMaxEcc)
		wrappedM := m - 2*math.Pi*math.Round(m/(2*math.Pi))
		residual := math.Abs(E + cometMaxEcc*math.Sin(E) - wrappedM)
		if residual >= 1e-12 {
			t.Fatalf("kepler residual too large at e=%.2f m=%.4f: %e", cometMaxEcc, m, residual)
		}
	}

	// 验证富星系宇宙下彗星大椭圆、近星点线速度封顶、包围盒混合封顶与错落分布
	cometHasPos, cometHasNeg := false, false
	rotBuckets := make(map[int]struct{})
	maxBound := math.Max(math.Abs(rich.Bounds.MinX), math.Abs(rich.Bounds.MaxX))
	maxAllowedBound := rich.SystemsEnvelopeRadius + cometMaxExtraMargin + cometMaxCountExtraMargin + cometRadius + 80.0
	if maxBound > maxAllowedBound+1e-6 {
		t.Fatalf("universe bounds inflated beyond hybrid cap: maxBound=%.2f > %.2f (env=%.2f)", maxBound, maxAllowedBound, rich.SystemsEnvelopeRadius)
	}
	for _, c := range rich.Comets {
		if c.Orbit.Kind != OrbitKindComet || c.Orbit.SemiMajor <= 0 || c.Orbit.SemiMinor <= 0 {
			t.Fatalf("invalid comet orbit: %+v", c)
		}
		e := c.Orbit.FocusShift / c.Orbit.SemiMajor
		if e < cometFloorEcc-1e-6 || e > cometMaxEcc+1e-6 {
			t.Fatalf("comet %s eccentricity out of range: %.4f", c.ResourceID, e)
		}
		rPeri := c.Orbit.SemiMajor * (1 - e)
		if rPeri >= rich.SystemsEnvelopeRadius {
			t.Fatalf("comet %s perihelion %.2f expected to dip inside systems envelope %.2f", c.ResourceID, rPeri, rich.SystemsEnvelopeRadius)
		}
		periLinearV := c.Orbit.SemiMajor * math.Abs(c.Orbit.AngularSpeed) * math.Sqrt((1+e)/(1-e))
		if periLinearV > cometMaxPeriLinearV+1e-6 {
			t.Fatalf("comet %s perihelion linear speed %.2f exceeded cap %.2f", c.ResourceID, periLinearV, cometMaxPeriLinearV)
		}
		if c.Orbit.AngularSpeed > 0 {
			cometHasPos = true
		} else if c.Orbit.AngularSpeed < 0 {
			cometHasNeg = true
		}
		rotBuckets[int(math.Floor(c.Orbit.Rotation/(math.Pi/6)))] = struct{}{}

		// t=0 坐标与切线彗尾角严格匹配开普勒椭圆方程
		cosR, sinR := math.Cos(c.Orbit.Rotation), math.Sin(c.Orbit.Rotation)
		ex := c.Orbit.FocusShift + math.Cos(c.Orbit.InitialPhase)*c.Orbit.SemiMajor
		ey := math.Sin(c.Orbit.InitialPhase) * c.Orbit.SemiMinor
		wantX, wantY := ex*cosR-ey*sinR, ex*sinR+ey*cosR
		if math.Hypot(c.X-wantX, c.Y-wantY) > 1e-6 {
			t.Fatalf("comet %s initial (%.4f,%.4f) != ellipse (%.4f,%.4f)", c.ResourceID, c.X, c.Y, wantX, wantY)
		}
		wantTail := math.Atan2(c.Y, c.X)
		if math.Abs(c.TailAngle-wantTail) > 1e-9 {
			t.Fatalf("comet %s tailAngle=%.6f != radial anti-galactic %.6f", c.ResourceID, c.TailAngle, wantTail)
		}
	}
	if !cometHasPos || !cometHasNeg {
		t.Fatalf("expected comets to have both prograde and retrograde directions")
	}
	if len(rotBuckets) < 8 {
		t.Fatalf("expected comets to spread across >= 8 angular sectors, got %d", len(rotBuckets))
	}

	// 纯彗星退化边界：90 颗无标签资源无恒星，验证不退化、全时刻在包围盒内且 t=0 错落有致
	cometRes := make([]ResourceInput, 90)
	for i := range cometRes {
		cometRes[i] = ResourceInput{
			ResourceID: fmt.Sprintf("comet-%03d", i+1),
			CreatedAt:  int64(1700000000 + i),
		}
	}
	res, err := ComputeUniverse(context.Background(), UniverseInput{Resources: cometRes})
	if err != nil {
		t.Fatalf("ComputeUniverse(comets-only) failed: %v", err)
	}
	if len(res.Comets) != 90 {
		t.Fatalf("expected 90 comets, got %d", len(res.Comets))
	}
	for _, tSec := range []float64{0, 17.5, 142.0, 999.0} {
		for _, c := range res.Comets {
			e := c.Orbit.FocusShift / c.Orbit.SemiMajor
			m0 := c.Orbit.InitialPhase + e*math.Sin(c.Orbit.InitialPhase)
			theta := solveKeplerEccentricAnomaly(m0+c.Orbit.AngularSpeed*tSec, e)
			ex := c.Orbit.FocusShift + math.Cos(theta)*c.Orbit.SemiMajor
			ey := math.Sin(theta) * c.Orbit.SemiMinor
			cosR, sinR := math.Cos(c.Orbit.Rotation), math.Sin(c.Orbit.Rotation)
			x, y := ex*cosR-ey*sinR, ex*sinR+ey*cosR
			if x-c.Radius < res.Bounds.MinX || x+c.Radius > res.Bounds.MaxX ||
				y-c.Radius < res.Bounds.MinY || y+c.Radius > res.Bounds.MaxY {
				t.Fatalf("comets-only t=%.1f comet %s out of bounds", tSec, c.ResourceID)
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

// hierarchyPositionsAt 按与前端 kinematics 相同的递归拓扑求 t 秒时星系/节点/恒星世界坐标：
// 根节点跟随星系中心，子节点绕父节点以父节点角速度旋转，叶节点坐标即对应恒星位置。
func hierarchyPositionsAt(res *UniverseLayout, tSec float64) (
	sysPos map[int][2]float64,
	nodePos map[string][2]float64,
	starPos map[string][2]float64,
) {
	sysPos = make(map[int][2]float64, len(res.Systems))
	nodePos = make(map[string][2]float64, len(res.Nodes))
	starPos = make(map[string][2]float64, len(res.Stars))
	nodesBySys := make(map[int][]StarNodeLayout, len(res.Systems))
	for _, n := range res.Nodes {
		nodesBySys[n.SystemID] = append(nodesBySys[n.SystemID], n)
	}
	for _, sys := range res.Systems {
		ang := sys.InitialAngle + sys.AngularSpeed*tSec
		center := [2]float64{math.Cos(ang) * sys.OrbitRadius, math.Sin(ang) * sys.OrbitRadius}
		sysPos[sys.ID] = center
		nodes := nodesBySys[sys.ID]
		byID := make(map[string]StarNodeLayout, len(nodes))
		for _, n := range nodes {
			byID[n.ID] = n
		}
		var resolve func(id string) [2]float64
		resolve = func(id string) [2]float64 {
			if pos, ok := nodePos[id]; ok {
				return pos
			}
			n, ok := byID[id]
			if !ok || n.ParentID == "" {
				nodePos[id] = center
				return center
			}
			parent := byID[n.ParentID]
			pp := resolve(n.ParentID)
			rx, ry := rotate2D(n.LocalX, n.LocalY, parent.AngularSpeed*tSec)
			pos := [2]float64{pp[0] + rx, pp[1] + ry}
			nodePos[id] = pos
			return pos
		}
		for _, n := range nodes {
			pos := resolve(n.ID)
			if n.Kind == "leaf" {
				starPos[n.StarID] = pos
			}
		}
	}
	return sysPos, nodePos, starPos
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

		// 验证任意时刻层级互绕：节点/恒星坐标有限、叶节点与恒星同位，且恒星包络保持在系统 BoundingRadius 内。
		nodes := nodesForSystem(rich, sys.ID)
		for _, tSec := range []float64{12.5, 137.0, 2500.0} {
			sysPos, nodePos, starPos := hierarchyPositionsAt(rich, tSec)
			for _, sid := range sys.StarIDs {
				st := starByID[sid]
				sp := starPos[sid]
				if math.IsNaN(sp[0]) || math.IsNaN(sp[1]) || math.IsInf(sp[0], 0) || math.IsInf(sp[1], 0) {
					t.Fatalf("system %d star %s has non-finite position at t=%.1f: %v", sys.ID, sid, tSec, sp)
				}
				extent := math.Hypot(sp[0]-sysPos[sys.ID][0], sp[1]-sysPos[sys.ID][1]) + st.EnvelopeRadius
				if extent > sys.BoundingRadius+1e-6 {
					t.Fatalf("system %d star %s hierarchical extent %.3f exceeds BoundingRadius %.3f at t=%.1f", sys.ID, sid, extent, sys.BoundingRadius, tSec)
				}
			}
			for _, n := range nodes {
				if n.Kind != "leaf" {
					continue
				}
				np := nodePos[n.ID]
				sp := starPos[n.StarID]
				if np != sp {
					t.Fatalf("system %d leaf node %s (%v) != star %s (%v) at t=%.1f", sys.ID, n.ID, np, n.StarID, sp, tSec)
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

func TestHybridSpiral_C1ContinuityAndExactInverse(t *testing.T) {
	// 1) 验证拐点处 C¹ 连续（左右极限与左右一阶导数相等）
	const eps = 1e-6
	rLeft := spiralRadius(spiralKneeT - eps)
	rMid := spiralRadius(spiralKneeT)
	rRight := spiralRadius(spiralKneeT + eps)
	dLeft := (rMid - rLeft) / eps
	dRight := (rRight - rMid) / eps
	if math.Abs(dLeft-dRight) > 1e-2 {
		t.Fatalf("expected C1 continuity at spiralKneeT, dLeft=%f dRight=%f", dLeft, dRight)
	}

	// 2) 验证全定义域（含负 t、拐点、大 t）精确互逆
	for _, tv := range []float64{-1.4, -0.5, 0.0, 1.5, spiralKneeT, 5.0, 12.0, 30.0} {
		r := spiralRadius(tv)
		tBack := spiralTForRadius(r)
		if math.Abs(tBack-tv) > 1e-6 {
			t.Fatalf("spiralTForRadius(spiralRadius(%f)) = %f (r=%f)", tv, tBack, r)
		}
	}

	// 3) 验证外圈相邻旋臂径向间距恒定为 (2π/numSpiralArms) * spiralKneeSlope（当前参数下约 5997）
	expectedArmGap := (2.0 * math.Pi / float64(numSpiralArms)) * spiralKneeSlope
	actualGap := spiralRadius(15.0+2.0*math.Pi/float64(numSpiralArms)) - spiralRadius(15.0)
	if math.Abs(actualGap-expectedArmGap) > 1e-6 {
		t.Fatalf("outer arm gap mismatch: got %f want %f", actualGap, expectedArmGap)
	}
}

func TestEllipseFocusMinFactor_ExactClosedFormBound(t *testing.T) {
	cases := [][2]float64{
		{0.0, 0.84},
		{0.04, 0.84},
		{0.10, 0.86},
		{0.15, 0.90},
		{0.35, 0.85},
		{0.16, 0.96},
	}
	for _, tc := range cases {
		ecc, aspect := tc[0], tc[1]
		got := ellipseFocusMinFactor(ecc, aspect)
		brute := math.Inf(1)
		const n = 4000
		for i := 0; i < n; i++ {
			th := float64(i) * 2 * math.Pi / float64(n)
			dx := ecc + math.Cos(th)
			dy := aspect * math.Sin(th)
			d := math.Hypot(dx, dy)
			if d < brute {
				brute = d
			}
		}
		if math.Abs(got-brute) > 1e-5 {
			t.Fatalf("ellipseFocusMinFactor(%f, %f) = %f, brute=%f", ecc, aspect, got, brute)
		}
	}
}

func TestComputeUniverse_LargeScale100Systems1000Planets(t *testing.T) {
	var stars []StarInput
	var resources []ResourceInput
	resIdx := 0

	// 构造 20 个双星/三星多星系 + 80 个单星系 = 100 个星系，共 1000+ 行星
	for s := 0; s < 20; s++ {
		tA := fmt.Sprintf("ms-%02d-a", s)
		tB := fmt.Sprintf("ms-%02d-b", s)
		stars = append(stars, StarInput{TagID: tA}, StarInput{TagID: tB})
		for p := 0; p < 5; p++ {
			resIdx++
			resources = append(resources, ResourceInput{
				ResourceID: fmt.Sprintf("res-%04d", resIdx),
				CreatedAt:  int64(resIdx * 10),
				TagIDs:     []string{tA, tB},
			})
		}
		for p := 0; p < 5; p++ {
			resIdx++
			resources = append(resources, ResourceInput{
				ResourceID: fmt.Sprintf("res-%04d", resIdx),
				CreatedAt:  int64(resIdx * 10),
				TagIDs:     []string{tA},
			})
		}
		for p := 0; p < 5; p++ {
			resIdx++
			resources = append(resources, ResourceInput{
				ResourceID: fmt.Sprintf("res-%04d", resIdx),
				CreatedAt:  int64(resIdx * 10),
				TagIDs:     []string{tB},
			})
		}
	}
	for s := 0; s < 80; s++ {
		tid := fmt.Sprintf("ss-%03d", s)
		stars = append(stars, StarInput{TagID: tid})
		for p := 0; p < 9; p++ {
			resIdx++
			resources = append(resources, ResourceInput{
				ResourceID: fmt.Sprintf("res-%04d", resIdx),
				CreatedAt:  int64(resIdx * 10),
				TagIDs:     []string{tid},
			})
		}
	}

	out, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
	if err != nil {
		t.Fatalf("ComputeUniverse(100 systems) failed: %v", err)
	}
	if len(out.Systems) != 100 {
		t.Fatalf("expected 100 systems, got %d", len(out.Systems))
	}
	if len(out.Planets) < 1000 {
		t.Fatalf("expected >= 1000 planets, got %d", len(out.Planets))
	}

	// 验证星系两两无重叠
	for i := 0; i < len(out.Systems); i++ {
		for j := i + 1; j < len(out.Systems); j++ {
			a, b := out.Systems[i], out.Systems[j]
			d := math.Hypot(a.CenterX-b.CenterX, a.CenterY-b.CenterY)
			if d < a.BoundingRadius+b.BoundingRadius {
				t.Fatalf("systems %d and %d overlap: dist=%f < sumR=%f", a.ID, b.ID, d, a.BoundingRadius+b.BoundingRadius)
			}
		}
	}

	// 验证同星系内每颗专属行星拥有独立轨道，且相邻轨道满足变间距最小本体净空（>= sOrbitFarGap）
	byStar := make(map[string][]PlanetLayout)
	for _, pl := range out.Planets {
		if !pl.Shared && len(pl.StarIDs) == 1 {
			byStar[pl.StarIDs[0]] = append(byStar[pl.StarIDs[0]], pl)
		}
	}
	for sid, pls := range byStar {
		for i := 0; i < len(pls); i++ {
			for j := i + 1; j < len(pls); j++ {
				o1, o2 := pls[i].Orbit, pls[j].Orbit
				d := minEllipsePairDistance(ellipseOrbit{a: o1.SemiMajor, b: o1.SemiMinor, f: o1.FocusShift, rot: o1.Rotation}, ellipseOrbit{a: o2.SemiMajor, b: o2.SemiMinor, f: o2.FocusShift, rot: o2.Rotation})
				if d < sOrbitFarGap-1.0 {
					t.Fatalf("star %s distinct orbits %d & %d too close: dist=%f < %f", sid, i, j, d, sOrbitFarGap)
				}
			}
		}
	}
}

func TestComputeUniverse_DenseMultiTagScale(t *testing.T) {
	rng := rand.New(rand.NewSource(42))
	const numTags = 50
	const numResources = 400
	stars := make([]StarInput, numTags)
	for i := 0; i < numTags; i++ {
		stars[i] = StarInput{TagID: fmt.Sprintf("tag-%02d", i)}
	}
	resources := make([]ResourceInput, numResources)
	for i := 0; i < numResources; i++ {
		k := 1 + rng.Intn(5)
		used := make(map[int]bool, k)
		tagIDs := make([]string, 0, k)
		for len(tagIDs) < k {
			idx := rng.Intn(numTags)
			if !used[idx] {
				used[idx] = true
				tagIDs = append(tagIDs, stars[idx].TagID)
			}
		}
		resources[i] = ResourceInput{
			ResourceID: fmt.Sprintf("res-%04d", i+1),
			CreatedAt:  int64(1700000000 + i),
			TagIDs:     tagIDs,
		}
	}

	t0 := time.Now()
	res, err := ComputeUniverse(context.Background(), UniverseInput{
		Stars:     stars,
		Resources: resources,
	})
	dur := time.Since(t0)
	if err != nil {
		t.Fatalf("ComputeUniverse failed: %v", err)
	}
	if dur > 2*time.Second {
		t.Fatalf("dense 50-tag 400-resource layout too slow: %v", dur)
	}

	spanX := res.Bounds.MaxX - res.Bounds.MinX
	spanY := res.Bounds.MaxY - res.Bounds.MinY
	if math.IsNaN(spanX) || math.IsInf(spanX, 0) || math.IsNaN(spanY) || math.IsInf(spanY, 0) {
		t.Fatalf("invalid bounds: %+v", res.Bounds)
	}
	// 层级树下多星系统以子树包络逐级外扩，50 星稠密系统实测 span≈1.4e5；保留余量继续拦截布局爆炸。
	if spanX > 200000 || spanY > 200000 {
		t.Fatalf("dense multi-tag layout exploded: bounds span=%.0fx%.0f envR=%.0f maxSpiralT=%.2f",
			spanX, spanY, res.SystemsEnvelopeRadius, res.MaxSpiralT)
	}

	// 验证全部恒星与行星坐标有限且在 t=0 严格无重叠
	for _, s := range res.Stars {
		if math.IsNaN(s.X) || math.IsNaN(s.Y) || math.IsInf(s.X, 0) || math.IsInf(s.Y, 0) {
			t.Fatalf("star %s has non-finite coords (%f, %f)", s.TagID, s.X, s.Y)
		}
	}
	for i := 0; i < len(res.Stars); i++ {
		for j := i + 1; j < len(res.Stars); j++ {
			sa, sb := res.Stars[i], res.Stars[j]
			d := math.Hypot(sa.X-sb.X, sa.Y-sb.Y)
			minD := sa.EnvelopeRadius + sb.EnvelopeRadius + hierarchyCorridor - 1.0
			if sa.SystemID == sb.SystemID && d < minD {
				t.Fatalf("stars %s and %s envelopes overlap: dist=%.2f < %.2f", sa.TagID, sb.TagID, d, minD)
			}
		}
	}
	for _, pl := range res.Planets {
		if math.IsNaN(pl.X) || math.IsNaN(pl.Y) || math.IsInf(pl.X, 0) || math.IsInf(pl.Y, 0) {
			t.Fatalf("planet %s has non-finite coords (%f, %f)", pl.ResourceID, pl.X, pl.Y)
		}
	}
	// 验证同一星系内任意两颗行星在 t=0 按微观外环半径严格无碰撞
	for i := 0; i < len(res.Planets); i++ {
		visI := testSMicroOuterR
		if res.Planets[i].Shared {
			visI = testPMicroOuterR
		}
		for j := i + 1; j < len(res.Planets); j++ {
			if res.Planets[i].SystemID != res.Planets[j].SystemID {
				continue
			}
			visJ := testSMicroOuterR
			if res.Planets[j].Shared {
				visJ = testPMicroOuterR
			}
			d := math.Hypot(res.Planets[i].X-res.Planets[j].X, res.Planets[i].Y-res.Planets[j].Y)
			minSafe := visI + visJ + 1.0
			if d < minSafe {
				t.Fatalf("t=0 planets %s and %s collide: dist=%.2f < %.2f", res.Planets[i].ResourceID, res.Planets[j].ResourceID, d, minSafe)
			}
		}
	}
	t.Logf("dense 50-tag 400-resource layout: dur=%v systems=%d bounds=%.0fx%.0f envR=%.0f maxT=%.2f",
		dur, len(res.Systems), spanX, spanY, res.SystemsEnvelopeRadius, res.MaxSpiralT)
}
