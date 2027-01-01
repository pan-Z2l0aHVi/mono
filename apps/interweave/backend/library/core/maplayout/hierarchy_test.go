package maplayout

import (
	"context"
	"fmt"
	"math"
	"math/rand"
	"sort"
	"testing"
	"time"
)

func tagList(n int) []string {
	out := make([]string, n)
	for i := range out {
		out[i] = fmt.Sprintf("tag-%04d", i)
	}
	return out
}

func exclusiveStarInput(tags []string, perStar int) ([]StarInput, []ResourceInput) {
	stars := make([]StarInput, len(tags))
	for i, tag := range tags {
		stars[i] = StarInput{TagID: tag}
	}
	resources := make([]ResourceInput, 0, len(tags)*perStar)
	seq := 0
	for _, tag := range tags {
		for j := 0; j < perStar; j++ {
			seq++
			resources = append(resources, ResourceInput{
				ResourceID: fmt.Sprintf("res-s-%06d", seq),
				CreatedAt:  int64(1700000000 + seq),
				TagIDs:     []string{tag},
			})
		}
	}
	return stars, resources
}

func addShared(resources []ResourceInput, id string, createdAt int64, tags ...string) []ResourceInput {
	return append(resources, ResourceInput{
		ResourceID: id,
		CreatedAt:  createdAt,
		TagIDs:     append([]string(nil), tags...),
	})
}

func nodesByID(nodes []StarNodeLayout) map[string]StarNodeLayout {
	out := make(map[string]StarNodeLayout, len(nodes))
	for _, node := range nodes {
		out[node.ID] = node
	}
	return out
}

func ancestorPath(byID map[string]StarNodeLayout, nodeID string) []string {
	var path []string
	cursor := nodeID
	for cursor != "" {
		node, ok := byID[cursor]
		if !ok {
			break
		}
		path = append(path, node.ID)
		cursor = node.ParentID
	}
	return path
}

func lcaTestNode(byID map[string]StarNodeLayout, a, b string) string {
	pa := ancestorPath(byID, a)
	pb := ancestorPath(byID, b)
	// ancestorPath 返回 leaf→root，比较公共前缀需反转为 root→leaf。
	for i, j := 0, len(pa)-1; i < j; i, j = i+1, j-1 {
		pa[i], pa[j] = pa[j], pa[i]
	}
	for i, j := 0, len(pb)-1; i < j; i, j = i+1, j-1 {
		pb[i], pb[j] = pb[j], pb[i]
	}
	lca := ""
	for i := 0; i < len(pa) && i < len(pb); i++ {
		if pa[i] != pb[i] {
			break
		}
		lca = pa[i]
	}
	return lca
}

func findSystemWithStars(res *UniverseLayout, minStars int) StarSystemLayout {
	for _, sys := range res.Systems {
		if len(sys.StarIDs) >= minStars {
			return sys
		}
	}
	return StarSystemLayout{}
}

