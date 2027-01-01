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
		node.height = 0
		return
	}
	left, right := node.left, node.right
	computeHierarchyGeometry(left, groups, systemSpin)
	computeHierarchyGeometry(right, groups, systemSpin)
	node.height = 1 + max(left.height, right.height)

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

	node.mass = totalOrbitMass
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

// hierarchyNodeSpeedFactor 按稳定 node id 确定性派生出 [1-jitter, 1+jitter] 的角速度倍率，
// 让同 height 的兄弟集群/子树不再共享完全相同的角速度，同时刷新与输入顺序变化后保持不变。
func hierarchyNodeSpeedFactor(nodeID string) float64 {
	unit := hierarchyUnit(nodeID + ":hierarchy-node-speed")
	return 1 + (unit*2-1)*hierarchyNodeSpeedJitter
}

func applyHierarchyClockScale(sys *systemWork, nodes []*hierarchyNode) {
	root := sys.root
	if root == nil || !sys.multiStar {
		sys.coreAngularSpeed = 0
		return
	}
	// 将基准区间收窄为 [coreMin/(1-j), coreMax/(1+j)]，使 height=1 节点在叠加
	// ±jitter 倍率后仍严格落在 [coreMin, coreMax] 内，且各 height 的角速度上界仍为
	// hierarchyMaxNodeOmega * hierarchyHeightDecay^(h-1)，累计角速度上界保持 hierarchyMaxCumOmega。
	baseMin := coreMinAngularSpeed / (1 - hierarchyNodeSpeedJitter)
	baseMax := coreMaxAngularSpeed / (1 + hierarchyNodeSpeedJitter)
	targetBase := baseMin + hierarchyUnit(sys.minTagID+":hierarchy-root-speed")*(baseMax-baseMin)
	rootSpin := spinDirection(sys.minTagID + ":system-spin")

	// 计算每个集群节点到其子树最远叶恒星的最坏情况共线杠杆半径（沿父链累加边长）。
	// 几何上每个集群两子质心间距至少为 hierarchyCorridor=32，故 maxLeafDist[node] >= 16 > 1；
	// 结合按子树高度几何衰减的单层线速预算，任意深度下叶恒星叠加线速严格受限于
	// hierarchyMaxNodeLinearV / (1 - hierarchyLinearVDecay) ≈ 189.66 wu/s，累计角速度严格受限于
	// hierarchyMaxNodeOmega / (1 - hierarchyHeightDecay) ≈ 0.586 rad/s。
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

	// 自底向上高度锚定 + 节点级确定差异 + 内部子簇独立旋向：
	// height=1 的最内层叶恒星父节点按 node id 哈希做 ±jitter 分布（线速受限路径同比例保留差异），
	// 逐层向外按 hierarchyHeightDecay / hierarchyLinearVDecay 衰减；
	// 因 (1/0.42)*(0.72/1.28) ≈ 1.339 > 1，任意相邻父子节点仍严格保持子层更快且反号不抵消。
	for _, node := range nodes {
		if node.kind != "cluster" {
			node.angularSpeed = 0
			continue
		}
		nodeFactor := hierarchyNodeSpeedFactor(node.id)
		speed := targetBase * math.Pow(hierarchyHeightDecay, float64(node.height-1)) * nodeFactor
		if speed > hierarchyMaxNodeOmega {
			speed = hierarchyMaxNodeOmega
		}
		nodeLinearCap := hierarchyMaxNodeLinearV * math.Pow(hierarchyLinearVDecay, float64(node.height-1)) * (nodeFactor / (1 + hierarchyNodeSpeedJitter))
		if r := maxLeafDist[node]; r > 1 && speed*r > nodeLinearCap {
			speed = nodeLinearCap / r
		}
		nodeSpin := rootSpin
		if node.parent != nil {
			nodeSpin = spinDirection(node.id + ":hierarchy-node-spin")
		}
		node.angularSpeed = speed * nodeSpin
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
			root.height = 0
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
