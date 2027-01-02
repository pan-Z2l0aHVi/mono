import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vite-plus/test'

import { computeBodySpinAngularSpeed } from '../kinematics'
import {
  computeMicroPlanetRingMetrics,
  computePermanentLabelAlpha,
  computeSpiralStrokeMetrics,
  FOCUS_DIM_ALPHAS,
  LABEL_FULL_AT_ZOOM,
  LABEL_HIDE_BELOW_ZOOM
} from '../metrics'
import { MAP_PALETTES } from '../palette'
import { __highlightInternals, defineMapCanvasRenderer, type MapCanvasRendererApi } from '../renderer'
import type { RenderUniverse } from '../types'

type StarColor = RenderUniverse['stars'][number]['color']
type PlanetKind = RenderUniverse['planets'][number]['kind']

function createSampleUniverse(): RenderUniverse {
  return fromPartial<RenderUniverse>({
    systems: [
      {
        id: 1,
        multiStar: true,
        armIndex: 0,
        spiralT: 1.2,
        centerX: 0,
        centerY: 0,
        orbitRadius: 0,
        initialAngle: 0,
        angularSpeed: -0.008,
        coreAngularSpeed: 0,
        boundingRadius: 280,
        starIds: ['star-a', 'star-b']
      },
      {
        id: 2,
        multiStar: false,
        armIndex: 1,
        spiralT: 2.0,
        centerX: 480,
        centerY: 0,
        orbitRadius: 480,
        initialAngle: 0,
        angularSpeed: -0.008,
        coreAngularSpeed: 0,
        boundingRadius: 160,
        starIds: ['star-c']
      }
    ],
    stars: [
      {
        id: 'star-a',
        name: 'Alpha',
        color: 'pink' as StarColor,
        systemId: 1,
        x: -90,
        y: 0,
        localX: -90,
        localY: 0,
        radius: 28,
        envelopeRadius: 80,
        tiltAngle: 0,
        degree: 1,
        resourceCount: 5,
        topPriority: true
      },
      {
        id: 'star-b',
        name: 'Beta',
        color: 'blue' as StarColor,
        systemId: 1,
        x: 90,
        y: 260,
        localX: 90,
        localY: 260,
        radius: 26,
        envelopeRadius: 76,
        tiltAngle: 0,
        degree: 1,
        resourceCount: 4,
        topPriority: true
      },
      {
        id: 'star-c',
        name: 'Gamma',
        color: 'emerald' as StarColor,
        systemId: 2,
        x: 480,
        y: 0,
        localX: 0,
        localY: 0,
        radius: 25,
        envelopeRadius: 76,
        tiltAngle: 0,
        degree: 0,
        resourceCount: 3,
        topPriority: true
      }
    ],
    planets: [
      {
        id: 'pl-shared',
        title: 'Shared World',
        kind: 'image' as PlanetKind,
        thumbnailUrl: '',
        available: true,
        systemId: 1,
        starIds: ['star-a', 'star-b'],
        shared: true,
        x: 0,
        y: 140,
        radius: 16,
        orbit: {
          kind: 'shared',
          semiMajor: 160,
          semiMinor: 140,
          focusShift: 0,
          rotation: 0,
          initialPhase: Math.PI * 0.5,
          angularSpeed: 0.015
        }
      },
      {
        id: 'pl-gamma',
        title: 'Gamma Satellite',
        kind: 'web' as PlanetKind,
        thumbnailUrl: '',
        available: true,
        systemId: 2,
        starIds: ['star-c'],
        shared: false,
        x: 560,
        y: 0,
        radius: 14,
        orbit: {
          kind: 'exclusive',
          semiMajor: 80,
          semiMinor: 70,
          focusShift: 8,
          rotation: 0,
          initialPhase: 0,
          angularSpeed: 0.03
        }
      }
    ],
    comets: [],
    gravityLinks: [{ id: 'gl-ab', sourceId: 'star-a', targetId: 'star-b', systemId: 1, weight: 2 }],
    systemsEnvelopeRadius: 640,
    maxSpiralT: 4.2,
    galacticAngularSpeed: -0.008,
    totalResourceCount: 2,
    bounds: { minX: -400, maxX: 700, minY: -300, maxY: 300 },
    topologyHash: 'test-hash'
  })
}

