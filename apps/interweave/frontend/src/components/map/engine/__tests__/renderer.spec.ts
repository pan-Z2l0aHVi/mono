import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vite-plus/test'

import { MAP_PALETTES } from '../palette'
import {
  computeMicroPlanetRingMetrics,
  computePermanentLabelAlpha,
  computeSpiralStrokeMetrics,
  defineMapCanvasRenderer,
  FOCUS_DIM_ALPHAS,
  LABEL_FULL_AT_ZOOM,
  LABEL_HIDE_BELOW_ZOOM,
  type MapCanvasRendererApi
} from '../renderer'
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

  return { canvas, ctx, drawnTexts, strokeCalls }
}

describe('map/engine/renderer', () => {
  it('旋臂光带宽度保持世界坐标恒定并随缩放收缩，起点弦距大于光带宽度且虚线在超远景下钳制', () => {
    const close = computeSpiralStrokeMetrics(1.0)
    const mid = computeSpiralStrokeMetrics(0.35)
    const far = computeSpiralStrokeMetrics(0.08)

    // 光带世界宽度恒定，屏幕表观宽度随缩放单调收缩
    expect(close.bandWorldWidth).toBe(mid.bandWorldWidth)
    expect(mid.bandWorldWidth).toBe(far.bandWorldWidth)
    expect(far.bandWorldWidth * 0.08).toBeLessThan(mid.bandWorldWidth * 0.35)
    expect(mid.bandWorldWidth * 0.35).toBeLessThan(close.bandWorldWidth * 1.0)

    // 起点半径处三旋臂相邻弦距严格大于光带宽度（避免银心处三臂重叠）
    const startR = 320 * Math.exp(0.34 * close.minT)
    const adjacentChord = 2 * startR * Math.sin(Math.PI / 3)
    expect(adjacentChord).toBeGreaterThan(close.bandWorldWidth)

    // 虚线流线在 zoom <= 0.25 时保持统一钳制上限，不再继续膨胀
    const atClamp = computeSpiralStrokeMetrics(0.25)
    expect(far.lineWorldWidth).toBeCloseTo(atClamp.lineWorldWidth, 6)
    expect(far.dashWorld[0]).toBeCloseTo(atClamp.dashWorld[0], 6)
    expect(far.dashWorld[1]).toBeCloseTo(atClamp.dashWorld[1], 6)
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
      expect(m.outerCutoutRadius).toBeGreaterThan(outerEdge)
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
    expect(FOCUS_DIM_ALPHAS.spiral).toBeLessThan(1)
  })

  it('缩小至阈值以下时不常显恒星文字，hover 聚焦时仅渲染聚焦与关联节点文字并隐藏无关文字', () => {
    const queuedFrames: FrameRequestCallback[] = []
    const origRaf = globalThis.requestAnimationFrame
    const origCancel = globalThis.cancelAnimationFrame
    globalThis.requestAnimationFrame = vi.fn<(cb: FrameRequestCallback) => number>((cb: FrameRequestCallback) => {
      queuedFrames.push(cb)
      return queuedFrames.length
    })
    globalThis.cancelAnimationFrame = vi.fn<(id: number) => void>()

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
      globalThis.requestAnimationFrame = origRaf
      globalThis.cancelAnimationFrame = origCancel
    }
  })

  it('微观共享行星外环色带直接相连不绘制白色径向切缝，且重合轨道去重避免叠色描边', () => {
    const queuedFrames: FrameRequestCallback[] = []
    const origRaf = globalThis.requestAnimationFrame
    const origCancel = globalThis.cancelAnimationFrame
    globalThis.requestAnimationFrame = vi.fn<(cb: FrameRequestCallback) => number>((cb: FrameRequestCallback) => {
      queuedFrames.push(cb)
      return queuedFrames.length
    })
    globalThis.cancelAnimationFrame = vi.fn<(id: number) => void>()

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

      const { canvas, ctx, strokeCalls } = createMockCanvas()
      renderer = defineMapCanvasRenderer().make({ canvas, theme: 'light' })
      renderer.resize(1200, 800, 1)
      renderer.setCameraImmediate({ x: 0, y: 0, zoom: 1.4 })
      renderer.setState({
        universe: uni,
        focusedTarget: null,
        hoveredTarget: null,
        searchPreviewIds: new Set(),
        motionEnabled: false,
        pausedByOverlay: false,
        thumbVersion: 0
      })
      queuedFrames.shift()?.(16)

      // 微观外环色带描边后不应紧跟 rimCutout 颜色的径向白缝切割
      const ringMetrics = computeMicroPlanetRingMetrics(uni.planets[0].radius, true, false)
      const firstRingIdx = strokeCalls.findIndex(c => Math.abs(c.lineWidth - ringMetrics.ringWidth) < 1e-6)
      expect(firstRingIdx).toBeGreaterThanOrEqual(0)
      const afterRingStrokes = strokeCalls.slice(firstRingIdx + 1)
      expect(
        afterRingStrokes.some(c => c.strokeStyle === MAP_PALETTES.light.rimCutout && Math.abs(c.lineWidth - 1.8) < 1e-6)
      ).toBe(false)
      // 两段共享星色外环应连续绘制
      expect(strokeCalls[firstRingIdx + 1]?.lineWidth).toBeCloseTo(ringMetrics.ringWidth, 5)

      // 两颗重合 P 型轨道行星只应合并绘制 1 条 P 型椭圆轨道（加上 pl-gamma 的 1 条 S 型轨共 2 次 ellipse）
      expect(ctx.ellipse).toHaveBeenCalledTimes(2)
    } finally {
      renderer?.destroy()
      globalThis.requestAnimationFrame = origRaf
      globalThis.cancelAnimationFrame = origCancel
    }
  })
})
