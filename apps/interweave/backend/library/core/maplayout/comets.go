package maplayout

import (
	"context"
	"math"
	"sort"
)

// layoutComets 排布跨多恒星系高偏心开普勒大椭圆彗星（以中心黑洞 (0,0) 为焦点，全量常驻，按 CreatedAt ASC, ResourceID ASC 确定性排布）。
func layoutComets(
	ctx context.Context,
	cometResources []ResourceInput,
	out *UniverseLayout,
	systemsEnvelopeR float64,
) (float64, error) {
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

	starTree := newCircleBVH(len(out.Stars) * 2)
	for i, st := range out.Stars {
		req := st.Radius*starVisualHaloFactor + cometVisualRadius + minBodyClearance
		starTree.insert(st.X, st.Y, req, i)
	}
	bucketTree := newCircleBVH(len(systemBuckets) * 2)
	for i, sb := range systemBuckets {
		bucketTree.insert(sb.centerX, sb.centerY, sb.coarseR, i)
	}
	cometReq := 2*cometVisualRadius + minBodyClearance
	// 已放彗星按碰撞半径做空间哈希：相位候选点只需查相邻 3×3 格，避免大偏心率 AABB 互相包含导致 O(n²) 扫描。
	cometCell := cometReq
	if cometCell <= 0 {
		cometCell = 1
	}
	cometHeads := make(map[[2]int]int, len(cometResources))
	cometNext := make([]int, len(cometResources))
	cometCellKey := func(x, y float64) [2]int {
		return [2]int{int(math.Floor(x / cometCell)), int(math.Floor(y / cometCell))}
	}

	cometOuterR := 0.0
	twoPi := 2 * math.Pi
	for idx, c := range cometResources {
		if idx%16 == 0 {
			if err := ctx.Err(); err != nil {
				return 0, err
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
		rawOmega := (0.018 + hSpeed*(0.056-0.018)) * math.Pow(900.0/math.Max(a, 300.0), 0.55)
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
			starTree.query(cx, cy, 0, func(item int) bool {
				st := out.Stars[item]
				req := st.Radius*starVisualHaloFactor + cometVisualRadius + minBodyClearance
				dx := cx - st.X
				dy := cy - st.Y
				distSq := dx*dx + dy*dy
				clear := math.Sqrt(distSq) - req
				if clear < minClear {
					minClear = clear
				}
				return false
			})
			bucketTree.query(cx, cy, 0, func(item int) bool {
				sb := systemBuckets[item]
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
				return false
			})
			cell := cometCellKey(cx, cy)
			cellX, cellY := cell[0], cell[1]
			for offsetX := -1; offsetX <= 1; offsetX++ {
				for offsetY := -1; offsetY <= 1; offsetY++ {
					for itemPlus := cometHeads[[2]int{cellX + offsetX, cellY + offsetY}]; itemPlus != 0; {
						item := itemPlus - 1
						prev := out.Comets[item]
						itemPlus = cometNext[item]
						dx := cx - prev.X
						dy := cy - prev.Y
						clear := math.Sqrt(dx*dx+dy*dy) - cometReq
						if clear < minClear {
							minClear = clear
						}
					}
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

		// 初始彗尾背向中心光源（银心辐射压方向）；仅在坐标退化为原点时回退反切线方向。
		tailAngle := math.Atan2(bestY, bestX)
		if bestX == 0 && bestY == 0 {
			vxLocal := -a * math.Sin(bestTheta) * dir
			vyLocal := b * math.Cos(bestTheta) * dir
			vxWorld := vxLocal*cosR - vyLocal*sinR
			vyWorld := vxLocal*sinR + vyLocal*cosR
			tailAngle = math.Atan2(-vyWorld, -vxWorld)
		}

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
		cell := cometCellKey(bestX, bestY)
		idx := len(out.Comets) - 1
		cometNext[idx] = cometHeads[cell]
		cometHeads[cell] = idx + 1
		if ext := rApo + cometRadius + 60.0; ext > cometOuterR {
			cometOuterR = ext
		}
	}
	return cometOuterR, nil
}
