import { definePlugin } from '@greypan/js-kit'

import { buildAdaptiveThumbnailUrl, isCrossOriginMediaUrl, selectThumbnailSizeTier } from '@/utils/library/thumbnail'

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
  const thumbnailRadius = radius * 0.88
  const ringWidth = shared ? (emphasized ? 6.4 : 5.4) : emphasized ? 5.6 : 4.6
  const ringRadius = thumbnailRadius + ringWidth * 0.5
  const outerCutoutRadius = thumbnailRadius + ringWidth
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
    galacticAngularSpeed: -0.005,
    totalResourceCount: 0,
    bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0 },
    topologyHash: ''
  }
}

function focusTargetKey(target: UniverseFocusTarget | null): string {
  if (!target) return ''
  return `${target.kind}:${target.id}`
}

/**
 * 基于天体 ID 派生确定性 32 位哈希，用于稳定的行星环、卫星与表面细节随机分布。
 */
function hashBodyFeature(id: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

function hashUnit(h: number, shift: number): number {
  return ((h >>> shift) & 0xff) / 255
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

    interface MotionPauseScope {
      pauseGalactic: boolean
      pausedSystemCoreKeys: Set<string>
      pausedPlanetOrbitKeys: Set<string>
      pausedCometIds: Set<string>
    }

    let masterTime = 0
    let galacticPauseOffset = 0
    const systemCorePauseOffsets = new Map<string, number>()
    const planetOrbitPauseOffsets = new Map<string, number>()
    const cometPauseOffsets = new Map<string, number>()
    let sysClockKeyById = new Map<number, string>()
    let motionPauseScope: MotionPauseScope = {
      pauseGalactic: false,
      pausedSystemCoreKeys: new Set(),
      pausedPlanetOrbitKeys: new Set(),
      pausedCometIds: new Set()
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

    function collectTargetPauseScope(
      uni: RenderUniverse,
      target: UniverseHitTarget | null,
      scope: MotionPauseScope
    ): void {
      if (!target) return
      if (target.kind === 'star') {
        const star = uni.stars.find(s => s.id === target.id)
        if (!star) return
        scope.pauseGalactic = true
        const sysKey = sysClockKeyById.get(star.systemId)
        if (sysKey) scope.pausedSystemCoreKeys.add(sysKey)
        return
      }
      if (target.kind === 'gravityLink') {
        const link = uni.gravityLinks.find(l => l.id === target.id)
        let sysKey: string | null = null
        if (link) {
          sysKey = sysClockKeyById.get(link.systemId) ?? null
        } else {
          const endpoint = uni.stars.find(s => s.id === target.sourceId || s.id === target.targetId)
          if (!endpoint) return
          sysKey = sysClockKeyById.get(endpoint.systemId) ?? null
        }
        scope.pauseGalactic = true
        if (sysKey) scope.pausedSystemCoreKeys.add(sysKey)
        return
      }
      if (target.kind === 'planet') {
        const pl = uni.planets.find(p => p.id === target.id)
        if (!pl) return
        const sysKey = sysClockKeyById.get(pl.systemId) ?? null
        scope.pauseGalactic = true
        if (sysKey) scope.pausedSystemCoreKeys.add(sysKey)
        scope.pausedPlanetOrbitKeys.add(planetOrbitKey(pl, sysKey ?? undefined))
        return
      }
      if (uni.comets.some(c => c.id === target.id)) {
        scope.pausedCometIds.add(target.id)
      }
    }

    function resolveMotionPauseScope(
      uni: RenderUniverse,
      hovered: UniverseHitTarget | null,
      focused: UniverseFocusTarget | null
    ): MotionPauseScope {
      const scope: MotionPauseScope = {
        pauseGalactic: false,
        pausedSystemCoreKeys: new Set(),
        pausedPlanetOrbitKeys: new Set(),
        pausedCometIds: new Set()
      }
      collectTargetPauseScope(uni, hovered, scope)
      collectTargetPauseScope(uni, focused, scope)
      return scope
    }

    function computeHasUnpausedMotion(uni: RenderUniverse, scope: MotionPauseScope): boolean {
      if (
        !scope.pauseGalactic &&
        uni.systems.length > 0 &&
        (uni.galacticAngularSpeed !== 0 || uni.systems.some(s => s.angularSpeed !== 0))
      ) {
        return true
      }
      for (const s of uni.systems) {
        const key = sysClockKeyById.get(s.id) ?? systemClockKey(s)
        if (s.coreAngularSpeed !== 0 && !scope.pausedSystemCoreKeys.has(key)) {
          return true
        }
      }
      for (const pl of uni.planets) {
        if (!scope.pausedPlanetOrbitKeys.has(planetOrbitKey(pl, sysClockKeyById.get(pl.systemId)))) {
          return true
        }
      }
      for (const cm of uni.comets) {
        if (!scope.pausedCometIds.has(cm.id)) {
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
      motionPauseScope = resolveMotionPauseScope(state.universe, state.hoveredTarget, state.focusedTarget)
      hasUnpausedMotion = computeHasUnpausedMotion(state.universe, motionPauseScope)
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

      // 1. 连续公转主时钟 + 局部悬停/聚焦稀疏 pauseOffsets 推进
      if (isOrbitalClockActive()) {
        masterTime += dtSec
        if (motionPauseScope.pauseGalactic) {
          galacticPauseOffset += dtSec
        }
        for (const key of motionPauseScope.pausedSystemCoreKeys) {
          systemCorePauseOffsets.set(key, (systemCorePauseOffsets.get(key) ?? 0) + dtSec)
        }
        for (const key of motionPauseScope.pausedPlanetOrbitKeys) {
          planetOrbitPauseOffsets.set(key, (planetOrbitPauseOffsets.get(key) ?? 0) + dtSec)
        }
        for (const id of motionPauseScope.pausedCometIds) {
          cometPauseOffsets.set(id, (cometPauseOffsets.get(id) ?? 0) + dtSec)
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
      const { universe, focusedTarget, hoveredTarget, hoveredOrbitPlanetId, searchPreviewIds } = state
      const active = hoveredTarget ?? focusedTarget

      const highlightedStars = new Set<string>()
      const highlightedPlanets = new Set<string>()
      const highlightedComets = new Set<string>()
      const highlightedLinks = new Set<string>()
      const highlightedOrbits = new Set<string>()
      const highlightedCometOrbits = new Set<string>()
      const forcedLabelIds = new Set<string>(searchPreviewIds)

      if (hoveredOrbitPlanetId) {
        highlightedOrbits.add(hoveredOrbitPlanetId)
      }

      if (focusedTarget) forcedLabelIds.add(focusedTarget.id)
      if (hoveredTarget && currentLod !== 'macro') forcedLabelIds.add(hoveredTarget.id)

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
        const pad = cm.radius * 11.5 + 24 / z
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

      // 1. 银心微光核与三旋臂双层渐隐星云光带
      if (uni.systems.length > 0) {
        const rot = (masterTime - galacticPauseOffset) * uni.galacticAngularSpeed
        const maxT = Math.min(uni.maxSpiralT, Math.log((uni.systemsEnvelopeRadius + 180) / SPIRAL_R0) / SPIRAL_K)
        const spiralMetrics = computeSpiralStrokeMetrics(z)
        const tSpan = maxT - spiralMetrics.minT
        ctx.save()
        if (hl.hasActive) ctx.globalAlpha = FOCUS_DIM_ALPHAS.spiral

        // 银心柔和微光核（扩大核球范围，自然汇拢三条旋臂）
        if (typeof ctx.createRadialGradient === 'function') {
          const coreGlowR = SPIRAL_R0 * 1.45
          const coreGlow = ctx.createRadialGradient(0, 0, 0, 0, 0, coreGlowR)
          coreGlow.addColorStop(0, palette.swirlBand)
          coreGlow.addColorStop(0.45, palette.swirlBand)
          coreGlow.addColorStop(1, 'rgba(255, 255, 255, 0)')
          ctx.fillStyle = coreGlow
          ctx.beginPath()
          ctx.arc(0, 0, coreGlowR, 0, Math.PI * 2)
          ctx.fill()
        }

        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        const startR = SPIRAL_R0 * Math.exp(SPIRAL_K * spiralMetrics.minT)
        const endR = SPIRAL_R0 * Math.exp(SPIRAL_K * maxT)
        const swirlFade = theme === 'dark' ? 'rgba(148, 168, 232, 0)' : 'rgba(112, 126, 168, 0)'
        let armStroke: string | CanvasGradient = palette.swirlBand
        if (typeof ctx.createRadialGradient === 'function' && endR > startR) {
          const grad = ctx.createRadialGradient(0, 0, startR, 0, 0, endR)
          grad.addColorStop(0, swirlFade)
          grad.addColorStop(0.16, palette.swirlBand)
          grad.addColorStop(0.72, palette.swirlBand)
          grad.addColorStop(1, swirlFade)
          armStroke = grad
        }

        const steps = 96
        for (let arm = 0; arm < SPIRAL_ARMS; arm++) {
          const baseAng = (arm * 2 * Math.PI) / SPIRAL_ARMS + rot
          ctx.beginPath()
          for (let i = 0; i <= steps; i++) {
            const t = spiralMetrics.minT + (i / steps) * tSpan
            const r = SPIRAL_R0 * Math.exp(SPIRAL_K * t)
            const x = Math.cos(baseAng + t) * r
            const y = Math.sin(baseAng + t) * r
            if (i === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
          // 外层宽弥散星云晕 + 内层核心星云脊
          ctx.strokeStyle = armStroke
          ctx.lineWidth = spiralMetrics.bandWorldWidth * 2.2
          ctx.stroke()

          ctx.lineWidth = spiralMetrics.bandWorldWidth * 0.9
          ctx.stroke()
        }

        // 沿旋臂散布的确定性微尘星点（合批绘制，随银河同步逆时针旋转，增强真实银河系纵深感）
        const dustAlpha = hl.hasActive ? 0.04 : 0.14
        ctx.fillStyle = theme === 'dark' ? `rgba(210, 224, 255, ${dustAlpha})` : `rgba(112, 126, 168, ${dustAlpha})`
        ctx.beginPath()
        const dustPerArm = 28
        for (let arm = 0; arm < SPIRAL_ARMS; arm++) {
          const baseAng = (arm * 2 * Math.PI) / SPIRAL_ARMS + rot
          for (let k = 0; k < dustPerArm; k++) {
            const hDust = hashBodyFeature(`dust:${arm}:${k}`)
            const u = 0.06 + (k / dustPerArm) * 0.88 + (hashUnit(hDust, 0) - 0.5) * 0.03
            const t = spiralMetrics.minT + u * tSpan
            const rBase = SPIRAL_R0 * Math.exp(SPIRAL_K * t)
            const spread = spiralMetrics.bandWorldWidth * 0.85 * (hashUnit(hDust, 8) - 0.5)
            const angJitter = (hashUnit(hDust, 16) - 0.5) * 0.34
            const r = Math.max(40, rBase + spread)
            const ang = baseAng + t + angJitter
            const dx = Math.cos(ang) * r
            const dy = Math.sin(ang) * r
            if (dx < viewMinX || dx > viewMaxX || dy < viewMinY || dy > viewMaxY) continue
            const dotR = Math.max(1.2, (1.4 + hashUnit(hDust, 24) * 1.8) / Math.max(0.35, Math.sqrt(z)))
            ctx.moveTo(dx + dotR, dy)
            ctx.arc(dx, dy, dotR, 0, Math.PI * 2)
          }
        }
        ctx.fill()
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

      // 2. 行星公转轨道（仅在 hover 对应节点或轨道自身时于中观/微观下展示，重合轨道去重）
      if (lod !== 'macro' && hl.highlightedOrbits.size > 0) {
        const orbitGeomKey = (pl: RenderPlanet): string => planetOrbitKey(pl, sysClockKeyById.get(pl.systemId))

        ctx.save()
        ctx.strokeStyle = palette.orbitHighlight
        ctx.globalAlpha = state.hoveredOrbitPlanetId && !hl.hasActive ? 0.72 : 0.55 + 0.45 * focusAlpha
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
        ctx.restore()
      }

      // 4. 引力线（GravityLinks）
      ctx.save()
      const idleLinkWidth =
        (lod === 'macro' ? 1.1 : 0.85) / (lod === 'macro' ? Math.max(0.22, z) : Math.max(0.6, Math.sqrt(z)))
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
        // 宏观彗星：按 ResourceKind 分组合批绘制纯色微点（屏幕直径 < 1.5px 跳过，聚焦/搜索豁免），并附带银灰拖尾线
        const drawMacroCometBatch = (comets: readonly RenderComet[]) => {
          if (comets.length === 0) return
          const activeCometsByColor = new Map<string, Array<{ x: number; y: number; r: number }>>()
          const dimmedCometsByColor = new Map<string, Array<{ x: number; y: number; r: number }>>()
          const activeTails: Array<{ x1: number; y1: number; x2: number; y2: number; w: number }> = []
          const dimmedTails: Array<{ x1: number; y1: number; x2: number; y2: number; w: number }> = []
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
            const drawR = Math.max(cm.radius, 1.8 / z)
            const isDimmed = hl.hasActive && !isHl && !isSearch
            const targetMap = isDimmed ? dimmedCometsByColor : activeCometsByColor
            pushCometDot(targetMap, palette.cometBody, p.x, p.y, drawR)

            const tailLen = Math.max(drawR * 4.2, 11 / z)
            const tailSeg = {
              x1: p.x,
              y1: p.y,
              x2: p.x + Math.cos(p.tailAngle) * tailLen,
              y2: p.y + Math.sin(p.tailAngle) * tailLen,
              w: Math.max(drawR * 0.72, 1.4 / z)
            }
            if (isDimmed) dimmedTails.push(tailSeg)
            else activeTails.push(tailSeg)
          }
          const flushCometTails = (
            tails: ReadonlyArray<{ x1: number; y1: number; x2: number; y2: number; w: number }>,
            alpha: number
          ) => {
            if (tails.length === 0) return
            ctx.save()
            ctx.globalAlpha = alpha
            ctx.strokeStyle = palette.cometTail
            ctx.lineCap = 'round'
            for (const t of tails) {
              ctx.lineWidth = t.w
              ctx.beginPath()
              ctx.moveTo(t.x1, t.y1)
              ctx.lineTo(t.x2, t.y2)
              ctx.stroke()
            }
            ctx.restore()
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
          flushCometTails(dimmedTails, FOCUS_DIM_ALPHAS.body)
          flushCometDots(dimmedCometsByColor, FOCUS_DIM_ALPHAS.body)
          flushCometTails(activeTails, 0.78)
          flushCometDots(activeCometsByColor, 0.78)
        }

        drawMacroCometBatch(normalComets)

        // 宏观 LOD：行星按公转父星绘制蛋糕图切分色盘（去掉中间缝隙间隔），保证远景归属一目了然
        for (const pl of visiblePlanets) {
          const p = pos.planets.get(pl.id)
          if (!p) continue
          const isHl = hl.highlightedPlanets.has(pl.id)
          const isSearch = state.searchPreviewIds.has(pl.id)
          ctx.save()
          ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 0.94
          const drawR = pl.radius
          drawPlanetPieDisc(ctx, p.x, p.y, drawR, pl.starIds, starById, 2.0, p.spinAngle, false)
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

          // 真实彗星双层银白渐变拖尾（外层宽尘埃尾 + 内层高光离子脊）+ 柔光彗发
          ctx.save()
          ctx.translate(p.x, p.y)
          ctx.rotate(p.tailAngle)
          const tailLen = cm.radius * 10.5
          const headX = 0
          const headHalfW = cm.radius * 0.98
          const tailHalfW = cm.radius * 3.6
          const tailFade = theme === 'dark' ? 'rgba(200, 232, 255, 0)' : 'rgba(170, 218, 255, 0)'

          if (typeof ctx.createLinearGradient === 'function') {
            const dustGrad = ctx.createLinearGradient(headX, 0, tailLen, 0)
            dustGrad.addColorStop(0, palette.cometTail)
            dustGrad.addColorStop(0.32, palette.cometTailSub)
            dustGrad.addColorStop(1, tailFade)
            ctx.fillStyle = dustGrad
          } else {
            ctx.fillStyle = palette.cometTail
          }
          ctx.beginPath()
          ctx.moveTo(headX, -headHalfW)
          ctx.quadraticCurveTo(tailLen * 0.42, -tailHalfW * 0.62, tailLen, -tailHalfW)
          ctx.lineTo(tailLen, tailHalfW)
          ctx.quadraticCurveTo(tailLen * 0.42, tailHalfW * 0.62, headX, headHalfW)
          ctx.closePath()
          ctx.fill()

          // 内层较窄、更亮的核心离子尾脊
          const coreTailLen = tailLen * 0.82
          const coreHeadW = cm.radius * 0.52
          const coreTailW = cm.radius * 1.45
          if (typeof ctx.createLinearGradient === 'function') {
            const ionGrad = ctx.createLinearGradient(headX, 0, coreTailLen, 0)
            ionGrad.addColorStop(0, palette.cometTail)
            ionGrad.addColorStop(0.5, palette.cometTailSub)
            ionGrad.addColorStop(1, tailFade)
            ctx.fillStyle = ionGrad
          } else {
            ctx.fillStyle = palette.cometTailSub
          }
          ctx.beginPath()
          ctx.moveTo(headX, -coreHeadW)
          ctx.quadraticCurveTo(coreTailLen * 0.4, -coreTailW * 0.55, coreTailLen, -coreTailW)
          ctx.lineTo(coreTailLen, coreTailW)
          ctx.quadraticCurveTo(coreTailLen * 0.4, coreTailW * 0.55, headX, coreHeadW)
          ctx.closePath()
          ctx.fill()
          ctx.restore()

          // 柔光彗发（Coma），使彗核自然融入拖尾
          if (typeof ctx.createRadialGradient === 'function') {
            const comaR = cm.radius * 1.65
            const comaGrad = ctx.createRadialGradient(p.x, p.y, cm.radius * 0.4, p.x, p.y, comaR)
            comaGrad.addColorStop(0, palette.cometTail)
            comaGrad.addColorStop(1, tailFade)
            ctx.fillStyle = comaGrad
            ctx.beginPath()
            ctx.arc(p.x, p.y, comaR, 0, Math.PI * 2)
            ctx.fill()
          }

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
            p.spinAngle,
            true,
            { fill: palette.cometBody, fg: palette.cometBodyFg }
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

          const firstStar = pl.starIds[0] ? starById.get(pl.starIds[0]) : undefined
          const primarySpec = getNodeColorSpec(theme, firstStar?.color)
          const decorVisualR =
            lod === 'micro'
              ? computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, isHl || isSearch)
                  .outerCutoutRadius
              : pl.radius

          drawPlanetDecorBack(ctx, p.x, p.y, decorVisualR, pl.id, primarySpec.stroke, primarySpec.fillSoft, masterTime)

          if (lod !== 'micro') {
            const lightOrigin = pl.shared
              ? pos.systems.get(pl.systemId)
              : pl.starIds[0]
                ? pos.stars.get(pl.starIds[0])
                : undefined
            const lightAngle = lightOrigin ? Math.atan2(lightOrigin.y - p.y, lightOrigin.x - p.x) : -Math.PI * 0.75
            drawPlanetPieDisc(ctx, p.x, p.y, pl.radius, pl.starIds, starById, 2.0, p.spinAngle, true, pl.id, lightAngle)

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
              p.spinAngle,
              false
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

          drawPlanetDecorFront(ctx, p.x, p.y, decorVisualR, pl.id, primarySpec.stroke, primarySpec.fillSoft, masterTime)
          ctx.restore()
        }

        // 悬停或聚焦的彗星提权至行星之上（仍低于恒星）
        for (const cm of promotedComets) {
          drawMesoMicroComet(cm)
        }
      }

      // 6. 恒星绘制（指数衰减多段日冕 + 炽热光球层临边昏暗 + 极细渐隐天文衍射星芒）
      for (const s of visibleStars) {
        const p = pos.stars.get(s.id)
        if (!p) continue
        const spec = getNodeColorSpec(theme, s.color)
        const isHl = hl.highlightedStars.has(s.id)
        const isSearch = state.searchPreviewIds.has(s.id)
        const r = s.radius
        const h = hashBodyFeature(s.id)

        ctx.save()
        ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? FOCUS_DIM_ALPHAS.body : 1

        // 1) 多段指数衰减日冕光晕（平滑融入背景，彻底消除硬边套环）
        const coronaR = r * (isHl ? 2.45 : 2.15)
        if (typeof ctx.createRadialGradient === 'function') {
          const corona = ctx.createRadialGradient(p.x, p.y, r * 0.25, p.x, p.y, coronaR)
          corona.addColorStop(0, spec.glow)
          corona.addColorStop(0.45, spec.glow)
          corona.addColorStop(0.62, spec.fillSoft)
          corona.addColorStop(1, 'rgba(255, 255, 255, 0)')
          ctx.fillStyle = corona
        } else {
          ctx.fillStyle = spec.fillSoft
        }
        ctx.beginPath()
        ctx.arc(p.x, p.y, coronaR, 0, Math.PI * 2)
        ctx.fill()

        // 2) 极细渐隐天文衍射星芒（仅作外围微光点缀，中心不堆叠刺眼白点）
        if (r * z >= 8) {
          const rayRot = hashUnit(h, 4) * (Math.PI * 0.25)
          const rayLong = r * (isHl ? 2.05 : 1.72)
          const rayShort = r * 1.25
          const rayWidth = Math.max(0.8, 1.2 / Math.max(0.5, z))
          const rayColor = theme === 'dark' ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.34)'
          const rayFade = 'rgba(255, 255, 255, 0)'

          ctx.save()
          ctx.translate(p.x, p.y)
          ctx.rotate(rayRot)
          ctx.lineCap = 'round'
          for (let axis = 0; axis < 4; axis++) {
            const len = axis < 2 ? rayLong : rayShort
            const ang = axis < 2 ? (axis * Math.PI) / 2 : Math.PI / 4 + ((axis - 2) * Math.PI) / 2
            const dx = Math.cos(ang) * len
            const dy = Math.sin(ang) * len
            if (typeof ctx.createLinearGradient === 'function') {
              const g = ctx.createLinearGradient(-dx, -dy, dx, dy)
              g.addColorStop(0, rayFade)
              g.addColorStop(0.28, rayColor)
              g.addColorStop(0.5, rayColor)
              g.addColorStop(0.72, rayColor)
              g.addColorStop(1, rayFade)
              ctx.strokeStyle = g
            } else {
              ctx.strokeStyle = rayColor
            }
            ctx.lineWidth = axis < 2 ? rayWidth : rayWidth * 0.72
            ctx.beginPath()
            ctx.moveTo(-dx, -dy)
            ctx.lineTo(dx, dy)
            ctx.stroke()
          }
          ctx.restore()
        }

        // 3) 炽热光球层（色相饱满统一，无刺眼中心白点，带柔和临边昏暗）
        if (typeof ctx.createRadialGradient === 'function' && r * z >= 4) {
          const coreGrad = ctx.createRadialGradient(p.x - r * 0.16, p.y - r * 0.16, r * 0.08, p.x, p.y, r)
          coreGrad.addColorStop(0, spec.fill)
          coreGrad.addColorStop(0.72, spec.fill)
          coreGrad.addColorStop(1, spec.stroke)
          ctx.fillStyle = coreGrad
        } else {
          ctx.fillStyle = spec.fill
        }
        ctx.beginPath()
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
        ctx.fill()

        if (typeof ctx.createRadialGradient === 'function' && r * z >= 5) {
          const warmCore = ctx.createRadialGradient(p.x - r * 0.18, p.y - r * 0.18, 0, p.x, p.y, r * 0.85)
          warmCore.addColorStop(0, theme === 'dark' ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.2)')
          warmCore.addColorStop(1, 'rgba(255, 255, 255, 0)')
          ctx.fillStyle = warmCore
          ctx.beginPath()
          ctx.arc(p.x, p.y, r * 0.85, 0, Math.PI * 2)
          ctx.fill()
        }

        // 极细日冕内缘微光（勾勒光球边界但不死板）
        if (r * z >= 8) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)'
          ctx.lineWidth = 0.8
          ctx.beginPath()
          ctx.arc(p.x, p.y, r - 0.4, 0, Math.PI * 2)
          ctx.stroke()
        }

        if (isHl || isSearch) {
          ctx.strokeStyle = isSearch ? palette.searchRing : spec.ring
          ctx.lineWidth = 2.0 / Math.max(0.35, z)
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

    function drawPlanetMoonsLayer(
      renderCtx: CanvasRenderingContext2D,
      x: number,
      y: number,
      r: number,
      planetId: string,
      ringColor: string,
      moonColor: string,
      t: number,
      layer: 'back' | 'front'
    ): void {
      if (r * camera.zoom < 6.5) return
      const h = hashBodyFeature(planetId)
      // 有环带、0/1/2/3 颗卫星概率严格等分（各 0.2）：0=环带，1=0卫星，2=1卫星，3=2卫星，4=3卫星
      const bucket = h % 5
      const moonCount = bucket >= 2 ? bucket - 1 : 0
      if (moonCount === 0) return

      for (let m = 0; m < moonCount; m++) {
        const rx = r * (1.48 + m * 0.28) + hashUnit(h, (m * 8) % 24) * r * 0.14
        const ry = rx * (0.42 + hashUnit(h, (m * 7 + 3) % 24) * 0.48)
        const orbitTilt = hashUnit(h, (m * 11 + 5) % 24) * Math.PI
        const dir = (h & (1 << (m + 1))) === 0 ? 1 : -1
        const moonSpeed = dir * (0.75 + hashUnit(h, (m * 6 + 4) % 24) * 0.9)
        const moonAngle = (m * Math.PI * 2) / moonCount + hashUnit(h, 4) * Math.PI + moonSpeed * t
        const isFront = Math.sin(moonAngle) >= 0

        // 轨道按前后半弧分层绘制：背面弧 (π..2π) 在行星之后，正面弧 (0..π) 在行星之前
        renderCtx.save()
        renderCtx.strokeStyle = ringColor
        renderCtx.globalAlpha *= 0.15
        renderCtx.lineWidth = 0.6
        renderCtx.setLineDash([2, 3])
        renderCtx.beginPath()
        renderCtx.ellipse(
          x,
          y,
          rx,
          ry,
          orbitTilt,
          layer === 'back' ? Math.PI : 0,
          layer === 'back' ? Math.PI * 2 : Math.PI
        )
        renderCtx.stroke()
        renderCtx.setLineDash([])
        renderCtx.restore()

        if ((layer === 'front') !== isFront) continue

        const lx = Math.cos(moonAngle) * rx
        const ly = Math.sin(moonAngle) * ry
        const cosT = Math.cos(orbitTilt)
        const sinT = Math.sin(orbitTilt)
        const mx = x + lx * cosT - ly * sinT
        const my = y + lx * sinT + ly * cosT
        const moonR = Math.max(1.5, r * (0.16 - m * 0.015))

        renderCtx.save()
        renderCtx.fillStyle = moonColor
        renderCtx.beginPath()
        renderCtx.arc(mx, my, moonR, 0, Math.PI * 2)
        renderCtx.fill()
        renderCtx.strokeStyle = ringColor
        renderCtx.lineWidth = 0.55
        renderCtx.stroke()
        renderCtx.restore()
      }
    }

    function drawPlanetDecorBack(
      renderCtx: CanvasRenderingContext2D,
      x: number,
      y: number,
      r: number,
      planetId: string,
      ringColor: string,
      moonColor: string,
      t: number
    ): void {
      if (r * camera.zoom < 5) return
      const h = hashBodyFeature(planetId)
      if (h % 5 === 0) {
        // 俯视土星环质感：径向渐变连续环带（内纱 C 环 → 主亮 B 环 → 卡西尼环缝 → 淡外 A 环）
        const tilt = hashUnit(h, 8) * Math.PI
        const outerR = r * (1.74 + hashUnit(h, 16) * 0.14)
        const innerR = r * 1.16
        const aspect = 0.88 + hashUnit(h, 24) * 0.1

        renderCtx.save()
        renderCtx.translate(x, y)
        renderCtx.rotate(tilt)
        renderCtx.scale(1, aspect)

        if (typeof renderCtx.createRadialGradient === 'function') {
          const grad = renderCtx.createRadialGradient(0, 0, innerR, 0, 0, outerR)
          grad.addColorStop(0, 'rgba(255, 255, 255, 0)')
          grad.addColorStop(0.14, ringColor)
          grad.addColorStop(0.44, ringColor)
          grad.addColorStop(0.54, 'rgba(255, 255, 255, 0)')
          grad.addColorStop(0.62, ringColor)
          grad.addColorStop(0.84, ringColor)
          grad.addColorStop(1, 'rgba(255, 255, 255, 0)')

          renderCtx.globalAlpha *= 0.36
          renderCtx.fillStyle = grad
          renderCtx.beginPath()
          renderCtx.arc(0, 0, outerR, 0, Math.PI * 2)
          renderCtx.arc(0, 0, innerR, 0, Math.PI * 2, true)
          renderCtx.fill()

          // 叠加一层柔和亮环脊强化 B 环与 A 环主轮廓
          renderCtx.globalAlpha *= 0.72
          renderCtx.strokeStyle = ringColor
          renderCtx.lineWidth = Math.max(1.2, (outerR - innerR) * 0.24)
          renderCtx.beginPath()
          renderCtx.arc(0, 0, innerR + (outerR - innerR) * 0.34, 0, Math.PI * 2)
          renderCtx.stroke()
        } else {
          renderCtx.strokeStyle = ringColor
          renderCtx.globalAlpha *= 0.42
          renderCtx.lineWidth = Math.max(1.4, r * 0.15)
          renderCtx.beginPath()
          renderCtx.ellipse(0, 0, outerR * 0.85, outerR * 0.85, 0, 0, Math.PI * 2)
          renderCtx.stroke()
        }
        renderCtx.restore()
        return
      }

      drawPlanetMoonsLayer(renderCtx, x, y, r, planetId, ringColor, moonColor, t, 'back')
    }

    function drawPlanetDecorFront(
      renderCtx: CanvasRenderingContext2D,
      x: number,
      y: number,
      r: number,
      planetId: string,
      ringColor: string,
      moonColor: string,
      t: number
    ): void {
      if (r * camera.zoom < 5) return
      drawPlanetMoonsLayer(renderCtx, x, y, r, planetId, ringColor, moonColor, t, 'front')
    }

    function drawPlanetShadingOverlay(
      renderCtx: CanvasRenderingContext2D,
      x: number,
      y: number,
      r: number,
      lightAngle = -Math.PI * 0.75
    ): void {
      if (r * camera.zoom < 4.5 || typeof renderCtx.createRadialGradient !== 'function') return
      // 球面明暗体积光影（受光面始终朝向宿主恒星 → 背星面为晨昏线暗面）+ 向光面大气边缘微光
      const lx = x + Math.cos(lightAngle) * r * 0.36
      const ly = y + Math.sin(lightAngle) * r * 0.36
      const shade = renderCtx.createRadialGradient(lx, ly, r * 0.12, x, y, r)
      shade.addColorStop(0, 'rgba(255, 255, 255, 0.24)')
      shade.addColorStop(0.52, 'rgba(255, 255, 255, 0)')
      shade.addColorStop(1, 'rgba(10, 14, 28, 0.28)')
      renderCtx.fillStyle = shade
      renderCtx.beginPath()
      renderCtx.arc(x, y, r, 0, Math.PI * 2)
      renderCtx.fill()

      renderCtx.save()
      renderCtx.strokeStyle = 'rgba(255, 255, 255, 0.34)'
      renderCtx.lineWidth = Math.max(0.7, r * 0.06)
      renderCtx.lineCap = 'round'
      renderCtx.beginPath()
      renderCtx.arc(x, y, r - renderCtx.lineWidth * 0.5, lightAngle - 0.9, lightAngle + 0.9)
      renderCtx.stroke()
      renderCtx.restore()
    }

    function drawSpinSurfaceDetail(
      renderCtx: CanvasRenderingContext2D,
      x: number,
      y: number,
      r: number,
      spinAngle: number,
      bodyId = ''
    ): void {
      if (r * camera.zoom < 4) return
      const h = bodyId ? hashBodyFeature(bodyId) : 0
      // 轻扁平绘本风地表细节（高光弧斑 + 陨石坑点 + 可选云带），随星体自转同步旋转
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
      if ((h & 3) === 1 && r * camera.zoom >= 7) {
        renderCtx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
        renderCtx.lineWidth = Math.max(1, r * 0.12)
        renderCtx.lineCap = 'round'
        renderCtx.beginPath()
        renderCtx.moveTo(-r * 0.55, -r * 0.06)
        renderCtx.quadraticCurveTo(0, r * 0.08, r * 0.55, -r * 0.06)
        renderCtx.stroke()
      }
      renderCtx.restore()
    }

    function drawPlanetPieDisc(
      renderCtx: CanvasRenderingContext2D,
      x: number,
      y: number,
      r: number,
      starIds: readonly string[],
      starById: ReadonlyMap<string, RenderStar>,
      _cutoutPad: number,
      spinAngle = 0,
      showShading = true,
      planetId = '',
      lightAngle = -Math.PI * 0.75
    ): void {
      if (starIds.length <= 1) {
        const st = starIds[0] ? starById.get(starIds[0]) : undefined
        const spec = getNodeColorSpec(theme, st?.color)
        renderCtx.fillStyle = spec.fill
        renderCtx.beginPath()
        renderCtx.arc(x, y, r, 0, Math.PI * 2)
        renderCtx.fill()
        if (showShading) {
          drawSpinSurfaceDetail(renderCtx, x, y, r, spinAngle, planetId)
          drawPlanetShadingOverlay(renderCtx, x, y, r, lightAngle)
        }
        return
      }

      const stepA = (Math.PI * 2) / starIds.length
      const overlap = 0.014
      for (let i = 0; i < starIds.length; i++) {
        const st = starById.get(starIds[i])
        const spec = getNodeColorSpec(theme, st?.color)
        const startA = -Math.PI * 0.5 + spinAngle + i * stepA
        const endA = startA + stepA + overlap
        renderCtx.fillStyle = spec.fill
        renderCtx.beginPath()
        renderCtx.moveTo(x, y)
        renderCtx.arc(x, y, r, startA, endA)
        renderCtx.closePath()
        renderCtx.fill()
      }

      if (showShading) {
        drawPlanetShadingOverlay(renderCtx, x, y, r, lightAngle)
      }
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
      spinAngle = 0,
      drawOuterCutout = true,
      overrideColor?: { fill: string; fg: string }
    ): void {
      const palette = MAP_PALETTES[theme]
      if (drawOuterCutout && cutoutRadius > r) {
        // 背景挖空外边，保持轨道线与圆盘之间的清晰呼吸感
        renderCtx.fillStyle = palette.rimCutout
        renderCtx.beginPath()
        renderCtx.arc(x, y, cutoutRadius, 0, Math.PI * 2)
        renderCtx.fill()
      }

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

      const kindSpec = overrideColor ?? getKindColorSpec(theme, kind)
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
        renderCtx.fillStyle = spec.labelText
        renderCtx.fillText(text, pt.x, box.y + bh * 0.5 + 0.5)
      }

      const drawResourceLabel = (wx: number, wy: number, wr: number, title: string, color: string, force: boolean) => {
        const pt = worldToScreen({ x: wx, y: wy }, cam, viewport)
        if (pt.x < -240 || pt.x > width + 240 || pt.y < -30 || pt.y > height + 30) return
        renderCtx.font = '500 12px -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif'
        const tw = renderCtx.measureText(title).width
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

        renderCtx.fillStyle = color
        renderCtx.fillText(title, pt.x, chosen.y + bh * 0.5)
      }

      const hoveredResourceHandledByDom = (kind: 'planet' | 'comet', id: string): boolean => {
        if (lod === 'micro') return false
        const h = state.hoveredTarget
        if (!h || h.kind !== kind || h.id !== id) return false
        const f = state.focusedTarget
        return !(f && f.kind === h.kind && f.id === h.id)
      }

      // 优先级 1：悬停 / 聚焦 / 搜索命中的强制标签
      for (const s of visibleStars) {
        if (forcedIds.has(s.id)) drawStarLabel(s, true)
      }
      for (const pl of visiblePlanets) {
        if (!forcedIds.has(pl.id) || hoveredResourceHandledByDom('planet', pl.id)) continue
        const p = pos.planets.get(pl.id)
        if (!p) continue
        const labelR =
          lod === 'micro'
            ? computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, false).outerCutoutRadius
            : pl.radius
        const isHovered = state.hoveredTarget?.kind === 'planet' && state.hoveredTarget.id === pl.id
        drawResourceLabel(p.x, p.y, labelR, pl.title, isHovered ? palette.labelHover : palette.planetLabel, true)
      }
      for (const cm of visibleComets) {
        if (!forcedIds.has(cm.id) || hoveredResourceHandledByDom('comet', cm.id)) continue
        const p = pos.comets.get(cm.id)
        if (!p) continue
        const isHovered = state.hoveredTarget?.kind === 'comet' && state.hoveredTarget.id === cm.id
        drawResourceLabel(p.x, p.y, cm.radius, cm.title, isHovered ? palette.labelHover : palette.cometLabel, true)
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
          const ring = computeMicroPlanetRingMetrics(pl.radius, pl.starIds.length >= 2, false)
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
          const ring = computeMicroPlanetRingMetrics(pl.radius, false, false)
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
