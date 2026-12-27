package maplayout

import (
	"context"
	"math"
	"sort"
)

func addCoOccurrenceEdges(tags []string, weights map[pairKey]int) {
	if len(tags) < 2 {
		return
	}
	if len(tags) <= hierarchyMaxCompleteTags {
		for i := 0; i < len(tags); i++ {
			for j := i + 1; j < len(tags); j++ {
				weights[pairKey{a: tags[i], b: tags[j]}]++
			}
		}
		return
	}
	// 高扇入资源只保留有序相邻链，连通性与确定性不变，避免 O(k^2) 内存与时间悬崖。
	for i := 0; i+1 < len(tags); i++ {
		weights[pairKey{a: tags[i], b: tags[i+1]}]++
	}
}

// scaleStarRadii 对恒星执行 log1p 缩放（严格钳制在 [starMinRadius, starMaxRadius]，比值 ≤ 3×）。
func scaleStarRadii(stars []*starWork) {
	if len(stars) == 0 {
		return
	}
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

// orbitTiltJitter 根据当前轨道半径与安全间距自动收束倾角抖动幅度：
// 内圈保留显著进动倾角差异（更具星系动感），外圈随半径增大平滑收敛到共面嵌套椭圆，杜绝指数级包络爆炸。
func orbitTiltJitter(unit, approxA, ringGap, baseAspect, ecc, maxHalfSpan float64) float64 {
	geomScale := math.Max(approxA*(1.0-baseAspect+math.Abs(ecc)+0.02), 1.0)
	halfSpan := math.Min(maxHalfSpan, (0.28*ringGap)/geomScale)
	return (unit - 0.5) * 2.0 * halfSpan
}

// layoutExclusiveOrbits 为每颗恒星排布 S 型独立椭圆轨道（1 行星 1 轨，不共轨）：
// 近恒星轨道保留更大间距防止卫星/行星环碰撞，远轨道平滑收紧至本体防碰撞紧凑间距；
// 每颗行星拥有独立的偏心率、进动倾角与开普勒角速度，并保证全时刻同星系内零碰撞且线性包络增长。
func layoutExclusiveOrbits(stars []*starWork) {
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
		baseClearR := starVisR + labelSafeBand + planetVisualRadius + minBodyClearance
		maxExtent := minEnv
		starSpin := spinDirection(sw.tagID + ":star-spin")
		hStarAspect := float64(fnv32a(sw.tagID+":star-aspect")) / float64(math.MaxUint32)
		starBaseAspect := 0.87 + hStarAspect*0.06
		sw.sPlanets = make([]PlanetLayout, 0, len(sw.exclusivePlanets))
		var packer orbitRingPacker
		var lockEcc, lockAspect, lockRot float64
		locked := false

		for idx, res := range sw.exclusivePlanets {
			hTilt := float64(fnv32a(res.ResourceID+":orbit-tilt")) / float64(math.MaxUint32)
			hEcc := float64(fnv32a(res.ResourceID+":orbit-ecc")) / float64(math.MaxUint32)
			hGap := float64(fnv32a(res.ResourceID+":orbit-gap")) / float64(math.MaxUint32)

			ringGap := orbitRingGap(idx, sOrbitNearGap, sOrbitFarGap, orbitGapDecay)
			var ecc, aspect, orbitRot, a, b, fShift float64
			if !locked || idx < hierarchyMinOrbitDepth {
				approxA := packer.prevA + ringGap/starBaseAspect
				if idx == 0 {
					approxA = baseClearR / starBaseAspect
				}
				// 内圈保留显著偏心与倾角差异，外圈平滑收敛保持星盘共面嵌套（线性包络不爆炸）
				eccSpread := math.Min(0.05, (0.20*ringGap)/math.Max(approxA, 1.0))
				ecc = 0.04 + hEcc*eccSpread
				aspectSpread := math.Min(0.04, (0.18*ringGap)/math.Max(approxA, 1.0))
				aspect = clampFloat(starBaseAspect+(hEcc-0.5)*aspectSpread, 0.84, math.Sqrt(1.0-ecc*ecc))
				minFactor := ellipseFocusMinFactor(ecc, aspect)
				orbitRot = sw.tiltAngle + orbitTiltJitter(hTilt, approxA, ringGap, aspect, ecc, 0.20)
				a, b, fShift = packer.place(baseClearR, ringGap, ecc, aspect, minFactor, orbitRot, hGap)
				if idx == hierarchyMinOrbitDepth-1 {
					lockEcc, lockAspect, lockRot = ecc, aspect, orbitRot
					locked = true
				}
			} else {
				// 超过阈值的远轨道锁定同形同向（相对焦点同伦），线性累加半长轴，保证 O(1) 打包且不指数溢出。
				ecc, aspect, orbitRot = lockEcc, lockAspect, lockRot
				minFactor := ellipseFocusMinFactor(ecc, aspect)
				a = packer.prevA + ringGap/minFactor + hGap*10.0
				b = a * aspect
				fShift = a * ecc
				packer.prevA = a
				if extA := a * (1.0 + ecc); extA > packer.prevMaxExtent {
					packer.prevMaxExtent = extA
				}
			}
			cosR := math.Cos(orbitRot)
			sinR := math.Sin(orbitRot)
			speed := planetAngularSpeed(a, sTypeOrbitSpeed, res.ResourceID, starSpin)
			m0 := -math.Pi*0.35 + float64(idx)*goldenAngle*1.15
			theta := solveKeplerEccentricAnomaly(m0, ecc)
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
					Rotation:     orbitRot,
					InitialPhase: theta,
					AngularSpeed: speed,
				},
			})
			extent := a*(1.0+ecc) + planetVisualRadius + 24.0
			if extent > maxExtent {
				maxExtent = extent
			}
		}
		sw.envRadius = maxExtent
	}
}

