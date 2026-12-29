package maplayout

import (
	"context"
	"fmt"
	"math"
	"sort"
)

func leafNodeID(tagID string) string {
	return "star:" + tagID
}

func clusterNodeID(minTagID, maxTagID string, leafCount int) string {
	return fmt.Sprintf("cluster:%d:%s%d:%s:%d", len(minTagID), minTagID, len(maxTagID), maxTagID, leafCount)
}

func hierarchyUnit(seed string) float64 {
	return float64(fnv32a(seed)) / float64(math.MaxUint32)
}

func buildBalancedHierarchy(sys *systemWork) *hierarchyNode {
	ordered := make([]*starWork, len(sys.stars))
	copy(ordered, sys.stars)
	sort.Slice(ordered, func(i, j int) bool { return ordered[i].tagID < ordered[j].tagID })

	leaves := make([]*hierarchyNode, len(ordered))
	for i, sw := range ordered {
		leaves[i] = &hierarchyNode{
			id:        leafNodeID(sw.tagID),
			kind:      "leaf",
			starID:    sw.tagID,
			star:      sw,
			leafCount: 1,
			minTagID:  sw.tagID,
			maxTagID:  sw.tagID,
			mass:      1 + math.Log1p(float64(sw.resourceCount)) + float64(len(sw.sPlanets)),
			envRadius: sw.envRadius,
		}
	}

	var build func([]*hierarchyNode) *hierarchyNode
	build = func(part []*hierarchyNode) *hierarchyNode {
		if len(part) == 1 {
			return part[0]
		}
		mid := len(part) / 2
		left := build(part[:mid])
		right := build(part[mid:])
		node := &hierarchyNode{
			kind:      "cluster",
			left:      left,
			right:     right,
			leafCount: left.leafCount + right.leafCount,
			minTagID:  left.minTagID,
			maxTagID:  right.maxTagID,
		}
		node.id = clusterNodeID(node.minTagID, node.maxTagID, node.leafCount)
		left.parent = node
		right.parent = node
		return node
	}
	return build(leaves)
}

func wireHierarchy(root *hierarchyNode, sys *systemWork) []*hierarchyNode {
	nodes := make([]*hierarchyNode, 0, 2*len(sys.stars)-1)
	sys.leafByStarID = make(map[string]*hierarchyNode, len(sys.stars))
	var walk func(*hierarchyNode, int)
	walk = func(node *hierarchyNode, depth int) {
		node.depth = depth
		nodes = append(nodes, node)
		if node.kind == "leaf" {
			sys.leafByStarID[node.starID] = node
			if node.star != nil {
				node.star.envRadius = node.envRadius
			}
			return
		}
		walk(node.left, depth+1)
		walk(node.right, depth+1)
	}
	walk(root, 0)
	return nodes
}

func lcaHierarchyNode(a, b *hierarchyNode) *hierarchyNode {
	for a != nil && b != nil && a.depth > b.depth {
		a = a.parent
	}
	for a != nil && b != nil && b.depth > a.depth {
		b = b.parent
	}
	for a != nil && a != b {
		a = a.parent
		b = b.parent
	}
	return a
}

func collectSharedGroups(sys *systemWork) map[*hierarchyNode][]ResourceInput {
	groups := make(map[*hierarchyNode][]ResourceInput, len(sys.shared))
	for _, res := range sys.shared {
		if len(res.TagIDs) < 2 {
			continue
		}
		anchor := sys.leafByStarID[res.TagIDs[0]]
		for _, tagID := range res.TagIDs[1:] {
			anchor = lcaHierarchyNode(anchor, sys.leafByStarID[tagID])
		}
		if anchor != nil {
			groups[anchor] = append(groups[anchor], res)
		}
	}
	return groups
}

func computeHierarchyGeometry(node *hierarchyNode, groups map[*hierarchyNode][]ResourceInput, systemSpin float64) {
	if node.kind == "leaf" {
		node.orbitMass = node.mass
		return
	}
	left, right := node.left, node.right
	computeHierarchyGeometry(left, groups, systemSpin)
	computeHierarchyGeometry(right, groups, systemSpin)

	distance := left.envRadius + right.envRadius + hierarchyCorridor
	if distance <= 0 {
		distance = hierarchyCorridor
	}
	totalOrbitMass := left.mass + right.mass
	if totalOrbitMass <= 0 {
		totalOrbitMass = 2
	}
	leftRadius := distance * right.mass / totalOrbitMass
	rightRadius := distance * left.mass / totalOrbitMass
	phase := hierarchyUnit(node.id+":phase") * 2 * math.Pi
	cosPhase, sinPhase := math.Cos(phase), math.Sin(phase)
	left.localX = leftRadius * cosPhase
	left.localY = leftRadius * sinPhase
	right.localX = -rightRadius * cosPhase
	right.localY = -rightRadius * sinPhase

	node.orbitMass = totalOrbitMass
	node.mass = totalOrbitMass
	node.rawOmega = circleAngularSpeed(distance, totalOrbitMass)
	node.envRadius = math.Max(leftRadius+left.envRadius, rightRadius+right.envRadius)

	if anchored := groups[node]; len(anchored) > 0 {
		majorTilt := math.Atan2(left.localY-right.localY, left.localX-right.localX)
		if extent := layoutSharedOrbitsAtNode(node, anchored, majorTilt, systemSpin); extent > node.envRadius {
			node.envRadius = extent
		}
		node.mass += float64(len(anchored))
	}
}

