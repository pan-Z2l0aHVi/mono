import { describe, expect, it } from 'vite-plus/test'

import type { ResourceKind, TagColor } from '@/stores/library'

import {
  computeBodySpinAngularSpeed,
  evaluateBodySpinAngle,
  evaluateCometPosition,
  evaluateUniversePositions,
  planetOrbitKey,
  solveKeplerEccentricAnomaly,
  systemClockKey
} from '../kinematics'
import type { RenderUniverse } from '../types'

function makeCosmologyUniverse(): RenderUniverse {
  const a = 120
  const b = a * 0.72
  const focusShift = a * 0.16
  const rotation = 0.25
  const initialPhase = 0.7
  const ex0 = focusShift + Math.cos(initialPhase) * a
  const ey0 = Math.sin(initialPhase) * b
  const cosR = Math.cos(rotation)
  const sinR = Math.sin(rotation)

  return {
    systems: [
      {
        id: 1,
        multiStar: true,
        armIndex: 0,
        spiralT: 1,
        centerX: 300,
        centerY: 0,
        orbitRadius: 300,
        initialAngle: 0,
        angularSpeed: -0.008,
        coreAngularSpeed: 0.025,
        boundingRadius: 420,
        starIds: ['star-a', 'star-b']
      },
      {
        id: 2,
        multiStar: false,
        armIndex: 1,
        spiralT: 2,
        centerX: -400,
        centerY: 200,
        orbitRadius: Math.hypot(-400, 200),
        initialAngle: Math.atan2(200, -400),
        angularSpeed: -0.008,
        coreAngularSpeed: 0,
        boundingRadius: 180,
        starIds: ['star-single']
      }
    ],
    stars: [
      {
        id: 'star-a',
        name: 'Alpha',
        color: 'blue' as TagColor,
        systemId: 1,
        x: 180,
        y: 0,
        localX: -120,
        localY: 0,
        radius: 26,
        envelopeRadius: 180,
        tiltAngle: rotation,
        degree: 1,
        resourceCount: 3,
        topPriority: true
      },
      {
        id: 'star-b',
        name: 'Beta',
        color: 'pink' as TagColor,
        systemId: 1,
        x: 420,
        y: 0,
        localX: 120,
        localY: 0,
        radius: 24,
        envelopeRadius: 160,
        tiltAngle: 0,
        degree: 1,
        resourceCount: 2,
        topPriority: false
      },
      {
        id: 'star-single',
        name: 'Solo',
        color: 'green' as TagColor,
        systemId: 2,
        x: -400,
        y: 200,
        localX: 0,
        localY: 0,
        radius: 22,
        envelopeRadius: 120,
        tiltAngle: 0,
        degree: 0,
        resourceCount: 1,
        topPriority: true
      }
    ],
    planets: [
      {
        id: 's-planet',
        title: 'Eccentric S-Type',
        kind: 'document' as ResourceKind,
        thumbnailUrl: '',
        available: true,
        systemId: 1,
        starIds: ['star-a'],
        shared: false,
        x: 180 + ex0 * cosR - ey0 * sinR,
        y: 0 + ex0 * sinR + ey0 * cosR,
        radius: 13,
        orbit: {
          kind: 'exclusive',
          semiMajor: a,
          semiMinor: b,
          focusShift,
          rotation,
          initialPhase,
          angularSpeed: 0.08
        }
      },
      {
        id: 'p-planet',
        title: 'Uniform P-Type',
        kind: 'web' as ResourceKind,
        thumbnailUrl: '',
        available: true,
        systemId: 1,
        starIds: ['star-a', 'star-b'],
        shared: true,
        x: 300 + 360,
        y: 0,
        radius: 14,
        orbit: {
          kind: 'shared',
          semiMajor: 360,
          semiMinor: 280.8,
          focusShift: 0,
          rotation: 0,
          initialPhase: 0,
          angularSpeed: 0.03
        }
      }
    ],
    comets: [],
    gravityLinks: [
      {
        id: 'star-a::star-b',
        sourceId: 'star-a',
        targetId: 'star-b',
        systemId: 1,
        weight: 2
      }
    ],
    systemsEnvelopeRadius: 900,
    maxSpiralT: 4.2,
    galacticAngularSpeed: -0.008,
    totalResourceCount: 2,
    bounds: { minX: -1200, maxX: 1200, minY: -1200, maxY: 1200 },
    topologyHash: 'hash-cosmology'
  }
}

