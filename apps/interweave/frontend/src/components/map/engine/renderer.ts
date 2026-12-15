import { definePlugin } from '@greypan/js-kit'

import {
  buildAdaptiveThumbnailUrl,
  isCrossOriginMediaUrl,
  selectThumbnailSizeTier
} from '@/components/library/thumbnail'

import {
  applyLeftInsetToCameraX,
  computeMinZoom,
  DEFAULT_FIT_PADDING,
  normalizeLeftInset,
  resolveLodTier,
  worldToScreen
} from './camera'
import { evaluateUniversePositions, planetOrbitKey, resolveTargetWorldPosition, systemClockKey } from './kinematics'
import { getKindColorSpec, getNodeColorSpec, MAP_PALETTES } from './palette'
import { easeOutCubic, stepLinearProgress, stepSpring, type SpringState } from './spring'
import type {
  CameraState,
  EvaluatedUniversePositions,
  LodTier,
  MapTheme,
  RenderComet,
  RenderPlanet,
  RenderStar,
  RenderUniverse,
  UniverseClockState,
  UniverseFocusTarget,
  UniverseHitTarget,
  UniverseVisualState,
  ViewportSize,
  WorldPoint
} from './types'

const SPIRAL_ARMS = 3
const SPIRAL_R0 = 320
const SPIRAL_K = 0.34
export const SPIRAL_BAND_WORLD_WIDTH = 150
export const SPIRAL_MIN_T = -1.4

export interface SpiralStrokeMetrics {
  bandWorldWidth: number
  lineWorldWidth: number
  dashWorld: [number, number]
  minT: number
}

export function computeSpiralStrokeMetrics(zoom: number): SpiralStrokeMetrics {
  const clampedZoom = Math.max(0.25, zoom)
  return {
    bandWorldWidth: SPIRAL_BAND_WORLD_WIDTH,
    lineWorldWidth: 1.5 / clampedZoom,
    dashWorld: [14 / clampedZoom, 12 / clampedZoom],
    minT: SPIRAL_MIN_T
  }
}

export const LABEL_HIDE_BELOW_ZOOM = 0.28
export const LABEL_FULL_AT_ZOOM = 0.42
export const MACRO_MIN_PIE_SCREEN_RADIUS = 3.6

export const FOCUS_DIM_ALPHAS = {
  body: 0.1,
  orbit: 0.07,
  gravity: 0.07,
  spiral: 0.22,
  label: 0
} as const

export interface MicroPlanetRingMetrics {
  thumbnailRadius: number
  ringWidth: number
  ringRadius: number
  outerCutoutRadius: number
}

/**
 * 缩放常显文字透明度：低于 LABEL_HIDE_BELOW_ZOOM 隐藏，在 [0.28, 0.42] 区间线性渐显，避免临界突变。
 */
export function computePermanentLabelAlpha(zoom: number): number {
  if (zoom <= LABEL_HIDE_BELOW_ZOOM) return 0
  if (zoom >= LABEL_FULL_AT_ZOOM) return 1
  return (zoom - LABEL_HIDE_BELOW_ZOOM) / (LABEL_FULL_AT_ZOOM - LABEL_HIDE_BELOW_ZOOM)
}

/**
 * 微观大图下行星缩略图（略微缩小）+ 无缝紧贴加粗外环色带几何参数（内外均不留白缝）。
 */
export function computeMicroPlanetRingMetrics(
  radius: number,
  shared: boolean,
  emphasized: boolean
): MicroPlanetRingMetrics {
  const thumbnailRadius = radius * 0.84
  const ringWidth = shared ? (emphasized ? 9.6 : 8.4) : emphasized ? 8.4 : 7.2
  const ringRadius = thumbnailRadius + ringWidth * 0.5
  const outerCutoutRadius = thumbnailRadius + ringWidth + 2.0
  return { thumbnailRadius, ringWidth, ringRadius, outerCutoutRadius }
}

const TRANSITION_DURATION_SEC = 0.4
const FOCUS_FADE_DURATION_SEC = 0.3
const FLY_TO_TRACK_MAX_SEC = 0.85

export interface MapRendererOptions {
  canvas: HTMLCanvasElement
  theme: MapTheme
  onFrame?: (camera: CameraState, viewport: ViewportSize, positions: EvaluatedUniversePositions) => void
}

export interface MapCanvasRendererApi {
  setTheme: (theme: MapTheme) => void
  setState: (next: UniverseVisualState) => void
  resize: (width: number, height: number, dpr?: number) => void
  setLeftInset: (px: number) => void
  getCamera: () => CameraState
  getViewport: () => ViewportSize
  getMinZoom: () => number
  getPositions: () => EvaluatedUniversePositions
  getOrbitalTime: () => number
  getTargetWorldPosition: (target: UniverseFocusTarget) => WorldPoint | null
  setCameraImmediate: (target: CameraState) => void
  animateCameraTo: (target: CameraState, trackTarget?: UniverseFocusTarget | null) => void
  cancelCameraAnimation: () => void
  isRunning: () => boolean
  requestFrame: () => void
  destroy: () => void
}

interface ThumbEntry {
  status: 'loading' | 'loaded' | 'error'
  img: HTMLImageElement
}

interface Box2D {
  x: number
  y: number
  w: number
  h: number
}

function emptyUniverse(): RenderUniverse {
  return {
    systems: [],
    stars: [],
    planets: [],
    comets: [],
    gravityLinks: [],
    systemsEnvelopeRadius: 0,
    maxSpiralT: 4.2,
    galacticAngularSpeed: -0.008,
    totalResourceCount: 0,
    bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0 },
    topologyHash: ''
  }
}

function focusTargetKey(target: UniverseFocusTarget | null): string {
  if (!target) return ''
  return `${target.kind}:${target.id}`
}