function createMockCanvas() {
  const drawnTexts: string[] = []
  const strokeCalls: Array<{ strokeStyle: string; lineWidth: number }> = []
  let currentAlpha = 1

  const ctx = {
    save: vi.fn<() => void>(),
    restore: vi.fn<() => void>(),
    setTransform: vi.fn<() => void>(),
    translate: vi.fn<() => void>(),
    scale: vi.fn<() => void>(),
    rotate: vi.fn<() => void>(),
    fillRect: vi.fn<() => void>(),
    strokeRect: vi.fn<() => void>(),
    beginPath: vi.fn<() => void>(),
    closePath: vi.fn<() => void>(),
    moveTo: vi.fn<() => void>(),
    lineTo: vi.fn<() => void>(),
    quadraticCurveTo: vi.fn<() => void>(),
    createLinearGradient: vi.fn<() => { addColorStop: () => void }>(() => ({
      addColorStop: vi.fn<() => void>()
    })),
    createRadialGradient: vi.fn<() => { addColorStop: () => void }>(() => ({
      addColorStop: vi.fn<() => void>()
    })),
    arc: vi.fn<() => void>(),
    ellipse: vi.fn<() => void>(),
    roundRect: vi.fn<() => void>(),
    clip: vi.fn<() => void>(),
    drawImage: vi.fn<() => void>(),
    fill: vi.fn<() => void>(),
    stroke: vi.fn<(this: { strokeStyle?: string; lineWidth?: number }) => void>(function (this: {
      strokeStyle?: string
      lineWidth?: number
    }) {
      if (typeof this.strokeStyle === 'string') {
        strokeCalls.push({ strokeStyle: this.strokeStyle, lineWidth: this.lineWidth ?? 0 })
      }
    }),
    setLineDash: vi.fn<() => void>(),
    measureText: vi.fn<(text: string) => { width: number }>((text: string) => ({ width: text.length * 7 })),
    fillText: vi.fn<(text: string) => void>((text: string) => {
      drawnTexts.push(text)
    }),
    get globalAlpha() {
      return currentAlpha
    },
    set globalAlpha(val: number) {
      currentAlpha = val
    },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic'
  }

  const canvas = fromPartial<HTMLCanvasElement>({
    width: 0,
    height: 0,
    getContext: vi.fn<() => typeof ctx>(() => ctx)
  })

  const drawLog: Array<{ op: string; style: string; x?: number; y?: number; r?: number }> = []
  const origArc = ctx.arc
  ctx.arc = vi.fn<(...args: unknown[]) => void>((...args: unknown[]) => {
    drawLog.push({
      op: 'arc',
      style: String(ctx.fillStyle || ctx.strokeStyle),
      x: Number(args[0] ?? 0),
      y: Number(args[1] ?? 0),
      r: Number(args[2] ?? 0)
    })
    return origArc(...(args as []))
  })
  const origEllipse = ctx.ellipse
  ctx.ellipse = vi.fn<(...args: unknown[]) => void>((...args: unknown[]) => {
    drawLog.push({ op: 'ellipse', style: String(ctx.strokeStyle), r: Number(args[2] ?? 0) })
    return origEllipse(...(args as []))
  })

  return { canvas, ctx, drawnTexts, strokeCalls, drawLog }
}

function withMockRaf(fn: (queuedFrames: FrameRequestCallback[]) => void): void {
  const queuedFrames: FrameRequestCallback[] = []
  const origRaf = globalThis.requestAnimationFrame
  const origCancel = globalThis.cancelAnimationFrame
  globalThis.requestAnimationFrame = vi.fn<(cb: FrameRequestCallback) => number>(cb => {
    queuedFrames.push(cb)
    return queuedFrames.length
  })
  globalThis.cancelAnimationFrame = vi.fn<(id: number) => void>()
  try {
    fn(queuedFrames)
  } finally {
    globalThis.requestAnimationFrame = origRaf
    globalThis.cancelAnimationFrame = origCancel
  }
}