describe('map/engine/kinematics', () => {
  it('solveKeplerEccentricAnomaly 在大时间戳与多偏心率下残差收敛至 1e-12 内', () => {
    expect(solveKeplerEccentricAnomaly(1.234, 0)).toBe(1.234)
    const twoPi = Math.PI * 2
    for (const ecc of [0.16, 0.45, 0.72]) {
      for (const m of [-3.1, -0.4, 0, 1.7, Math.PI, 456.78]) {
        const E = solveKeplerEccentricAnomaly(m, ecc)
        const mNorm = m - twoPi * Math.round(m / twoPi)
        expect(Math.abs(E + ecc * Math.sin(E) - mNorm)).toBeLessThan(1e-12)
      }
    }
  })

  it('S 型椭圆轨道满足开普勒第二定律：近星点角速度严格大于远星点，且全程严格贴合绘制椭圆', () => {
    const uni = makeCosmologyUniverse()
    const planet = uni.planets[0]
    const { semiMajor: a, semiMinor: b, focusShift, rotation } = planet.orbit

    // t=0 初始位置与静态布局完全一致
    const pos0 = evaluateUniversePositions(uni, 0)
    const p0 = pos0.planets.get('s-planet')!
    expect(p0.x).toBeCloseTo(planet.x, 9)
    expect(p0.y).toBeCloseTo(planet.y, 9)

    // 任意时刻行星均严格落在以宿主恒星为焦点偏移后的椭圆方程上
    const cosR = Math.cos(rotation)
    const sinR = Math.sin(rotation)
    for (const t of [0, 3.5, 21.2, 180.0, 2000.0]) {
      const pos = evaluateUniversePositions(uni, t)
      const starPos = pos.stars.get('star-a')!
      const pPos = pos.planets.get('s-planet')!
      const dx = pPos.x - starPos.x
      const dy = pPos.y - starPos.y
      // 逆旋转回椭圆局部坐标系
      const lx = dx * cosR + dy * sinR
      const ly = -dx * sinR + dy * cosR
      const ellipseVal = ((lx - focusShift) / a) ** 2 + (ly / b) ** 2
      expect(ellipseVal).toBeCloseTo(1, 10)
    }

    // 1. 验证近星点（E=π）真近点角速度严格大于远星点（E=0）
    const ecc = focusShift / a
    const dt = 0.02
    const angleAt = (E: number) => Math.atan2(Math.sin(E) * b, focusShift + Math.cos(E) * a)
    const normalizeDelta = (d: number) => Math.abs(Math.atan2(Math.sin(d), Math.cos(d)))
    const trueAnomalyRate = (m: number) => {
      const e0 = solveKeplerEccentricAnomaly(m, ecc)
      const e1 = solveKeplerEccentricAnomaly(m + dt, ecc)
      return normalizeDelta(angleAt(e1) - angleAt(e0)) / dt
    }
    expect(trueAnomalyRate(Math.PI)).toBeGreaterThan(trueAnomalyRate(0))

    // 2. 从近星点（M=π）到远星点（M=2π）多相位采样，验证开普勒偏近点角速率 dE/dM 严格单调递减
    const eccentricRate = (m: number) => {
      const e0 = solveKeplerEccentricAnomaly(m, ecc)
      const e1 = solveKeplerEccentricAnomaly(m + dt, ecc)
      return normalizeDelta(e1 - e0) / dt
    }
    const sampleMs = [Math.PI, Math.PI * 1.25, Math.PI * 1.5, Math.PI * 1.75, Math.PI * 2]
    const rates = sampleMs.map(eccentricRate)
    for (let i = 1; i < rates.length; i++) {
      expect(rates[i]).toBeLessThan(rates[i - 1])
    }

    // 比较近星点距离与远星点距离：E=π 确实更接近宿主恒星
    const distAt = (E: number) => Math.hypot(focusShift + Math.cos(E) * a, Math.sin(E) * b)
    expect(distAt(Math.PI)).toBeLessThan(distAt(0))
  })

  it('多星系统绕质心刚体互绕：恒星间距恒定、S 型行星随宿主星平移、单星系不发生内核旋转', () => {
    const uni = makeCosmologyUniverse()
    const pos0 = evaluateUniversePositions(uni, 0)
    const a0 = pos0.stars.get('star-a')!
    const b0 = pos0.stars.get('star-b')!
    const d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y)

    const t = Math.PI / (2 * uni.systems[0].coreAngularSpeed) // 旋转 90°
    const posT = evaluateUniversePositions(uni, t)
    const sys1T = posT.systems.get(1)!
    const aT = posT.stars.get('star-a')!
    const bT = posT.stars.get('star-b')!

    // 1. 恒星间距刚体守恒
    expect(Math.hypot(aT.x - bT.x, aT.y - bT.y)).toBeCloseTo(d0, 9)

    // 2. 相对质心方向旋转了 90°（(-120, 0) -> (0, -120)）
    expect(aT.x - sys1T.x).toBeCloseTo(0, 6)
    expect(aT.y - sys1T.y).toBeCloseTo(-120, 6)
    expect(bT.x - sys1T.x).toBeCloseTo(0, 6)
    expect(bT.y - sys1T.y).toBeCloseTo(120, 6)

    // 3. 单星系（coreAngularSpeed = 0）恒星与星系中心严格重合
    const sys2T = posT.systems.get(2)!
    const soloT = posT.stars.get('star-single')!
    expect(sys2T.coreAngle).toBe(0)
    expect(soloT.x).toBeCloseTo(sys2T.x, 9)
    expect(soloT.y).toBeCloseTo(sys2T.y, 9)

    // 4. P 型行星保持匀速求值（仅随系统质心平移与匀速公转）
    const pPlanet = uni.planets[1]
    const pT = posT.planets.get('p-planet')!
    const pTheta = pPlanet.orbit.initialPhase + pPlanet.orbit.angularSpeed * t
    expect(pT.x - sys1T.x).toBeCloseTo(Math.cos(pTheta) * pPlanet.orbit.semiMajor, 9)
    expect(pT.y - sys1T.y).toBeCloseTo(Math.sin(pTheta) * pPlanet.orbit.semiMinor, 9)
  })

  it('三星及以上多星星团具有独立有界多体微扰，恒星相对间距随时间自然变化', () => {
    const base = makeCosmologyUniverse()
    const uni: RenderUniverse = {
      ...base,
      systems: [
        {
          ...base.systems[0],
          starIds: ['star-a', 'star-b', 'star-c']
        }
      ],
      stars: [
        base.stars[0],
        base.stars[1],
        {
          ...base.stars[0],
          id: 'star-c',
          name: 'Gamma',
          x: 200,
          y: 160,
          localX: 0,
          localY: 160
        }
      ],
      planets: [],
      comets: [],
      gravityLinks: []
    }
    const p0 = evaluateUniversePositions(uni, 0)
    const pT = evaluateUniversePositions(uni, 3.2)
    const d0 = Math.hypot(
      p0.stars.get('star-a')!.x - p0.stars.get('star-b')!.x,
      p0.stars.get('star-a')!.y - p0.stars.get('star-b')!.y
    )
    const dT = Math.hypot(
      pT.stars.get('star-a')!.x - pT.stars.get('star-b')!.x,
      pT.stars.get('star-a')!.y - pT.stars.get('star-b')!.y
    )
    expect(Math.abs(dT - d0)).toBeGreaterThan(5)
    expect(Math.abs(dT - d0)).toBeLessThan(180)
  })

  it('高偏心跨星系彗星满足开普勒椭圆贴合、近银心加速、反切线彗尾与退化防 NaN', () => {
    const a = 900
    const ecc = 0.68
    const b = a * Math.sqrt(1 - ecc * ecc)
    const focusShift = a * ecc
    const rotation = 0.65
    const initialPhase = 1.1
    const cosR = Math.cos(rotation)
    const sinR = Math.sin(rotation)
    const ex0 = focusShift + Math.cos(initialPhase) * a
    const ey0 = Math.sin(initialPhase) * b

    const comet: RenderUniverse['comets'][number] = {
      id: 'comet-1',
      title: 'Halley',
      kind: 'file' as ResourceKind,
      thumbnailUrl: '',
      available: true,
      x: ex0 * cosR - ey0 * sinR,
      y: ex0 * sinR + ey0 * cosR,
      radius: 12,
      orbit: {
        kind: 'comet',
        semiMajor: a,
        semiMinor: b,
        focusShift,
        rotation,
        initialPhase,
        angularSpeed: 0.04
      },
      tailAngle: 0
    }

    // t=0 连续性
    const c0 = evaluateCometPosition(comet, 0)
    expect(c0.x).toBeCloseTo(comet.x, 9)
    expect(c0.y).toBeCloseTo(comet.y, 9)

    // 任意时刻严格落在以 (0,0) 为焦点的椭圆方程上
    for (const t of [0, 2.5, 18.0, 120.0]) {
      const c = evaluateCometPosition(comet, t)
      const lx = c.x * cosR + c.y * sinR
      const ly = -c.x * sinR + c.y * cosR
      const ellipseVal = ((lx - focusShift) / a) ** 2 + (ly / b) ** 2
      expect(ellipseVal).toBeCloseTo(1, 9)
    }

    // 彗尾始终背向中心光源（银心 (0,0) 辐射压方向）
    const tSample = 14.2
    const pMid = evaluateCometPosition(comet, tSample)
    const expectedTail = Math.atan2(pMid.y, pMid.x)
    const angleDiff = Math.abs(
      Math.atan2(Math.sin(pMid.tailAngle - expectedTail), Math.cos(pMid.tailAngle - expectedTail))
    )
    expect(angleDiff).toBeLessThan(1e-4)

    // 近银心点 (E=π) 线速度严格大于远银心点 (E=0)
    const speedAtPhase = (phase: number) => {
      const probe = { ...comet, orbit: { ...comet.orbit, initialPhase: phase } }
      const pA = evaluateCometPosition(probe, 0)
      const pB = evaluateCometPosition(probe, 0.02)
      return Math.hypot(pB.x - pA.x, pB.y - pA.y) / 0.02
    }
    expect(speedAtPhase(Math.PI)).toBeGreaterThan(speedAtPhase(0))

    // semiMajor <= 0 退化保护不产生 NaN
    const degenerate = { ...comet, x: 123, y: -45, tailAngle: 0.9, orbit: { ...comet.orbit, semiMajor: 0 } }
    const degPos = evaluateCometPosition(degenerate, 10)
    expect(Number.isFinite(degPos.x)).toBe(true)
    expect(Number.isFinite(degPos.y)).toBe(true)
    expect(degPos).toMatchObject({ x: 123, y: -45, tailAngle: 0.9 })
    expect(Number.isFinite(degPos.spinAngle)).toBe(true)
  })

  it('UniverseClockState 支持各层级独立暂停偏移而不互相干扰', () => {
    const uni = makeCosmologyUniverse()
    uni.comets = [
      {
        id: 'comet-a',
        title: 'Comet A',
        kind: 'file' as ResourceKind,
        thumbnailUrl: '',
        available: true,
        x: 600,
        y: 0,
        radius: 12,
        orbit: {
          kind: 'comet',
          semiMajor: 400,
          semiMinor: 280,
          focusShift: 200,
          rotation: 0,
          initialPhase: 0,
          angularSpeed: 0.05
        },
        tailAngle: 0
      }
    ]
    const sys1Key = systemClockKey(uni.systems[0])
    const sPlanetKey = planetOrbitKey(uni.planets[0], sys1Key)

    const base0 = evaluateUniversePositions(uni, 0)
    const pausedS = evaluateUniversePositions(uni, {
      masterTime: 5,
      galacticPauseOffset: 5,
      systemCorePauseOffsets: new Map([[sys1Key, 5]]),
      planetOrbitPauseOffsets: new Map([[sPlanetKey, 5]]),
      cometPauseOffsets: new Map()
    })

    // 银心、sys1 核与 s-planet 均被冻结在 t=0 位置
    expect(pausedS.systems.get(1)!.x).toBeCloseTo(base0.systems.get(1)!.x, 9)
    expect(pausedS.stars.get('star-a')!.x).toBeCloseTo(base0.stars.get('star-a')!.x, 9)
    expect(pausedS.planets.get('s-planet')!.x).toBeCloseTo(base0.planets.get('s-planet')!.x, 9)

    // p-planet 与 comet-a 仍以 t=5 正常演进
    const free5 = evaluateUniversePositions(uni, 5)
    expect(pausedS.comets.get('comet-a')!.x).toBeCloseTo(free5.comets.get('comet-a')!.x, 9)
    expect(
      Math.hypot(
        pausedS.planets.get('p-planet')!.x - base0.planets.get('p-planet')!.x,
        pausedS.planets.get('p-planet')!.y - base0.planets.get('p-planet')!.y
      )
    ).toBeGreaterThan(1)
  })
  it('每颗行星与彗星均具确定性自转，且速度与正反方向随个体差异分布并受悬停暂停控制', () => {
    const planetSpeeds = Array.from({ length: 24 }, (_, i) => computeBodySpinAngularSpeed(`planet-${i}`, 'planet'))
    const cometSpeeds = Array.from({ length: 24 }, (_, i) => computeBodySpinAngularSpeed(`comet-${i}`, 'comet'))

    // 所有天体均非零自转，且同 ID 确定性一致
    for (const s of [...planetSpeeds, ...cometSpeeds]) {
      expect(Math.abs(s)).toBeGreaterThan(0)
    }
    expect(computeBodySpinAngularSpeed('planet-3', 'planet')).toBe(planetSpeeds[3])

    // 存在顺时针（>0）与逆时针（<0）两个方向以及不同速率
    expect(planetSpeeds.some(s => s > 0)).toBe(true)
    expect(planetSpeeds.some(s => s < 0)).toBe(true)
    expect(cometSpeeds.some(s => s > 0)).toBe(true)
    expect(cometSpeeds.some(s => s < 0)).toBe(true)
    expect(new Set(planetSpeeds.map(s => Math.abs(s).toFixed(4))).size).toBeGreaterThan(8)
    expect(new Set(cometSpeeds.map(s => Math.abs(s).toFixed(4))).size).toBeGreaterThan(8)

    // t=0 时保持端正姿态（spinAngle = 0），t>0 按角速度线性演进
    expect(evaluateBodySpinAngle('planet-1', 'planet', 0)).toBe(0)
    expect(evaluateBodySpinAngle('planet-1', 'planet', 2)).toBeCloseTo(planetSpeeds[1]! * 2, 9)

    // 悬停冻结单轨行星时，该行星自转角同步冻结，其余天体继续自转
    const uni = makeCosmologyUniverse()
    const sys1Key = systemClockKey(uni.systems[0])
    const sPlanetKey = planetOrbitKey(uni.planets[0], sys1Key)
    const pos = evaluateUniversePositions(uni, {
      masterTime: 4,
      galacticPauseOffset: 4,
      systemCorePauseOffsets: new Map([[sys1Key, 4]]),
      planetOrbitPauseOffsets: new Map([[sPlanetKey, 4]]),
      cometPauseOffsets: new Map()
    })
    expect(pos.planets.get('s-planet')!.spinAngle).toBe(0)
    expect(Math.abs(pos.planets.get('p-planet')!.spinAngle)).toBeGreaterThan(0)
  })

  it('skipPlanets 选项仅求值 includedPlanetIds 中的行星并跳过其余普通行星', () => {
    const uni: RenderUniverse = {
      systems: [
        {
          id: 1,
          multiStar: false,
          armIndex: 0,
          spiralT: 1,
          centerX: 0,
          centerY: 0,
          orbitRadius: 0,
          initialAngle: 0,
          angularSpeed: 0,
          coreAngularSpeed: 0,
          boundingRadius: 300,
          starIds: ['s1']
        }
      ],
      stars: [
        {
          id: 's1',
          name: 'S1',
          color: 'blue' as TagColor,
          systemId: 1,
          x: 0,
          y: 0,
          localX: 0,
          localY: 0,
          radius: 20,
          envelopeRadius: 200,
          tiltAngle: 0,
          degree: 0,
          resourceCount: 2,
          topPriority: true
        }
      ],
      planets: [
        {
          id: 'p1',
          title: 'P1',
          kind: 'image' as ResourceKind,
          thumbnailUrl: '',
          available: true,
          systemId: 1,
          starIds: ['s1'],
          shared: false,
          x: 100,
          y: 0,
          radius: 7.5,
          orbit: {
            kind: 'exclusive',
            semiMajor: 100,
            semiMinor: 95,
            focusShift: 5,
            rotation: 0,
            initialPhase: 0,
            angularSpeed: 0.2
          }
        },
        {
          id: 'p2',
          title: 'P2',
          kind: 'image' as ResourceKind,
          thumbnailUrl: '',
          available: true,
          systemId: 1,
          starIds: ['s1'],
          shared: false,
          x: -100,
          y: 0,
          radius: 7.5,
          orbit: {
            kind: 'exclusive',
            semiMajor: 100,
            semiMinor: 95,
            focusShift: 5,
            rotation: 0,
            initialPhase: Math.PI,
            angularSpeed: 0.2
          }
        }
      ],
      comets: [],
      gravityLinks: [],
      systemsEnvelopeRadius: 300,
      maxSpiralT: 4.2,
      galacticAngularSpeed: 0,
      totalResourceCount: 2,
      bounds: { minX: -300, maxX: 300, minY: -300, maxY: 300 },
      topologyHash: 'h'
    }
    const pos = evaluateUniversePositions(uni, 1.5, undefined, {
      skipPlanets: true,
      includedPlanetIds: new Set(['p1'])
    })
    expect(pos.planets.has('p1')).toBe(true)
    expect(pos.planets.has('p2')).toBe(false)
    expect(pos.stars.has('s1')).toBe(true)
  })

  it('索引路径（visibleSystemIds 与 skipPlanets + includedPlanetIds）与全量求值严格等价且忽略非行星 ID', () => {
    const base = makeCosmologyUniverse()
    const uni: RenderUniverse = {
      ...base,
      planets: [
        ...base.planets,
        {
          id: 'sys2-planet',
          title: 'System 2 Planet',
          kind: 'image' as ResourceKind,
          thumbnailUrl: '',
          available: true,
          systemId: 2,
          starIds: ['star-single'],
          shared: false,
          x: -400 + 90,
          y: 200,
          radius: 11,
          orbit: {
            kind: 'exclusive',
            semiMajor: 90,
            semiMinor: 75,
            focusShift: 12,
            rotation: 0.4,
            initialPhase: 0.3,
            angularSpeed: 0.06
          }
        }
      ]
    }

    const t = 12.75
    const full = evaluateUniversePositions(uni, t)

    // 仅 system 1 可见，但 includedPlanetIds 额外包含 system 2 的行星、已可见行星以及非行星 ID
    const partial = evaluateUniversePositions(uni, t, undefined, {
      visibleSystemIds: new Set([1]),
      includedPlanetIds: new Set(['s-planet', 'sys2-planet', 'star-a', 'unknown-id'])
    })
    expect(partial.planets.size).toBe(3)
    for (const id of ['s-planet', 'p-planet', 'sys2-planet']) {
      expect(partial.planets.get(id)).toEqual(full.planets.get(id))
    }

    // 仅 system 2 可见且无 includedPlanetIds：只求值 system 2 行星
    const sys2Only = evaluateUniversePositions(uni, t, undefined, {
      visibleSystemIds: new Set([2])
    })
    expect([...sys2Only.planets.keys()]).toEqual(['sys2-planet'])
    expect(sys2Only.planets.get('sys2-planet')).toEqual(full.planets.get('sys2-planet'))

    // skipPlanets 模式下按 planetIndexById 仅求值 includedPlanetIds 中真实存在的行星
    const skipOnly = evaluateUniversePositions(uni, t, undefined, {
      skipPlanets: true,
      includedPlanetIds: new Set(['p-planet', 'star-single', 'non-existent'])
    })
    expect([...skipOnly.planets.keys()]).toEqual(['p-planet'])
    expect(skipOnly.planets.get('p-planet')).toEqual(full.planets.get('p-planet'))

    // 空可见星系集合、不存在的 systemId 与无 includedPlanetIds 的 skipPlanets 均安全返回空行星映射
    expect(evaluateUniversePositions(uni, t, undefined, { visibleSystemIds: new Set() }).planets.size).toBe(0)
    expect(evaluateUniversePositions(uni, t, undefined, { visibleSystemIds: new Set([999]) }).planets.size).toBe(0)
    expect(evaluateUniversePositions(uni, t, undefined, { skipPlanets: true }).planets.size).toBe(0)
  })
})