func TestHierarchyBalancedTreeMassAndDepthContrastSpeeds(t *testing.T) {
	tags := tagList(8)
	stars, resources := exclusiveStarInput(tags, 2)
	// 相邻对 + 三元组 + 全体共享，保证 8 颗恒星进入同一连通系统且在各层级产生 LCA 行星。
	for i := 0; i+1 < len(tags); i++ {
		resources = addShared(resources, fmt.Sprintf("res-pair-%02d", i), int64(1800000000+i), tags[i], tags[i+1])
	}
	resources = addShared(resources, "res-triple", 1800000100, tags[0], tags[1], tags[2])
	resources = addShared(resources, "res-all", 1800000200, tags...)

	res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
	if err != nil {
		t.Fatalf("ComputeUniverse failed: %v", err)
	}
	sys := findSystemWithStars(res, 8)
	if sys.ID == 0 || len(sys.StarIDs) != 8 {
		t.Fatalf("expected one 8-star system, got %+v", sys)
	}
	var nodes []StarNodeLayout
	for _, node := range res.Nodes {
		if node.SystemID == sys.ID {
			nodes = append(nodes, node)
		}
	}
	if len(nodes) != 15 {
		t.Fatalf("expected 2*8-1=15 hierarchy nodes, got %d", len(nodes))
	}
	byID := nodesByID(nodes)
	if len(byID) != len(nodes) {
		t.Fatalf("node IDs are not unique")
	}
	starLeaf := make(map[string]string, len(res.Stars))
	for _, node := range nodes {
		if node.Kind == "leaf" {
			starLeaf[node.StarID] = node.ID
		}
	}
	if len(starLeaf) != 8 {
		t.Fatalf("expected 8 leaf nodes, got %d", len(starLeaf))
	}

	pCountByAnchor := make(map[string]int)
	for _, pl := range res.Planets {
		if pl.SystemID == sys.ID && pl.Shared {
			pCountByAnchor[pl.AnchorNodeID]++
		}
	}
	sCountByAnchor := make(map[string]int)
	for _, pl := range res.Planets {
		if pl.SystemID == sys.ID && !pl.Shared {
			sCountByAnchor[pl.AnchorNodeID]++
		}
	}

	// 树平衡：叶子深度差 ≤ 1，且所有内部节点左右子树结构完整。
	leafDepths := make([]int, 0, 8)
	heightByID := make(map[string]int, len(nodes))
	var walk func(nodeID string, depth int) int
	walk = func(nodeID string, depth int) int {
		node := byID[nodeID]
		if node.Kind == "leaf" {
			leafDepths = append(leafDepths, depth)
			heightByID[nodeID] = 0
			return 0
		}
		if node.LeftID == "" || node.RightID == "" {
			t.Fatalf("internal node %s missing children", node.ID)
		}
		left, right := byID[node.LeftID], byID[node.RightID]
		if left.ParentID != node.ID || right.ParentID != node.ID {
			t.Fatalf("node %s children parent links inconsistent", node.ID)
		}
		lh := walk(node.LeftID, depth+1)
		rh := walk(node.RightID, depth+1)
		h := 1 + max(lh, rh)
		heightByID[nodeID] = h
		return h
	}
	if len(byID) == 0 {
		t.Fatal("no nodes")
	}
	var root StarNodeLayout
	for _, node := range nodes {
		if node.ParentID == "" {
			root = node
			break
		}
	}
	if root.ID == "" {
		t.Fatal("missing root node")
	}
	walk(root.ID, 0)
	minDepth, maxDepth := leafDepths[0], leafDepths[0]
	for _, d := range leafDepths {
		if d < minDepth {
			minDepth = d
		}
		if d > maxDepth {
			maxDepth = d
		}
	}
	if maxDepth-minDepth > 1 {
		t.Fatalf("hierarchy not height-balanced: depths %v", leafDepths)
	}

	const relTol = 1e-9
	if absRootSpeed := math.Abs(root.AngularSpeed); absRootSpeed <= 0 ||
		absRootSpeed > coreMaxAngularSpeed+1e-9 {
		t.Fatalf("root angular speed %f out of (0, %f]", absRootSpeed, coreMaxAngularSpeed)
	}
	maxLeafDistByID := make(map[string]float64, len(nodes))
	for _, lf := range nodes {
		if lf.Kind != "leaf" {
			continue
		}
		pathDist := 0.0
		for cur := lf; cur.ParentID != ""; cur = byID[cur.ParentID] {
			pathDist += math.Hypot(cur.LocalX, cur.LocalY)
			if pathDist > maxLeafDistByID[cur.ParentID] {
				maxLeafDistByID[cur.ParentID] = pathDist
			}
		}
	}
	minTagID := sys.StarIDs[0]
	for _, tid := range sys.StarIDs[1:] {
		if tid < minTagID {
			minTagID = tid
		}
	}
	baseMin := coreMinAngularSpeed / (1 - hierarchyNodeSpeedJitter)
	baseMax := coreMaxAngularSpeed / (1 + hierarchyNodeSpeedJitter)
	targetBase := baseMin +
		hierarchyUnit(minTagID+":hierarchy-root-speed")*(baseMax-baseMin)
	expectedSpeedByID := make(map[string]float64, len(nodes))
	for _, n := range nodes {
		if n.Kind != "cluster" {
			continue
		}
		h := heightByID[n.ID]
		w := targetBase * math.Pow(hierarchyHeightDecay, float64(h-1))
		nodeFactor := 1 + (hierarchyUnit(n.ID+":hierarchy-node-speed")*2-1)*hierarchyNodeSpeedJitter
		w *= nodeFactor
		if w > hierarchyMaxNodeOmega {
			w = hierarchyMaxNodeOmega
		}
		linearCap := hierarchyMaxNodeLinearV * math.Pow(hierarchyLinearVDecay, float64(h-1)) * (nodeFactor / (1 + hierarchyNodeSpeedJitter))
		if dist := maxLeafDistByID[n.ID]; dist > 1 && w*dist > linearCap {
			w = linearCap / dist
		}
		expectedSpeedByID[n.ID] = w
	}
	starByTag := make(map[string]StarLayout, len(res.Stars))
	for _, s := range res.Stars {
		starByTag[s.TagID] = s
	}
	for _, node := range nodes {
		if math.IsNaN(node.X) || math.IsInf(node.X, 0) || math.IsNaN(node.Y) || math.IsInf(node.Y, 0) ||
			math.IsNaN(node.Mass) || math.IsInf(node.Mass, 0) || node.Mass <= 0 ||
			math.IsNaN(node.EnvelopeRadius) || math.IsInf(node.EnvelopeRadius, 0) || node.EnvelopeRadius <= 0 {
			t.Fatalf("node %s has invalid geometry: %+v", node.ID, node)
		}
		if node.Kind == "leaf" {
			star := starByTag[node.StarID]
			wantMass := 1 + math.Log1p(float64(star.ResourceCount)) + float64(sCountByAnchor[node.ID])
			if math.Abs(node.Mass-wantMass) > 1e-9 {
				t.Fatalf("leaf %s mass=%f want=%f", node.ID, node.Mass, wantMass)
			}
			if node.X != star.X || node.Y != star.Y {
				t.Fatalf("leaf %s world pos (%f,%f) != star (%f,%f)", node.ID, node.X, node.Y, star.X, star.Y)
			}
			if node.AngularSpeed != 0 {
				t.Fatalf("leaf %s angular speed %f should be 0", node.ID, node.AngularSpeed)
			}
			continue
		}
		left, right := byID[node.LeftID], byID[node.RightID]
		wantMass := left.Mass + right.Mass + float64(pCountByAnchor[node.ID])
		if math.Abs(node.Mass-wantMass) > 1e-9 {
			t.Fatalf("node %s mass=%f want=%f (left %f + right %f + P %d)", node.ID, node.Mass, wantMass, left.Mass, right.Mass, pCountByAnchor[node.ID])
		}
		// 质量加权质心必须在父节点原点。
		if math.Abs(left.Mass*left.LocalX+right.Mass*right.LocalX) > 1e-6 ||
			math.Abs(left.Mass*left.LocalY+right.Mass*right.LocalY) > 1e-6 {
			t.Fatalf("node %s center of mass not at origin", node.ID)
		}
		dist := math.Hypot(left.LocalX-right.LocalX, left.LocalY-right.LocalY)
		wantDist := left.EnvelopeRadius + right.EnvelopeRadius + hierarchyCorridor
		if math.Abs(dist-wantDist) > 1e-6 {
			t.Fatalf("node %s child separation=%f want=%f", node.ID, dist, wantDist)
		}
		wantSpeed := expectedSpeedByID[node.ID]
		if math.Abs(math.Abs(node.AngularSpeed)-wantSpeed) > relTol*math.Max(1, wantSpeed) {
			t.Fatalf("node %s angular speed %f want %f (height-anchored)", node.ID, node.AngularSpeed, wantSpeed)
		}
		if node.ParentID != "" {
			parent := byID[node.ParentID]
			if math.Abs(node.AngularSpeed) <= math.Abs(parent.AngularSpeed) {
				t.Fatalf("expected child cluster %s (|w|=%.6f) to orbit strictly faster than parent %s (|w|=%.6f)",
					node.ID, math.Abs(node.AngularSpeed), parent.ID, math.Abs(parent.AngularSpeed))
			}
		}
		if node.AngularSpeed == 0 {
			t.Fatalf("cluster node %s must have non-zero angular speed", node.ID)
		}
		if step := math.Abs(node.AngularSpeed) / 60.0; step > 0.105 {
			t.Fatalf("node %s 60Hz phase step %f exceeds safe bound", node.ID, step)
		}
		if step := math.Abs(node.AngularSpeed) * 0.05; step >= math.Pi {
			t.Fatalf("node %s dt=0.05 phase step %f aliases", node.ID, step)
		}
		// t=0 世界坐标必须等于父坐标加局部偏移（根节点相对系统中心）。
		if node.ParentID != "" {
			parent := byID[node.ParentID]
			if math.Abs(node.X-(parent.X+node.LocalX)) > 1e-6 || math.Abs(node.Y-(parent.Y+node.LocalY)) > 1e-6 {
				t.Fatalf("node %s static world position inconsistent", node.ID)
			}
		}
	}
	if math.Abs(root.AngularSpeed-sys.CoreAngularSpeed) > 1e-12 {
		t.Fatalf("root angular speed %f != system core angular speed %f", root.AngularSpeed, sys.CoreAngularSpeed)
	}
}