func layoutSharedOrbitsAtNode(node *hierarchyNode, resources []ResourceInput, majorTilt, systemSpin float64) float64 {
	sort.Slice(resources, func(i, j int) bool {
		if len(resources[i].TagIDs) != len(resources[j].TagIDs) {
			return len(resources[i].TagIDs) < len(resources[j].TagIDs)
		}
		return compareResourceOrder(resources[i], resources[j])
	})

	baseAspect := 0.86 + hierarchyUnit(node.minTagID+":p-base-aspect")*0.07
	minB := node.envRadius + sharedPlanetVisualRadius + minBodyClearance + 18.0
	maxExtent := node.envRadius
	var packer orbitRingPacker
	var lockAspect, lockRot float64
	locked := false

	for idx, res := range resources {
		ringGap := orbitRingGap(idx, pOrbitNearGap, pOrbitFarGap, orbitGapDecay)
		hTilt := hierarchyUnit(res.ResourceID + ":p-tilt")
		hAspect := hierarchyUnit(res.ResourceID + ":p-aspect")
		hGap := hierarchyUnit(res.ResourceID + ":p-gap")

		var aspect, orbitRot, a, b float64
		if !locked || idx < hierarchyMinOrbitDepth {
			approxA := packer.prevA + ringGap/baseAspect
			if idx == 0 {
				approxA = minB / baseAspect
			}
			aspectSpread := math.Min(0.06, (0.20*ringGap)/math.Max(approxA, 1.0))
			aspect = clampFloat(baseAspect+(hAspect-0.5)*aspectSpread, 0.84, 0.94)
			orbitRot = majorTilt + orbitTiltJitter(hTilt, approxA, ringGap, aspect, 0, 0.18)
			a, b, _ = packer.place(minB, ringGap, 0, aspect, aspect, orbitRot, hGap)
			if idx == hierarchyMinOrbitDepth-1 {
				lockAspect, lockRot = aspect, orbitRot
				locked = true
			}
		} else {
			// 同中心同伦椭圆：半长轴仅做加法递推，最小径向净距 = Δa * aspect，绝不会指数膨胀。
			aspect, orbitRot = lockAspect, lockRot
			a = packer.prevA + ringGap/aspect + hGap*10.0
			b = a * aspect
			packer.prevA = a
			if a > packer.prevMaxExtent {
				packer.prevMaxExtent = a
			}
		}

		theta := -math.Pi*0.42 + float64(idx)*goldenAngle*1.18
		cosT, sinT := math.Cos(orbitRot), math.Sin(orbitRot)
		ex := math.Cos(theta) * a
		ey := math.Sin(theta) * b
		planetX := ex*cosT - ey*sinT
		planetY := ex*sinT + ey*cosT
		starIDs := make([]string, len(res.TagIDs))
		copy(starIDs, res.TagIDs)
		node.pPlanets = append(node.pPlanets, PlanetLayout{
			ResourceID:   res.ResourceID,
			AnchorNodeID: node.id,
			StarIDs:      starIDs,
			Shared:       true,
			X:            planetX,
			Y:            planetY,
			Radius:       sharedPlanetRadius,
			Orbit: OrbitParams{
				Kind:         OrbitKindShared,
				SemiMajor:    a,
				SemiMinor:    b,
				FocusShift:   0,
				Rotation:     orbitRot,
				InitialPhase: theta,
				AngularSpeed: planetAngularSpeed(a, pTypeOrbitSpeed, res.ResourceID, systemSpin),
			},
		})
		if extent := a + sharedPlanetVisualRadius + 24.0; extent > maxExtent {
			maxExtent = extent
		}
	}
	return maxExtent
}