// buildStarSystems 构建恒星间引力邻接与连通分量（StarSystem）。
func buildStarSystems(
	stars []*starWork,
	sharedResources []ResourceInput,
	pairWeights map[pairKey]int,
) []*systemWork {
	starIdxByID := make(map[string]int, len(stars))
	for i, sw := range stars {
		starIdxByID[sw.tagID] = i
	}
	parent := make([]int, len(stars))
	for i := range parent {
		parent[i] = i
	}
	find := func(x int) int {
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

	return systems
}

// placeSystemsOnSpiralArms 执行银河三旋臂排布（围绕中心不可见黑洞 (0,0)：多星系优先内旋臂，单星系排布在外围旋臂并拉大留白）。
func placeSystemsOnSpiralArms(ctx context.Context, systems []*systemWork) ([]*systemWork, float64, error) {
	sort.Slice(systems, func(i, j int) bool {
		if systems[i].multiStar != systems[j].multiStar {
			return systems[i].multiStar
		}
		if math.Abs(systems[i].boundingR-systems[j].boundingR) > 1e-6 {
			return systems[i].boundingR > systems[j].boundingR
		}
		return systems[i].minTagID < systems[j].minTagID
	})

	armCursors := [numSpiralArms]float64{0.45, 0.45, 0.45}
	placed := make([]*systemWork, 0, len(systems))
	maxSpiralT := 4.2
	obstacleTree := newCircleBVH(len(systems) * 2)

	for idx, sys := range systems {
		if err := ctx.Err(); err != nil {
			return nil, 0, err
		}
		sys.id = idx + 1
		gap := singleStarGap
		minT := 1.6
		if sys.multiStar {
			gap = systemGap
			minT = 0.45
		}

		bestArm := 0
		for a := 1; a < numSpiralArms; a++ {
			if armCursors[a] < armCursors[bestArm] {
				bestArm = a
			}
		}

		minTForBounds := spiralTForRadius(galacticCoreVoid + sys.boundingR)
		t := math.Max(math.Max(armCursors[bestArm], minT), minTForBounds)
		for {
			px, py, pr, _ := spiralPoint(bestArm, t)
			ok := pr >= galacticCoreVoid+sys.boundingR
			if ok {
				ok = !obstacleTree.query(px, py, sys.boundingR, func(item int) bool {
					other := placed[item]
					otherGap := singleStarGap
					if other.multiStar {
						otherGap = systemGap
					}
					needed := sys.boundingR + other.boundingR + math.Max(gap, otherGap)
					dx, dy := px-other.centerX, py-other.centerY
					return dx*dx+dy*dy < needed*needed
				})
			}
			if ok {
				sys.armIndex = bestArm
				sys.spiralT = t
				sys.centerX = px
				sys.centerY = py
				placed = append(placed, sys)
				obstacleTree.insert(px, py, sys.boundingR+singleStarGap, len(placed)-1)
				dt := clampFloat((sys.boundingR*2.0+gap)/math.Max(pr, spiralR0), 0.35, 0.92)
				armCursors[bestArm] = t + dt
				if t+1.15 > maxSpiralT {
					maxSpiralT = t + 1.15
				}
				break
			}
			t += 0.04
		}
	}
	return placed, maxSpiralT, nil
}

// assembleSystemsOutput 组装世界坐标下的星系、恒星、行星与引力线输出，并返回全星系包络半径。
func assembleSystemsOutput(placed []*systemWork, out *UniverseLayout) float64 {
	systemsEnvelopeR := 260.0
	for _, sys := range placed {
		normalizeSystemPlanetSpeeds(sys)
		envDist := math.Hypot(sys.centerX, sys.centerY) + sys.boundingR
		if envDist > systemsEnvelopeR {
			systemsEnvelopeR = envDist
		}
		for _, node := range sys.nodes {
			node.systemID = sys.id
			parentID := ""
			if node.parent != nil {
				parentID = node.parent.id
			}
			leftID, rightID := "", ""
			if node.left != nil {
				leftID = node.left.id
				rightID = node.right.id
			}
			out.Nodes = append(out.Nodes, StarNodeLayout{
				ID:             node.id,
				SystemID:       sys.id,
				ParentID:       parentID,
				Kind:           node.kind,
				StarID:         node.starID,
				LeftID:         leftID,
				RightID:        rightID,
				Mass:           node.mass,
				EnvelopeRadius: node.envRadius,
				LocalX:         node.localX,
				LocalY:         node.localY,
				AngularSpeed:   node.angularSpeed,
				X:              sys.centerX + node.x,
				Y:              sys.centerY + node.y,
			})
		}
		starIDs := make([]string, len(sys.stars))
		for i, sw := range sys.stars {
			sw.systemID = sys.id
			leaf := sys.leafByStarID[sw.tagID]
			localX, localY := sw.localX, sw.localY
			if leaf != nil {
				localX, localY = leaf.x, leaf.y
			}
			sw.localX, sw.localY = localX, localY
			sw.worldX = sys.centerX + localX
			sw.worldY = sys.centerY + localY
			starIDs[i] = sw.tagID
			out.Stars = append(out.Stars, StarLayout{
				TagID:          sw.tagID,
				NodeID:         leafNodeID(sw.tagID),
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
				pl.AnchorNodeID = leafNodeID(sw.tagID)
				pl.X = sw.worldX + pl.X
				pl.Y = sw.worldY + pl.Y
				out.Planets = append(out.Planets, pl)
			}
		}
		for _, node := range sys.nodes {
			for _, pl := range node.pPlanets {
				pl.SystemID = sys.id
				pl.AnchorNodeID = node.id
				pl.X = sys.centerX + node.x + pl.X
				pl.Y = sys.centerY + node.y + pl.Y
				out.Planets = append(out.Planets, pl)
			}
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
	return systemsEnvelopeR
}

// orbitRingPacker 封装 S 型（偏心）与 P 型（共心，ecc == 0）轨道序列的渐进避碰与 3 槽 FIFO 维护。
type orbitRingPacker struct {
	recent        [3]ellipseOrbit
	recentCount   int
	prevA         float64
	prevMaxExtent float64
}

func (p *orbitRingPacker) place(
	baseClearR, minGap, ecc, aspect, minFactor, orbitRot, hGap float64,
) (a, b, fShift float64) {
	if p.recentCount == 0 {
		a = baseClearR / minFactor
	} else {
		a = p.prevA + minGap/minFactor + hGap*10.0
		// O(1) 解析快速排除：若当前椭圆最小焦距已严格超出此前全部轨道最大远心距 + 安全间隙，无需采样
		if a*minFactor <= p.prevMaxExtent+minGap+1.0 {
			safe := false
			for pass := 0; pass < 16; pass++ {
				cand := ellipseOrbit{a: a, b: a * aspect, f: a * ecc, rot: orbitRot}
				minD := math.Inf(1)
				for rIdx := 0; rIdx < p.recentCount; rIdx++ {
					if d := minEllipsePairDistance(p.recent[rIdx], cand); d < minD {
						minD = d
					}
				}
				if minD >= minGap+1.0 {
					safe = true
					break
				}
				a += (minGap + 2.0 - minD) / minFactor
				if a*minFactor > p.prevMaxExtent+minGap+1.0 {
					safe = true
					break
				}
			}
			if !safe {
				a = math.Max(a, (p.prevMaxExtent+minGap+2.0)/minFactor)
			}
		}
	}
	b = a * aspect
	fShift = a * ecc
	p.prevA = a
	if extA := a * (1.0 + ecc); extA > p.prevMaxExtent {
		p.prevMaxExtent = extA
	}
	placed := ellipseOrbit{a: a, b: b, f: fShift, rot: orbitRot}
	if p.recentCount < len(p.recent) {
		p.recent[p.recentCount] = placed
		p.recentCount++
	} else {
		p.recent[0] = p.recent[1]
		p.recent[1] = p.recent[2]
		p.recent[2] = placed
	}
	return a, b, fShift
}
