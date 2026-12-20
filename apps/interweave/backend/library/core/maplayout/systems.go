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

// layoutExclusiveOrbits 为每颗恒星排布 S 型专属独立椭圆轨道（每颗行星独占一条轨道，按 CreatedAt ASC, ResourceID ASC 确定性排序）。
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
		sw.sPlanets = make([]PlanetLayout, 0, len(sw.exclusivePlanets))
		sMinGap := 2*planetVisualRadius + minBodyClearance
		type placedOrbit struct {
			a, b, f, rot float64
		}
		var recent [3]placedOrbit
		recentCount := 0
		prevA := 0.0
		prevMaxExtent := 0.0

		for idx, res := range sw.exclusivePlanets {
			hTilt := float64(fnv32a(res.ResourceID+":orbit-tilt")) / float64(math.MaxUint32)
			hEcc := float64(fnv32a(res.ResourceID+":orbit-ecc")) / float64(math.MaxUint32)
			hGap := float64(fnv32a(res.ResourceID+":orbit-gap")) / float64(math.MaxUint32)

			// 宇宙学自然轨道：内圈近圆，外圈偏心率略增；每条轨道带有轻微进动倾角与非等距间距
			ecc := 0.04 + math.Min(0.11, float64(idx)*0.008+hEcc*0.05)
			aspect := math.Max(0.84, math.Sqrt(1.0-ecc*ecc)*(0.92+hEcc*0.06))
			minFactor := ellipseFocusMinFactor(ecc, aspect)
			orbitRot := sw.tiltAngle + (hTilt-0.5)*0.40
			cosR := math.Cos(orbitRot)
			sinR := math.Sin(orbitRot)

			var a float64
			if idx == 0 {
				a = baseClearR / minFactor
			} else {
				a = prevA + sMinGap/minFactor + hGap*10.0
				// O(1) 解析快速排除：若当前椭圆最小焦距已严格超出此前全部轨道最大远心距 + 安全间隙，无需采样
				if a*minFactor <= prevMaxExtent+sMinGap+1.0 {
					safe := false
					for pass := 0; pass < 16; pass++ {
						bTry := a * aspect
						fTry := a * ecc
						minD := math.Inf(1)
						for rIdx := 0; rIdx < recentCount; rIdx++ {
							prev := recent[rIdx]
							d := minEllipsePairDistance(prev.a, prev.b, prev.f, prev.rot, a, bTry, fTry, orbitRot)
							if d < minD {
								minD = d
							}
						}
						if minD >= sMinGap+1.0 {
							safe = true
							break
						}
						a += (sMinGap + 2.0 - minD) / minFactor
						if a*minFactor > prevMaxExtent+sMinGap+1.0 {
							safe = true
							break
						}
					}
					if !safe {
						a = math.Max(a, (prevMaxExtent+sMinGap+2.0)/minFactor)
					}
				}
			}
			b := a * aspect
			fShift := a * ecc
			prevA = a
			if extA := a * (1.0 + ecc); extA > prevMaxExtent {
				prevMaxExtent = extA
			}
			if recentCount < len(recent) {
				recent[recentCount] = placedOrbit{a: a, b: b, f: fShift, rot: orbitRot}
				recentCount++
			} else {
				recent[0] = recent[1]
				recent[1] = recent[2]
				recent[2] = placedOrbit{a: a, b: b, f: fShift, rot: orbitRot}
			}

			// 每颗行星独占一条独立轨道，按自身 ResourceID 派生独立角速度与黄金角初始相位
			ringSpeed := planetAngularSpeed(a, sTypeOrbitSpeed, res.ResourceID, starSpin)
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
					AngularSpeed: ringSpeed,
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
func layoutSystemInternals(ctx context.Context, systems []*systemWork, starByID map[string]*starWork) error {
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

		for i, sw := range sys.stars {
			ang := (float64(i) * 2 * math.Pi) / float64(m)
			if m != 2 {
				ang -= math.Pi / 2
			}
			initR := avgEnv*1.55 + 120.0
			sw.localX = math.Cos(ang) * initR
			sw.localY = math.Sin(ang) * initR
		}

		for iter := 0; iter < 140; iter++ {
			if iter%16 == 0 {
				if err := ctx.Err(); err != nil {
					return err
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
		// 3 颗及以上恒星的星团在前端存在平滑饱和的多体微扰摆动（<= 36），预留 48px 外包络净空
		if m >= 3 {
			innerCoreR += 48.0
		}

		// P 型环多星独立椭圆轨道（每颗共享行星独占一条轨道，按归属恒星数 ASC、CreatedAt ASC、ResourceID ASC 确定性排序）。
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
		sys.pPlanets = make([]PlanetLayout, 0, len(sys.shared))
		pMinGap := 2*sharedPlanetVisualRadius + minBodyClearance
		type placedPOrbit struct {
			a, b, rot float64
		}
		var recentP [3]placedPOrbit
		recentPCount := 0
		prevPA := 0.0
		prevPMaxExtent := 0.0

		for idx, res := range sys.shared {
			hTilt := float64(fnv32a(res.ResourceID+":p-tilt")) / float64(math.MaxUint32)
			hAspect := float64(fnv32a(res.ResourceID+":p-aspect")) / float64(math.MaxUint32)
			hGap := float64(fnv32a(res.ResourceID+":p-gap")) / float64(math.MaxUint32)

			aspect := 0.84 + hAspect*0.10
			orbitRot := majorTilt + (hTilt-0.5)*0.36
			cosT := math.Cos(orbitRot)
			sinT := math.Sin(orbitRot)

			var a float64
			if idx == 0 {
				a = minB / aspect
			} else {
				a = prevPA + pMinGap/aspect + hGap*10.0
				if a*aspect <= prevPMaxExtent+pMinGap+1.0 {
					safe := false
					for pass := 0; pass < 16; pass++ {
						bTry := a * aspect
						minD := math.Inf(1)
						for rIdx := 0; rIdx < recentPCount; rIdx++ {
							prev := recentP[rIdx]
							d := minEllipsePairDistance(prev.a, prev.b, 0, prev.rot, a, bTry, 0, orbitRot)
							if d < minD {
								minD = d
							}
						}
						if minD >= pMinGap+1.0 {
							safe = true
							break
						}
						a += (pMinGap + 2.0 - minD) / aspect
						if a*aspect > prevPMaxExtent+pMinGap+1.0 {
							safe = true
							break
						}
					}
					if !safe {
						a = math.Max(a, (prevPMaxExtent+pMinGap+2.0)/aspect)
					}
				}
			}
			b := a * aspect
			prevPA = a
			if a > prevPMaxExtent {
				prevPMaxExtent = a
			}
			if recentPCount < len(recentP) {
				recentP[recentPCount] = placedPOrbit{a: a, b: b, rot: orbitRot}
				recentPCount++
			} else {
				recentP[0] = recentP[1]
				recentP[1] = recentP[2]
				recentP[2] = placedPOrbit{a: a, b: b, rot: orbitRot}
			}

			ringSpeed := planetAngularSpeed(a, pTypeOrbitSpeed, res.ResourceID, systemSpin)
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
					AngularSpeed: ringSpeed,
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
