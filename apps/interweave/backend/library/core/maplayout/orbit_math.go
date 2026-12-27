package maplayout

import (
	"hash/fnv"
	"math"
	"sort"
)

var (
	spiralKneeR     = spiralR0 * math.Exp(spiralK*spiralKneeT)
	spiralKneeSlope = spiralK * spiralKneeR
)

func fnv32a(s string) uint32 {
	h := fnv.New32a()
	_, _ = h.Write([]byte(s))
	return h.Sum32()
}

// spiralRadius 计算 C¹ 连续的混合对数-阿基米德螺线半径：
// t <= spiralKneeT 时按对数螺线增长保留银河中心旋涡感；
// t > spiralKneeT 时按切线斜率线性增长，确保任意大规模星系外圈等臂距无限扩展。
func spiralRadius(t float64) float64 {
	if t <= spiralKneeT {
		return spiralR0 * math.Exp(spiralK*t)
	}
	return spiralKneeR + spiralKneeSlope*(t-spiralKneeT)
}

// spiralTForRadius 是 spiralRadius 的精确闭式逆函数（对所有 r >= 1.0 成立）。
func spiralTForRadius(r float64) float64 {
	if r <= spiralKneeR {
		return math.Log(math.Max(r, 1.0)/spiralR0) / spiralK
	}
	return spiralKneeT + (r-spiralKneeR)/spiralKneeSlope
}

func spiralPoint(armIdx int, t float64) (x, y, r, ang float64) {
	r = spiralRadius(t)
	ang = (float64(armIdx)*2*math.Pi)/float64(numSpiralArms) + t
	x = math.Cos(ang) * r
	y = math.Sin(ang) * r
	return x, y, r, ang
}