func applyHierarchyClockScale(sys *systemWork, nodes []*hierarchyNode) {
	root := sys.root
	if root == nil || !sys.multiStar || root.rawOmega <= 0 {
		sys.coreAngularSpeed = 0
		return
	}
	targetRoot := coreMinAngularSpeed +
		hierarchyUnit(sys.minTagID+":hierarchy-root-speed")*(coreMaxAngularSpeed-coreMinAngularSpeed)
	scale := targetRoot / root.rawOmega
	spin := spinDirection(sys.minTagID + ":system-spin")

	// 计算每个集群节点到其子树最远叶恒星的最坏情况共线杠杆半径（沿父链累加边长），
	// 确保任意时刻 t≥0 即使各层相位共线对齐，叶恒星线速度也不会突破收敛上限。
	maxLeafDist := make(map[*hierarchyNode]float64, len(nodes))
	for _, node := range nodes {
		if node.kind != "leaf" {
			continue
		}
		pathDist := 0.0
		for cur := node; cur.parent != nil; cur = cur.parent {
			pathDist += math.Hypot(cur.localX, cur.localY)
			if pathDist > maxLeafDist[cur.parent] {
				maxLeafDist[cur.parent] = pathDist
			}
		}
	}

	// 第一段（单层限幅）：保留开普勒内快外慢比例，同时限制单节点角速度与对最远叶恒星的线速度贡献。
	for _, node := range nodes {
		if node.kind != "cluster" {
			node.angularSpeed = 0
			continue
		}
		speed := node.rawOmega * scale
		if node.depth > 0 {
			speed *= math.Pow(hierarchyDepthContrast, float64(node.depth))
		}
		if speed > hierarchyMaxNodeOmega {
			speed = hierarchyMaxNodeOmega
		}
		if r := maxLeafDist[node]; r > 1 && speed*r > hierarchyMaxNodeLinearV {
			speed = hierarchyMaxNodeLinearV / r
		}
		node.angularSpeed = speed * spin
	}

	// 第二段（全星系统一收敛阻尼）：按任意叶恒星的累计角速度与叠加线速度峰值等比阻尼，
	// 保证恒星数从 2 增至数十颗时屏幕最高移动速度收敛于常量上限，且不破坏内外层相对周期比。
	peakCumOmega := 0.0
	peakLeafLinearV := 0.0
	for _, node := range nodes {
		if node.kind != "leaf" {
			continue
		}
		cumOmega := 0.0
		leafLinearV := 0.0
		pathDist := 0.0
		for cur := node; cur.parent != nil; cur = cur.parent {
			pathDist += math.Hypot(cur.localX, cur.localY)
			aw := math.Abs(cur.parent.angularSpeed)
			cumOmega += aw
			leafLinearV += aw * pathDist
		}
		if cumOmega > peakCumOmega {
			peakCumOmega = cumOmega
		}
		if leafLinearV > peakLeafLinearV {
			peakLeafLinearV = leafLinearV
		}
	}
	damp := 1.0
	if peakCumOmega > hierarchyMaxCumOmega {
		damp = math.Min(damp, hierarchyMaxCumOmega/peakCumOmega)
	}
	if peakLeafLinearV > hierarchyMaxLeafLinearV {
		damp = math.Min(damp, hierarchyMaxLeafLinearV/peakLeafLinearV)
	}
	if damp < 1.0 {
		for _, node := range nodes {
			if node.kind == "cluster" {
				node.angularSpeed *= damp
			}
		}
	}

	sys.coreAngularSpeed = root.angularSpeed
}

func assignHierarchyWorldPositions(root *hierarchyNode) {
	root.x, root.y = 0, 0
	var walk func(*hierarchyNode)
	walk = func(node *hierarchyNode) {
		if node.kind == "leaf" {
			if node.star != nil {
				node.star.localX = node.x
				node.star.localY = node.y
			}
			return
		}
		node.left.x = node.x + node.left.localX
		node.left.y = node.y + node.left.localY
		node.right.x = node.x + node.right.localX
		node.right.y = node.y + node.right.localY
		walk(node.left)
		walk(node.right)
	}
	walk(root)
}

// layoutSystemInternals 以确定性平衡二叉层级树替代力导向布局：O(m log m) 排序 + O(m) 几何。
func layoutSystemInternals(ctx context.Context, systems []*systemWork) error {
	for _, sys := range systems {
		if err := ctx.Err(); err != nil {
			return err
		}
		root := buildBalancedHierarchy(sys)
		nodes := wireHierarchy(root, sys)
		sys.root = root
		sys.nodes = nodes

		if !sys.multiStar {
			root.depth = 0
			root.x, root.y = 0, 0
			root.angularSpeed = 0
			if root.star != nil {
				root.star.localX, root.star.localY = 0, 0
			}
			sys.boundingR = root.envRadius
			sys.coreAngularSpeed = 0
			continue
		}

		systemSpin := spinDirection(sys.minTagID + ":system-spin")
		groups := collectSharedGroups(sys)
		computeHierarchyGeometry(root, groups, systemSpin)
		assignHierarchyWorldPositions(root)
		applyHierarchyClockScale(sys, nodes)
		sys.boundingR = root.envRadius
	}
	return nil
}
