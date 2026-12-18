package maplayout

import (
	"hash/fnv"
	"math"
)

func fnv32a(s string) uint32 {
	h := fnv.New32a()
	_, _ = h.Write([]byte(s))
	return h.Sum32()
}

func spiralPoint(armIdx int, t float64) (x, y, r, ang float64) {
	r = spiralR0 * math.Exp(spiralK*t)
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
		refA:         120.0,
		baseSpeed:    0.35,
		minBaseSpeed: 0.008,
		maxOmega:     0.75,
		maxLinearV:   135.0,
	}
	pTypeOrbitSpeed = orbitSpeedProfile{
		refA:         260.0,
		baseSpeed:    0.24,
		minBaseSpeed: 0.008,
		maxOmega:     0.30,
		maxLinearV:   115.0,
	}
)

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

// planetSpeedJitter 在开普勒第三定律 (ω ∝ a^-1.5) 基础上施加极轻微的偏心/轨道微扰 [0.96, 1.04]，
// 避免外圈行星反超内圈行星的逆开普勒现象。
func planetSpeedJitter(resourceID string) float64 {
	unit := float64(fnv32a(resourceID+":orbit-speed")) / float64(math.MaxUint32)
	return 0.96 + unit*0.08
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
	upper := profile.maxOmega
	if semiMajor > 0 {
		upper = math.Min(profile.maxOmega, profile.maxLinearV/semiMajor)
	}
	speed := math.Max(1e-4, math.Min(base*planetSpeedJitter(resourceID), upper))
	dir := mainSpin
	if planetIsRetrograde(resourceID) {
		dir = -dir
	}
	return speed * dir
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

func minEllipsePairDistance(a1, b1, f1, rot1, a2, b2, f2, rot2 float64) float64 {
	const samples = 36
	cos1, sin1 := math.Cos(rot1), math.Sin(rot1)
	cos2, sin2 := math.Cos(rot2), math.Sin(rot2)
	var pts1 [samples][2]float64
	for i := 0; i < samples; i++ {
		th := (float64(i) * 2 * math.Pi) / float64(samples)
		ex := f1 + math.Cos(th)*a1
		ey := math.Sin(th) * b1
		pts1[i] = [2]float64{ex*cos1 - ey*sin1, ex*sin1 + ey*cos1}
	}
	minDist := math.Inf(1)
	for j := 0; j < samples; j++ {
		th := (float64(j) * 2 * math.Pi) / float64(samples)
		ex := f2 + math.Cos(th)*a2
		ey := math.Sin(th) * b2
		x2, y2 := ex*cos2-ey*sin2, ex*sin2+ey*cos2
		for i := 0; i < samples; i++ {
			d := math.Hypot(x2-pts1[i][0], y2-pts1[i][1])
			if d < minDist {
				minDist = d
			}
		}
	}
	return minDist
}

func compareResourceOrder(a, b ResourceInput) bool {
	if a.CreatedAt != b.CreatedAt {
		return a.CreatedAt < b.CreatedAt
	}
	return a.ResourceID < b.ResourceID
}
