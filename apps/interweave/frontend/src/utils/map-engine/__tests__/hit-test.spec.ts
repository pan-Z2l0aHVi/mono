import { describe, expect, it } from 'vite-plus/test'

import type { ResourceKind, TagColor } from '@/stores/library'

import { hitTestPlanetOrbit, hitTestUniverse } from '../hit-test'
import { evaluateUniversePositions, resolveTargetWorldPosition } from '../kinematics'
import { computeMicroPlanetRingMetrics } from '../metrics'
import type { RenderUniverse } from '../types'

function makeUniverse(): RenderUniverse {
  return {
    systems: [
      {
        id: 1,
        multiStar: true,
        armIndex: 0,
        spiralT: 1,
        centerX: 100,
        centerY: 0,
        orbitRadius: 100,
        initialAngle: 0,
        angularSpeed: 0.01,
        coreAngularSpeed: 0.02,
        boundingRadius: 240,
        starIds: ['star-a', 'star-b']
      }
    ],
    stars: [
      {
        id: 'star-a',
        name: 'Alpha',
        color: 'blue' as TagColor,
        systemId: 1,
        x: 0,
        y: 0,
        localX: -100,
        localY: 0,
        radius: 26,
        envelopeRadius: 90,
        tiltAngle: 0,
        degree: 1,
        resourceCount: 3,
        topPriority: true
      },
      {
        id: 'star-b',
        name: 'Beta',
        color: 'pink' as TagColor,
        systemId: 1,
        x: 200,
        y: 0,
        localX: 100,
        localY: 0,
        radius: 24,
        envelopeRadius: 80,
        tiltAngle: 0,
        degree: 1,
        resourceCount: 2,
        topPriority: false
      }
    ],
    planets: [
      {
        id: 'res-1',
        title: 'Exclusive Doc',
        kind: 'document' as ResourceKind,
        thumbnailUrl: '',
        available: true,
        systemId: 1,
        starIds: ['star-a'],
        shared: false,
        x: 60,
        y: 0,
        radius: 13,
        orbit: {
          kind: 'exclusive',
          semiMajor: 60,
          semiMinor: 44,
          focusShift: 0,
          rotation: 0,
          initialPhase: 0,
          angularSpeed: 0.1
        }
      }
    ],
    comets: [
      {
        id: 'res-comet',
        title: 'Loose File',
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
          angularSpeed: -0.02
        },
        tailAngle: Math.PI * 0.5
      }
    ],
    gravityLinks: [
      {
        id: 'star-a::star-b',
        sourceId: 'star-a',
        targetId: 'star-b',
        systemId: 1,
        weight: 2
      }
    ],
    systemsEnvelopeRadius: 340,
    maxSpiralT: 4.2,
    galacticAngularSpeed: -0.008,
    totalResourceCount: 2,
    bounds: { minX: -700, maxX: 700, minY: -700, maxY: 700 },
    topologyHash: 'hash-1'
  }
}

