package maplayout

import (
	"context"
	"errors"
	"fmt"
	"math"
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

	// 3. 在 t=0 及未来任意公转时刻，全宇宙所有天体零重叠且均落入 Bounds 内。
	type body struct {
		id string
		x  float64
		y  float64
		r  float64
	}
	for _, tSec := range []float64{0, 17.5, 142.0, 999.0} {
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
			sx, sy := sc[0]+s.LocalX, sc[1]+s.LocalY
			starPos[s.TagID] = [2]float64{sx, sy}
			bodies = append(bodies, body{id: s.TagID, x: sx, y: sy, r: s.Radius})
		}
		for _, p := range res.Planets {
			theta := p.Orbit.InitialPhase + p.Orbit.AngularSpeed*tSec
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
			bodies = append(bodies, body{id: p.ResourceID, x: px, y: py, r: p.Radius})
		}
		for _, c := range res.Comets {
			ang := c.InitialAngle + c.AngularSpeed*tSec
			cx, cy := math.Cos(ang)*c.OrbitRadius, math.Sin(ang)*c.OrbitRadius
			bodies = append(bodies, body{id: c.ResourceID, x: cx, y: cy, r: c.Radius})
		}

		for i := 0; i < len(bodies); i++ {
			b := bodies[i]
			if b.x-b.r < res.Bounds.MinX || b.x+b.r > res.Bounds.MaxX || b.y-b.r < res.Bounds.MinY || b.y+b.r > res.Bounds.MaxY {
				t.Fatalf("t=%.1f body %s (%f,%f r=%f) out of bounds %+v", tSec, b.id, b.x, b.y, b.r, res.Bounds)
			}
			for j := i + 1; j < len(bodies); j++ {
				d := math.Hypot(bodies[i].x-bodies[j].x, bodies[i].y-bodies[j].y)
				if d < bodies[i].r+bodies[j].r-0.5 {
					t.Fatalf("t=%.1f overlap between %s and %s: dist=%.2f < r1+r2=%.2f",
						tSec, bodies[i].id, bodies[j].id, d, bodies[i].r+bodies[j].r)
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

	uniqueSpeeds := make(map[float64]struct{}, len(res.Planets))
	for _, p := range res.Planets {
		if p.Orbit.AngularSpeed <= 0 {
			t.Fatalf("planet %s expected positive angular speed, got %f", p.ResourceID, p.Orbit.AngularSpeed)
		}
		uniqueSpeeds[p.Orbit.AngularSpeed] = struct{}{}
	}
	// 98 颗行星在加入确定性速度差异倍率后，绝不应出现大量行星因轨道钳制而共享同一角速度
	if len(uniqueSpeeds) < len(res.Planets)-2 {
		t.Fatalf("expected diverse planet angular speeds, got %d unique out of %d planets", len(uniqueSpeeds), len(res.Planets))
	}
}
