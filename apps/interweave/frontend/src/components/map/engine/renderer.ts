import { computeMinZoom, resolveLodTier, worldToScreen } from './camera'
import { evaluateUniversePositions, resolveTargetWorldPosition } from './kinematics'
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
  UniverseFocusTarget,
  UniverseVisualState,
  ViewportSize,
  WorldPoint
} from './types'

const SPIRAL_ARMS = 3
const SPIRAL_R0 = 320
const SPIRAL_K = 0.34
const TRANSITION_DURATION_SEC = 0.4
const FOCUS_FADE_DURATION_SEC = 0.3

export interface MapRendererOptions {
  canvas: HTMLCanvasElement
  theme: MapTheme
  onFrame?: (camera: CameraState, viewport: ViewportSize, positions: EvaluatedUniversePositions) => void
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
    galacticAngularSpeed: 0.008,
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
 * - 双态 rAF + Dirty Flag 调度：静止/悬停/隐藏/叠层打开且无瞬态动画时彻底停帧回落 0% CPU
 * - 简单 URL 索引 Map 微观缩略图缓存 + 正下方→正上方固定优先级屏幕空间标签避让
 */
export class MapCanvasRenderer {
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D | null
  private readonly onFrame?: (
    camera: CameraState,
    viewport: ViewportSize,
    positions: EvaluatedUniversePositions
  ) => void

  private theme: MapTheme
  private viewport: ViewportSize = { width: 0, height: 0 }
  private dpr = 1
  private camera: CameraState = { x: 0, y: 0, zoom: 0.5 }
  private currentLod: LodTier = 'meso'

  private state: UniverseVisualState = {
    universe: emptyUniverse(),
    focusedTarget: null,
    hoveredTarget: null,
    searchPreviewIds: new Set(),
    motionEnabled: true,
    pausedByOverlay: false,
    thumbVersion: 0
  }

  private orbitalTime = 0
  private lastPositions: EvaluatedUniversePositions = {
    systems: new Map(),
    stars: new Map(),
    planets: new Map(),
    comets: new Map()
  }

  // 瞬态动画状态
  private cameraSprings: { x: SpringState; y: SpringState; zoom: SpringState } | null = null
  private flyToTrackTarget: UniverseFocusTarget | null = null
  private focusProgress = 1
  private lastFocusKey = ''

  // 拓扑变更 ~400ms 位移弹簧过渡（key 为 star:<id> 或 res:<id>）
  private transitionDeltas = new Map<string, WorldPoint>()
  private transitionProgress = 1

  // 微观 LOD 简单 Map 缩略图缓存
  private readonly thumbCache = new Map<string, ThumbEntry>()
  private lastThumbVersion = 0

  // 双态 rAF 调度状态
  private rafId: number | null = null
  private lastFrameTime = 0
  private dirty = false
  private destroyed = false
  private documentHidden = typeof document !== 'undefined' ? document.hidden : false

  private readonly handleVisibilityChange = () => {
    this.documentHidden = typeof document !== 'undefined' ? document.hidden : false
    if (!this.documentHidden) {
      this.lastFrameTime = 0
      this.requestFrame()
    }
  }