func TestHierarchyLCAAnchorsThreeAndFourStars(t *testing.T) {
	cases := []struct {
		name        string
		tags        []string
		shared      [][]string
		expectCount map[string]int // anchor node identifies by min|max string instead; resolved dynamically below
	}{
		{name: "3-star", tags: []string{"a", "b", "c"}, shared: [][]string{{"a", "b"}, {"b", "c"}, {"a", "c"}, {"a", "b", "c"}}},
		{name: "4-star", tags: []string{"a", "b", "c", "d"}, shared: [][]string{{"a", "b"}, {"c", "d"}, {"b", "c"}, {"a", "c"}, {"a", "b", "c", "d"}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			stars, resources := exclusiveStarInput(tc.tags, 1)
			for i, tags := range tc.shared {
				resources = addShared(resources, fmt.Sprintf("res-shared-%02d", i), int64(1900000000+i), tags...)
			}
			res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
			if err != nil {
				t.Fatalf("ComputeUniverse failed: %v", err)
			}
			sys := findSystemWithStars(res, len(tc.tags))
			if sys.ID == 0 {
				t.Fatalf("missing connected system")
			}
			byID := nodesByID(nodesForSystem(res, sys.ID))
			starLeaf := make(map[string]string)
			for _, node := range byID {
				if node.Kind == "leaf" {
					starLeaf[node.StarID] = node.ID
				}
			}
			sharedByID := make(map[string]ResourceInput, len(tc.shared))
			for i, tags := range tc.shared {
				id := fmt.Sprintf("res-shared-%02d", i)
				sharedByID[id] = ResourceInput{ResourceID: id, TagIDs: tags}
			}
			seenShared := 0
			for _, pl := range res.Planets {
				if pl.SystemID != sys.ID {
					continue
				}
				if !pl.Shared {
					if pl.AnchorNodeID != starLeaf[pl.StarIDs[0]] {
						t.Fatalf("S planet %s anchored to %s, want leaf %s", pl.ResourceID, pl.AnchorNodeID, starLeaf[pl.StarIDs[0]])
					}
					continue
				}
				seenShared++
				wantLCA := starLeaf[pl.StarIDs[0]]
				for _, tag := range pl.StarIDs[1:] {
					wantLCA = lcaTestNode(byID, wantLCA, starLeaf[tag])
				}
				if pl.AnchorNodeID != wantLCA {
					t.Fatalf("shared planet %s anchored to %s, want LCA %s", pl.ResourceID, pl.AnchorNodeID, wantLCA)
				}
			}
			if seenShared != len(tc.shared) {
				t.Fatalf("expected %d shared planets, got %d", len(tc.shared), seenShared)
			}
		})
	}
}

func nodesForSystem(res *UniverseLayout, systemID int) []StarNodeLayout {
	out := make([]StarNodeLayout, 0)
	for _, node := range res.Nodes {
		if node.SystemID == systemID {
			out = append(out, node)
		}
	}
	return out
}

func TestHierarchyDeterministicAcrossInputOrder(t *testing.T) {
	tags := tagList(20)
	stars, resources := exclusiveStarInput(tags, 2)
	rng := rand.New(rand.NewSource(7))
	for i := 0; i < 80; i++ {
		a := rng.Intn(len(tags))
		b := rng.Intn(len(tags))
		if a == b {
			b = (b + 1) % len(tags)
		}
		resources = addShared(resources, fmt.Sprintf("res-rand-%04d", i), int64(1910000000+i), tags[a], tags[b])
	}
	revStars := make([]StarInput, len(stars))
	for i := range stars {
		revStars[len(stars)-1-i] = stars[i]
	}
	revResources := make([]ResourceInput, len(resources))
	for i := range resources {
		revResources[len(resources)-1-i] = resources[i]
	}
	a, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
	if err != nil {
		t.Fatal(err)
	}
	b, err := ComputeUniverse(context.Background(), UniverseInput{Stars: revStars, Resources: revResources})
	if err != nil {
		t.Fatal(err)
	}
	if len(a.Nodes) != len(b.Nodes) {
		t.Fatalf("node count differs: %d vs %d", len(a.Nodes), len(b.Nodes))
	}
	na, nb := nodesByID(a.Nodes), nodesByID(b.Nodes)
	for id, x := range na {
		y, ok := nb[id]
		if !ok {
			t.Fatalf("node %s missing in reordered layout", id)
		}
		if x.ParentID != y.ParentID || x.LeftID != y.LeftID || x.RightID != y.RightID ||
			x.SystemID != y.SystemID || x.Kind != y.Kind || x.StarID != y.StarID {
			t.Fatalf("node %s topology differs after input reorder: %+v vs %+v", id, x, y)
		}
		for _, pair := range [][2]float64{
			{x.Mass, y.Mass}, {x.EnvelopeRadius, y.EnvelopeRadius}, {x.LocalX, y.LocalX}, {x.LocalY, y.LocalY},
			{x.AngularSpeed, y.AngularSpeed}, {x.X, y.X}, {x.Y, y.Y},
		} {
			if math.Abs(pair[0]-pair[1]) > 1e-9*math.Max(1, math.Abs(pair[0])) {
				t.Fatalf("node %s geometry differs after input reorder: %+v vs %+v", id, x, y)
			}
		}
	}
}