func clampFloat(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

type orbitSpeedProfile struct {
	refA         float64
	baseSpeed    float64
	minBaseSpeed float64
	maxOmega     float64
	maxLinearV   float64
}

var (
	sTypeOrbitSpeed = orbitSpeedProfile{
		refA:         170.0,
		baseSpeed:    0.62,
		minBaseSpeed: 0.006,
		maxOmega:     1.80,
		maxLinearV:   260.0,
	}
	pTypeOrbitSpeed = orbitSpeedProfile{
		refA:         460.0,
		baseSpeed:    0.36,
		minBaseSpeed: 0.006,
		maxOmega:     0.65,
		maxLinearV:   210.0,
	}
)

// orbitRingGap 计算按轨道序号平滑收紧的径向安全间距：
// 近恒星轨道保留更大间距防卫星/行星环碰撞，稍远轨道指数衰减至本体防碰撞紧凑间距。
func orbitRingGap(ringIdx int, nearGap, farGap, decay float64) float64 {
	if ringIdx <= 0 || decay <= 0 {
		return nearGap
	}
	return farGap + (nearGap-farGap)*math.Exp(-float64(ringIdx)/decay)
}

func keplerBaseSpeed(semiMajor float64, profile orbitSpeedProfile) float64 {
	if semiMajor <= 0 {
		return profile.minBaseSpeed
	}
	raw := profile.baseSpeed * math.Pow(profile.refA/semiMajor, 1.5)
	if raw < profile.minBaseSpeed {
		return profile.minBaseSpeed
	}
	return raw
}

func planetUpperAngularSpeed(semiMajor float64, profile orbitSpeedProfile) float64 {
	if semiMajor <= 0 {
		return profile.maxOmega
	}
	return math.Min(profile.maxOmega, profile.maxLinearV/semiMajor)
}

// planetSpeedJitter 在开普勒第三定律 (ω ∝ a^-1.5) 基础上施加 [0.80, 1.25] 轨道微扰，
// 因独立轨道互不交叉，可安全放大速度差异感并让内圈快星更具动感。
func planetSpeedJitter(resourceID string) float64 {
	unit := float64(fnv32a(resourceID+":orbit-speed")) / float64(math.MaxUint32)
	return 0.80 + unit*0.45
}

// coreMutualAngularSpeed 按多星核包络半径与星系主旋向计算质心互绕角速度。
// 星核半径越大角速度越慢，并钳制在 [0.036, 0.140] rad/s 内，使双星/多星互绕肉眼清晰可见且不失稳重。
func coreMutualAngularSpeed(innerCoreR float64, systemSpin float64) float64 {
	if innerCoreR <= 0 {
		return coreMinAngularSpeed * systemSpin
	}
	speed := clampFloat(0.11*math.Pow(320.0/innerCoreR, 1.15), coreMinAngularSpeed, coreMaxAngularSpeed)
	return speed * systemSpin
}

// spinDirection 基于稳定拓扑标识确定性分配原行星盘主旋向（+1 顺时针 / -1 逆时针）。
func spinDirection(seed string) float64 {
	if fnv32a(seed)%2 == 0 {
		return 1.0
	}
	return -1.0
}

// planetIsRetrograde 基于独立盐值以约 10% 概率判定捕获逆行天体。
func planetIsRetrograde(resourceID string) bool {
	return float64(fnv32a(resourceID+":orbit-retrograde"))/float64(math.MaxUint32) < 0.10
}

// planetAngularSpeed 组合开普勒基速保底、轻微轨道微扰与角速度/线速度双上限，
// 并结合原行星盘主旋向与捕获逆行判定输出带符号角速度。
func planetAngularSpeed(semiMajor float64, profile orbitSpeedProfile, resourceID string, mainSpin float64) float64 {
	base := keplerBaseSpeed(semiMajor, profile)
	upper := planetUpperAngularSpeed(semiMajor, profile)
	speed := math.Max(1e-12, math.Min(base*planetSpeedJitter(resourceID), upper))
	dir := mainSpin
	if planetIsRetrograde(resourceID) {
		dir = -dir
	}
	return speed * dir
}

// planetSystemSpeedSpread 是同一星系内行星角速度的最快/最慢目标倍率。
const planetSystemSpeedSpread = 20.0

// normalizeSystemPlanetSpeeds 将同一星系内全部行星的角速度按既有快慢次序重映射到 1x..20x
// 对数跨度（保留顺/逆行方向），并按每颗行星所在轨道的角速度/线速度上限收敛最高速，
// 保证任意多行星星系内都能直观看到「有的转一圈、有的已转好几圈」的显著差异。
func normalizeSystemPlanetSpeeds(sys *systemWork) {
	type planetSpeedRef struct {
		orbit   *OrbitParams
		profile orbitSpeedProfile
	}
	refs := make([]planetSpeedRef, 0, len(sys.pPlanets))
	for _, sw := range sys.stars {
		for i := range sw.sPlanets {
			refs = append(refs, planetSpeedRef{orbit: &sw.sPlanets[i].Orbit, profile: sTypeOrbitSpeed})
		}
	}
	for i := range sys.pPlanets {
		refs = append(refs, planetSpeedRef{orbit: &sys.pPlanets[i].Orbit, profile: pTypeOrbitSpeed})
	}
	for _, node := range sys.nodes {
		for i := range node.pPlanets {
			refs = append(refs, planetSpeedRef{orbit: &node.pPlanets[i].Orbit, profile: pTypeOrbitSpeed})
		}
	}
	if len(refs) < 2 {
		return
	}
	sort.SliceStable(refs, func(i, j int) bool {
		ai, aj := math.Abs(refs[i].orbit.AngularSpeed), math.Abs(refs[j].orbit.AngularSpeed)
		if ai != aj {
			return ai > aj
		}
		if refs[i].orbit.SemiMajor != refs[j].orbit.SemiMajor {
			return refs[i].orbit.SemiMajor < refs[j].orbit.SemiMajor
		}
		return refs[i].orbit.Rotation < refs[j].orbit.Rotation
	})

	n := len(refs)
	factors := make([]float64, n)
	feasibleTop := math.Inf(1)
	for rank := range refs {
		factor := math.Pow(1.0/planetSystemSpeedSpread, float64(rank)/float64(n-1))
		factors[rank] = factor
		upper := planetUpperAngularSpeed(refs[rank].orbit.SemiMajor, refs[rank].profile)
		if capTop := upper / factor; capTop < feasibleTop {
			feasibleTop = capTop
		}
	}
	if !(feasibleTop > 0) || math.IsInf(feasibleTop, 0) {
		return
	}
	unit := float64(fnv32a(sys.minTagID+":system-speed-scale")) / float64(math.MaxUint32)
	top := feasibleTop * (0.82 + 0.18*unit)
	for rank, ref := range refs {
		dir := 1.0
		if ref.orbit.AngularSpeed < 0 {
			dir = -1.0
		}
		ref.orbit.AngularSpeed = math.Max(1e-12, top*factors[rank]) * dir
	}
}

func circleAngularSpeed(semiMajor, mass float64) float64 {
	if semiMajor <= 0 || mass <= 0 {
		return 0
	}
	return math.Sqrt(mass / (semiMajor * semiMajor * semiMajor))
}

// solveKeplerEccentricAnomaly 使用最多 8 步 Newton 迭代（|f| < 1e-12 早停）求解 M = E + e·sin(E)，
// 确保高达 e=0.72 的高偏心彗星轨道与前端 kinematics.ts 精度完全一致。
func solveKeplerEccentricAnomaly(meanAnomaly, ecc float64) float64 {
	if ecc == 0 {
		return meanAnomaly
	}
	twoPi := 2 * math.Pi
	m := meanAnomaly - twoPi*math.Round(meanAnomaly/twoPi)
	E := m
	for i := 0; i < 8; i++ {
		f := E + ecc*math.Sin(E) - m
		if math.Abs(f) < 1e-12 {
			break
		}
		fp := 1 + ecc*math.Cos(E)
		E -= f / fp
	}
	return E
}

// ellipseFocusMinFactor 计算焦心位于原点、中心在 (a*ecc, 0)、短半轴为 a*aspect 的椭圆上
// 任意一点到原点的最小距离与半长轴 a 的精确闭式比值。
// 当 aspect < 1 且 ecc < 1 - aspect^2 时，最小距离取在 cos(theta) = -ecc/(1 - aspect^2) 处，
// 严格闭合 aspect < sqrt(1 - ecc^2) 情形下的安全下界。
func ellipseFocusMinFactor(ecc, aspect float64) float64 {
	e := math.Abs(ecc)
	if aspect < 1.0 {
		denom := 1.0 - aspect*aspect
		if e < denom {
			radicand := 1.0 - (e*e)/denom
			if radicand > 0 {
				return aspect * math.Sqrt(radicand)
			}
		}
	}
	return math.Max(1e-6, 1.0-e)
}

func pointToSegDistSq(px, py, ax, ay, bx, by float64) float64 {
	abx := bx - ax
	aby := by - ay
	lenSq := abx*abx + aby*aby
	if lenSq <= 1e-18 {
		dx := px - ax
		dy := py - ay
		return dx*dx + dy*dy
	}
	t := ((px-ax)*abx + (py-ay)*aby) / lenSq
	if t < 0 {
		t = 0
	} else if t > 1 {
		t = 1
	}
	cx := ax + t*abx
	cy := ay + t*aby
	dx := px - cx
	dy := py - cy
	return dx*dx + dy*dy
}

func orient2D(ax, ay, bx, by, cx, cy float64) float64 {
	return (bx-ax)*(cy-ay) - (by-ay)*(cx-ax)
}

func segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy float64) bool {
	o1 := orient2D(ax, ay, bx, by, cx, cy)
	o2 := orient2D(ax, ay, bx, by, dx, dy)
	o3 := orient2D(cx, cy, dx, dy, ax, ay)
	o4 := orient2D(cx, cy, dx, dy, bx, by)
	return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))
}