describe('map/engine/hitTest', () => {
  it('天体（恒星/行星/彗星）命中优先级严格高于引力线，轨道不可点击', () => {
    const uni = makeUniverse()
    const pos = evaluateUniversePositions(uni, 0)

    // 命中恒星
    expect(hitTestUniverse({ x: 5, y: 0 }, uni, pos, 1)).toEqual({ kind: 'star', id: 'star-a' })

    // 行星正好压在 star-a 到 star-b 引力线 (60, 0) 上：行星必须优先于引力线
    expect(hitTestUniverse({ x: 60, y: 0 }, uni, pos, 1)).toEqual({ kind: 'planet', id: 'res-1' })

    // 命中彗星
    expect(hitTestUniverse({ x: 600, y: 0 }, uni, pos, 1)).toEqual({ kind: 'comet', id: 'res-comet' })

    // 引力线中段（避开天体）可命中引力线
    expect(hitTestUniverse({ x: 125, y: 2 }, uni, pos, 1)).toEqual({
      kind: 'gravityLink',
      id: 'star-a::star-b',
      sourceId: 'star-a',
      targetId: 'star-b'
    })

    // 纯轨道点（(0, 44) 在椭圆轨上但无天体）必须返回 null
    expect(hitTestUniverse({ x: 0, y: 44 }, uni, pos, 1)).toBeNull()
  })

  it('宏观超远景下为恒星保留最小屏幕热区保底', () => {
    const uni = makeUniverse()
    const pos = evaluateUniversePositions(uni, 0)
    // zoom = 0.1 时 12 / 0.1 = 120 世界单位热区，点击距离恒星 80 世界单位仍可命中
    expect(hitTestUniverse({ x: -80, y: 0 }, uni, pos, 0.1)).toEqual({ kind: 'star', id: 'star-a' })
  })

  it('公转时钟推进后轨道坐标实时平滑演进', () => {
    const uni = makeUniverse()
    const pos0 = evaluateUniversePositions(uni, 0)
    const pos1 = evaluateUniversePositions(uni, 10)

    const p0 = pos0.planets.get('res-1')!
    const p1 = pos1.planets.get('res-1')!
    expect(Math.hypot(p1.x - p0.x, p1.y - p0.y)).toBeGreaterThan(1)

    const c0 = pos0.comets.get('res-comet')!
    const c1 = pos1.comets.get('res-comet')!
    expect(c1.y).toBeLessThan(c0.y)
  })

  it('多星核绕质心互绕后，恒星、S 型行星、引力线命中与焦点追踪坐标保持一致', () => {
    const uni = makeUniverse()
    const t = Math.PI / (2 * 0.02) // 星核旋转 90°
    const pos = evaluateUniversePositions(uni, t)

    const starAPos = resolveTargetWorldPosition({ kind: 'star', id: 'star-a' }, pos)!
    const starBPos = resolveTargetWorldPosition({ kind: 'star', id: 'star-b' }, pos)!
    const planetPos = resolveTargetWorldPosition({ kind: 'planet', id: 'res-1' }, pos)!
    const linkMid = resolveTargetWorldPosition(
      { kind: 'gravityLink', id: 'star-a::star-b', sourceId: 'star-a', targetId: 'star-b' },
      pos
    )!

    expect(hitTestUniverse(starAPos, uni, pos, 1)).toEqual({ kind: 'star', id: 'star-a' })
    expect(hitTestUniverse(starBPos, uni, pos, 1)).toEqual({ kind: 'star', id: 'star-b' })
    expect(hitTestUniverse(planetPos, uni, pos, 1)).toEqual({ kind: 'planet', id: 'res-1' })
    expect(hitTestUniverse(linkMid, uni, pos, 1)).toEqual({
      kind: 'gravityLink',
      id: 'star-a::star-b',
      sourceId: 'star-a',
      targetId: 'star-b'
    })
  })

  it('微观缩放下点击行星彩色外环色带边缘仍可准确命中行星', () => {
    const uni = makeUniverse()
    const pos = evaluateUniversePositions(uni, 0)
    const pl = uni.planets[0]!
    const outerR = computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, false).outerRadius
    // 点击行星外环边缘内侧（outerR - 0.5）应准确命中行星
    expect(hitTestUniverse({ x: 60, y: outerR - 0.5 }, uni, pos, 1.4)).toEqual({ kind: 'planet', id: 'res-1' })
  })

  it('置顶彗星抗抢占，且 meso/micro 下行星/彗星优先于恒星、macro 下恒星优先于行星', () => {
    const uni = makeUniverse()
    // 将彗星放到与行星 (60, 0) 完全重合的位置
    uni.comets[0].x = 60
    uni.comets[0].y = 0
    uni.comets[0].orbit = {
      kind: 'comet',
      semiMajor: 40,
      semiMinor: 30,
      focusShift: 20,
      rotation: 0,
      initialPhase: 0,
      angularSpeed: -0.02
    }
    const pos = evaluateUniversePositions(uni, 0)

    // 无置顶时行星优先于彗星
    expect(hitTestUniverse({ x: 60, y: 0 }, uni, pos, 1, null, { lod: 'micro' })).toEqual({
      kind: 'planet',
      id: 'res-1'
    })
    // 置顶彗星（preferredTarget / promotedCometIds）抗掠过行星抢占
    expect(
      hitTestUniverse(
        { x: 60, y: 0 },
        uni,
        pos,
        1,
        { kind: 'comet', id: 'res-comet' },
        {
          lod: 'micro',
          promotedCometIds: new Set(['res-comet'])
        }
      )
    ).toEqual({
      kind: 'comet',
      id: 'res-comet'
    })

    // 行星与恒星 (0, 0) 重合时：meso/micro 行星优先于恒星，macro 恒星优先于行星
    uni.planets[0].x = 0
    uni.planets[0].y = 0
    uni.planets[0].orbit.semiMajor = 0
    uni.planets[0].orbit.semiMinor = 0
    uni.planets[0].orbit.focusShift = 0
    const posOverlap = evaluateUniversePositions(uni, 0)
    expect(hitTestUniverse({ x: 0, y: 0 }, uni, posOverlap, 0.5, null, { lod: 'meso' })).toEqual({
      kind: 'planet',
      id: 'res-1'
    })
    expect(hitTestUniverse({ x: 0, y: 0 }, uni, posOverlap, 1.0, null, { lod: 'micro' })).toEqual({
      kind: 'planet',
      id: 'res-1'
    })
    expect(hitTestUniverse({ x: 0, y: 0 }, uni, posOverlap, 0.15, null, { lod: 'macro' })).toEqual({
      kind: 'star',
      id: 'star-a'
    })

    // 置顶彗星与恒星 (0, 0) 重合时：无论 micro 还是 macro 下均应稳定命中置顶彗星而不被恒星抢占
    const uniCometOnStar = makeUniverse()
    uniCometOnStar.comets[0].x = 0
    uniCometOnStar.comets[0].y = 0
    uniCometOnStar.comets[0].orbit = {
      kind: 'comet',
      semiMajor: 0,
      semiMinor: 0,
      focusShift: 0,
      rotation: 0,
      initialPhase: 0,
      angularSpeed: -0.02
    }
    const posCometOnStar = evaluateUniversePositions(uniCometOnStar, 0)
    expect(
      hitTestUniverse(
        { x: 0, y: 0 },
        uniCometOnStar,
        posCometOnStar,
        1.0,
        { kind: 'comet', id: 'res-comet' },
        { lod: 'micro', promotedCometIds: new Set(['res-comet']) }
      )
    ).toEqual({ kind: 'comet', id: 'res-comet' })
    expect(
      hitTestUniverse(
        { x: 0, y: 0 },
        uniCometOnStar,
        posCometOnStar,
        0.15,
        { kind: 'comet', id: 'res-comet' },
        { lod: 'macro', promotedCometIds: new Set(['res-comet']) }
      )
    ).toEqual({ kind: 'comet', id: 'res-comet' })
  })

  it('宏观低缩放下相邻恒星/行星热区重叠时仍按最近距离切换，不发生粘滞锁死', () => {
    const base = makeUniverse()
    const uni: RenderUniverse = {
      ...base,
      planets: [
        ...base.planets,
        {
          ...base.planets[0],
          id: 'res-2',
          title: 'Adjacent Planet',
          x: 110,
          y: 0,
          orbit: { ...base.planets[0].orbit, semiMajor: 110 }
        }
      ]
    }
    const pos = evaluateUniversePositions(uni, 0)

    // zoom=0.05 时恒星最小热区 12/0.05=240，star-a(0,0) 与 star-b(200,0) 热区重叠；
    // 即使 preferredTarget 为 star-a，指针移到 star-b 中心仍应切到 star-b
    expect(hitTestUniverse({ x: 200, y: 0 }, uni, pos, 0.05, { kind: 'star', id: 'star-a' })).toEqual({
      kind: 'star',
      id: 'star-b'
    })

    // zoom=0.25 时行星中观热区重叠（距恒星均在热区外）；指针移到 res-2 中心时应切到 res-2
    expect(hitTestUniverse({ x: 110, y: 0 }, uni, pos, 0.25, { kind: 'planet', id: 'res-1' })).toEqual({
      kind: 'planet',
      id: 'res-2'
    })
  })

  it('最小 LOD（macro）及低缩放/屏幕过小轨道不触发行星轨道线独立 hover，清晰缩放档正常命中轨道', () => {
    const base = makeUniverse()
    const uni: RenderUniverse = {
      ...base,
      planets: [
        base.planets[0],
        {
          ...base.planets[0],
          id: 'res-wide',
          title: 'Wide Orbit Planet',
          x: 0,
          y: 90,
          orbit: {
            ...base.planets[0].orbit,
            semiMajor: 100,
            semiMinor: 90,
            initialPhase: Math.PI * 0.5
          }
        }
      ]
    }
    const pos = evaluateUniversePositions(uni, 0)

    // 1. macro 最小 LOD（zoom = 0.18）：精确落在轨道椭圆点 (0, 44) 与 (100, 0) 上均不触发轨道 hover，但恒星/行星本体仍可命中
    expect(hitTestPlanetOrbit({ x: 0, y: 44 }, uni, pos, 0.18, 'macro')).toBeNull()
    expect(hitTestPlanetOrbit({ x: 100, y: 0 }, uni, pos, 0.18, 'macro')).toBeNull()
    expect(hitTestUniverse({ x: 0, y: 0 }, uni, pos, 0.18, null, { lod: 'macro' })).toEqual({
      kind: 'star',
      id: 'star-a'
    })
    expect(hitTestUniverse({ x: 0, y: 90 }, uni, pos, 0.18, null, { lod: 'macro' })).toEqual({
      kind: 'planet',
      id: 'res-wide'
    })

    // 2. meso 低缩放段（zoom = 0.24，轨道过密看不清）：不触发轨道线独立 hover
    expect(hitTestPlanetOrbit({ x: 100, y: 0 }, uni, pos, 0.24, 'meso')).toBeNull()

    // 3. meso 中段（zoom = 0.5）：屏幕短半轴充足的 res-wide（90 * 0.5 = 45px）可命中，紧贴恒星的小轨道 res-1（44 * 0.5 = 22px）不误触
    expect(hitTestPlanetOrbit({ x: 100, y: 0 }, uni, pos, 0.5, 'meso')).toBe('res-wide')
    expect(hitTestPlanetOrbit({ x: 0, y: 44 }, uni, pos, 0.5, 'meso')).toBeNull()

    // 4. micro 微观近景（zoom = 1.0）：两条轨道屏幕半径均清晰可辨，均准确命中
    expect(hitTestPlanetOrbit({ x: 0, y: 44 }, uni, pos, 1.0, 'micro')).toBe('res-1')
    expect(hitTestPlanetOrbit({ x: 100, y: 0 }, uni, pos, 1.0, 'micro')).toBe('res-wide')
  })
})