function truncateLabel(text: string, maxChars = 10): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars - 1)}…`
}

function boxesOverlap(a: Box2D, b: Box2D, pad: number): boolean {
  return a.x - pad < b.x + b.w && a.x + a.w + pad > b.x && a.y - pad < b.y + b.h && a.y + a.h + pad > b.y
}

function drawKindGlyph(ctx: CanvasRenderingContext2D, kind: string, x: number, y: number, r: number, color: string) {
  const s = r * 0.45
  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = Math.max(1.2, r * 0.12)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (kind === 'image') {
    ctx.strokeRect(x - s, y - s * 0.8, s * 2, s * 1.6)
    ctx.beginPath()
    ctx.moveTo(x - s * 0.75, y + s * 0.55)
    ctx.lineTo(x - s * 0.15, y - s * 0.1)
    ctx.lineTo(x + s * 0.25, y + s * 0.25)
    ctx.lineTo(x + s * 0.75, y - s * 0.25)
    ctx.stroke()
  } else if (kind === 'video') {
    ctx.beginPath()
    ctx.moveTo(x - s * 0.55, y - s * 0.75)
    ctx.lineTo(x + s * 0.75, y)
    ctx.lineTo(x - s * 0.55, y + s * 0.75)
    ctx.closePath()
    ctx.fill()
  } else if (kind === 'audio') {
    ctx.beginPath()
    ctx.moveTo(x - s * 0.2, y + s * 0.5)
    ctx.lineTo(x - s * 0.2, y - s * 0.7)
    ctx.lineTo(x + s * 0.65, y - s * 0.5)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(x - s * 0.45, y + s * 0.5, s * 0.3, 0, Math.PI * 2)
    ctx.fill()
  } else if (kind === 'web') {
    ctx.beginPath()
    ctx.arc(x, y, s * 0.85, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x - s * 0.85, y)
    ctx.lineTo(x + s * 0.85, y)
    ctx.stroke()
  } else {
    ctx.beginPath()
    ctx.moveTo(x - s * 0.65, y - s * 0.45)
    ctx.lineTo(x + s * 0.65, y - s * 0.45)
    ctx.moveTo(x - s * 0.65, y)
    ctx.lineTo(x + s * 0.65, y)
    ctx.moveTo(x - s * 0.65, y + s * 0.45)
    ctx.lineTo(x + s * 0.3, y + s * 0.45)
    ctx.stroke()
  }
  ctx.restore()
}

/**
 * 星系图自研 Canvas 2D 渲染引擎：
 * - 三档绝对 zoom LOD（< 0.22 / 0.22–0.72 / ≥ 0.72，±0.02 迟滞）
 * - 两级视锥裁剪（整星系外包络粗剔除 → 个体天体细剔除）与同样式路径合批
 * - 双态 rAF + Dirty Flag 调度：静止/全冻结/隐藏/叠层打开且无瞬态动画时彻底停帧回落 0% CPU
 * - 简单 URL 索引 Map 微观缩略图缓存 + 正下方→正上方固定优先级屏幕空间标签避让
 */
export const defineMapCanvasRenderer = () =>
  definePlugin<MapCanvasRendererApi, MapRendererOptions>(options => {
    const { canvas, onFrame } = options
    const ctx = canvas.getContext('2d')

    let theme: MapTheme = options.theme
    let viewport: ViewportSize = { width: 0, height: 0 }
    let leftInset = 0
    let dpr = 1
    let camera: CameraState = { x: 0, y: 0, zoom: 0.5 }
    let currentLod: LodTier = 'meso'

    let state: UniverseVisualState = {
      universe: emptyUniverse(),
      focusedTarget: null,
      hoveredTarget: null,
      searchPreviewIds: new Set(),
      motionEnabled: true,
      pausedByOverlay: false,
      thumbVersion: 0
    }

    interface HoverPauseScope {
      pauseGalactic: boolean
      pausedSystemCoreKey: string | null
      pausedPlanetOrbitKey: string | null
      pausedCometId: string | null
    }

    let masterTime = 0
    let galacticPauseOffset = 0
    const systemCorePauseOffsets = new Map<string, number>()
    const planetOrbitPauseOffsets = new Map<string, number>()
    const cometPauseOffsets = new Map<string, number>()
    let sysClockKeyById = new Map<number, string>()
    let hoverPauseScope: HoverPauseScope = {
      pauseGalactic: false,
      pausedSystemCoreKey: null,
      pausedPlanetOrbitKey: null,
      pausedCometId: null
    }
    let hasUnpausedMotion = false

    let lastPositions: EvaluatedUniversePositions = {
      systems: new Map(),
      stars: new Map(),
      planets: new Map(),
      comets: new Map()
    }

    // 瞬态动画状态
    let cameraSprings: { x: SpringState; y: SpringState; zoom: SpringState } | null = null
    let flyToTrackTarget: UniverseFocusTarget | null = null
    let flyToElapsedSec = 0
    let focusProgress = 1
    let lastFocusKey = ''

    // 拓扑变更 ~400ms 位移弹簧过渡（key 为 star:<id> 或 res:<id>）
    let transitionDeltas = new Map<string, WorldPoint>()
    let transitionProgress = 1

    // 微观 LOD 简单 Map 缩略图缓存
    const thumbCache = new Map<string, ThumbEntry>()
    const thumbLastLoadedByBase = new Map<string, HTMLImageElement>()
    const thumbTierByBase = new Map<string, number>()
    let thumbEpoch = 0
    let lastThumbVersion = 0

    // 双态 rAF 调度状态
    let rafId: number | null = null
    let lastFrameTime = 0
    let dirty = false
    let destroyed = false
    let documentHidden = typeof document !== 'undefined' ? document.hidden : false

    const handleVisibilityChange = () => {
      documentHidden = typeof document !== 'undefined' ? document.hidden : false
      if (!documentHidden) {
        lastFrameTime = 0
        requestFrame()
      }
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    function setTheme(nextTheme: MapTheme): void {
      if (theme === nextTheme) return
      theme = nextTheme
      requestFrame()
    }

    function buildClockState(): UniverseClockState {
      return {
        masterTime,
        galacticPauseOffset,
        systemCorePauseOffsets,
        planetOrbitPauseOffsets,
        cometPauseOffsets
      }
    }

    function buildSystemClockKeyMap(uni: RenderUniverse): Map<number, string> {
      const map = new Map<number, string>()
      for (const s of uni.systems) {
        map.set(s.id, systemClockKey(s))
      }
      return map
    }

    function resolveHoverPauseScope(uni: RenderUniverse, hovered: UniverseHitTarget | null): HoverPauseScope {
      if (!hovered) {
        return {
          pauseGalactic: false,
          pausedSystemCoreKey: null,
          pausedPlanetOrbitKey: null,
          pausedCometId: null
        }
      }
      if (hovered.kind === 'star') {
        const star = uni.stars.find(s => s.id === hovered.id)
        if (!star) {
          return { pauseGalactic: false, pausedSystemCoreKey: null, pausedPlanetOrbitKey: null, pausedCometId: null }
        }
        return {
          pauseGalactic: true,
          pausedSystemCoreKey: sysClockKeyById.get(star.systemId) ?? null,
          pausedPlanetOrbitKey: null,
          pausedCometId: null
        }
      }
      if (hovered.kind === 'gravityLink') {
        const link = uni.gravityLinks.find(l => l.id === hovered.id)
        let sysKey: string | null = null
        if (link) {
          sysKey = sysClockKeyById.get(link.systemId) ?? null
        } else {
          const endpoint = uni.stars.find(s => s.id === hovered.sourceId || s.id === hovered.targetId)
          if (!endpoint) {
            return { pauseGalactic: false, pausedSystemCoreKey: null, pausedPlanetOrbitKey: null, pausedCometId: null }
          }
          sysKey = sysClockKeyById.get(endpoint.systemId) ?? null
        }
        return {
          pauseGalactic: true,
          pausedSystemCoreKey: sysKey,
          pausedPlanetOrbitKey: null,
          pausedCometId: null
        }
      }
      if (hovered.kind === 'planet') {
        const pl = uni.planets.find(p => p.id === hovered.id)
        if (!pl) {
          return { pauseGalactic: false, pausedSystemCoreKey: null, pausedPlanetOrbitKey: null, pausedCometId: null }
        }
        const sysKey = sysClockKeyById.get(pl.systemId) ?? null
        return {
          pauseGalactic: true,
          pausedSystemCoreKey: sysKey,
          pausedPlanetOrbitKey: planetOrbitKey(pl, sysKey ?? undefined),
          pausedCometId: null
        }
      }
      if (!uni.comets.some(c => c.id === hovered.id)) {
        return { pauseGalactic: false, pausedSystemCoreKey: null, pausedPlanetOrbitKey: null, pausedCometId: null }
      }
      return {
        pauseGalactic: false,
        pausedSystemCoreKey: null,
        pausedPlanetOrbitKey: null,
        pausedCometId: hovered.id
      }
    }

    function computeHasUnpausedMotion(uni: RenderUniverse, scope: HoverPauseScope): boolean {
      if (
        !scope.pauseGalactic &&
        uni.systems.length > 0 &&
        (uni.galacticAngularSpeed !== 0 || uni.systems.some(s => s.angularSpeed !== 0))
      ) {
        return true
      }
      for (const s of uni.systems) {
        const key = sysClockKeyById.get(s.id) ?? systemClockKey(s)
        if (s.coreAngularSpeed !== 0 && key !== scope.pausedSystemCoreKey) {
          return true
        }
      }
      for (const pl of uni.planets) {
        if (planetOrbitKey(pl, sysClockKeyById.get(pl.systemId)) !== scope.pausedPlanetOrbitKey) {
          return true
        }
      }
      for (const cm of uni.comets) {
        if (cm.id !== scope.pausedCometId) {
          return true
        }
      }
      return false
    }

    function prunePauseOffsets(uni: RenderUniverse, nextSysKeyById: ReadonlyMap<number, string>): void {
      const validSysKeys = new Set<string>(nextSysKeyById.values())
      for (const key of systemCorePauseOffsets.keys()) {
        if (!validSysKeys.has(key)) systemCorePauseOffsets.delete(key)
      }

      const validOrbitKeys = new Set<string>()
      for (const pl of uni.planets) {
        validOrbitKeys.add(planetOrbitKey(pl, nextSysKeyById.get(pl.systemId)))
      }
      for (const key of planetOrbitPauseOffsets.keys()) {
        if (!validOrbitKeys.has(key)) planetOrbitPauseOffsets.delete(key)
      }

      const validCometIds = new Set<string>()
      for (const cm of uni.comets) {
        validCometIds.add(cm.id)
      }
      for (const id of cometPauseOffsets.keys()) {
        if (!validCometIds.has(id)) cometPauseOffsets.delete(id)
      }
    }

    function setState(next: UniverseVisualState): void {
      const prevUniverse = state.universe
      const nextUniverse = next.universe

      // thumbVersion 变化时清空微观缩略图缓存
      if (next.thumbVersion !== lastThumbVersion) {
        lastThumbVersion = next.thumbVersion
        thumbEpoch++
        thumbCache.clear()
        thumbLastLoadedByBase.clear()
        thumbTierByBase.clear()
      }

      const nextSysKeyById = nextUniverse !== prevUniverse ? buildSystemClockKeyMap(nextUniverse) : sysClockKeyById

      // 拓扑哈希变更且非首次空态载入：记录每个存续天体（含彗星↔行星流转）的初始位移差用于 ~400ms 平滑过渡
      if (
        prevUniverse.topologyHash &&
        nextUniverse.topologyHash &&
        prevUniverse.topologyHash !== nextUniverse.topologyHash &&
        prevUniverse.totalResourceCount > 0 &&
        nextUniverse.totalResourceCount > 0
      ) {
        const prevPos = evaluateUniversePositions(prevUniverse, buildClockState(), computeActiveTransitionOffsets())
        prunePauseOffsets(nextUniverse, nextSysKeyById)
        const nextPos = evaluateUniversePositions(nextUniverse, buildClockState())
        const deltas = new Map<string, WorldPoint>()

        for (const [starId, np] of nextPos.stars) {
          const pp = prevPos.stars.get(starId)
          if (pp && (Math.abs(pp.x - np.x) > 0.5 || Math.abs(pp.y - np.y) > 0.5)) {
            deltas.set(`star:${starId}`, { x: pp.x - np.x, y: pp.y - np.y })
          }
        }
        for (const [resId, np] of nextPos.planets) {
          const pp = prevPos.planets.get(resId) ?? prevPos.comets.get(resId)
          if (pp && (Math.abs(pp.x - np.x) > 0.5 || Math.abs(pp.y - np.y) > 0.5)) {
            deltas.set(`res:${resId}`, { x: pp.x - np.x, y: pp.y - np.y })
          }
        }
        for (const [resId, np] of nextPos.comets) {
          const pp = prevPos.comets.get(resId) ?? prevPos.planets.get(resId)
          if (pp && (Math.abs(pp.x - np.x) > 0.5 || Math.abs(pp.y - np.y) > 0.5)) {
            deltas.set(`res:${resId}`, { x: pp.x - np.x, y: pp.y - np.y })
          }
        }

        transitionDeltas = deltas
        transitionProgress = deltas.size > 0 ? 0 : 1
      } else if (prevUniverse.topologyHash !== nextUniverse.topologyHash) {
        prunePauseOffsets(nextUniverse, nextSysKeyById)
      }

      const nextFocusKey = focusTargetKey(next.focusedTarget)
      if (nextFocusKey !== lastFocusKey) {
        lastFocusKey = nextFocusKey
        focusProgress = nextFocusKey ? 0 : 1
      }

      sysClockKeyById = nextSysKeyById
      state = next
      hoverPauseScope = resolveHoverPauseScope(state.universe, state.hoveredTarget)
      hasUnpausedMotion = computeHasUnpausedMotion(state.universe, hoverPauseScope)
      recomputePositions()
      requestFrame()
    }

    function resize(
      width: number,
      height: number,
      nextDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    ): void {
      const safeW = Math.max(0, Math.round(width))
      const safeH = Math.max(0, Math.round(height))
      const safeDpr = Math.max(1, Math.min(3, nextDpr))
      if (safeW === viewport.width && safeH === viewport.height && safeDpr === dpr) return

      viewport = { width: safeW, height: safeH }
      dpr = safeDpr
      canvas.width = Math.round(safeW * safeDpr)
      canvas.height = Math.round(safeH * safeDpr)
      requestFrame()
    }

    function getCamera(): CameraState {
      return { ...camera }
    }

    function getViewport(): ViewportSize {
      return { ...viewport }
    }

    function setLeftInset(px: number): void {
      const next = normalizeLeftInset(px)
      if (next === leftInset) return
      leftInset = next
      requestFrame()
    }

    function getMinZoom(): number {
      return computeMinZoom(state.universe.bounds, viewport, DEFAULT_FIT_PADDING, leftInset)
    }

    function getPositions(): EvaluatedUniversePositions {
      return lastPositions
    }

    function getOrbitalTime(): number {
      return masterTime
    }

    function getTargetWorldPosition(target: UniverseFocusTarget): WorldPoint | null {
      return resolveTargetWorldPosition(target, lastPositions)
    }

    function setCameraImmediate(target: CameraState): void {
      cameraSprings = null
      flyToTrackTarget = null
      flyToElapsedSec = 0
      camera = { ...target }
      currentLod = resolveLodTier(camera.zoom, currentLod)
      requestFrame()
    }

    function animateCameraTo(target: CameraState, trackTarget: UniverseFocusTarget | null = null): void {
      flyToTrackTarget = trackTarget
      flyToElapsedSec = 0
      cameraSprings = {
        x: { value: camera.x, target: target.x, velocity: cameraSprings?.x.velocity ?? 0 },
        y: { value: camera.y, target: target.y, velocity: cameraSprings?.y.velocity ?? 0 },
        zoom: { value: camera.zoom, target: target.zoom, velocity: cameraSprings?.zoom.velocity ?? 0 }
      }
      requestFrame()
    }

    function cancelCameraAnimation(): void {
      cameraSprings = null
      flyToTrackTarget = null
      flyToElapsedSec = 0
    }

    function isRunning(): boolean {
      return rafId !== null
    }

    function requestFrame(): void {
      if (destroyed) return
      dirty = true
      if (rafId === null) {
        lastFrameTime = 0
        rafId = requestAnimationFrame(tick)
      }
    }

    function destroy(): void {
      destroyed = true
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
      thumbEpoch++
      thumbCache.clear()
      thumbLastLoadedByBase.clear()
      thumbTierByBase.clear()
    }

    function isOrbitalClockActive(): boolean {
      return (
        state.motionEnabled &&
        !state.pausedByOverlay &&
        !documentHidden &&
        state.universe.totalResourceCount > 0 &&
        hasUnpausedMotion
      )
    }

    function hasTransientAnimation(): boolean {
      return cameraSprings !== null || transitionProgress < 1 || focusProgress < 1
    }

    function computeActiveTransitionOffsets(): ReadonlyMap<string, WorldPoint> | undefined {
      if (transitionProgress >= 1 || transitionDeltas.size === 0) return undefined
      const weight = 1 - easeOutCubic(transitionProgress)
      if (weight <= 0.001) return undefined
      const active = new Map<string, WorldPoint>()
      for (const [key, delta] of transitionDeltas) {
        active.set(key, { x: delta.x * weight, y: delta.y * weight })
      }
      return active
    }

    function recomputePositions(): void {
      lastPositions = evaluateUniversePositions(state.universe, buildClockState(), computeActiveTransitionOffsets())
    }

    const tick = (now: number) => {
      rafId = null
      if (destroyed) return

      const dtSec = lastFrameTime > 0 ? Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000)) : 1 / 60
      lastFrameTime = now

      let needsAnotherFrame = false

      // 1. 连续公转主时钟 + 局部悬停稀疏 pauseOffsets 推进
      if (isOrbitalClockActive()) {
        masterTime += dtSec
        if (hoverPauseScope.pauseGalactic) {
          galacticPauseOffset += dtSec
        }
        if (hoverPauseScope.pausedSystemCoreKey) {
          systemCorePauseOffsets.set(
            hoverPauseScope.pausedSystemCoreKey,
            (systemCorePauseOffsets.get(hoverPauseScope.pausedSystemCoreKey) ?? 0) + dtSec
          )
        }
        if (hoverPauseScope.pausedPlanetOrbitKey) {
          planetOrbitPauseOffsets.set(
            hoverPauseScope.pausedPlanetOrbitKey,
            (planetOrbitPauseOffsets.get(hoverPauseScope.pausedPlanetOrbitKey) ?? 0) + dtSec
          )
        }
        if (hoverPauseScope.pausedCometId) {
          cometPauseOffsets.set(
            hoverPauseScope.pausedCometId,
            (cometPauseOffsets.get(hoverPauseScope.pausedCometId) ?? 0) + dtSec
          )
        }
        dirty = true
        needsAnotherFrame = true
      }

      // 2. 拓扑变更 ~400ms 位移弹簧衰减
      if (transitionProgress < 1) {
        transitionProgress = stepLinearProgress(transitionProgress, dtSec, TRANSITION_DURATION_SEC)
        if (transitionProgress >= 1) {
          transitionDeltas.clear()
        } else {
          needsAnotherFrame = true
        }
        dirty = true
      }

      // 3. 聚焦 300ms 渐显进度
      if (focusProgress < 1) {
        focusProgress = stepLinearProgress(focusProgress, dtSec, FOCUS_FADE_DURATION_SEC)
        dirty = true
        if (focusProgress < 1) needsAnotherFrame = true
      }

      // 重算实时天体坐标（供动态飞镜跟踪与本帧绘制共用）
      recomputePositions()

      // 4. 相机飞镜/缩放弹簧（飞镜期间动态追踪运动中的天体目标，0.85s 后释放追踪仅保留弹簧平滑收敛）
      if (cameraSprings) {
        if (flyToTrackTarget) {
          flyToElapsedSec += dtSec
          if (flyToElapsedSec >= FLY_TO_TRACK_MAX_SEC) {
            flyToTrackTarget = null
          } else {
            const liveTarget = resolveTargetWorldPosition(flyToTrackTarget, lastPositions)
            if (liveTarget) {
              cameraSprings.x.target = applyLeftInsetToCameraX(liveTarget.x, cameraSprings.zoom.target, leftInset)
              cameraSprings.y.target = liveTarget.y
            }
          }
        }
        const ax = stepSpring(cameraSprings.x, dtSec, 220, 26, 0.25)
        const ay = stepSpring(cameraSprings.y, dtSec, 220, 26, 0.25)
        const az = stepSpring(cameraSprings.zoom, dtSec, 220, 26, 0.0005)
        camera = {
          x: cameraSprings.x.value,
          y: cameraSprings.y.value,
          zoom: cameraSprings.zoom.value
        }
        currentLod = resolveLodTier(camera.zoom, currentLod)
        dirty = true
        if (ax || ay || az) {
          needsAnotherFrame = true
        } else {
          cameraSprings = null
          flyToTrackTarget = null
          flyToElapsedSec = 0
        }
      }

      if (dirty) {
        dirty = false
        draw()
        onFrame?.(getCamera(), getViewport(), lastPositions)
      }

      if (needsAnotherFrame || isOrbitalClockActive() || hasTransientAnimation()) {
        rafId = requestAnimationFrame(tick)
      } else {
        lastFrameTime = 0
      }
    }

    function getOrRequestThumbnail(baseUrl: string, screenDiameter: number): HTMLImageElement | null {
      if (!baseUrl || typeof Image === 'undefined') return null
      const prevTier = thumbTierByBase.get(baseUrl)
      const tier = selectThumbnailSizeTier(screenDiameter, screenDiameter, dpr, prevTier)
      thumbTierByBase.set(baseUrl, tier)
      const resolvedUrl = buildAdaptiveThumbnailUrl(baseUrl, tier) ?? baseUrl

      const cached = thumbCache.get(resolvedUrl)
      if (cached) {
        if (cached.status === 'loaded') {
          thumbLastLoadedByBase.set(baseUrl, cached.img)
          return cached.img
        }
        return thumbLastLoadedByBase.get(baseUrl) ?? null
      }
      const img = new Image()
      if (isCrossOriginMediaUrl(resolvedUrl)) {
        img.crossOrigin = 'anonymous'
      }
      const epoch = thumbEpoch
      const entry: ThumbEntry = { status: 'loading', img }
      thumbCache.set(resolvedUrl, entry)
      img.onload = () => {
        if (destroyed || epoch !== thumbEpoch) return
        entry.status = 'loaded'
        thumbLastLoadedByBase.set(baseUrl, img)
        requestFrame()
      }
      img.onerror = () => {
        entry.status = 'error'
      }
      img.src = resolvedUrl
      return thumbLastLoadedByBase.get(baseUrl) ?? null
    }

    function buildHighlightSets() {
      const { universe, focusedTarget, hoveredTarget, searchPreviewIds } = state
      const active = hoveredTarget ?? focusedTarget

      const highlightedStars = new Set<string>()
      const highlightedPlanets = new Set<string>()
      const highlightedComets = new Set<string>()
      const highlightedLinks = new Set<string>()
      const highlightedOrbits = new Set<string>()
      const highlightedCometOrbits = new Set<string>()
      const forcedLabelIds = new Set<string>(searchPreviewIds)

      if (focusedTarget) forcedLabelIds.add(focusedTarget.id)
      if (hoveredTarget) forcedLabelIds.add(hoveredTarget.id)

      if (!active) {
        return {
          hasActive: false,
          highlightedStars,
          highlightedPlanets,
          highlightedComets,
          highlightedLinks,
          highlightedOrbits,
          highlightedCometOrbits,
          forcedLabelIds
        }
      }

      if (active.kind === 'star') {
        highlightedStars.add(active.id)
        for (const link of universe.gravityLinks) {
          if (link.sourceId === active.id || link.targetId === active.id) {
            highlightedLinks.add(link.id)
            highlightedStars.add(link.sourceId)
            highlightedStars.add(link.targetId)
          }
        }
        for (const planet of universe.planets) {
          if (planet.starIds.includes(active.id)) {
            highlightedPlanets.add(planet.id)
            highlightedOrbits.add(planet.id)
          }
        }
      } else if (active.kind === 'gravityLink') {
        highlightedLinks.add(active.id)
        highlightedStars.add(active.sourceId)
        highlightedStars.add(active.targetId)
        for (const planet of universe.planets) {
          if (planet.starIds.includes(active.sourceId) && planet.starIds.includes(active.targetId)) {
            highlightedPlanets.add(planet.id)
            highlightedOrbits.add(planet.id)
          }
        }
      } else if (active.kind === 'planet') {
        highlightedPlanets.add(active.id)
        highlightedOrbits.add(active.id)
        const pl = universe.planets.find(p => p.id === active.id)
        if (pl) {
          const starSet = new Set(pl.starIds)
          for (const sid of pl.starIds) highlightedStars.add(sid)
          for (const link of universe.gravityLinks) {
            if (starSet.has(link.sourceId) && starSet.has(link.targetId)) {
              highlightedLinks.add(link.id)
            }
          }
        }
      } else if (active.kind === 'comet') {
        highlightedComets.add(active.id)
        highlightedCometOrbits.add(active.id)
      }

      return {
        hasActive: true,
        highlightedStars,
        highlightedPlanets,
        highlightedComets,
        highlightedLinks,
        highlightedOrbits,
        highlightedCometOrbits,
        forcedLabelIds
      }
    }

    function draw(): void {
      if (!ctx || viewport.width <= 0 || viewport.height <= 0) return

      const { width, height } = viewport
      const palette = MAP_PALETTES[theme]
      const cam = camera
      const z = cam.zoom
      const lod = currentLod
      const uni = state.universe
      const pos = lastPositions
      const hl = buildHighlightSets()
      const focusAlpha = easeOutCubic(focusProgress)

      // 视口世界坐标包围盒（用于两级视锥裁剪）
      const halfW = (width * 0.5) / z
      const halfH = (height * 0.5) / z
      const viewMinX = cam.x - halfW
      const viewMaxX = cam.x + halfW
      const viewMinY = cam.y - halfH
      const viewMaxY = cam.y + halfH

      const visibleSystemIds = new Set<number>()
      for (const sys of uni.systems) {
        const sp = pos.systems.get(sys.id)
        if (!sp) continue
        const pad = sys.boundingRadius + 60
        if (sp.x + pad >= viewMinX && sp.x - pad <= viewMaxX && sp.y + pad >= viewMinY && sp.y - pad <= viewMaxY) {
          visibleSystemIds.add(sys.id)
        }
      }

      const starById = new Map<string, RenderStar>()
      const visibleStars: RenderStar[] = []
      for (const s of uni.stars) {
        starById.set(s.id, s)
        if (!visibleSystemIds.has(s.systemId)) continue
        const p = pos.stars.get(s.id)
        if (!p) continue
        const pad = Math.max(s.radius, 14 / z) + 40 / z
        if (p.x + pad >= viewMinX && p.x - pad <= viewMaxX && p.y + pad >= viewMinY && p.y - pad <= viewMaxY) {
          visibleStars.push(s)
        }
      }

      const visiblePlanets: RenderPlanet[] = []
      for (const pl of uni.planets) {
        if (!visibleSystemIds.has(pl.systemId)) continue
        const p = pos.planets.get(pl.id)
        if (!p) continue
        const pad = pl.radius + 14 + 24 / z
        if (p.x + pad >= viewMinX && p.x - pad <= viewMaxX && p.y + pad >= viewMinY && p.y - pad <= viewMaxY) {
          visiblePlanets.push(pl)
        }
      }

      const visibleComets: RenderComet[] = []
      for (const cm of uni.comets) {
        const p = pos.comets.get(cm.id)
        if (!p) continue
        const pad = cm.radius * 4.5 + 24 / z
        if (p.x + pad >= viewMinX && p.x - pad <= viewMaxX && p.y + pad >= viewMinY && p.y - pad <= viewMaxY) {
          visibleComets.push(cm)
        }
      }

      ctx.save()
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = palette.background
      ctx.fillRect(0, 0, width, height)

      ctx.save()
      ctx.translate(width * 0.5 - cam.x * z, height * 0.5 - cam.y * z)
      ctx.scale(z, z)

      // 1. 银河三旋臂光带与虚线流线（世界坐标等比随缩放收缩，起点收束于银心空腔外避免中心重叠）
      if (uni.systems.length > 0) {
        const rot = (masterTime - galacticPauseOffset) * uni.galacticAngularSpeed
        const maxT = Math.min(uni.maxSpiralT, Math.log((uni.systemsEnvelopeRadius + 180) / SPIRAL_R0) / SPIRAL_K)
        const spiralMetrics = computeSpiralStrokeMetrics(z)
        const tSpan = maxT - spiralMetrics.minT
        ctx.save()
        if (hl.hasActive) ctx.globalAlpha = FOCUS_DIM_ALPHAS.spiral
        ctx.lineCap = 'round'
        for (let arm = 0; arm < SPIRAL_ARMS; arm++) {
          const baseAng = (arm * 2 * Math.PI) / SPIRAL_ARMS + rot
          ctx.beginPath()
          for (let i = 0; i <= 72; i++) {
            const t = spiralMetrics.minT + (i / 72) * tSpan
            const r = SPIRAL_R0 * Math.exp(SPIRAL_K * t)
            const x = Math.cos(baseAng + t) * r
            const y = Math.sin(baseAng + t) * r
            if (i === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }

          ctx.strokeStyle = palette.swirlBand
          ctx.lineWidth = spiralMetrics.bandWorldWidth
          ctx.stroke()

          ctx.strokeStyle = palette.swirlLine
          ctx.lineWidth = spiralMetrics.lineWorldWidth
          ctx.setLineDash(spiralMetrics.dashWorld)
          ctx.stroke()
          ctx.setLineDash([])
        }
        ctx.restore()
      }

      // 1.5 高亮彗星大椭圆轨道（仅 hover/focus 彗星时在全 LOD 显现，直接查 uni.comets 避免彗星离屏时轨道消失）
      if (hl.highlightedCometOrbits.size > 0) {
        ctx.save()
        const zoomScale = Math.max(0.25, z)
        ctx.strokeStyle = palette.orbitHighlight
        ctx.globalAlpha = 0.55 + 0.45 * focusAlpha
        ctx.lineWidth = 1.6 / zoomScale
        ctx.setLineDash([8 / zoomScale, 6 / zoomScale])
        for (const cm of uni.comets) {
          if (!hl.highlightedCometOrbits.has(cm.id)) continue
          if (cm.orbit.semiMajor <= 0 || cm.orbit.semiMinor <= 0) continue
          const cosR = Math.cos(cm.orbit.rotation)
          const sinR = Math.sin(cm.orbit.rotation)
          const cx = cm.orbit.focusShift * cosR
          const cy = cm.orbit.focusShift * sinR
          ctx.beginPath()
          ctx.ellipse(cx, cy, cm.orbit.semiMajor, cm.orbit.semiMinor, cm.orbit.rotation, 0, Math.PI * 2)
          ctx.stroke()
        }
        ctx.setLineDash([])
        ctx.restore()
      }

      // 2. S 型专属椭圆轨道（中观/微观可见，同样式合批并对重合轨道去重避免叠色发黑）
      if (lod !== 'macro') {
        const orbitGeomKey = (pl: RenderPlanet): string => planetOrbitKey(pl, sysClockKeyById.get(pl.systemId))

        const highlightedOrbitKeys = new Set<string>()
        if (hl.highlightedOrbits.size > 0) {
          for (const pl of uni.planets) {
            if (hl.highlightedOrbits.has(pl.id)) {
              highlightedOrbitKeys.add(orbitGeomKey(pl))
            }
          }
        }

        ctx.save()
        if (hl.hasActive) ctx.globalAlpha = FOCUS_DIM_ALPHAS.orbit
        ctx.strokeStyle = palette.orbitLine
        ctx.lineWidth = 1.0 / Math.max(0.45, Math.sqrt(z))
        ctx.beginPath()
        const drawnSOrbits = new Set<string>()
        for (const pl of uni.planets) {
          if (pl.shared || !visibleSystemIds.has(pl.systemId)) continue
          const key = orbitGeomKey(pl)
          if (highlightedOrbitKeys.has(key) || drawnSOrbits.has(key)) continue
          drawnSOrbits.add(key)
          const starId = pl.starIds[0]
          const sp = starId ? pos.stars.get(starId) : undefined
          if (!sp) continue
          const cosR = Math.cos(pl.orbit.rotation)
          const sinR = Math.sin(pl.orbit.rotation)
          const cx = sp.x + pl.orbit.focusShift * cosR
          const cy = sp.y + pl.orbit.focusShift * sinR
          ctx.moveTo(cx + pl.orbit.semiMajor * cosR, cy + pl.orbit.semiMajor * sinR)
          ctx.ellipse(cx, cy, pl.orbit.semiMajor, pl.orbit.semiMinor, pl.orbit.rotation, 0, Math.PI * 2)
        }
        ctx.stroke()

        // 3. P 型环多星虚线大椭圆轨道（同样式合批并去重）
        ctx.strokeStyle = palette.pOrbitLine
        ctx.lineWidth = 1.15 / Math.max(0.45, Math.sqrt(z))
        ctx.setLineDash([6, 5])
        ctx.beginPath()
        const drawnPOrbits = new Set<string>()
        for (const pl of uni.planets) {
          if (!pl.shared || !visibleSystemIds.has(pl.systemId)) continue
          const key = orbitGeomKey(pl)
          if (highlightedOrbitKeys.has(key) || drawnPOrbits.has(key)) continue
          drawnPOrbits.add(key)
          const sp = pos.systems.get(pl.systemId)
          if (!sp) continue
          const cosR = Math.cos(pl.orbit.rotation)
          const sinR = Math.sin(pl.orbit.rotation)
          ctx.moveTo(sp.x + pl.orbit.semiMajor * cosR, sp.y + pl.orbit.semiMajor * sinR)
          ctx.ellipse(sp.x, sp.y, pl.orbit.semiMajor, pl.orbit.semiMinor, pl.orbit.rotation, 0, Math.PI * 2)
        }
        ctx.stroke()
        ctx.setLineDash([])

        // 高亮轨道单独置顶（重合轨道去重）
        if (hl.highlightedOrbits.size > 0) {
          ctx.strokeStyle = palette.orbitHighlight
          ctx.globalAlpha = 0.55 + 0.45 * focusAlpha
          ctx.lineWidth = 1.7 / Math.max(0.45, Math.sqrt(z))
          const drawnHlOrbits = new Set<string>()
          for (const pl of uni.planets) {
            if (!hl.highlightedOrbits.has(pl.id)) continue
            const key = orbitGeomKey(pl)
            if (drawnHlOrbits.has(key)) continue
            drawnHlOrbits.add(key)
            const cosR = Math.cos(pl.orbit.rotation)
            const sinR = Math.sin(pl.orbit.rotation)
            ctx.beginPath()
            if (pl.shared) {
              const sp = pos.systems.get(pl.systemId)
              if (!sp) continue
              ctx.setLineDash([6, 5])
              ctx.ellipse(sp.x, sp.y, pl.orbit.semiMajor, pl.orbit.semiMinor, pl.orbit.rotation, 0, Math.PI * 2)
            } else {
              const starId = pl.starIds[0]
              const sp = starId ? pos.stars.get(starId) : undefined
              if (!sp) continue
              ctx.setLineDash([])
              ctx.ellipse(
                sp.x + pl.orbit.focusShift * cosR,
                sp.y + pl.orbit.focusShift * sinR,
                pl.orbit.semiMajor,
                pl.orbit.semiMinor,
                pl.orbit.rotation,
                0,
                Math.PI * 2
              )
            }
            ctx.stroke()
          }
          ctx.setLineDash([])
          ctx.globalAlpha = 1
        }
        ctx.restore()
      }

      // 4. 引力线（GravityLinks）
      ctx.save()
      const idleLinkWidth =
        (lod === 'macro' ? 2.4 : 1.8) / (lod === 'macro' ? Math.max(0.18, z) : Math.max(0.55, Math.sqrt(z)))
      ctx.strokeStyle = hl.hasActive ? palette.gravityDim : lod === 'macro' ? palette.gravityMacro : palette.gravityMeso
      if (hl.hasActive) ctx.globalAlpha = FOCUS_DIM_ALPHAS.gravity
      ctx.lineWidth = idleLinkWidth
      ctx.beginPath()
      for (const link of uni.gravityLinks) {
        if (!visibleSystemIds.has(link.systemId) || hl.highlightedLinks.has(link.id)) continue
        const a = pos.stars.get(link.sourceId)
        const b = pos.stars.get(link.targetId)
        if (!a || !b) continue
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
      }
      ctx.stroke()

      if (hl.highlightedLinks.size > 0) {
        ctx.strokeStyle = palette.orbitHighlight
        ctx.lineWidth = idleLinkWidth * 1.5
        ctx.globalAlpha = 0.65 + 0.35 * focusAlpha
        ctx.beginPath()
        for (const link of uni.gravityLinks) {
          if (!hl.highlightedLinks.has(link.id)) continue
          const a = pos.stars.get(link.sourceId)
          const b = pos.stars.get(link.targetId)
          if (!a || !b) continue
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
        }
        ctx.stroke()
        ctx.globalAlpha = 1
      }
      ctx.restore()

      // 5. 彗星与行星绘制（三档 LOD 统一层级：普通彗星 → 行星 → 悬停/聚焦提权彗星 → 恒星）
      const normalComets: RenderComet[] = []
      const promotedComets: RenderComet[] = []
      for (const cm of visibleComets) {
        if (hl.highlightedComets.has(cm.id)) promotedComets.push(cm)
        else normalComets.push(cm)
      }

      if (lod === 'macro') {
        // 宏观彗星：按 ResourceKind 分组合批绘制纯色微点（屏幕直径 < 1.5px 跳过，聚焦/搜索豁免）
        const drawMacroCometBatch = (comets: readonly RenderComet[]) => {
          if (comets.length === 0) return
          const activeCometsByColor = new Map<string, Array<{ x: number; y: number; r: number }>>()
          const dimmedCometsByColor = new Map<string, Array<{ x: number; y: number; r: number }>>()
          const pushCometDot = (
            map: Map<string, Array<{ x: number; y: number; r: number }>>,
            fill: string,
            x: number,
            y: number,
            r: number
          ) => {
            let bucket = map.get(fill)
            if (!bucket) {
              bucket = []
              map.set(fill, bucket)
            }
            bucket.push({ x, y, r })
          }
          for (const cm of comets) {
            const isHl = hl.highlightedComets.has(cm.id)
            const isSearch = state.searchPreviewIds.has(cm.id)
            if (cm.radius * 2 * z < 1.5 && !isHl && !isSearch) continue
            const p = pos.comets.get(cm.id)
            if (!p) continue
            const spec = getKindColorSpec(theme, cm.kind)
            const drawR = Math.max(cm.radius, 1.8 / z)
            const targetMap = hl.hasActive && !isHl && !isSearch ? dimmedCometsByColor : activeCometsByColor
            pushCometDot(targetMap, spec.fill, p.x, p.y, drawR)
          }
          const flushCometDots = (map: Map<string, Array<{ x: number; y: number; r: number }>>, alpha: number) => {
            if (map.size === 0) return
            ctx.save()
            ctx.globalAlpha = alpha
            for (const [fill, pts] of map) {
              ctx.fillStyle = fill
              ctx.beginPath()
              for (const pt of pts) {
                ctx.moveTo(pt.x + pt.r, pt.y)
                ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2)
              }
              ctx.fill()
            }
            ctx.restore()
          }
          flushCometDots(dimmedCometsByColor, FOCUS_DIM_ALPHAS.body)
          flushCometDots(activeCometsByColor, 0.78)
        }

        drawMacroCometBatch(normalComets)

        // 宏观 LOD：行星按公转父星绘制蛋糕图切分色盘（含径向切缝线），保证远景归属一目了然
        for (const pl of visiblePlanets) {
          const p = pos.planets.get(pl.id)
          if (!p) continue
          const isHl = hl.highlightedPlanets.has(pl.id)
          const isSearch = state.searchPreviewIds.has(pl.id)
          ctx.save()
          ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 0.94
          const drawR = Math.max(pl.radius, MACRO_MIN_PIE_SCREEN_RADIUS / z)
          drawPlanetPieDisc(ctx, p.x, p.y, drawR, pl.starIds, starById, 1.4 / z, p.spinAngle)
          if (isSearch) {
            ctx.strokeStyle = palette.searchRing
            ctx.lineWidth = 2.2 / Math.max(0.25, z)
            ctx.beginPath()
            ctx.arc(p.x, p.y, drawR + 4 / Math.max(0.25, z), 0, Math.PI * 2)
            ctx.stroke()
          }
          ctx.restore()
        }

        drawMacroCometBatch(promotedComets)
      } else {
        const drawMesoMicroComet = (cm: RenderComet) => {
          const p = pos.comets.get(cm.id)
          if (!p) return
          const isHl = hl.highlightedComets.has(cm.id)
          const isSearch = state.searchPreviewIds.has(cm.id)
          ctx.save()
          ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 1

          // 三道极细平行速度线彗尾
          ctx.save()
          ctx.translate(p.x, p.y)
          ctx.rotate(p.tailAngle)
          ctx.lineCap = 'round'
          ctx.strokeStyle = palette.cometTail
          ctx.lineWidth = 2.0
          ctx.beginPath()
          ctx.moveTo(cm.radius * 0.9, 0)
          ctx.lineTo(cm.radius * 3.8, 0)
          ctx.stroke()
          ctx.strokeStyle = palette.cometTailSub
          ctx.lineWidth = 1.3
          ctx.beginPath()
          ctx.moveTo(cm.radius * 0.95, -cm.radius * 0.52)
          ctx.lineTo(cm.radius * 2.75, -cm.radius * 0.52)
          ctx.moveTo(cm.radius * 0.95, cm.radius * 0.52)
          ctx.lineTo(cm.radius * 2.45, cm.radius * 0.52)
          ctx.stroke()
          ctx.restore()

          drawResourceDisc(
            ctx,
            p.x,
            p.y,
            cm.radius,
            cm.kind,
            cm.thumbnailUrl,
            cm.available,
            lod,
            cm.radius + 2.0,
            p.spinAngle
          )

          ctx.strokeStyle = isSearch ? palette.searchRing : palette.cometRim
          ctx.lineWidth = isHl || isSearch ? 2.6 : 1.9
          ctx.beginPath()
          ctx.arc(p.x, p.y, cm.radius + 0.5, 0, Math.PI * 2)
          ctx.stroke()
          ctx.restore()
        }

        // 中观 / 微观：先绘制普通彗星
        for (const cm of normalComets) {
          drawMesoMicroComet(cm)
        }

        // 中观：按公转父星绘制蛋糕图切分色盘；微观：保留中间缩略图 + 无缝紧贴加粗外环色带
        for (const pl of visiblePlanets) {
          const p = pos.planets.get(pl.id)
          if (!p) continue
          const isHl = hl.highlightedPlanets.has(pl.id)
          const isSearch = state.searchPreviewIds.has(pl.id)
          ctx.save()
          ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 1

          if (lod !== 'micro') {
            drawPlanetPieDisc(ctx, p.x, p.y, pl.radius, pl.starIds, starById, 2.0, p.spinAngle)

            if (isSearch) {
              ctx.strokeStyle = palette.searchRing
              ctx.lineWidth = 2.2 / Math.max(0.5, z)
              ctx.beginPath()
              ctx.arc(p.x, p.y, pl.radius + 5 / Math.max(0.5, z), 0, Math.PI * 2)
              ctx.stroke()
            }
          } else {
            const ring = computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, isHl || isSearch)
            drawResourceDisc(
              ctx,
              p.x,
              p.y,
              ring.thumbnailRadius + 0.45,
              pl.kind,
              pl.thumbnailUrl,
              pl.available,
              lod,
              ring.outerCutoutRadius,
              p.spinAngle
            )

            if (pl.shared && pl.starIds.length >= 2) {
              const stepA = (Math.PI * 2) / pl.starIds.length
              const seamOverlap = 0.008
              ctx.lineWidth = ring.ringWidth
              ctx.lineCap = 'butt'
              for (let i = 0; i < pl.starIds.length; i++) {
                const st = starById.get(pl.starIds[i])
                const spec = getNodeColorSpec(theme, st?.color)
                const startA = -Math.PI * 0.5 + p.spinAngle + i * stepA
                const endA = -Math.PI * 0.5 + p.spinAngle + (i + 1) * stepA + seamOverlap
                ctx.strokeStyle = spec.fill
                ctx.beginPath()
                ctx.arc(p.x, p.y, ring.ringRadius, startA, endA)
                ctx.stroke()
              }
            } else {
              const st = pl.starIds[0] ? starById.get(pl.starIds[0]) : undefined
              const spec = getNodeColorSpec(theme, st?.color)
              ctx.strokeStyle = isSearch ? palette.searchRing : spec.fill
              ctx.lineWidth = ring.ringWidth
              ctx.beginPath()
              ctx.arc(p.x, p.y, ring.ringRadius, 0, Math.PI * 2)
              ctx.stroke()
            }

            if (isSearch) {
              ctx.strokeStyle = palette.searchRing
              ctx.lineWidth = 2.2 / Math.max(0.5, z)
              ctx.beginPath()
              ctx.arc(p.x, p.y, ring.outerCutoutRadius + 3.5 / Math.max(0.5, z), 0, Math.PI * 2)
              ctx.stroke()
            }
          }
          ctx.restore()
        }

        // 悬停或聚焦的彗星提权至行星之上（仍低于恒星）
        for (const cm of promotedComets) {
          drawMesoMicroComet(cm)
        }
      }

      // 6. 恒星绘制（扁平卡通太阳系绘本风：柔晕外环 + 实心星体 + 轻扁平高光月牙）
      for (const s of visibleStars) {
        const p = pos.stars.get(s.id)
        if (!p) continue
        const spec = getNodeColorSpec(theme, s.color)
        const isHl = hl.highlightedStars.has(s.id)
        const isSearch = state.searchPreviewIds.has(s.id)
        const r = s.radius

        ctx.save()
        ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 1

        // 柔晕外环
        ctx.fillStyle = spec.fillSoft
        ctx.beginPath()
        ctx.arc(p.x, p.y, r * (isHl ? 1.32 : 1.24), 0, Math.PI * 2)
        ctx.fill()

        // 实心星体
        ctx.fillStyle = spec.fill
        ctx.beginPath()
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
        ctx.fill()

        // 轻扁平高光
        if (r * z >= 7) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.32)'
          ctx.beginPath()
          ctx.arc(p.x - r * 0.27, p.y - r * 0.27, r * 0.34, 0, Math.PI * 2)
          ctx.fill()
        }

        if (isHl || isSearch) {
          ctx.strokeStyle = isSearch ? palette.searchRing : spec.ring
          ctx.lineWidth = 2.4 / Math.max(0.35, z)
          ctx.beginPath()
          ctx.arc(p.x, p.y, r + 4.5 / Math.max(0.35, z), 0, Math.PI * 2)
          ctx.stroke()
        }
        ctx.restore()
      }

      ctx.restore() // 退出世界变换，进入屏幕空间标签绘制

      // 7. 屏幕空间标签碰撞避让（固定优先级 + 正下方→正上方双位探测）
      drawLabels(ctx, visibleStars, visiblePlanets, visibleComets, pos, hl, lod)

      ctx.restore()
    }

    function drawSpinSurfaceDetail(
      renderCtx: CanvasRenderingContext2D,
      x: number,
      y: number,
      r: number,
      spinAngle: number
    ): void {
      if (r * camera.zoom < 4) return
      // 轻扁平绘本风地表细节（高光弧斑 + 小陨石坑点），随星体自转同步旋转
      renderCtx.save()
      renderCtx.translate(x, y)
      renderCtx.rotate(spinAngle)
      renderCtx.fillStyle = 'rgba(255, 255, 255, 0.28)'
      renderCtx.beginPath()
      renderCtx.arc(r * 0.34, -r * 0.22, r * 0.22, 0, Math.PI * 2)
      renderCtx.fill()
      renderCtx.fillStyle = 'rgba(0, 0, 0, 0.12)'
      renderCtx.beginPath()
      renderCtx.arc(-r * 0.3, r * 0.28, r * 0.15, 0, Math.PI * 2)
      renderCtx.fill()
      renderCtx.restore()
    }

    function drawPlanetPieDisc(
      renderCtx: CanvasRenderingContext2D,
      x: number,
      y: number,
      r: number,
      starIds: readonly string[],
      starById: ReadonlyMap<string, RenderStar>,
      cutoutPad: number,
      spinAngle = 0
    ): void {
      const palette = MAP_PALETTES[theme]
      renderCtx.fillStyle = palette.rimCutout
      renderCtx.beginPath()
      renderCtx.arc(x, y, r + cutoutPad, 0, Math.PI * 2)
      renderCtx.fill()

      if (starIds.length <= 1) {
        const st = starIds[0] ? starById.get(starIds[0]) : undefined
        const spec = getNodeColorSpec(theme, st?.color)
        renderCtx.fillStyle = spec.fill
        renderCtx.beginPath()
        renderCtx.arc(x, y, r, 0, Math.PI * 2)
        renderCtx.fill()
        drawSpinSurfaceDetail(renderCtx, x, y, r, spinAngle)
        return
      }

      const stepA = (Math.PI * 2) / starIds.length
      for (let i = 0; i < starIds.length; i++) {
        const st = starById.get(starIds[i])
        const spec = getNodeColorSpec(theme, st?.color)
        const startA = -Math.PI * 0.5 + spinAngle + i * stepA
        const endA = startA + stepA
        renderCtx.fillStyle = spec.fill
        renderCtx.beginPath()
        renderCtx.moveTo(x, y)
        renderCtx.arc(x, y, r, startA, endA)
        renderCtx.closePath()
        renderCtx.fill()
      }

      // 径向切缝线，保持多星蛋糕图扇区清晰分明
      renderCtx.strokeStyle = palette.rimCutout
      renderCtx.lineWidth = Math.max(1.2, r * 0.1)
      renderCtx.beginPath()
      for (let i = 0; i < starIds.length; i++) {
        const ang = -Math.PI * 0.5 + spinAngle + i * stepA
        renderCtx.moveTo(x, y)
        renderCtx.lineTo(x + Math.cos(ang) * (r + 0.5), y + Math.sin(ang) * (r + 0.5))
      }
      renderCtx.stroke()
    }

    function drawResourceDisc(
      renderCtx: CanvasRenderingContext2D,
      x: number,
      y: number,
      r: number,
      kind: string,
      thumbnailUrl: string,
      available: boolean,
      lod: LodTier,
      cutoutRadius = r + 2.0,
      spinAngle = 0
    ): void {
      const palette = MAP_PALETTES[theme]
      // 背景挖空外边，保持轨道线与圆盘之间的清晰呼吸感
      renderCtx.fillStyle = palette.rimCutout
      renderCtx.beginPath()
      renderCtx.arc(x, y, cutoutRadius, 0, Math.PI * 2)
      renderCtx.fill()

      const thumb = lod === 'micro' && thumbnailUrl ? getOrRequestThumbnail(thumbnailUrl, r * 2 * camera.zoom) : null
      if (thumb && thumb.naturalWidth > 0 && thumb.naturalHeight > 0) {
        renderCtx.save()
        renderCtx.translate(x, y)
        renderCtx.beginPath()
        renderCtx.arc(0, 0, r, 0, Math.PI * 2)
        renderCtx.clip()
        if (spinAngle !== 0) renderCtx.rotate(spinAngle)
        const iw = thumb.naturalWidth
        const ih = thumb.naturalHeight
        const scale = Math.max((r * 2) / iw, (r * 2) / ih)
        const dw = iw * scale
        const dh = ih * scale
        renderCtx.drawImage(thumb, -dw * 0.5, -dh * 0.5, dw, dh)
        if (!available) {
          renderCtx.fillStyle = 'rgba(0, 0, 0, 0.42)'
          renderCtx.fillRect(-r, -r, r * 2, r * 2)
        }
        renderCtx.restore()
        return
      }

      const kindSpec = getKindColorSpec(theme, kind)
      renderCtx.fillStyle = kindSpec.fill
      renderCtx.beginPath()
      renderCtx.arc(x, y, r, 0, Math.PI * 2)
      renderCtx.fill()

      if (lod === 'micro' || r * camera.zoom >= 10) {
        renderCtx.save()
        renderCtx.translate(x, y)
        if (spinAngle !== 0) renderCtx.rotate(spinAngle)
        drawKindGlyph(renderCtx, kind, 0, 0, r, kindSpec.fg)
        renderCtx.restore()
      } else {
        drawSpinSurfaceDetail(renderCtx, x, y, r, spinAngle)
      }
    }

    function drawLabels(
      renderCtx: CanvasRenderingContext2D,
      visibleStars: readonly RenderStar[],
      visiblePlanets: readonly RenderPlanet[],
      visibleComets: readonly RenderComet[],
      pos: EvaluatedUniversePositions,
      hl: ReturnType<typeof buildHighlightSets>,
      lod: LodTier
    ): void {
      const forcedIds = hl.forcedLabelIds
      const { width, height } = viewport
      const palette = MAP_PALETTES[theme]
      const cam = camera
      const z = cam.zoom
      const placedBoxes: Box2D[] = []

      // 将视口内所有可见天体圆盘包围盒纳入碰撞集，避免文字压住相邻天体
      for (const s of visibleStars) {
        const p = pos.stars.get(s.id)
        if (!p) continue
        const pt = worldToScreen(p, cam, viewport)
        const sr = s.radius * z
        placedBoxes.push({ x: pt.x - sr, y: pt.y - sr, w: sr * 2, h: sr * 2 })
      }
      if (lod === 'micro') {
        for (const pl of visiblePlanets) {
          const p = pos.planets.get(pl.id)
          if (!p) continue
          const pt = worldToScreen(p, cam, viewport)
          const ring = computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, false)
          const sr = ring.outerCutoutRadius * z
          placedBoxes.push({ x: pt.x - sr, y: pt.y - sr, w: sr * 2, h: sr * 2 })
        }
        for (const cm of visibleComets) {
          const p = pos.comets.get(cm.id)
          if (!p) continue
          const pt = worldToScreen(p, cam, viewport)
          const sr = cm.radius * z
          placedBoxes.push({ x: pt.x - sr, y: pt.y - sr, w: sr * 2, h: sr * 2 })
        }
      }

      const tryReserve = (box: Box2D, force = false): boolean => {
        if (box.x + box.w < 0 || box.x > width || box.y + box.h < 0 || box.y > height) return false
        if (!force) {
          for (const existing of placedBoxes) {
            if (boxesOverlap(box, existing, 4)) return false
          }
        }
        placedBoxes.push(box)
        return true
      }

      renderCtx.textAlign = 'center'
      renderCtx.textBaseline = 'middle'

      const starFs = lod === 'macro' ? 12 : 13
      const drawStarLabel = (s: RenderStar, force: boolean) => {
        const p = pos.stars.get(s.id)
        if (!p) return
        const pt = worldToScreen(p, cam, viewport)
        const screenR = s.radius * z
        const spec = getNodeColorSpec(theme, s.color)
        renderCtx.font = `700 ${starFs}px -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif`
        const text = `${s.name} (${s.resourceCount})`
        const tw = renderCtx.measureText(text).width
        const bw = tw + 14
        const bh = starFs + 8
        const box: Box2D = { x: pt.x - bw * 0.5, y: pt.y + screenR + 6, w: bw, h: bh }
        if (!tryReserve(box, force)) return
        renderCtx.fillStyle = palette.labelBg
        renderCtx.beginPath()
        renderCtx.roundRect(box.x, box.y, box.w, box.h, 999)
        renderCtx.fill()
        renderCtx.fillStyle = spec.labelText
        renderCtx.fillText(text, pt.x, box.y + bh * 0.5 + 0.5)
      }

      const drawResourceLabel = (wx: number, wy: number, wr: number, title: string, color: string, force: boolean) => {
        const pt = worldToScreen({ x: wx, y: wy }, cam, viewport)
        if (pt.x < -60 || pt.x > width + 60 || pt.y < -30 || pt.y > height + 30) return
        renderCtx.font = '500 12px -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif'
        const short = truncateLabel(title, 10)
        const tw = renderCtx.measureText(short).width
        const bw = tw + 8
        const bh = 18
        const screenR = wr * z

        // 严格按「正下方 → 正上方」双位探测，均冲突则隐藏
        const below: Box2D = { x: pt.x - bw * 0.5, y: pt.y + screenR + 5, w: bw, h: bh }
        const above: Box2D = { x: pt.x - bw * 0.5, y: pt.y - screenR - bh - 5, w: bw, h: bh }

        let chosen: Box2D | null = null
        if (tryReserve(below, force)) {
          chosen = below
        } else if (!force && tryReserve(above, false)) {
          chosen = above
        }
        if (!chosen) return

        if (force) {
          renderCtx.fillStyle = palette.labelBg
          renderCtx.beginPath()
          renderCtx.roundRect(chosen.x, chosen.y, chosen.w, chosen.h, 999)
          renderCtx.fill()
        }
        renderCtx.fillStyle = color
        renderCtx.fillText(short, pt.x, chosen.y + bh * 0.5)
      }

      // 优先级 1：悬停 / 聚焦 / 搜索命中的强制标签
      for (const s of visibleStars) {
        if (forcedIds.has(s.id)) drawStarLabel(s, true)
      }
      for (const pl of visiblePlanets) {
        if (!forcedIds.has(pl.id)) continue
        const p = pos.planets.get(pl.id)
        if (!p) continue
        const labelR =
          lod === 'micro'
            ? computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, true).outerCutoutRadius
            : pl.radius
        drawResourceLabel(p.x, p.y, labelR, pl.title, palette.planetLabel, true)
      }
      for (const cm of visibleComets) {
        if (!forcedIds.has(cm.id)) continue
        const p = pos.comets.get(cm.id)
        if (p) drawResourceLabel(p.x, p.y, cm.radius, cm.title, palette.cometLabel, true)
      }

      // 常显文字随缩放平滑渐隐（zoom <= 0.28 隐藏，0.28–0.42 线性渐显）；hover/focus 时隐藏无关标签
      const basePermAlpha = computePermanentLabelAlpha(z)

      // 优先级 2：恒星名称（聚焦/悬停关联恒星始终高亮，无关恒星在聚焦时隐藏）
      for (const s of visibleStars) {
        if (forcedIds.has(s.id)) continue
        const isRelated = hl.hasActive && hl.highlightedStars.has(s.id)
        if (isRelated) {
          drawStarLabel(s, false)
          continue
        }
        const alpha = hl.hasActive ? basePermAlpha * FOCUS_DIM_ALPHAS.label : basePermAlpha
        if (alpha <= 0.01) continue
        renderCtx.save()
        renderCtx.globalAlpha = alpha
        drawStarLabel(s, false)
        renderCtx.restore()
      }

      // 优先级 3–5（仅微观 LOD）：共享行星 → 专属行星 → 彗星（同级按 id 稳定序）
      if (lod === 'micro') {
        const drawResourceIfVisible = (
          wx: number,
          wy: number,
          wr: number,
          title: string,
          color: string,
          isHl: boolean
        ) => {
          const alpha = hl.hasActive && !isHl ? basePermAlpha * FOCUS_DIM_ALPHAS.label : basePermAlpha
          if (alpha <= 0.01) return
          renderCtx.save()
          renderCtx.globalAlpha = alpha
          drawResourceLabel(wx, wy, wr, title, color, false)
          renderCtx.restore()
        }

        const sharedPlanets = visiblePlanets
          .filter(p => p.shared && !forcedIds.has(p.id))
          .sort((a, b) => a.id.localeCompare(b.id))
        for (const pl of sharedPlanets) {
          const p = pos.planets.get(pl.id)
          if (!p) continue
          const ring = computeMicroPlanetRingMetrics(
            pl.radius,
            pl.starIds.length >= 2,
            hl.highlightedPlanets.has(pl.id)
          )
          drawResourceIfVisible(
            p.x,
            p.y,
            ring.outerCutoutRadius,
            pl.title,
            palette.planetLabel,
            hl.highlightedPlanets.has(pl.id)
          )
        }

        const exclusivePlanets = visiblePlanets
          .filter(p => !p.shared && !forcedIds.has(p.id))
          .sort((a, b) => a.id.localeCompare(b.id))
        for (const pl of exclusivePlanets) {
          const p = pos.planets.get(pl.id)
          if (!p) continue
          const ring = computeMicroPlanetRingMetrics(pl.radius, false, hl.highlightedPlanets.has(pl.id))
          drawResourceIfVisible(
            p.x,
            p.y,
            ring.outerCutoutRadius,
            pl.title,
            palette.planetLabel,
            hl.highlightedPlanets.has(pl.id)
          )
        }

        const comets = visibleComets.filter(c => !forcedIds.has(c.id)).sort((a, b) => a.id.localeCompare(b.id))
        for (const cm of comets) {
          const p = pos.comets.get(cm.id)
          if (p)
            drawResourceIfVisible(p.x, p.y, cm.radius, cm.title, palette.cometLabel, hl.highlightedComets.has(cm.id))
        }
      }
    }

    return {
      setTheme,
      setState,
      resize,
      setLeftInset,
      getCamera,
      getViewport,
      getMinZoom,
      getPositions,
      getOrbitalTime,
      getTargetWorldPosition,
      setCameraImmediate,
      animateCameraTo,
      cancelCameraAnimation,
      isRunning,
      requestFrame,
      destroy
    }
  })