func segToSegDistSq(ax, ay, bx, by, cx, cy, dx, dy float64) float64 {
	if segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
		return 0
	}
	d1 := pointToSegDistSq(ax, ay, cx, cy, dx, dy)
	d2 := pointToSegDistSq(bx, by, cx, cy, dx, dy)
	d3 := pointToSegDistSq(cx, cy, ax, ay, bx, by)
	d4 := pointToSegDistSq(dx, dy, ax, ay, bx, by)
	m := d1
	if d2 < m {
		m = d2
	}
	if d3 < m {
		m = d3
	}
	if d4 < m {
		m = d4
	}
	return m
}

// ellipseOrbit 描述单条旋转椭圆轨道的几何参数（值传递，零堆分配）。
type ellipseOrbit struct {
	a, b, f, rot float64
}

// minEllipsePairDistance 使用零堆分配两阶段局部细化算法计算两条椭圆曲线之间的最小欧氏距离：
// 阶段 1：48 点粗扫定位最近 Top-2 参数邻域；
// 阶段 2：在 Top-2 邻域各做 12 段细分并求精确线段-线段距离，消除大半径轨道上的弦切漏检。
func minEllipsePairDistance(e1, e2 ellipseOrbit) float64 {
	const (
		coarseN = 48
		refineN = 12
		twoPi   = 2 * math.Pi
		step    = twoPi / float64(coarseN)
	)
	cos1, sin1 := math.Cos(e1.rot), math.Sin(e1.rot)
	cos2, sin2 := math.Cos(e2.rot), math.Sin(e2.rot)

	var pts1 [coarseN][2]float64
	var pts2 [coarseN][2]float64
	for i := 0; i < coarseN; i++ {
		th := float64(i) * step
		ct, st := math.Cos(th), math.Sin(th)
		ex1 := e1.f + ct*e1.a
		ey1 := st * e1.b
		pts1[i] = [2]float64{ex1*cos1 - ey1*sin1, ex1*sin1 + ey1*cos1}

		ex2 := e2.f + ct*e2.a
		ey2 := st * e2.b
		pts2[i] = [2]float64{ex2*cos2 - ey2*sin2, ex2*sin2 + ey2*cos2}
	}

	best1DistSq, best2DistSq := math.Inf(1), math.Inf(1)
	best1I, best1J := 0, 0
	best2I, best2J := 0, 0

	for i := 0; i < coarseN; i++ {
		x1, y1 := pts1[i][0], pts1[i][1]
		for j := 0; j < coarseN; j++ {
			dx := x1 - pts2[j][0]
			dy := y1 - pts2[j][1]
			dSq := dx*dx + dy*dy
			if dSq < best1DistSq {
				best2DistSq, best2I, best2J = best1DistSq, best1I, best1J
				best1DistSq, best1I, best1J = dSq, i, j
			} else if dSq < best2DistSq && (i != best1I || j != best1J) {
				best2DistSq, best2I, best2J = dSq, i, j
			}
		}
	}

	minDistSq := best1DistSq
	candidates := [2][2]int{{best1I, best1J}, {best2I, best2J}}
	var seg1 [refineN + 1][2]float64
	var seg2 [refineN + 1][2]float64

	for c := 0; c < 2; c++ {
		ci, cj := candidates[c][0], candidates[c][1]
		t1Start := float64(ci-1) * step
		t2Start := float64(cj-1) * step
		subStep := (2.0 * step) / float64(refineN)

		for k := 0; k <= refineN; k++ {
			th1 := t1Start + float64(k)*subStep
			ex1 := e1.f + math.Cos(th1)*e1.a
			ey1 := math.Sin(th1) * e1.b
			seg1[k] = [2]float64{ex1*cos1 - ey1*sin1, ex1*sin1 + ey1*cos1}

			th2 := t2Start + float64(k)*subStep
			ex2 := e2.f + math.Cos(th2)*e2.a
			ey2 := math.Sin(th2) * e2.b
			seg2[k] = [2]float64{ex2*cos2 - ey2*sin2, ex2*sin2 + ey2*cos2}
		}

		for k := 0; k < refineN; k++ {
			ax, ay := seg1[k][0], seg1[k][1]
			bx, by := seg1[k+1][0], seg1[k+1][1]
			for m := 0; m < refineN; m++ {
				dSq := segToSegDistSq(ax, ay, bx, by, seg2[m][0], seg2[m][1], seg2[m+1][0], seg2[m+1][1])
				if dSq < minDistSq {
					minDistSq = dSq
					if minDistSq == 0 {
						return 0
					}
				}
			}
		}
	}

	return math.Sqrt(minDistSq)
}

func compareResourceOrder(a, b ResourceInput) bool {
	if a.CreatedAt != b.CreatedAt {
		return a.CreatedAt < b.CreatedAt
	}
	return a.ResourceID < b.ResourceID
}