func assertFiniteBounds(t *testing.T, res *UniverseLayout, label string) (float64, float64) {
	t.Helper()
	spanX := res.Bounds.MaxX - res.Bounds.MinX
	spanY := res.Bounds.MaxY - res.Bounds.MinY
	if math.IsNaN(spanX) || math.IsInf(spanX, 0) || math.IsNaN(spanY) || math.IsInf(spanY, 0) || spanX <= 0 || spanY <= 0 {
		t.Fatalf("%s invalid bounds: %+v", label, res.Bounds)
	}
	for _, s := range res.Stars {
		if math.IsNaN(s.X) || math.IsInf(s.X, 0) || math.IsNaN(s.Y) || math.IsInf(s.Y, 0) ||
			math.IsNaN(s.EnvelopeRadius) || math.IsInf(s.EnvelopeRadius, 0) {
			t.Fatalf("%s star %s non-finite: %+v", label, s.TagID, s)
		}
	}
	for _, n := range res.Nodes {
		if math.IsNaN(n.X) || math.IsInf(n.X, 0) || math.IsNaN(n.Y) || math.IsInf(n.Y, 0) ||
			math.IsNaN(n.Mass) || math.IsInf(n.Mass, 0) || math.IsNaN(n.EnvelopeRadius) || math.IsInf(n.EnvelopeRadius, 0) ||
			math.IsNaN(n.AngularSpeed) || math.IsInf(n.AngularSpeed, 0) {
			t.Fatalf("%s node %s non-finite: %+v", label, n.ID, n)
		}
	}
	for _, p := range res.Planets {
		if math.IsNaN(p.X) || math.IsInf(p.X, 0) || math.IsNaN(p.Y) || math.IsInf(p.Y, 0) ||
			math.IsNaN(p.Orbit.SemiMajor) || math.IsInf(p.Orbit.SemiMajor, 0) ||
			math.IsNaN(p.Orbit.AngularSpeed) || math.IsInf(p.Orbit.AngularSpeed, 0) {
			t.Fatalf("%s planet %s non-finite: %+v", label, p.ResourceID, p)
		}
	}
	// 1280x720 视口在 ABSOLUTE_MIN_ZOOM=0.00002 下可覆盖约 64M × 36M 世界范围。
	if spanX > 1280/0.00002 || spanY > 720/0.00002 {
		t.Fatalf("%s bounds span %.0fx%.0f exceeds camera absolute minimum zoom coverage", label, spanX, spanY)
	}
	return spanX, spanY
}

func TestHierarchyTenThousandPlanetsRemainLinearAndSpeedSpread(t *testing.T) {
	t.Run("same-LCA-10k-P", func(t *testing.T) {
		tags := []string{"tag-a", "tag-b"}
		stars, resources := exclusiveStarInput(tags, 1)
		for i := 0; i < 10000; i++ {
			resources = addShared(resources, fmt.Sprintf("res-p-%06d", i), int64(2000000000+i), tags[0], tags[1])
		}
		t0 := time.Now()
		res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("same-LCA 10k P layout took %s", time.Since(t0))
		assertFiniteBounds(t, res, "same-LCA-10k-P")
		if len(res.Planets) != 10002 {
			t.Fatalf("expected 10002 planets, got %d", len(res.Planets))
		}
		var minSpeed, maxSpeed float64
		var pSpeeds []float64
		for _, pl := range res.Planets {
			sp := math.Abs(pl.Orbit.AngularSpeed)
			if minSpeed == 0 || sp < minSpeed {
				minSpeed = sp
			}
			if sp > maxSpeed {
				maxSpeed = sp
			}
			if pl.Shared {
				pSpeeds = append(pSpeeds, pl.Orbit.SemiMajor)
			}
		}
		if math.Abs(maxSpeed/minSpeed-planetSystemSpeedSpread) > 1e-6 {
			t.Fatalf("planet speed spread = %f, want %f", maxSpeed/minSpeed, planetSystemSpeedSpread)
		}
		sort.Float64s(pSpeeds)
		if pSpeeds[len(pSpeeds)-1] > 1e8 {
			t.Fatalf("same-LCA semi-major exploded: %f", pSpeeds[len(pSpeeds)-1])
		}
	})
	t.Run("same-host-10k-S", func(t *testing.T) {
		tags := []string{"tag-solo"}
		stars, resources := exclusiveStarInput(tags, 10000)
		t0 := time.Now()
		res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("same-host 10k S layout took %s", time.Since(t0))
		assertFiniteBounds(t, res, "same-host-10k-S")
		if len(res.Planets) != 10000 {
			t.Fatalf("expected 10000 planets, got %d", len(res.Planets))
		}
		var minSpeed, maxSpeed float64
		var maxA float64
		for _, pl := range res.Planets {
			sp := math.Abs(pl.Orbit.AngularSpeed)
			if minSpeed == 0 || sp < minSpeed {
				minSpeed = sp
			}
			if sp > maxSpeed {
				maxSpeed = sp
			}
			if pl.Orbit.SemiMajor > maxA {
				maxA = pl.Orbit.SemiMajor
			}
		}
		if math.Abs(maxSpeed/minSpeed-planetSystemSpeedSpread) > 1e-6 {
			t.Fatalf("S planet speed spread = %f, want %f", maxSpeed/minSpeed, planetSystemSpeedSpread)
		}
		if maxA > 1e8 {
			t.Fatalf("same-host S semi-major exploded: %f", maxA)
		}
	})
}

func TestHierarchyFiveThousandStarsWithDeepPlanetsStayBounded(t *testing.T) {
	const n = 5000
	tags := tagList(n)

	t.Run("deep-LCA-P", func(t *testing.T) {
		stars := make([]StarInput, n)
		for i, tag := range tags {
			stars[i] = StarInput{TagID: tag}
		}
		resources := make([]ResourceInput, 0, n)
		seq := 0
		// 相邻标签链把 5000 颗恒星连成一个系统，每颗行星锚定在贴近叶层的 LCA 节点。
		for i := 0; i+1 < n; i++ {
			seq++
			resources = addShared(resources, fmt.Sprintf("res-deep-p-%06d", seq), int64(2100000000+seq), tags[i], tags[i+1])
		}
		seq++
		resources = addShared(resources, fmt.Sprintf("res-deep-p-%06d", seq), int64(2100000000+seq), tags[0], tags[1])
		t0 := time.Now()
		res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("5000 stars + 5000 deep P layout took %s", time.Since(t0))
		spanX, spanY := assertFiniteBounds(t, res, "deep-LCA-P")
		t.Logf("deep-LCA-P span=%.0fx%.0f nodes=%d planets=%d", spanX, spanY, len(res.Nodes), len(res.Planets))
		if len(res.Planets) != n || len(res.Nodes) != 2*n-1 {
			t.Fatalf("unexpected counts nodes=%d planets=%d", len(res.Nodes), len(res.Planets))
		}
		for _, pl := range res.Planets {
			if !pl.Shared || pl.AnchorNodeID == "" {
				t.Fatalf("deep planet %s lost LCA anchor", pl.ResourceID)
			}
		}
	})
	t.Run("deep-S", func(t *testing.T) {
		stars, resources := exclusiveStarInput(tags, 1)
		// 一条覆盖全部标签的连接资源把 5000 颗恒星连成一个系统（>24 标签自动走相邻链）。
		resources = addShared(resources, "res-connector", 2200000000, tags...)
		t0 := time.Now()
		res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("5000 stars + 5000 deep S layout took %s", time.Since(t0))
		spanX, spanY := assertFiniteBounds(t, res, "deep-S")
		t.Logf("deep-S span=%.0fx%.0f nodes=%d planets=%d", spanX, spanY, len(res.Nodes), len(res.Planets))
		if len(res.Planets) != n+1 {
			t.Fatalf("expected %d planets (5000 S + 1 connector P), got %d", n+1, len(res.Planets))
		}
	})
}