describe('map/engine/renderer', () => {
  it('旋臂光带宽度保持世界坐标恒定并随缩放收缩，起点弦距大于光带宽度', () => {
    const metrics = computeSpiralStrokeMetrics()

    // 光带世界宽度恒定，屏幕表观宽度随缩放单调收缩
    expect(metrics.bandWorldWidth * 0.08).toBeLessThan(metrics.bandWorldWidth * 0.35)
    expect(metrics.bandWorldWidth * 0.35).toBeLessThan(metrics.bandWorldWidth * 1.0)

    // 起点半径处三旋臂相邻弦距严格大于光带宽度（避免银心处三臂重叠）
    const startR = 320 * Math.exp(0.34 * metrics.minT)
    const adjacentChord = 2 * startR * Math.sin(Math.PI / 3)
    expect(adjacentChord).toBeGreaterThan(metrics.bandWorldWidth)
  })

  it('缩放常显文字在阈值以下完全隐藏，过渡区间内单调平滑递增至满不透明度', () => {
    expect(computePermanentLabelAlpha(LABEL_HIDE_BELOW_ZOOM - 0.1)).toBe(0)
    expect(computePermanentLabelAlpha(LABEL_HIDE_BELOW_ZOOM)).toBe(0)
    expect(computePermanentLabelAlpha(LABEL_FULL_AT_ZOOM)).toBe(1)
    expect(computePermanentLabelAlpha(LABEL_FULL_AT_ZOOM + 0.5)).toBe(1)

    const z1 = LABEL_HIDE_BELOW_ZOOM + (LABEL_FULL_AT_ZOOM - LABEL_HIDE_BELOW_ZOOM) * 0.25
    const z2 = LABEL_HIDE_BELOW_ZOOM + (LABEL_FULL_AT_ZOOM - LABEL_HIDE_BELOW_ZOOM) * 0.75
    const a1 = computePermanentLabelAlpha(z1)
    const a2 = computePermanentLabelAlpha(z2)
    expect(a1).toBeGreaterThan(0)
    expect(a2).toBeGreaterThan(a1)
    expect(a2).toBeLessThan(1)
  })

  it('微观大图行星外环色带位于缩略图留白 padding 外侧，且高亮态严格粗于常规态', () => {
    const r = 16
    const idleExclusive = computeMicroPlanetRingMetrics(r, false, false)
    const activeExclusive = computeMicroPlanetRingMetrics(r, false, true)
    const idleShared = computeMicroPlanetRingMetrics(r, true, false)
    const activeShared = computeMicroPlanetRingMetrics(r, true, true)

    for (const m of [idleExclusive, activeExclusive, idleShared, activeShared]) {
      const innerEdge = m.ringRadius - m.ringWidth * 0.5
      const outerEdge = m.ringRadius + m.ringWidth * 0.5
      expect(m.thumbnailRadius).toBeGreaterThan(0)
      expect(m.thumbnailRadius).toBeLessThan(r)
      expect(innerEdge).toBeCloseTo(m.thumbnailRadius, 5)
      expect(m.outerRadius).toBeGreaterThanOrEqual(outerEdge)
    }

    expect(activeExclusive.ringWidth).toBeGreaterThan(idleExclusive.ringWidth)
    expect(activeShared.ringWidth).toBeGreaterThan(idleShared.ringWidth)
    expect(idleShared.ringWidth).toBeGreaterThanOrEqual(idleExclusive.ringWidth)
  })

  it('hover 聚焦弱化透明度保持聚光灯层级（无关标签隐藏、轨道/引力线与无关天体强弱化）', () => {
    expect(FOCUS_DIM_ALPHAS.label).toBe(0)
    expect(FOCUS_DIM_ALPHAS.orbit).toBeGreaterThan(0)
    expect(FOCUS_DIM_ALPHAS.orbit).toBeLessThan(FOCUS_DIM_ALPHAS.body)
    expect(FOCUS_DIM_ALPHAS.gravity).toBeLessThan(FOCUS_DIM_ALPHAS.body)
    expect(FOCUS_DIM_ALPHAS.body).toBeLessThan(FOCUS_DIM_ALPHAS.spiral)
    expect(FOCUS_DIM_ALPHAS.spiral).toBe(1)
  })

  it('缩小至阈值以下时不常显恒星文字，hover 聚焦时仅渲染聚焦与关联节点文字并隐藏无关文字', () => {
    withMockRaf(queuedFrames => {
      let renderer: MapCanvasRendererApi | null = null
      try {
        const { canvas, drawnTexts } = createMockCanvas()
        renderer = defineMapCanvasRenderer().make({ canvas, theme: 'light' })
        renderer.resize(1200, 800, 1)
        renderer.setCameraImmediate({ x: 180, y: 0, zoom: 0.2 })
        renderer.setState({
          universe: createSampleUniverse(),
          focusedTarget: null,
          hoveredTarget: null,
          searchPreviewIds: new Set(),
          motionEnabled: false,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        queuedFrames.shift()?.(16)
        expect(drawnTexts).toHaveLength(0)

        // 悬停 star-a 时仅显示 Alpha 及其引力关联的 Beta，不显示无关的 Gamma
        drawnTexts.length = 0
        renderer.setState({
          universe: createSampleUniverse(),
          focusedTarget: null,
          hoveredTarget: { kind: 'star', id: 'star-a' },
          searchPreviewIds: new Set(),
          motionEnabled: false,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        queuedFrames.shift()?.(32)

        expect(drawnTexts.some(t => t.startsWith('Alpha'))).toBe(true)
        expect(drawnTexts.some(t => t.startsWith('Beta'))).toBe(true)
        expect(drawnTexts.some(t => t.startsWith('Gamma'))).toBe(false)
      } finally {
        renderer?.destroy()
      }
    })
  })

  it('微观共享行星外环色带直接相连不绘制白色径向切缝，且重合轨道去重避免叠色描边', () => {
    withMockRaf(queuedFrames => {
      let renderer: MapCanvasRendererApi | null = null
      try {
        const base = createSampleUniverse()
        // 增加一颗与 pl-shared 轨道完全重合的共享行星
        const uni: RenderUniverse = {
          ...base,
          planets: [
            ...base.planets,
            {
              ...base.planets[0],
              id: 'pl-shared-co',
              title: 'Co-Orbital Shared World',
              orbit: { ...base.planets[0].orbit, initialPhase: -Math.PI * 0.5 }
            }
          ]
        }

        const { canvas, strokeCalls, drawLog } = createMockCanvas()
        renderer = defineMapCanvasRenderer().make({ canvas, theme: 'light' })
        renderer.resize(1200, 800, 1)
        renderer.setCameraImmediate({ x: 0, y: 0, zoom: 1.4 })
        renderer.setState({
          universe: uni,
          focusedTarget: null,
          hoveredTarget: { kind: 'star', id: 'star-a' },
          searchPreviewIds: new Set(),
          motionEnabled: false,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        queuedFrames.shift()?.(16)

        // 微观外环色带描边后不应紧跟 rimCutout 颜色的径向白缝切割
        const ringMetrics = computeMicroPlanetRingMetrics(uni.planets[0].radius, true, true)
        const firstRingIdx = strokeCalls.findIndex(c => Math.abs(c.lineWidth - ringMetrics.ringWidth) < 1e-6)
        expect(firstRingIdx).toBeGreaterThanOrEqual(0)
        const afterRingStrokes = strokeCalls.slice(firstRingIdx + 1)
        expect(
          afterRingStrokes.some(
            c => c.strokeStyle === MAP_PALETTES.light.rimCutout && Math.abs(c.lineWidth - 1.8) < 1e-6
          )
        ).toBe(false)
        // 两段共享星色外环应连续绘制
        expect(strokeCalls[firstRingIdx + 1]?.lineWidth).toBeCloseTo(ringMetrics.ringWidth, 5)

        // 悬停 star-a 时两颗重合 P 型轨道行星只应合并绘制 1 条 P 型椭圆轨道（不关联的 pl-gamma 轨道不绘制）
        const orbitEllipses = drawLog.filter(e => e.op === 'ellipse' && e.style === MAP_PALETTES.light.orbitHighlight)
        expect(orbitEllipses).toHaveLength(1)

        // 取消悬停与聚焦后，不展示任何行星公转轨道
        drawLog.length = 0
        renderer.setState({
          universe: uni,
          focusedTarget: null,
          hoveredTarget: null,
          searchPreviewIds: new Set(),
          motionEnabled: false,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        queuedFrames.shift()?.(32)
        expect(drawLog.filter(e => e.op === 'ellipse' && e.style === MAP_PALETTES.light.orbitHighlight)).toHaveLength(0)

        // 近景下仅悬停轨道线（hoveredOrbitPlanetId）会绘制该轨道；缩小至低缩放或 macro 后即使残留 hoveredOrbitPlanetId 也不绘制
        drawLog.length = 0
        renderer.setState({
          universe: uni,
          focusedTarget: null,
          hoveredTarget: null,
          hoveredOrbitPlanetId: 'pl-gamma',
          searchPreviewIds: new Set(),
          motionEnabled: false,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        queuedFrames.shift()?.(48)
        expect(drawLog.filter(e => e.op === 'ellipse' && e.style === MAP_PALETTES.light.orbitHighlight)).toHaveLength(1)

        drawLog.length = 0
        renderer.setCameraImmediate({ x: 0, y: 0, zoom: 0.24 })
        queuedFrames.shift()?.(64)
        expect(drawLog.filter(e => e.op === 'ellipse' && e.style === MAP_PALETTES.light.orbitHighlight)).toHaveLength(0)
      } finally {
        renderer?.destroy()
      }
    })
  })

  it('局部悬停暂停矩阵：hover 恒星/引力线/行星/彗星仅冻结对应层级及同轨兄弟行星，其余天体继续公转', () => {
    withMockRaf(queuedFrames => {
      const makeRichUniverse = (): RenderUniverse => {
        const base = createSampleUniverse()
        return {
          ...base,
          systems: [
            { ...base.systems[0], centerX: 200, centerY: 0, orbitRadius: 200, coreAngularSpeed: 0.03 },
            { ...base.systems[1], coreAngularSpeed: 0.02 }
          ],
          planets: [
            base.planets[0],
            {
              ...base.planets[0],
              id: 'pl-shared-sibling',
              title: 'Co-Orbital Sibling',
              orbit: { ...base.planets[0].orbit, initialPhase: -Math.PI * 0.5 }
            },
            base.planets[1]
          ],
          comets: [
            {
              id: 'cm-1',
              title: 'Comet One',
              kind: 'file' as PlanetKind,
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
                angularSpeed: 0.06
              },
              tailAngle: 0
            },
            {
              id: 'cm-2',
              title: 'Comet Two',
              kind: 'file' as PlanetKind,
              thumbnailUrl: '',
              available: true,
              x: -600,
              y: 0,
              radius: 12,
              orbit: {
                kind: 'comet',
                semiMajor: 400,
                semiMinor: 280,
                focusShift: 200,
                rotation: Math.PI,
                initialPhase: 0,
                angularSpeed: 0.06
              },
              tailAngle: 0
            }
          ],
          totalResourceCount: 5
        }
      }

      let renderer: MapCanvasRendererApi | null = null
      try {
        const uni = makeRichUniverse()
        const { canvas } = createMockCanvas()
        renderer = defineMapCanvasRenderer().make({ canvas, theme: 'light' })
        renderer.resize(1200, 800, 1)
        renderer.setCameraImmediate({ x: 0, y: 0, zoom: 0.5 })

        const stepFrames = (count: number, startMs: number) => {
          for (let i = 0; i < count; i++) {
            queuedFrames.shift()?.(startMs + i * 40)
          }
        }

        // 1. Hover 恒星 star-a：冻结所有星系绕银心 + sys1 核自转；行星与彗星继续运动
        renderer.setState({
          universe: uni,
          focusedTarget: null,
          hoveredTarget: { kind: 'star', id: 'star-a' },
          searchPreviewIds: new Set(),
          motionEnabled: true,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        stepFrames(1, 100)
        const sBefore = structuredClone(renderer.getPositions())
        stepFrames(10, 140)
        const sAfter = renderer.getPositions()

        expect(sAfter.stars.get('star-a')!.x).toBeCloseTo(sBefore.stars.get('star-a')!.x, 6)
        expect(sAfter.systems.get(1)!.coreAngle).toBeCloseTo(sBefore.systems.get(1)!.coreAngle, 6)
        expect(sAfter.systems.get(2)!.x).toBeCloseTo(sBefore.systems.get(2)!.x, 6)
        // 其他星系 coreAngle、行星、彗星均继续推进
        expect(sAfter.systems.get(2)!.coreAngle).toBeGreaterThan(sBefore.systems.get(2)!.coreAngle)
        expect(
          Math.hypot(
            sAfter.planets.get('pl-shared')!.x - sBefore.planets.get('pl-shared')!.x,
            sAfter.planets.get('pl-shared')!.y - sBefore.planets.get('pl-shared')!.y
          )
        ).toBeGreaterThan(0.1)
        expect(
          Math.hypot(
            sAfter.comets.get('cm-1')!.x - sBefore.comets.get('cm-1')!.x,
            sAfter.comets.get('cm-1')!.y - sBefore.comets.get('cm-1')!.y
          )
        ).toBeGreaterThan(0.1)

        // 2. Hover 行星 pl-shared：冻结银河、sys1 核、pl-shared 及其同轨兄弟 pl-shared-sibling；pl-gamma 与彗星继续运动
        renderer.setState({
          universe: uni,
          focusedTarget: null,
          hoveredTarget: { kind: 'planet', id: 'pl-shared' },
          searchPreviewIds: new Set(),
          motionEnabled: true,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        stepFrames(1, 600)
        const pBefore = structuredClone(renderer.getPositions())
        stepFrames(10, 640)
        const pAfter = renderer.getPositions()

        expect(pAfter.planets.get('pl-shared')!.x).toBeCloseTo(pBefore.planets.get('pl-shared')!.x, 6)
        expect(pAfter.planets.get('pl-shared-sibling')!.x).toBeCloseTo(pBefore.planets.get('pl-shared-sibling')!.x, 6)
        expect(pAfter.stars.get('star-a')!.x).toBeCloseTo(pBefore.stars.get('star-a')!.x, 6)
        expect(
          Math.hypot(
            pAfter.planets.get('pl-gamma')!.x - pBefore.planets.get('pl-gamma')!.x,
            pAfter.planets.get('pl-gamma')!.y - pBefore.planets.get('pl-gamma')!.y
          )
        ).toBeGreaterThan(0.1)
        expect(
          Math.hypot(
            pAfter.comets.get('cm-1')!.x - pBefore.comets.get('cm-1')!.x,
            pAfter.comets.get('cm-1')!.y - pBefore.comets.get('cm-1')!.y
          )
        ).toBeGreaterThan(0.1)

        // 3. Hover 彗星 cm-1：仅冻结 cm-1，恒星、行星、cm-2 继续运动
        renderer.setState({
          universe: uni,
          focusedTarget: null,
          hoveredTarget: { kind: 'comet', id: 'cm-1' },
          searchPreviewIds: new Set(),
          motionEnabled: true,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        stepFrames(1, 1100)
        const cBefore = structuredClone(renderer.getPositions())
        stepFrames(10, 1140)
        const cAfter = renderer.getPositions()

        expect(cAfter.comets.get('cm-1')!.x).toBeCloseTo(cBefore.comets.get('cm-1')!.x, 6)
        expect(cAfter.comets.get('cm-1')!.y).toBeCloseTo(cBefore.comets.get('cm-1')!.y, 6)

        // 4. Focus 行星 pl-shared（无 hover）：同样冻结该行星及其向上所有父节点（星系核与银河公转）
        renderer.setState({
          universe: uni,
          focusedTarget: { kind: 'planet', id: 'pl-shared' },
          hoveredTarget: null,
          searchPreviewIds: new Set(),
          motionEnabled: true,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        stepFrames(1, 1500)
        const fBefore = structuredClone(renderer.getPositions())
        stepFrames(10, 1540)
        const fAfter = renderer.getPositions()

        expect(fAfter.planets.get('pl-shared')!.x).toBeCloseTo(fBefore.planets.get('pl-shared')!.x, 6)
        expect(fAfter.planets.get('pl-shared')!.y).toBeCloseTo(fBefore.planets.get('pl-shared')!.y, 6)
        expect(fAfter.stars.get('star-a')!.x).toBeCloseTo(fBefore.stars.get('star-a')!.x, 6)
        expect(fAfter.systems.get(1)!.x).toBeCloseTo(fBefore.systems.get(1)!.x, 6)
        expect(fAfter.systems.get(2)!.x).toBeCloseTo(fBefore.systems.get(2)!.x, 6)
        expect(
          Math.hypot(
            cAfter.comets.get('cm-2')!.x - cBefore.comets.get('cm-2')!.x,
            cAfter.comets.get('cm-2')!.y - cBefore.comets.get('cm-2')!.y
          )
        ).toBeGreaterThan(0.1)
        expect(
          Math.hypot(
            cAfter.systems.get(1)!.x - cBefore.systems.get(1)!.x,
            cAfter.systems.get(1)!.y - cBefore.systems.get(1)!.y
          )
        ).toBeGreaterThan(0.1)

        // 4. 拓扑变更在累积 pauseOffsets 下首帧零跳变
        const beforeTopoStarA = { ...renderer.getPositions().stars.get('star-a')! }
        const nextUni: RenderUniverse = {
          ...uni,
          topologyHash: 'test-hash-2',
          stars: uni.stars.map(s => (s.id === 'star-a' ? { ...s, localX: s.localX + 120 } : s))
        }
        renderer.setState({
          universe: nextUni,
          focusedTarget: null,
          hoveredTarget: null,
          searchPreviewIds: new Set(),
          motionEnabled: false,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        const afterTopoStarA = renderer.getPositions().stars.get('star-a')!
        expect(afterTopoStarA.x).toBeCloseTo(beforeTopoStarA.x, 4)
        expect(afterTopoStarA.y).toBeCloseTo(beforeTopoStarA.y, 4)
      } finally {
        renderer?.destroy()
      }
    })
  })

  it('彗星轨道仅在 hover/focus 彗星时显现（含宏观 LOD 与彗星离屏），且全冻结单彗星自动停帧回落 0% CPU', () => {
    withMockRaf(queuedFrames => {
      let renderer: MapCanvasRendererApi | null = null
      try {
        const soloCometUni = fromPartial<RenderUniverse>({
          systems: [],
          stars: [],
          planets: [],
          comets: [
            {
              id: 'cm-far',
              title: 'Far Comet',
              kind: 'file' as PlanetKind,
              thumbnailUrl: '',
              available: true,
              x: 5000,
              y: 0,
              radius: 12,
              orbit: {
                kind: 'comet',
                semiMajor: 1000,
                semiMinor: 700,
                focusShift: 714,
                rotation: 0,
                initialPhase: 0,
                angularSpeed: 0.05
              },
              tailAngle: 0
            }
          ],
          gravityLinks: [],
          systemsEnvelopeRadius: 0,
          maxSpiralT: 4.2,
          galacticAngularSpeed: -0.008,
          totalResourceCount: 1,
          bounds: { minX: -1200, maxX: 1800, minY: -900, maxY: 900 },
          topologyHash: 'solo-comet'
        })

        const { canvas, ctx } = createMockCanvas()
        renderer = defineMapCanvasRenderer().make({ canvas, theme: 'light' })
        renderer.resize(1200, 800, 1)
        // 宏观 LOD 且视口在原点，彗星位于 (1714, 0) 但在极近视口外也应能画轨道
        renderer.setCameraImmediate({ x: -3000, y: 0, zoom: 0.15 })
        renderer.setState({
          universe: soloCometUni,
          focusedTarget: null,
          hoveredTarget: null,
          searchPreviewIds: new Set(),
          motionEnabled: false,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        queuedFrames.shift()?.(16)
        expect(ctx.ellipse).toHaveBeenCalledTimes(0)

        // 悬停该离屏彗星：即使宏观 LOD + 彗星本体离屏，轨道依然绘制
        renderer.setState({
          universe: soloCometUni,
          focusedTarget: null,
          hoveredTarget: { kind: 'comet', id: 'cm-far' },
          searchPreviewIds: new Set(),
          motionEnabled: true,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        queuedFrames.shift()?.(32)
        expect(ctx.ellipse).toHaveBeenCalledTimes(1)
        // 单彗星宇宙悬停该唯一彗星后无任何未暂停运动，停帧回落 0% CPU
        expect(renderer.isRunning()).toBe(false)
      } finally {
        renderer?.destroy()
      }
    })
  })

  it('悬停/聚焦提权彗星在行星之后绘制，且飞镜追踪在 0.85s 后仅释放追踪目标并由弹簧平滑收敛', () => {
    withMockRaf(queuedFrames => {
      let renderer: MapCanvasRendererApi | null = null
      try {
        const base = createSampleUniverse()
        const uni: RenderUniverse = {
          ...base,
          comets: [
            {
              id: 'cm-z',
              title: 'Z Comet',
              kind: 'file' as PlanetKind,
              thumbnailUrl: '',
              available: true,
              x: 100,
              y: 0,
              radius: 12,
              orbit: {
                kind: 'comet',
                semiMajor: 60,
                semiMinor: 40,
                focusShift: 40,
                rotation: 0,
                initialPhase: 0,
                angularSpeed: 0.4
              },
              tailAngle: 0
            }
          ],
          totalResourceCount: 3
        }
        const { canvas, drawLog } = createMockCanvas()
        renderer = defineMapCanvasRenderer().make({ canvas, theme: 'light' })
        renderer.resize(1200, 800, 1)
        renderer.setCameraImmediate({ x: 0, y: 0, zoom: 0.5 })

        // 1. 普通态：彗星 (r=12) 先于行星 (r=16) 绘制
        renderer.setState({
          universe: uni,
          focusedTarget: null,
          hoveredTarget: { kind: 'star', id: 'star-a' },
          searchPreviewIds: new Set(),
          motionEnabled: false,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        drawLog.length = 0
        queuedFrames.shift()?.(16)
        const normalCometIdx = drawLog.findIndex(e => e.op === 'arc' && e.r === 12)
        const normalPlanetIdx = drawLog.findIndex(e => e.op === 'arc' && e.r === 16)
        expect(normalCometIdx).toBeGreaterThanOrEqual(0)
        expect(normalPlanetIdx).toBeGreaterThan(normalCometIdx)

        // 2. 悬停彗星态：提权彗星 (r=12) 在行星 (r=16) 之后绘制
        renderer.setState({
          universe: uni,
          focusedTarget: null,
          hoveredTarget: { kind: 'comet', id: 'cm-z' },
          searchPreviewIds: new Set(),
          motionEnabled: false,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        drawLog.length = 0
        queuedFrames.shift()?.(32)
        const promotedCometIdx = drawLog.findIndex(e => e.op === 'arc' && e.r === 12)
        const promotedPlanetIdx = drawLog.findIndex(e => e.op === 'arc' && e.r === 16)
        expect(promotedPlanetIdx).toBeGreaterThanOrEqual(0)
        expect(promotedCometIdx).toBeGreaterThan(promotedPlanetIdx)

        // 3. 飞镜追踪高速运动天体（未聚焦/未悬停暂停时）：保持 motionEnabled=true，0.85s 后仅释放 flyToTrackTarget，
        // 弹簧平滑收敛到释放时刻目标，不再随继续高速运动的彗星无限追逐
        renderer.setState({
          universe: uni,
          focusedTarget: null,
          hoveredTarget: { kind: 'star', id: 'star-a' },
          searchPreviewIds: new Set(),
          motionEnabled: true,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        renderer.animateCameraTo({ x: 500, y: 500, zoom: 1.0 }, { kind: 'comet', id: 'cm-z' })
        // 先推进 3.2s（远超 0.85s 追踪上限，使弹簧彻底收敛至静止态），全程保持 motionEnabled=true
        let now = 100
        for (let i = 0; i < 80; i++) {
          now += 40
          queuedFrames.shift()?.(now)
        }
        const camSettled = renderer.getCamera()
        const cometAtSettled = { ...renderer.getPositions().comets.get('cm-z')! }

        // 再推进 2.0s：彗星继续沿椭圆轨道高速远离，但相机坐标与缩放必须保持完全一致
        for (let i = 0; i < 50; i++) {
          now += 40
          queuedFrames.shift()?.(now)
        }
        const camLater = renderer.getCamera()
        const cometLater = renderer.getPositions().comets.get('cm-z')!

        expect(camSettled.zoom).toBeCloseTo(1.0, 4)
        expect(camLater.x).toBeCloseTo(camSettled.x, 4)
        expect(camLater.y).toBeCloseTo(camSettled.y, 4)
        expect(camLater.zoom).toBeCloseTo(camSettled.zoom, 4)
        expect(Math.hypot(cometLater.x - cometAtSettled.x, cometLater.y - cometAtSettled.y)).toBeGreaterThan(20)
        expect(Math.hypot(cometLater.x - camLater.x, cometLater.y - camLater.y)).toBeGreaterThan(15)
      } finally {
        renderer?.destroy()
      }
    })
  })

  it('微观与中观绘制时按行星与彗星各自的 spinAngle 旋转本体，暂停时自转角冻结', () => {
    withMockRaf(queuedFrames => {
      let renderer: MapCanvasRendererApi | null = null
      try {
        const base = createSampleUniverse()
        const uni: RenderUniverse = {
          ...base,
          comets: [
            {
              id: 'cm-spin',
              title: 'Spinning Comet',
              kind: 'image' as PlanetKind,
              thumbnailUrl: '',
              available: true,
              x: 420,
              y: 120,
              radius: 12,
              tailAngle: 0.25,
              orbit: {
                kind: 'comet',
                semiMajor: 420,
                semiMinor: 300,
                focusShift: 120,
                rotation: 0,
                initialPhase: 0,
                angularSpeed: 0.05
              }
            }
          ]
        }

        const { canvas, ctx } = createMockCanvas()
        renderer = defineMapCanvasRenderer().make({ canvas, theme: 'light' })
        renderer.resize(1200, 800, 1)
        renderer.setCameraImmediate({ x: 240, y: 80, zoom: 1.0 })
        renderer.setState({
          universe: uni,
          focusedTarget: null,
          hoveredTarget: { kind: 'star', id: 'star-a' },
          searchPreviewIds: new Set(),
          motionEnabled: true,
          pausedByOverlay: false,
          thumbVersion: 0
        })

        queuedFrames.shift()?.(16)
        queuedFrames.shift()?.(66)
        const posAfter = renderer.getPositions()
        const pl0Spin = posAfter.planets.get('pl-shared')!.spinAngle
        const pl1Spin = posAfter.planets.get('pl-gamma')!.spinAngle
        const cmSpin = posAfter.comets.get('cm-spin')!.spinAngle

        const pl0Speed = computeBodySpinAngularSpeed('pl-shared', 'planet')
        const pl1Speed = computeBodySpinAngularSpeed('pl-gamma', 'planet')
        const cmSpeed = computeBodySpinAngularSpeed('cm-spin', 'comet')
        expect(Math.sign(pl0Spin)).toBe(Math.sign(pl0Speed))
        expect(Math.sign(pl1Spin)).toBe(Math.sign(pl1Speed))
        expect(Math.sign(cmSpin)).toBe(Math.sign(cmSpeed))

        const rotatedAngles = (ctx.rotate as ReturnType<typeof vi.fn>).mock.calls.map(c => c[0] as number)
        expect(rotatedAngles.some(a => Math.abs(a - pl0Spin) < 1e-6)).toBe(true)
        expect(rotatedAngles.some(a => Math.abs(a - pl1Spin) < 1e-6)).toBe(true)
        expect(rotatedAngles.some(a => Math.abs(a - cmSpin) < 1e-6)).toBe(true)

        // 悬停彗星后，该彗星自转角冻结，行星继续按各自方向自转
        renderer.setState({
          universe: uni,
          focusedTarget: null,
          hoveredTarget: { kind: 'comet', id: 'cm-spin' },
          searchPreviewIds: new Set(),
          motionEnabled: true,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        queuedFrames.shift()?.(116)
        const posHovered = renderer.getPositions()
        expect(posHovered.comets.get('cm-spin')!.spinAngle).toBeCloseTo(cmSpin, 9)
        const pl0SpinNext = posHovered.planets.get('pl-shared')!.spinAngle
        expect(Math.abs(pl0SpinNext)).toBeGreaterThan(Math.abs(pl0Spin))
        expect(Math.sign(pl0SpinNext - pl0Spin)).toBe(Math.sign(pl0Speed))
      } finally {
        renderer?.destroy()
      }
    })
  })

  it('宏观 LOD 跳过普通行星与彗星开普勒求值，仅求值并按世界半径绘制聚焦/搜索行星，同时绘制外环星尘带', () => {
    withMockRaf(queuedFrames => {
      let renderer: MapCanvasRendererApi | null = null
      try {
        const baseUni = createSampleUniverse()
        const uni = { ...baseUni, comets: [], totalCometCount: 120 }
        const targetPlanet = uni.planets[0]!
        const minStarWorldRadius = Math.min(...uni.stars.map(s => s.radius))
        expect(targetPlanet.radius).toBeLessThan(minStarWorldRadius)

        const { canvas, drawLog } = createMockCanvas()
        renderer = defineMapCanvasRenderer().make({ canvas, theme: 'light' })
        renderer.resize(1200, 800, 1)
        renderer.setCameraImmediate({ x: 0, y: 0, zoom: 0.12 })

        // 1. 无聚焦行星时：宏观 LOD 跳过所有普通行星开普勒求值，且外环星尘带产生绘制指令
        renderer.setState({
          universe: uni,
          focusedTarget: null,
          hoveredTarget: null,
          searchPreviewIds: new Set(),
          motionEnabled: false,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        drawLog.length = 0
        queuedFrames.shift()?.(16)

        expect(renderer.getLod()).toBe('macro')
        expect(renderer.getPositions().planets.size).toBe(0)
        // 外环星尘带与恒星星尘均在宏观层绘制出 arc 粒子
        expect(drawLog.filter(e => e.op === 'arc').length).toBeGreaterThan(uni.stars.length)

        // 2. 聚焦单颗行星时：仅该行星进入求值，且绘制半径严格等于世界半径（不反超恒星）
        renderer.setState({
          universe: uni,
          focusedTarget: { kind: 'planet', id: targetPlanet.id },
          hoveredTarget: null,
          searchPreviewIds: new Set(),
          motionEnabled: false,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        drawLog.length = 0
        queuedFrames.shift()?.(16)

        const evaluatedPlanets = renderer.getPositions().planets
        expect(evaluatedPlanets.size).toBe(1)
        const pos = evaluatedPlanets.get(targetPlanet.id)
        expect(pos).toBeDefined()
        const palette = MAP_PALETTES.light
        const planetArcs = drawLog.filter(
          e => e.op === 'arc' && Math.abs((e.x ?? NaN) - pos!.x) < 1e-6 && Math.abs((e.y ?? NaN) - pos!.y) < 1e-6
        )
        const planetCutouts = planetArcs.filter(e => e.style === palette.rimCutout)
        expect(planetCutouts).toHaveLength(0)
        const bodyDisc = planetArcs.find(e => Math.abs((e.r ?? 0) - targetPlanet.radius) < 1e-5)
        expect(bodyDisc).toBeDefined()
        expect(bodyDisc!.r!).toBeLessThan(minStarWorldRadius)
      } finally {
        renderer?.destroy()
      }
    })
  })

  it('高亮集合在连续动画帧间复用，并在 setState 原地改写 Set 或缩放跨阈值时失效重算', () => {
    withMockRaf(queuedFrames => {
      let renderer: MapCanvasRendererApi | null = null
      const spy = vi.spyOn(__highlightInternals, 'buildHighlightSets')
      try {
        const uni = createSampleUniverse()
        const { canvas, drawnTexts, drawLog } = createMockCanvas()
        renderer = defineMapCanvasRenderer().make({ canvas, theme: 'light' })
        renderer.resize(1200, 800, 1)
        renderer.setCameraImmediate({ x: 180, y: 0, zoom: 0.5 })

        const searchIds = new Set<string>()
        renderer.setState({
          universe: uni,
          focusedTarget: null,
          hoveredTarget: null,
          hoveredOrbitPlanetId: 'pl-gamma',
          searchPreviewIds: searchIds,
          motionEnabled: true,
          pausedByOverlay: false,
          thumbVersion: 0
        })

        // 1. 连续推进 5 帧动画：状态、LOD、canHoverOrbit 均未变化，仅构建 1 次高亮集合且绘制了悬停轨道
        for (let i = 0; i < 5; i++) {
          drawLog.length = 0
          queuedFrames.shift()?.(16 + i * 32)
        }
        expect(spy).toHaveBeenCalledTimes(1)
        expect(drawLog.filter(e => e.op === 'ellipse' && e.style === MAP_PALETTES.light.orbitHighlight)).toHaveLength(1)

        // 2. 仅变更相机缩放跨越 canHoverOrbit / macro 阈值（不调用 setState）：缓存必须失效并重算，悬停轨道消失
        drawLog.length = 0
        drawnTexts.length = 0
        renderer.setCameraImmediate({ x: 180, y: 0, zoom: 0.2 })
        queuedFrames.shift()?.(200)
        expect(spy).toHaveBeenCalledTimes(2)
        expect(drawLog.filter(e => e.op === 'ellipse' && e.style === MAP_PALETTES.light.orbitHighlight)).toHaveLength(0)
        expect(drawnTexts).toHaveLength(0)

        // 缩放稳定后再推进多帧：恢复缓存复用
        queuedFrames.shift()?.(232)
        queuedFrames.shift()?.(264)
        expect(spy).toHaveBeenCalledTimes(2)

        // 3. 原地修改同一 searchPreviewIds Set 引用并调用 setState：缓存必须失效，低缩放下 Gamma 标签显现
        searchIds.add('star-c')
        drawnTexts.length = 0
        renderer.setState({
          universe: uni,
          focusedTarget: null,
          hoveredTarget: null,
          hoveredOrbitPlanetId: 'pl-gamma',
          searchPreviewIds: searchIds,
          motionEnabled: true,
          pausedByOverlay: false,
          thumbVersion: 0
        })
        queuedFrames.shift()?.(296)
        expect(spy).toHaveBeenCalledTimes(3)
        expect(spy.mock.results[2]?.value.forcedLabelIds.has('star-c')).toBe(true)
        expect(drawnTexts.some(t => t.startsWith('Gamma'))).toBe(true)
      } finally {
        spy.mockRestore()
        renderer?.destroy()
      }
    })
  })
})