  constructor(options: MapRendererOptions) {
    this.canvas = options.canvas
    this.ctx = options.canvas.getContext('2d')
    this.theme = options.theme
    this.onFrame = options.onFrame
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange)
    }
  }

  setTheme(theme: MapTheme): void {
    if (this.theme === theme) return
    this.theme = theme
    this.requestFrame()
  }

  setState(next: UniverseVisualState): void {
    const prevUniverse = this.state.universe
    const nextUniverse = next.universe

    // thumbVersion 变化时清空微观缩略图缓存
    if (next.thumbVersion !== this.lastThumbVersion) {
      this.lastThumbVersion = next.thumbVersion
      this.thumbCache.clear()
    }

    // 拓扑哈希变更且非首次空态载入：记录每个存续天体（含彗星↔行星流转）的初始位移差用于 ~400ms 平滑过渡
    if (
      prevUniverse.topologyHash &&
      nextUniverse.topologyHash &&
      prevUniverse.topologyHash !== nextUniverse.topologyHash &&
      prevUniverse.totalResourceCount > 0 &&
      nextUniverse.totalResourceCount > 0
    ) {
      const prevPos = evaluateUniversePositions(prevUniverse, this.orbitalTime, this.computeActiveTransitionOffsets())
      const nextPos = evaluateUniversePositions(nextUniverse, this.orbitalTime)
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

      this.transitionDeltas = deltas
      this.transitionProgress = deltas.size > 0 ? 0 : 1
    }

    const nextFocusKey = focusTargetKey(next.focusedTarget)
    if (nextFocusKey !== this.lastFocusKey) {
      this.lastFocusKey = nextFocusKey
      this.focusProgress = nextFocusKey ? 0 : 1
    }

    this.state = next
    this.recomputePositions()
    this.requestFrame()
  }

  resize(width: number, height: number, dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1): void {
    const safeW = Math.max(0, Math.round(width))
    const safeH = Math.max(0, Math.round(height))
    const safeDpr = Math.max(1, Math.min(3, dpr))
    if (safeW === this.viewport.width && safeH === this.viewport.height && safeDpr === this.dpr) return

    this.viewport = { width: safeW, height: safeH }
    this.dpr = safeDpr
    this.canvas.width = Math.round(safeW * safeDpr)
    this.canvas.height = Math.round(safeH * safeDpr)
    this.requestFrame()
  }

  getCamera(): CameraState {
    return { ...this.camera }
  }

  getViewport(): ViewportSize {
    return { ...this.viewport }
  }

  getMinZoom(): number {
    return computeMinZoom(this.state.universe.bounds, this.viewport)
  }

  getPositions(): EvaluatedUniversePositions {
    return this.lastPositions
  }

  getOrbitalTime(): number {
    return this.orbitalTime
  }

  getTargetWorldPosition(target: UniverseFocusTarget): WorldPoint | null {
    return resolveTargetWorldPosition(target, this.lastPositions)
  }

  setCameraImmediate(target: CameraState): void {
    this.cameraSprings = null
    this.flyToTrackTarget = null
    this.camera = { ...target }
    this.currentLod = resolveLodTier(this.camera.zoom, this.currentLod)
    this.requestFrame()
  }

  animateCameraTo(target: CameraState, trackTarget: UniverseFocusTarget | null = null): void {
    this.flyToTrackTarget = trackTarget
    this.cameraSprings = {
      x: { value: this.camera.x, target: target.x, velocity: this.cameraSprings?.x.velocity ?? 0 },
      y: { value: this.camera.y, target: target.y, velocity: this.cameraSprings?.y.velocity ?? 0 },
      zoom: { value: this.camera.zoom, target: target.zoom, velocity: this.cameraSprings?.zoom.velocity ?? 0 }
    }
    this.requestFrame()
  }

  cancelCameraAnimation(): void {
    this.cameraSprings = null
    this.flyToTrackTarget = null
  }

  isRunning(): boolean {
    return this.rafId !== null
  }

  requestFrame(): void {
    if (this.destroyed) return
    this.dirty = true
    if (this.rafId === null) {
      this.lastFrameTime = 0
      this.rafId = requestAnimationFrame(this.tick)
    }
  }

  destroy(): void {
    this.destroyed = true
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange)
    }
    this.thumbCache.clear()
  }

  private isOrbitalClockActive(): boolean {
    return (
      this.state.motionEnabled &&
      !this.state.pausedByOverlay &&
      this.state.hoveredTarget === null &&
      !this.documentHidden &&
      this.state.universe.totalResourceCount > 0
    )
  }

  private hasTransientAnimation(): boolean {
    return this.cameraSprings !== null || this.transitionProgress < 1 || this.focusProgress < 1
  }

  private computeActiveTransitionOffsets(): ReadonlyMap<string, WorldPoint> | undefined {
    if (this.transitionProgress >= 1 || this.transitionDeltas.size === 0) return undefined
    const weight = 1 - easeOutCubic(this.transitionProgress)
    if (weight <= 0.001) return undefined
    const active = new Map<string, WorldPoint>()
    for (const [key, delta] of this.transitionDeltas) {
      active.set(key, { x: delta.x * weight, y: delta.y * weight })
    }
    return active
  }

  private recomputePositions(): void {
    this.lastPositions = evaluateUniversePositions(
      this.state.universe,
      this.orbitalTime,
      this.computeActiveTransitionOffsets()
    )
  }

  private readonly tick = (now: number) => {
    this.rafId = null
    if (this.destroyed) return

    const dtSec = this.lastFrameTime > 0 ? Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000)) : 1 / 60
    this.lastFrameTime = now

    let needsAnotherFrame = false

    // 1. 连续公转时钟（仅运动态且未悬停/隐藏/叠层打开时推进）
    if (this.isOrbitalClockActive()) {
      this.orbitalTime += dtSec
      this.dirty = true
      needsAnotherFrame = true
    }

    // 2. 拓扑变更 ~400ms 位移弹簧衰减
    if (this.transitionProgress < 1) {
      this.transitionProgress = stepLinearProgress(this.transitionProgress, dtSec, TRANSITION_DURATION_SEC)
      if (this.transitionProgress >= 1) {
        this.transitionDeltas.clear()
      } else {
        needsAnotherFrame = true
      }
      this.dirty = true
    }

    // 3. 聚焦 300ms 渐显进度
    if (this.focusProgress < 1) {
      this.focusProgress = stepLinearProgress(this.focusProgress, dtSec, FOCUS_FADE_DURATION_SEC)
      this.dirty = true
      if (this.focusProgress < 1) needsAnotherFrame = true
    }

    // 重算实时天体坐标（供动态飞镜跟踪与本帧绘制共用）
    this.recomputePositions()

    // 4. 相机飞镜/缩放弹簧（飞镜期间动态追踪运动中的天体目标）
    if (this.cameraSprings) {
      if (this.flyToTrackTarget) {
        const liveTarget = resolveTargetWorldPosition(this.flyToTrackTarget, this.lastPositions)
        if (liveTarget) {
          this.cameraSprings.x.target = liveTarget.x
          this.cameraSprings.y.target = liveTarget.y
        }
      }
      const ax = stepSpring(this.cameraSprings.x, dtSec, 220, 26, 0.25)
      const ay = stepSpring(this.cameraSprings.y, dtSec, 220, 26, 0.25)
      const az = stepSpring(this.cameraSprings.zoom, dtSec, 220, 26, 0.0005)
      this.camera = {
        x: this.cameraSprings.x.value,
        y: this.cameraSprings.y.value,
        zoom: this.cameraSprings.zoom.value
      }
      this.currentLod = resolveLodTier(this.camera.zoom, this.currentLod)
      this.dirty = true
      if (ax || ay || az) {
        needsAnotherFrame = true
      } else {
        this.cameraSprings = null
        this.flyToTrackTarget = null
      }
    }

    if (this.dirty) {
      this.dirty = false
      this.draw()
      this.onFrame?.(this.getCamera(), this.getViewport(), this.lastPositions)
    }

    if (needsAnotherFrame || this.isOrbitalClockActive() || this.hasTransientAnimation()) {
      this.rafId = requestAnimationFrame(this.tick)
    } else {
      this.lastFrameTime = 0
    }
  }

  private getOrRequestThumbnail(url: string): HTMLImageElement | null {
    if (!url || typeof Image === 'undefined') return null
    const cached = this.thumbCache.get(url)
    if (cached) {
      return cached.status === 'loaded' ? cached.img : null
    }
    const img = new Image()
    const entry: ThumbEntry = { status: 'loading', img }
    this.thumbCache.set(url, entry)
    img.onload = () => {
      entry.status = 'loaded'
      if (!this.destroyed) this.requestFrame()
    }
    img.onerror = () => {
      entry.status = 'error'
    }
    img.src = url
    return null
  }

  private buildHighlightSets() {
    const { universe, focusedTarget, hoveredTarget, searchPreviewIds } = this.state
    const active = hoveredTarget ?? focusedTarget

    const highlightedStars = new Set<string>()
    const highlightedPlanets = new Set<string>()
    const highlightedComets = new Set<string>()
    const highlightedLinks = new Set<string>()
    const highlightedOrbits = new Set<string>()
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
    }

    return {
      hasActive: true,
      highlightedStars,
      highlightedPlanets,
      highlightedComets,
      highlightedLinks,
      highlightedOrbits,
      forcedLabelIds
    }
  }

  private draw(): void {
    const ctx = this.ctx
    if (!ctx || this.viewport.width <= 0 || this.viewport.height <= 0) return

    const { width, height } = this.viewport
    const palette = MAP_PALETTES[this.theme]
    const cam = this.camera
    const z = cam.zoom
    const lod = this.currentLod
    const uni = this.state.universe
    const pos = this.lastPositions
    const hl = this.buildHighlightSets()
    const focusAlpha = easeOutCubic(this.focusProgress)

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
      const pad = pl.radius + 24 / z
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
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.fillStyle = palette.background
    ctx.fillRect(0, 0, width, height)

    ctx.save()
    ctx.translate(width * 0.5 - cam.x * z, height * 0.5 - cam.y * z)
    ctx.scale(z, z)

    // 1. 银河三旋臂光带与虚线流线（矢量少量采样点，不建巨型离屏图）
    if (uni.systems.length > 0) {
      const rot = this.orbitalTime * uni.galacticAngularSpeed
      const maxT = Math.min(uni.maxSpiralT, Math.log((uni.systemsEnvelopeRadius + 180) / SPIRAL_R0) / SPIRAL_K)
      ctx.save()
      ctx.lineCap = 'round'
      for (let arm = 0; arm < SPIRAL_ARMS; arm++) {
        const baseAng = (arm * 2 * Math.PI) / SPIRAL_ARMS + rot
        ctx.strokeStyle = palette.swirlBand
        ctx.lineWidth = Math.max(120, 260 * (0.35 / Math.max(0.15, z)))
        ctx.beginPath()
        for (let i = 0; i <= 72; i++) {
          const t = -2.0 + (i / 72) * (maxT + 2.0)
          const r = SPIRAL_R0 * Math.exp(SPIRAL_K * t)
          const x = Math.cos(baseAng + t) * r
          const y = Math.sin(baseAng + t) * r
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()

        ctx.strokeStyle = palette.swirlLine
        ctx.lineWidth = 1.5 / Math.max(0.16, z)
        ctx.setLineDash([14 / Math.max(0.18, z), 12 / Math.max(0.18, z)])
        ctx.beginPath()
        for (let i = 0; i <= 72; i++) {
          const t = -2.4 + (i / 72) * (maxT + 2.4)
          const r = SPIRAL_R0 * Math.exp(SPIRAL_K * t)
          const x = Math.cos(baseAng + t) * r
          const y = Math.sin(baseAng + t) * r
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
        ctx.setLineDash([])
      }
      ctx.restore()
    }

    // 2. S 型专属椭圆轨道（中观/微观可见，同样式合批）
    if (lod !== 'macro') {
      ctx.save()
      ctx.strokeStyle = palette.orbitLine
      ctx.lineWidth = 1.0 / Math.max(0.45, Math.sqrt(z))
      ctx.beginPath()
      for (const pl of uni.planets) {
        if (pl.shared || !visibleSystemIds.has(pl.systemId) || hl.highlightedOrbits.has(pl.id)) continue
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

      // 3. P 型环多星虚线大椭圆轨道（同样式合批）
      ctx.strokeStyle = palette.pOrbitLine
      ctx.lineWidth = 1.15 / Math.max(0.45, Math.sqrt(z))
      ctx.setLineDash([6, 5])
      ctx.beginPath()
      for (const pl of uni.planets) {
        if (!pl.shared || !visibleSystemIds.has(pl.systemId) || hl.highlightedOrbits.has(pl.id)) continue
        const sp = pos.systems.get(pl.systemId)
        if (!sp) continue
        const cosR = Math.cos(pl.orbit.rotation)
        const sinR = Math.sin(pl.orbit.rotation)
        ctx.moveTo(sp.x + pl.orbit.semiMajor * cosR, sp.y + pl.orbit.semiMajor * sinR)
        ctx.ellipse(sp.x, sp.y, pl.orbit.semiMajor, pl.orbit.semiMinor, pl.orbit.rotation, 0, Math.PI * 2)
      }
      ctx.stroke()
      ctx.setLineDash([])

      // 高亮轨道单独置顶
      if (hl.highlightedOrbits.size > 0) {
        ctx.strokeStyle = palette.orbitHighlight
        ctx.globalAlpha = 0.55 + 0.45 * focusAlpha
        ctx.lineWidth = 1.7 / Math.max(0.45, Math.sqrt(z))
        for (const pl of uni.planets) {
          if (!hl.highlightedOrbits.has(pl.id)) continue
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

    // 5. 彗星与行星绘制
    if (lod === 'macro') {
      // 宏观 LOD：按 ResourceKind 分组合批绘制纯色微点，屏幕直径 < 1.5px 跳过
      const dotsByColor = new Map<string, Array<{ x: number; y: number; r: number }>>()
      const pushDot = (fill: string, x: number, y: number, r: number) => {
        let bucket = dotsByColor.get(fill)
        if (!bucket) {
          bucket = []
          dotsByColor.set(fill, bucket)
        }
        bucket.push({ x, y, r })
      }
      for (const pl of visiblePlanets) {
        if (pl.radius * 2 * z < 1.5 && !hl.highlightedPlanets.has(pl.id) && !this.state.searchPreviewIds.has(pl.id)) {
          continue
        }
        const p = pos.planets.get(pl.id)
        if (!p) continue
        const spec = getKindColorSpec(this.theme, pl.kind)
        pushDot(spec.fill, p.x, p.y, Math.max(pl.radius, 1.8 / z))
      }
      for (const cm of visibleComets) {
        if (cm.radius * 2 * z < 1.5 && !hl.highlightedComets.has(cm.id) && !this.state.searchPreviewIds.has(cm.id)) {
          continue
        }
        const p = pos.comets.get(cm.id)
        if (!p) continue
        const spec = getKindColorSpec(this.theme, cm.kind)
        pushDot(spec.fill, p.x, p.y, Math.max(cm.radius, 1.8 / z))
      }
      ctx.save()
      ctx.globalAlpha = hl.hasActive ? 0.32 : 0.78
      for (const [fill, pts] of dotsByColor) {
        ctx.fillStyle = fill
        ctx.beginPath()
        for (const pt of pts) {
          ctx.moveTo(pt.x + pt.r, pt.y)
          ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2)
        }
        ctx.fill()
      }
      ctx.restore()
    } else {
      // 中观 / 微观：绘制彗星（含三道平行速度线彗尾）
      for (const cm of visibleComets) {
        const p = pos.comets.get(cm.id)
        if (!p) continue
        const isHl = hl.highlightedComets.has(cm.id)
        const isSearch = this.state.searchPreviewIds.has(cm.id)
        ctx.save()
        ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? 0.34 : 1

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

        this.drawResourceDisc(ctx, p.x, p.y, cm.radius, cm.kind, cm.thumbnailUrl, cm.available, lod)

        ctx.strokeStyle = isSearch ? palette.searchRing : palette.cometRim
        ctx.lineWidth = isHl || isSearch ? 2.6 : 1.9
        ctx.beginPath()
        ctx.arc(p.x, p.y, cm.radius + 0.5, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }

      // 中观 / 微观：绘制行星（单星单色环 / 共享行星多父星分段彩色环）
      for (const pl of visiblePlanets) {
        const p = pos.planets.get(pl.id)
        if (!p) continue
        const isHl = hl.highlightedPlanets.has(pl.id)
        const isSearch = this.state.searchPreviewIds.has(pl.id)
        ctx.save()
        ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? 0.3 : 1

        this.drawResourceDisc(ctx, p.x, p.y, pl.radius, pl.kind, pl.thumbnailUrl, pl.available, lod)

        if (pl.shared && pl.starIds.length >= 2) {
          const stepA = (Math.PI * 2) / pl.starIds.length
          ctx.lineWidth = isHl || isSearch ? 3.4 : 2.8
          for (let i = 0; i < pl.starIds.length; i++) {
            const st = starById.get(pl.starIds[i])
            const spec = getNodeColorSpec(this.theme, st?.color)
            ctx.strokeStyle = spec.fill
            ctx.beginPath()
            ctx.arc(p.x, p.y, pl.radius + 0.7, -Math.PI * 0.5 + i * stepA, -Math.PI * 0.5 + (i + 1) * stepA)
            ctx.stroke()
          }
        } else {
          const st = pl.starIds[0] ? starById.get(pl.starIds[0]) : undefined
          const spec = getNodeColorSpec(this.theme, st?.color)
          ctx.strokeStyle = isSearch ? palette.searchRing : spec.stroke
          ctx.lineWidth = isHl || isSearch ? 2.8 : 2.0
          ctx.beginPath()
          ctx.arc(p.x, p.y, pl.radius + 0.5, 0, Math.PI * 2)
          ctx.stroke()
        }

        if (isSearch) {
          ctx.strokeStyle = palette.searchRing
          ctx.lineWidth = 2.2 / Math.max(0.5, z)
          ctx.beginPath()
          ctx.arc(p.x, p.y, pl.radius + 5 / Math.max(0.5, z), 0, Math.PI * 2)
          ctx.stroke()
        }
        ctx.restore()
      }
    }

    // 6. 恒星绘制（扁平卡通太阳系绘本风：柔晕外环 + 实心星体 + 轻扁平高光月牙）
    for (const s of visibleStars) {
      const p = pos.stars.get(s.id)
      if (!p) continue
      const spec = getNodeColorSpec(this.theme, s.color)
      const isHl = hl.highlightedStars.has(s.id)
      const isSearch = this.state.searchPreviewIds.has(s.id)
      const r = Math.max(s.radius, 6.5 / z)

      ctx.save()
      ctx.globalAlpha = hl.hasActive && !isHl && !isSearch ? 0.34 : 1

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
    this.drawLabels(ctx, visibleStars, visiblePlanets, visibleComets, pos, hl.forcedLabelIds, lod)

    ctx.restore()
  }

  private drawResourceDisc(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    kind: string,
    thumbnailUrl: string,
    available: boolean,
    lod: LodTier
  ): void {
    const palette = MAP_PALETTES[this.theme]
    // 背景挖空外边，保持轨道线与圆盘之间的清晰呼吸感
    ctx.fillStyle = palette.rimCutout
    ctx.beginPath()
    ctx.arc(x, y, r + 2.0, 0, Math.PI * 2)
    ctx.fill()

    const thumb = lod === 'micro' && thumbnailUrl ? this.getOrRequestThumbnail(thumbnailUrl) : null
    if (thumb && thumb.naturalWidth > 0 && thumb.naturalHeight > 0) {
      ctx.save()
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.clip()
      const iw = thumb.naturalWidth
      const ih = thumb.naturalHeight
      const scale = Math.max((r * 2) / iw, (r * 2) / ih)
      const dw = iw * scale
      const dh = ih * scale
      ctx.drawImage(thumb, x - dw * 0.5, y - dh * 0.5, dw, dh)
      if (!available) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.42)'
        ctx.fillRect(x - r, y - r, r * 2, r * 2)
      }
      ctx.restore()
      return
    }

    const kindSpec = getKindColorSpec(this.theme, kind)
    ctx.fillStyle = kindSpec.fill
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()

    if (lod === 'micro' || r * this.camera.zoom >= 10) {
      drawKindGlyph(ctx, kind, x, y, r, kindSpec.fg)
    }
  }

  private drawLabels(
    ctx: CanvasRenderingContext2D,
    visibleStars: readonly RenderStar[],
    visiblePlanets: readonly RenderPlanet[],
    visibleComets: readonly RenderComet[],
    pos: EvaluatedUniversePositions,
    forcedIds: ReadonlySet<string>,
    lod: LodTier
  ): void {
    const { width, height } = this.viewport
    const palette = MAP_PALETTES[this.theme]
    const cam = this.camera
    const z = cam.zoom
    const placedBoxes: Box2D[] = []

    // 将视口内所有可见天体圆盘包围盒纳入碰撞集，避免文字压住相邻天体
    for (const s of visibleStars) {
      const p = pos.stars.get(s.id)
      if (!p) continue
      const pt = worldToScreen(p, cam, this.viewport)
      const sr = Math.max(s.radius * z, 6.5)
      placedBoxes.push({ x: pt.x - sr, y: pt.y - sr, w: sr * 2, h: sr * 2 })
    }
    if (lod === 'micro') {
      for (const pl of visiblePlanets) {
        const p = pos.planets.get(pl.id)
        if (!p) continue
        const pt = worldToScreen(p, cam, this.viewport)
        const sr = pl.radius * z
        placedBoxes.push({ x: pt.x - sr, y: pt.y - sr, w: sr * 2, h: sr * 2 })
      }
      for (const cm of visibleComets) {
        const p = pos.comets.get(cm.id)
        if (!p) continue
        const pt = worldToScreen(p, cam, this.viewport)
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

    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    const starFs = lod === 'macro' ? 11.5 : 12.5
    const drawStarLabel = (s: RenderStar, force: boolean) => {
      const p = pos.stars.get(s.id)
      if (!p) return
      const pt = worldToScreen(p, cam, this.viewport)
      const screenR = Math.max(s.radius * z, 6.5)
      const spec = getNodeColorSpec(this.theme, s.color)
      ctx.font = `700 ${starFs}px -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif`
      const text = `${s.name} (${s.resourceCount})`
      const tw = ctx.measureText(text).width
      const bw = tw + 14
      const bh = starFs + 8
      const box: Box2D = { x: pt.x - bw * 0.5, y: pt.y + screenR + 6, w: bw, h: bh }
      if (!tryReserve(box, force)) return
      ctx.fillStyle = palette.labelBg
      ctx.beginPath()
      ctx.roundRect(box.x, box.y, box.w, box.h, 999)
      ctx.fill()
      ctx.fillStyle = spec.labelText
      ctx.fillText(text, pt.x, box.y + bh * 0.5 + 0.5)
    }

    const drawResourceLabel = (wx: number, wy: number, wr: number, title: string, color: string, force: boolean) => {
      const pt = worldToScreen({ x: wx, y: wy }, cam, this.viewport)
      if (pt.x < -60 || pt.x > width + 60 || pt.y < -30 || pt.y > height + 30) return
      ctx.font = '500 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif'
      const short = truncateLabel(title, 10)
      const tw = ctx.measureText(short).width
      const bw = tw + 8
      const bh = 16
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
        ctx.fillStyle = palette.labelBg
        ctx.beginPath()
        ctx.roundRect(chosen.x, chosen.y, chosen.w, chosen.h, 999)
        ctx.fill()
      }
      ctx.fillStyle = color
      ctx.fillText(short, pt.x, chosen.y + bh * 0.5)
    }

    // 优先级 1：悬停 / 聚焦 / 搜索命中的强制标签
    for (const s of visibleStars) {
      if (forcedIds.has(s.id)) drawStarLabel(s, true)
    }
    for (const pl of visiblePlanets) {
      if (!forcedIds.has(pl.id)) continue
      const p = pos.planets.get(pl.id)
      if (p) drawResourceLabel(p.x, p.y, pl.radius, pl.title, palette.planetLabel, true)
    }
    for (const cm of visibleComets) {
      if (!forcedIds.has(cm.id)) continue
      const p = pos.comets.get(cm.id)
      if (p) drawResourceLabel(p.x, p.y, cm.radius, cm.title, palette.cometLabel, true)
    }

    // 优先级 2：恒星名称（宏观仅显示 topPriority 主星）
    for (const s of visibleStars) {
      if (forcedIds.has(s.id)) continue
      if (lod === 'macro' && !s.topPriority) continue
      drawStarLabel(s, false)
    }

    // 优先级 3–5（仅微观 LOD）：共享行星 → 专属行星 → 彗星（同级按 id 稳定序）
    if (lod === 'micro') {
      const sharedPlanets = visiblePlanets
        .filter(p => p.shared && !forcedIds.has(p.id))
        .sort((a, b) => a.id.localeCompare(b.id))
      for (const pl of sharedPlanets) {
        const p = pos.planets.get(pl.id)
        if (p) drawResourceLabel(p.x, p.y, pl.radius, pl.title, palette.planetLabel, false)
      }

      const exclusivePlanets = visiblePlanets
        .filter(p => !p.shared && !forcedIds.has(p.id))
        .sort((a, b) => a.id.localeCompare(b.id))
      for (const pl of exclusivePlanets) {
        const p = pos.planets.get(pl.id)
        if (p) drawResourceLabel(p.x, p.y, pl.radius, pl.title, palette.planetLabel, false)
      }

      const comets = visibleComets.filter(c => !forcedIds.has(c.id)).sort((a, b) => a.id.localeCompare(b.id))
      for (const cm of comets) {
        const p = pos.comets.get(cm.id)
        if (p) drawResourceLabel(p.x, p.y, cm.radius, cm.title, palette.cometLabel, false)
      }
    }
  }
}

export const UniverseRenderer = MapCanvasRenderer