func TestHierarchySpeedSpreadSurvivesHugeSystemRadius(t *testing.T) {
	// 4096 星 + 3 个同标签集根 P 型行星：旧 1e-4 绝对角速度下限会压缩速度比，新极小 epsilon 应保留严格 20x。
	const n = 4096
	tags := tagList(n)
	stars := make([]StarInput, n)
	for i, tag := range tags {
		stars[i] = StarInput{TagID: tag}
	}
	resources := make([]ResourceInput, 0, n+3)
	seq := 0
	for _, tag := range tags {
		seq++
		resources = append(resources, ResourceInput{
			ResourceID: fmt.Sprintf("res-s-%06d", seq),
			CreatedAt:  int64(2300000000 + seq),
			TagIDs:     []string{tag},
		})
	}
	for k := 0; k < 3; k++ {
		seq++
		resources = addShared(resources, fmt.Sprintf("res-root-p-%d", k), int64(2300000000+seq), tags...)
	}
	res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
	if err != nil {
		t.Fatal(err)
	}
	assertFiniteBounds(t, res, "4096-star")
	var minSpeed, maxSpeed float64
	rootP := 0
	for _, pl := range res.Planets {
		if pl.Shared {
			rootP++
		}
		sp := math.Abs(pl.Orbit.AngularSpeed)
		if minSpeed == 0 || sp < minSpeed {
			minSpeed = sp
		}
		if sp > maxSpeed {
			maxSpeed = sp
		}
	}
	if rootP != 3 {
		t.Fatalf("expected 3 root P planets, got %d", rootP)
	}
	if math.Abs(maxSpeed/minSpeed-planetSystemSpeedSpread) > 1e-6 {
		t.Fatalf("huge system speed spread = %f, want %f", maxSpeed/minSpeed, planetSystemSpeedSpread)
	}
}

func TestCircleBVHMatchesAABBContract(t *testing.T) {
	rng := rand.New(rand.NewSource(123))
	const n = 300
	tree := newCircleBVH(n * 2)
	type circle struct {
		x, y, r float64
		box     aabb
	}
	items := make([]circle, n)
	for i := 0; i < n; i++ {
		r := 5 + rng.Float64()*80
		if i%37 == 0 {
			r = 20000 + rng.Float64()*100000
		}
		x := (rng.Float64() - 0.5) * 200000
		y := (rng.Float64() - 0.5) * 200000
		items[i] = circle{x: x, y: y, r: r, box: makeAABB(x, y, r)}
		tree.insert(x, y, r, i)
	}
	for q := 0; q < 200; q++ {
		px := (rng.Float64() - 0.5) * 220000
		py := (rng.Float64() - 0.5) * 220000
		radius := 50 + rng.Float64()*40000
		seen := make(map[int]bool)
		tree.query(px, py, radius, func(item int) bool {
			seen[item] = true
			return false
		})
		r2 := radius * radius
		for i, it := range items {
			want := aabbDistanceSq(it.box, px, py) <= r2
			if want != seen[i] {
				t.Fatalf("query (%f,%f,r=%f) item %d visited=%v want=%v", px, py, radius, i, seen[i], want)
			}
		}
	}
	// 提前停止契约
	if !tree.query(items[0].x, items[0].y, 0, func(int) bool { return true }) {
		t.Fatal("query should propagate early stop true")
	}
}

func TestHighFanInResourcesUseChainEdges(t *testing.T) {
	const many = 50
	manyTags := tagList(many)
	stars, resources := exclusiveStarInput(manyTags, 1)
	resources = addShared(resources, "res-all-many", 2400000000, manyTags...)
	res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Systems) != 1 || len(res.Systems[0].StarIDs) != many {
		t.Fatalf("expected one %d-star system, got %d systems", many, len(res.Systems))
	}
	if len(res.GravityLinks) != many-1 {
		t.Fatalf("50-tag resource should generate %d chain links, got %d", many-1, len(res.GravityLinks))
	}

	const full = 24
	fullTags := tagList(full)
	stars2, resources2 := exclusiveStarInput(fullTags, 1)
	resources2 = addShared(resources2, "res-all-full", 2400000100, fullTags...)
	res2, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars2, Resources: resources2})
	if err != nil {
		t.Fatal(err)
	}
	wantFull := full * (full - 1) / 2
	if len(res2.GravityLinks) != wantFull {
		t.Fatalf("24-tag resource should keep complete graph (%d links), got %d", wantFull, len(res2.GravityLinks))
	}
}

func benchmarkUniverseInput(b *testing.B, input UniverseInput) {
	b.Helper()
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := ComputeUniverse(context.Background(), input); err != nil {
			b.Fatal(err)
		}
	}
}

func makeMixedTenThousandInput() UniverseInput {
	const starsN = 400
	tags := tagList(starsN)
	stars, resources := exclusiveStarInput(tags, 10) // 4000 exclusive
	seq := len(resources)
	for i := 0; i < 3000; i++ {
		seq++
		a := i % starsN
		b := (i*7 + 13) % starsN
		if a == b {
			b = (b + 1) % starsN
		}
		resources = addShared(resources, fmt.Sprintf("res-mix-p-%06d", seq), int64(2500000000+seq), tags[a], tags[b])
	}
	for i := 0; i < 3000; i++ {
		seq++
		resources = append(resources, ResourceInput{ResourceID: fmt.Sprintf("res-mix-c-%06d", seq), CreatedAt: int64(2600000000 + seq)})
	}
	return UniverseInput{Stars: stars, Resources: resources}
}

