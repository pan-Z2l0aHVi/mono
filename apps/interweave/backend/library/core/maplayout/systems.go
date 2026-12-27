package maplayout

import (
	"context"
	"math"
	"sort"
)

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

		for idx, res := range sw.exclusivePlanets {
			hTilt := float64(fnv32a(res.ResourceID+":orbit-tilt")) / float64(math.MaxUint32)
			hEcc := float64(fnv32a(res.ResourceID+":orbit-ecc")) / float64(math.MaxUint32)
			hGap := float64(fnv32a(res.ResourceID+":orbit-gap")) / float64(math.MaxUint32)

			ringGap := orbitRingGap(idx, sOrbitNearGap, sOrbitFarGap, orbitGapDecay)
			approxA := packer.prevA + ringGap/starBaseAspect
			if idx == 0 {
				approxA = baseClearR / starBaseAspect
			}
			// 内圈保留显著偏心与倾角差异，外圈平滑收敛保持星盘共面嵌套（线性包络不爆炸）
			eccSpread := math.Min(0.05, (0.20*ringGap)/math.Max(approxA, 1.0))
			ecc := 0.04 + hEcc*eccSpread
			aspectSpread := math.Min(0.04, (0.18*ringGap)/math.Max(approxA, 1.0))
			aspect := clampFloat(starBaseAspect+(hEcc-0.5)*aspectSpread, 0.84, math.Sqrt(1.0-ecc*ecc))
			minFactor := ellipseFocusMinFactor(ecc, aspect)
			orbitRot := sw.tiltAngle + orbitTiltJitter(hTilt, approxA, ringGap, aspect, ecc, 0.20)
			cosR := math.Cos(orbitRot)
			sinR := math.Sin(orbitRot)

			a, b, fShift := packer.place(baseClearR, ringGap, ecc, aspect, minFactor, orbitRot, hGap)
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

// layoutSystemInternals 计算星系内部几何：单星系直接居中，多星系执行包络感知 FR + 硬分离 + P 型环多星大椭圆轨道。
func layoutSystemInternals(ctx context.Context, systems []*systemWork) error {
	for _, sys := range systems {
		if err := ctx.Err(); err != nil {
			return err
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

		ringCircumR := float64(m) * (2*avgEnv + innerCorridor) / (2 * math.Pi)
		initR := math.Max(avgEnv*1.55+120.0, ringCircumR*0.65)
		starLocalIdx := make(map[string]int, m)
		for i, sw := range sys.stars {
			starLocalIdx[sw.tagID] = i
			ang := (float64(i) * 2 * math.Pi) / float64(m)
			if m != 2 {
				ang -= math.Pi / 2
			}
			sw.localX = math.Cos(ang) * initR
			sw.localY = math.Sin(ang) * initR
		}

		dispX := make([]float64, m)
		dispY := make([]float64, m)
		repX := make([]float64, m)
		repY := make([]float64, m)
		repCount := make([]int, m)

		// 度数归一化 + 温度退火步长钳制的力导向迭代：防止高共现稠密星团显式欧拉发散爆炸
		const totalIters = 140
		for iter := 0; iter < totalIters; iter++ {
			if iter%16 == 0 {
				if err := ctx.Err(); err != nil {
					return err
				}
			}
			for i := 0; i < m; i++ {
				dispX[i], dispY[i] = 0, 0
				repX[i], repY[i] = 0, 0
				repCount[i] = 0
			}
			for _, l := range sys.links {
				ia, okA := starLocalIdx[l.SourceTagID]
				ib, okB := starLocalIdx[l.TargetTagID]
				if !okA || !okB {
					continue
				}
				sa := sys.stars[ia]
				sb := sys.stars[ib]
				dx := sb.localX - sa.localX
				dy := sb.localY - sa.localY
				dist := math.Hypot(dx, dy)
				if dist < 1e-6 {
					dist = 1
					dx = 1
					dy = 0
				}
				target := sa.envRadius + sb.envRadius + innerCorridor
				pull := (dist - target) * 0.28
				ux, uy := dx/dist, dy/dist
				degA := math.Max(1.0, float64(sa.degree))
				degB := math.Max(1.0, float64(sb.degree))
				dispX[ia] += ux * pull / degA
				dispY[ia] += uy * pull / degA
				dispX[ib] -= ux * pull / degB
				dispY[ib] -= uy * pull / degB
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
						repX[i] -= ux * push
						repY[i] -= uy * push
						repCount[i]++
						repX[j] += ux * push
						repY[j] += uy * push
						repCount[j]++
					}
				}
			}

			cool := 1.0 - 0.75*float64(iter)/float64(totalIters)
			maxStep := math.Max(120.0, (avgEnv*0.65+innerCorridor)*cool)
			for i := 0; i < m; i++ {
				dx := dispX[i]
				dy := dispY[i]
				if repCount[i] > 0 {
					inv := 1.0 / float64(repCount[i])
					dx += repX[i] * inv
					dy += repY[i] * inv
				}
				mag := math.Hypot(dx, dy)
				if mag > maxStep {
					scale := maxStep / mag
					dx *= scale
					dy *= scale
				}
				sys.stars[i].localX += dx
				sys.stars[i].localY += dy
			}
		}

		// 最终硬分离收口（Jacobi 均值阻尼），确保任意两颗恒星的专属轨道包络绝对零相交且不会振荡发散。
		for pass := 0; pass < 260; pass++ {
			for i := 0; i < m; i++ {
				repX[i], repY[i] = 0, 0
				repCount[i] = 0
			}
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
						push := (minD-dist)*0.65 + 0.5
						ux, uy := dx/dist, dy/dist
						repX[i] -= ux * push
						repY[i] -= uy * push
						repCount[i]++
						repX[j] += ux * push
						repY[j] += uy * push
						repCount[j]++
						moved = true
					}
				}
			}
			if !moved {
				break
			}
			for i := 0; i < m; i++ {
				if repCount[i] > 0 {
					inv := 1.0 / float64(repCount[i])
					sys.stars[i].localX += repX[i] * inv
					sys.stars[i].localY += repY[i] * inv
				}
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
		// 3 颗及以上恒星的星团在前端存在平滑饱和的混沌多体扰动（<= 88），预留 108px 外包络净空
		if m >= 3 {
			innerCoreR += 108.0
		}

		// P 型环多星独立椭圆轨道（1 共享行星 1 轨，近核大间距、远轨道紧凑，全时刻零碰撞）。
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
		minB := innerCoreR + sharedPlanetVisualRadius + minBodyClearance + 18.0
		maxExtent := innerCoreR

		systemSpin := spinDirection(sys.minTagID + ":system-spin")
		sys.coreAngularSpeed = coreMutualAngularSpeed(innerCoreR, systemSpin)
		hSysAspect := float64(fnv32a(sys.minTagID+":p-base-aspect")) / float64(math.MaxUint32)
		sysBaseAspect := 0.86 + hSysAspect*0.07
		sys.pPlanets = make([]PlanetLayout, 0, len(sys.shared))
		var packer orbitRingPacker

		for idx, res := range sys.shared {
			hTilt := float64(fnv32a(res.ResourceID+":p-tilt")) / float64(math.MaxUint32)
			hAspect := float64(fnv32a(res.ResourceID+":p-aspect")) / float64(math.MaxUint32)
			hGap := float64(fnv32a(res.ResourceID+":p-gap")) / float64(math.MaxUint32)

			ringGap := orbitRingGap(idx, pOrbitNearGap, pOrbitFarGap, orbitGapDecay)
			approxA := packer.prevA + ringGap/sysBaseAspect
			if idx == 0 {
				approxA = minB / sysBaseAspect
			}
			// 外圈平滑收束偏扁率与倾角抖动，避免相邻 P 型独立椭圆交叉导致指数级包络膨胀
			aspectSpread := math.Min(0.06, (0.20*ringGap)/math.Max(approxA, 1.0))
			aspect := clampFloat(sysBaseAspect+(hAspect-0.5)*aspectSpread, 0.84, 0.94)
			orbitRot := majorTilt + orbitTiltJitter(hTilt, approxA, ringGap, aspect, 0, 0.18)
			cosT := math.Cos(orbitRot)
			sinT := math.Sin(orbitRot)

			a, b, _ := packer.place(minB, ringGap, 0, aspect, aspect, orbitRot, hGap)
			speed := planetAngularSpeed(a, pTypeOrbitSpeed, res.ResourceID, systemSpin)
			theta := -math.Pi*0.42 + float64(idx)*goldenAngle*1.18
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
					Rotation:     orbitRot,
					InitialPhase: theta,
					AngularSpeed: speed,
				},
			})
			ext := a + sharedPlanetVisualRadius + 24.0
			if ext > maxExtent {
				maxExtent = ext
			}
		}
		sys.boundingR = maxExtent
	}
	return nil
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
