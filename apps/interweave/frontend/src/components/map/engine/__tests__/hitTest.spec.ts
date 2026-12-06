import { describe, expect, it } from 'vite-plus/test'

import type { ResourceKind, TagColor } from '@/stores/library'

import { hitTestUniverse } from '../hitTest'
import { evaluateUniversePositions } from '../kinematics'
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
        orbitRadius: 600,
        initialAngle: 0,
        angularSpeed: 0.005,
        tailAngle: -Math.PI * 0.38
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
    galacticAngularSpeed: 0.008,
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
    expect(c1.y).toBeGreaterThan(c0.y)
  })
})