func TestHierarchyInnerNodeSpeedStaysCalmAcrossDeepTrees(t *testing.T) {
	for _, starCount := range []int{2, 3, 4, 5, 6, 7, 10, 16, 20, 50} {
		t.Run(fmt.Sprintf("%d-stars", starCount), func(t *testing.T) {
			tags := tagList(starCount)
			stars, resources := exclusiveStarInput(tags, 3)
			for i := 1; i < len(tags); i++ {
				resources = addShared(resources, fmt.Sprintf("res-bridge-%02d", i), int64(2650000000+i), tags[i-1], tags[i])
			}
			res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
			if err != nil {
				t.Fatalf("ComputeUniverse failed: %v", err)
			}
			sys := findSystemWithStars(res, starCount)
			if sys.ID == 0 {
				t.Fatalf("missing %d-star system", starCount)
			}
			nodes := nodesForSystem(res, sys.ID)
			byID := make(map[string]StarNodeLayout, len(nodes))
			for _, n := range nodes {
				byID[n.ID] = n
			}
			heightByID := make(map[string]int, len(nodes))
			var computeHeight func(id string) int
			computeHeight = func(id string) int {
				if h, ok := heightByID[id]; ok {
					return h
				}
				n := byID[id]
				if n.Kind == "leaf" {
					heightByID[id] = 0
					return 0
				}
				h := 1 + max(computeHeight(n.LeftID), computeHeight(n.RightID))
				heightByID[id] = h
				return h
			}
			for _, n := range nodes {
				computeHeight(n.ID)
			}
			rootAbs := math.Abs(sys.CoreAngularSpeed)
			if rootAbs <= 0 {
				t.Fatalf("expected positive root angular speed for %d-star system", starCount)
			}
			maxInnerAbs := 0.0
			for _, node := range nodes {
				if node.Kind != "cluster" {
					continue
				}
				absW := math.Abs(node.AngularSpeed)
				if absW > hierarchyMaxNodeOmega+1e-9 {
					t.Fatalf("node %s angular speed %.4f exceeds calm cap %.4f", node.ID, absW, hierarchyMaxNodeOmega)
				}
				if period := 2 * math.Pi / absW; period < 18.0 {
					t.Fatalf("node %s revolution period %.2fs too fast (< 18s)", node.ID, period)
				}
				if node.ParentID != "" {
					parent := byID[node.ParentID]
					if absW <= math.Abs(parent.AngularSpeed) {
						t.Fatalf("child cluster %s (|w|=%.6f) must orbit strictly faster than parent %s (|w|=%.6f)",
							node.ID, absW, parent.ID, math.Abs(parent.AngularSpeed))
					}
					if absW > maxInnerAbs {
						maxInnerAbs = absW
					}
				}
			}
			if starCount >= 4 && maxInnerAbs <= rootAbs {
				t.Fatalf("expected inner cluster nodes to orbit faster than root (inner=%.4f <= root=%.4f)", maxInnerAbs, rootAbs)
			}
			for _, lf := range nodes {
				if lf.Kind != "leaf" {
					continue
				}
				cumW, linV, sumSq, pathDist := 0.0, 0.0, 0.0, 0.0
				for cur := lf; cur.ParentID != ""; cur = byID[cur.ParentID] {
					pathDist += math.Hypot(cur.LocalX, cur.LocalY)
					anc := byID[cur.ParentID]
					aw := math.Abs(anc.AngularSpeed)
					v := aw * pathDist
					levelCap := hierarchyMaxNodeLinearV * math.Pow(hierarchyLinearVDecay, float64(heightByID[anc.ID]-1))
					if v > levelCap+1e-6 {
						t.Fatalf("cluster %s (h=%d) linear contribution %.2f exceeds %.2f on leaf %s", anc.ID, heightByID[anc.ID], v, levelCap, lf.ID)
					}
					cumW += aw
					linV += v
					sumSq += v * v
				}
				if cumW > hierarchyMaxCumOmega+1e-9 {
					t.Fatalf("leaf %s cumulative omega %.4f exceeds %.4f", lf.ID, cumW, hierarchyMaxCumOmega)
				}
				if linV > hierarchyMaxLeafLinearV+1e-6 {
					t.Fatalf("leaf %s peak linear speed %.2f exceeds convergent cap %.2f", lf.ID, linV, hierarchyMaxLeafLinearV)
				}
				maxRMS := hierarchyMaxNodeLinearV / math.Sqrt(1-hierarchyLinearVDecay*hierarchyLinearVDecay)
				if rmsV := math.Sqrt(sumSq); rmsV > maxRMS+1e-6 {
					t.Fatalf("leaf %s RMS linear speed %.2f exceeds analytical cap %.2f", lf.ID, rmsV, maxRMS)
				}
			}
		})
	}
}

func TestHierarchyTwoStarMatchesHeightAnchoredBaseline(t *testing.T) {
	cases := []struct {
		name      string
		tags      []string
		exclusive int
		shared    int
	}{
		{name: "sparse", tags: []string{"alpha", "beta"}, exclusive: 1, shared: 1},
		{name: "medium", tags: []string{"tag-00", "tag-01"}, exclusive: 3, shared: 2},
		{name: "heavy", tags: []string{"heavy-a", "heavy-b"}, exclusive: 10, shared: 4},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			stars, resources := exclusiveStarInput(tc.tags, tc.exclusive)
			for i := 0; i < tc.shared; i++ {
				resources = addShared(resources, fmt.Sprintf("res-2s-sh-%02d", i), int64(2680000000+i), tc.tags[0], tc.tags[1])
			}
			res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
			if err != nil {
				t.Fatalf("ComputeUniverse failed: %v", err)
			}
			sys := findSystemWithStars(res, 2)
			nodes := nodesForSystem(res, sys.ID)
			var root StarNodeLayout
			maxDist := 0.0
			for _, n := range nodes {
				if n.Kind == "cluster" {
					root = n
				} else {
					if d := math.Hypot(n.LocalX, n.LocalY); d > maxDist {
						maxDist = d
					}
				}
			}
			minTagID := tc.tags[0]
			if tc.tags[1] < minTagID {
				minTagID = tc.tags[1]
			}
			baseMin := coreMinAngularSpeed / (1 - hierarchyNodeSpeedJitter)
			baseMax := coreMaxAngularSpeed / (1 + hierarchyNodeSpeedJitter)
			targetBase := baseMin +
				hierarchyUnit(minTagID+":hierarchy-root-speed")*(baseMax-baseMin)
			nodeFactor := 1 + (hierarchyUnit(root.ID+":hierarchy-node-speed")*2-1)*hierarchyNodeSpeedJitter
			expectedSpeed := targetBase * nodeFactor
			if expectedSpeed > hierarchyMaxNodeOmega {
				expectedSpeed = hierarchyMaxNodeOmega
			}
			expectedLinearCap := hierarchyMaxNodeLinearV * (nodeFactor / (1 + hierarchyNodeSpeedJitter))
			if maxDist > 1 && expectedSpeed*maxDist > expectedLinearCap {
				expectedSpeed = expectedLinearCap / maxDist
			}
			expectedSigned := expectedSpeed * spinDirection(minTagID+":system-spin")
			expectedAbs := math.Abs(expectedSigned)
			if expectedAbs < coreMinAngularSpeed-1e-9 || expectedAbs > coreMaxAngularSpeed+1e-9 {
				t.Fatalf("2-star %s expected speed %f out of [%f, %f]", tc.name, expectedAbs, coreMinAngularSpeed, coreMaxAngularSpeed)
			}
			if diff := math.Abs(root.AngularSpeed - expectedSigned); diff > 1e-15 {
				t.Fatalf("2-star %s speed=%0.17g expected=%0.17g diff=%g > 1e-15", tc.name, root.AngularSpeed, expectedSigned, diff)
			}
			if diff := math.Abs(sys.CoreAngularSpeed - expectedSigned); diff > 1e-15 {
				t.Fatalf("2-star %s coreAngularSpeed=%0.17g expected=%0.17g diff=%g > 1e-15", tc.name, sys.CoreAngularSpeed, expectedSigned, diff)
			}
		})
	}
}

func TestHierarchyLeafParentSpeedConvergesAcrossSystemSizes(t *testing.T) {
	for _, perStar := range []int{3, 10} {
		t.Run(fmt.Sprintf("perStar-%d", perStar), func(t *testing.T) {
			measureHeight1Speeds := func(starCount int) []float64 {
				tags := tagList(starCount)
				stars, resources := exclusiveStarInput(tags, perStar)
				for i := 1; i < len(tags); i++ {
					resources = addShared(resources, fmt.Sprintf("res-conv-%02d", i), int64(2690000000+i), tags[i-1], tags[i])
				}
				res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
				if err != nil {
					t.Fatalf("ComputeUniverse(%d) failed: %v", starCount, err)
				}
				sys := findSystemWithStars(res, starCount)
				nodes := nodesForSystem(res, sys.ID)
				byID := make(map[string]StarNodeLayout, len(nodes))
				for _, n := range nodes {
					byID[n.ID] = n
				}
				var speeds []float64
				for _, n := range nodes {
					if n.Kind != "cluster" {
						continue
					}
					if byID[n.LeftID].Kind == "leaf" && byID[n.RightID].Kind == "leaf" {
						speeds = append(speeds, math.Abs(n.AngularSpeed))
					}
				}
				return speeds
			}

			baseSpeeds := measureHeight1Speeds(2)
			if len(baseSpeeds) != 1 || baseSpeeds[0] <= 0 {
				t.Fatalf("unexpected 2-star baseline speeds: %v", baseSpeeds)
			}
			baseW := baseSpeeds[0]

			minRatio := (1 - hierarchyNodeSpeedJitter) / (1 + hierarchyNodeSpeedJitter)
			maxRatio := 1 / minRatio
			for _, starCount := range []int{3, 4, 5, 7, 8, 16, 24} {
				speeds := measureHeight1Speeds(starCount)
				if len(speeds) == 0 {
					t.Fatalf("expected height=1 cluster nodes for %d-star system", starCount)
				}
				for _, w := range speeds {
					ratio := w / baseW
					if ratio < minRatio-1e-9 || ratio > maxRatio+1e-9 {
						t.Fatalf("%d-star height=1 cluster speed %.6f outside node-jitter band around 2-star baseline %.6f (ratio=%.3f, band=[%.3f, %.3f])",
							starCount, w, baseW, ratio, minRatio, maxRatio)
					}
				}
			}
		})
	}
}

func TestHierarchySameHeightNodesHaveDistinctSpeeds(t *testing.T) {
	tags := tagList(8)
	stars, resources := exclusiveStarInput(tags, 2)
	for i := 0; i+1 < len(tags); i++ {
		resources = addShared(resources, fmt.Sprintf("res-pair-%02d", i), int64(1800000000+i), tags[i], tags[i+1])
	}
	resources = addShared(resources, "res-triple", 1800000100, tags[0], tags[1], tags[2])
	resources = addShared(resources, "res-all", 1800000200, tags...)
	res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
	if err != nil {
		t.Fatalf("ComputeUniverse failed: %v", err)
	}
	sys := findSystemWithStars(res, 8)
	if sys.ID == 0 {
		t.Fatal("missing 8-star system")
	}
	nodes := nodesForSystem(res, sys.ID)
	byID := make(map[string]StarNodeLayout, len(nodes))
	for _, n := range nodes {
		byID[n.ID] = n
	}
	heightByID := make(map[string]int, len(nodes))
	var computeHeight func(id string) int
	computeHeight = func(id string) int {
		if h, ok := heightByID[id]; ok {
			return h
		}
		n := byID[id]
		if n.Kind == "leaf" {
			heightByID[id] = 0
			return 0
		}
		h := 1 + max(computeHeight(n.LeftID), computeHeight(n.RightID))
		heightByID[id] = h
		return h
	}
	for _, n := range nodes {
		computeHeight(n.ID)
	}
	speedsByHeight := make(map[int][]float64)
	for _, n := range nodes {
		if n.Kind == "cluster" {
			speedsByHeight[heightByID[n.ID]] = append(speedsByHeight[heightByID[n.ID]], math.Abs(n.AngularSpeed))
		}
	}
	verifiedGroups := 0
	for h, speeds := range speedsByHeight {
		if len(speeds) < 2 {
			continue
		}
		verifiedGroups++
		sort.Float64s(speeds)
		if speeds[len(speeds)-1]-speeds[0] <= 1e-4 {
			t.Fatalf("height=%d cluster speeds are not distinguishable: %v", h, speeds)
		}
		for i := 1; i < len(speeds); i++ {
			if speeds[i]-speeds[i-1] <= 1e-9 {
				t.Fatalf("height=%d cluster speeds collide: %v", h, speeds)
			}
		}
	}
	if verifiedGroups == 0 {
		t.Fatal("expected at least one height group with multiple cluster nodes")
	}
	for _, n := range nodes {
		if n.Kind != "cluster" {
			continue
		}
		if got := math.Abs(n.AngularSpeed); got <= 0 || got > hierarchyMaxNodeOmega+1e-9 {
			t.Fatalf("node %s speed %f out of bounds", n.ID, got)
		}
	}
}

func BenchmarkUniverse10kMixed(b *testing.B) {
	benchmarkUniverseInput(b, makeMixedTenThousandInput())
}

func BenchmarkUniverse10kSingleLCA(b *testing.B) {
	tags := []string{"tag-a", "tag-b"}
	stars, resources := exclusiveStarInput(tags, 1)
	for i := 0; i < 9998; i++ {
		resources = addShared(resources, fmt.Sprintf("res-p-%06d", i), int64(2700000000+i), tags[0], tags[1])
	}
	benchmarkUniverseInput(b, UniverseInput{Stars: stars, Resources: resources})
}

func BenchmarkUniverse10kSameHostS(b *testing.B) {
	stars, resources := exclusiveStarInput([]string{"tag-solo"}, 10000)
	benchmarkUniverseInput(b, UniverseInput{Stars: stars, Resources: resources})
}

func BenchmarkUniverse10kSmallSystems(b *testing.B) {
	tags := tagList(10000)
	stars, resources := exclusiveStarInput(tags, 1)
	benchmarkUniverseInput(b, UniverseInput{Stars: stars, Resources: resources})
}

func BenchmarkUniverse10kComets(b *testing.B) {
	resources := make([]ResourceInput, 10000)
	for i := range resources {
		resources[i] = ResourceInput{ResourceID: fmt.Sprintf("res-comet-%06d", i), CreatedAt: int64(2800000000 + i)}
	}
	benchmarkUniverseInput(b, UniverseInput{Resources: resources})
}

func BenchmarkUniverse1024StarSystem(b *testing.B) {
	tags := tagList(1024)
	stars, resources := exclusiveStarInput(tags, 1)
	resources = addShared(resources, "res-connector", 2900000000, tags...)
	benchmarkUniverseInput(b, UniverseInput{Stars: stars, Resources: resources})
}

func TestGalacticAngularSpeedHalved(t *testing.T) {
	tags := tagList(3)
	stars, resources := exclusiveStarInput(tags, 2)
	resources = addShared(resources, "res-gal-sh", 2700000001, tags[0], tags[1])
	res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
	if err != nil {
		t.Fatalf("ComputeUniverse failed: %v", err)
	}
	if math.Abs(res.GalacticAngularSpeed-(-0.0125)) > 1e-12 {
		t.Fatalf("GalacticAngularSpeed=%v want -0.0125", res.GalacticAngularSpeed)
	}
	for _, sys := range res.Systems {
		if math.Abs(sys.AngularSpeed-(-0.0125)) > 1e-12 {
			t.Fatalf("system %d AngularSpeed=%v want -0.0125", sys.ID, sys.AngularSpeed)
		}
	}
}

func TestHierarchyInnerClustersHaveIndependentSpinsAndNonCancelingAdjacentSpeeds(t *testing.T) {
	tags := tagList(16)
	stars, resources := exclusiveStarInput(tags, 3)
	for i := 1; i < len(tags); i++ {
		resources = addShared(resources, fmt.Sprintf("res-spin-%02d", i), int64(2710000000+i), tags[i-1], tags[i])
	}
	res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
	if err != nil {
		t.Fatalf("ComputeUniverse failed: %v", err)
	}
	sys := findSystemWithStars(res, 16)
	nodes := nodesForSystem(res, sys.ID)
	byID := make(map[string]StarNodeLayout, len(nodes))
	for _, n := range nodes {
		byID[n.ID] = n
	}
	posCount, negCount := 0, 0
	for _, n := range nodes {
		if n.Kind != "cluster" || n.ParentID == "" {
			continue
		}
		if n.AngularSpeed > 0 {
			posCount++
		} else if n.AngularSpeed < 0 {
			negCount++
		}
		parent := byID[n.ParentID]
		// 相邻父子反号时，合成净角速度必须仍保留子层自身速率的 ≥25%（不出现净速趋零）
		if n.AngularSpeed*parent.AngularSpeed < 0 {
			netRatio := math.Abs(n.AngularSpeed+parent.AngularSpeed) / math.Abs(n.AngularSpeed)
			if netRatio < 0.25 {
				t.Fatalf("adjacent counter-rotating pair %s (%.6f) / parent %s (%.6f) net ratio %.4f < 0.25",
					n.ID, n.AngularSpeed, parent.ID, parent.AngularSpeed, netRatio)
			}
		}
	}
	if posCount == 0 || negCount == 0 {
		t.Fatalf("expected both positive and negative inner cluster spins in 16-star system, got pos=%d neg=%d", posCount, negCount)
	}
}

func TestHierarchyLinearCappedSiblingsPreserveSpeedSpread(t *testing.T) {
	// 每星 25 颗专属行星，令 8 星系统的多个 height=1 兄弟集群均触及线速上限，验证仍保留显著差速。
	tags := tagList(8)
	stars, resources := exclusiveStarInput(tags, 25)
	for i := 1; i < len(tags); i++ {
		resources = addShared(resources, fmt.Sprintf("res-cap-%02d", i), int64(2720000000+i), tags[i-1], tags[i])
	}
	res, err := ComputeUniverse(context.Background(), UniverseInput{Stars: stars, Resources: resources})
	if err != nil {
		t.Fatalf("ComputeUniverse failed: %v", err)
	}
	sys := findSystemWithStars(res, 8)
	nodes := nodesForSystem(res, sys.ID)
	byID := make(map[string]StarNodeLayout, len(nodes))
	for _, n := range nodes {
		byID[n.ID] = n
	}
	var h1Speeds []float64
	cappedCount := 0
	for _, n := range nodes {
		if n.Kind != "cluster" {
			continue
		}
		left, right := byID[n.LeftID], byID[n.RightID]
		if left.Kind == "leaf" && right.Kind == "leaf" {
			w := math.Abs(n.AngularSpeed)
			h1Speeds = append(h1Speeds, w)
			maxDist := math.Max(math.Hypot(left.LocalX, left.LocalY), math.Hypot(right.LocalX, right.LocalY))
			linearCap := hierarchyMaxNodeLinearV * (hierarchyNodeSpeedFactor(n.ID) / (1 + hierarchyNodeSpeedJitter))
			if math.Abs(w*maxDist-linearCap) <= 1e-6 {
				cappedCount++
			}
		}
	}
	if len(h1Speeds) < 4 {
		t.Fatalf("expected >=4 height=1 clusters, got %d", len(h1Speeds))
	}
	if cappedCount < 2 {
		t.Fatalf("expected >=2 height=1 sibling clusters to hit linear speed cap, got %d", cappedCount)
	}
	minW, maxW := h1Speeds[0], h1Speeds[0]
	for _, w := range h1Speeds[1:] {
		if w < minW {
			minW = w
		}
		if w > maxW {
			maxW = w
		}
	}
	if maxW/minW < 1.15 {
		t.Fatalf("expected linear-capped height=1 siblings to preserve speed spread (>=1.15x), got min=%.6f max=%.6f ratio=%.3f",
			minW, maxW, maxW/minW)
	}
}
