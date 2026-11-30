import { getViewportWorldBounds, worldToScreen } from './camera'
import { computeEdgeControlPoint, evalQuadraticBezier } from './hitTest'
import { getNodeColorSpec, MAP_PALETTES } from './palette'
import { easeOutCubic, stepLinearProgress, stepSpring, type SpringState } from './spring'
import { GlowSpriteCache } from './sprites'
import type { CameraState, MapTheme, MapVisualState, RenderTagEdge, RenderTagNode, ViewportSize } from './types'

const FOCUS_FADE_DURATION_SEC = 0.3
const DOT_BASE_SPACING = 28
const MAX_LABEL_PX = 126
const LABEL_FONT =
  '500 12px -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'
const BADGE_FONT = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace'

export interface MapRendererOptions {
  canvas: HTMLCanvasElement
  theme: MapTheme
  onFrame?: (camera: CameraState, viewport: ViewportSize) => void
}

/**
 * 纯 2D Canvas 图谱渲染引擎：
 * - Dirty Flag 按需重绘，静止帧 0% CPU 占用；
 * - 矢量 arc() 节点 + 离屏径向光晕贴图 + 二次贝塞尔曲线；
 * - 聚焦连线单次 300ms 渐显，无无限呼吸循环；
 * - 离散缩放阶梯 LOD + 像素截断中文标签。
 */
export class MapCanvasRenderer {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D | null
  private theme: MapTheme
  private dpr = 1
  private viewport: ViewportSize = { width: 0, height: 0 }
  private sprites: GlowSpriteCache
  private onFrame?: (camera: CameraState, viewport: ViewportSize) => void

  private state: MapVisualState = {
    nodes: [],
    edges: [],
    focusedNodeId: null,
    focusedEdgeId: null,
    hoveredNodeId: null,
    hoveredEdgeId: null,
    draggingNodeId: null,
    searchPreviewIds: new Set(),
    isolatedVisible: true
  }

  private camera: CameraState = { x: 0, y: 0, zoom: 1 }
  private camSprings: { x: SpringState; y: SpringState; zoom: SpringState } | null = null

  private lastFocusKey = ''
  private focusProgress = 1

  private rafId: number | null = null
  private dirty = false
  private lastTimestamp = 0
  private destroyed = false

  constructor(options: MapRendererOptions) {
    this.canvas = options.canvas
    this.ctx = options.canvas.getContext('2d')
    this.theme = options.theme
    this.dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    this.sprites = new GlowSpriteCache(this.theme, this.dpr)
    this.onFrame = options.onFrame
  }

  getCamera(): CameraState {
    return { ...this.camera }
  }

  getViewport(): ViewportSize {
    return { ...this.viewport }
  }

  setTheme(theme: MapTheme): void {
    if (this.theme === theme) return
    this.theme = theme
    this.sprites.updateContext(this.theme, this.dpr)
    this.requestRender()
  }

  resize(width: number, height: number, dpr?: number): void {
    const nextDpr = Math.max(1, Math.min(3, dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)))
    const w = Math.max(0, Math.round(width))
    const h = Math.max(0, Math.round(height))
    const sizeChanged = this.viewport.width !== w || this.viewport.height !== h || this.dpr !== nextDpr
    if (!sizeChanged) return

    this.viewport = { width: w, height: h }
    this.dpr = nextDpr
    this.canvas.width = Math.max(1, Math.round(w * nextDpr))
    this.canvas.height = Math.max(1, Math.round(h * nextDpr))
    this.sprites.updateContext(this.theme, this.dpr)
    this.requestRender()
  }

  setState(next: MapVisualState): void {
    const focusKey = `${next.focusedNodeId ?? ''}|${next.focusedEdgeId ?? ''}`
    if (focusKey !== this.lastFocusKey) {
      this.lastFocusKey = focusKey
      this.focusProgress = next.focusedNodeId || next.focusedEdgeId ? 0 : 1
    }
    this.state = next
    this.requestRender()
  }

  setCameraImmediate(next: CameraState): void {
    this.camSprings = null
    this.camera = { x: next.x, y: next.y, zoom: next.zoom }
    this.requestRender()
  }

  animateCameraTo(target: CameraState): void {
    this.camSprings = {
      x: { value: this.camera.x, target: target.x, velocity: this.camSprings?.x.velocity ?? 0 },
      y: { value: this.camera.y, target: target.y, velocity: this.camSprings?.y.velocity ?? 0 },
      zoom: { value: this.camera.zoom, target: target.zoom, velocity: this.camSprings?.zoom.velocity ?? 0 }
    }
    this.requestRender()
  }

  cancelCameraAnimation(): void {
    this.camSprings = null
  }

  requestRender(): void {
    if (this.destroyed) return
    this.dirty = true
    if (this.rafId !== null) return
    this.lastTimestamp = typeof performance !== 'undefined' ? performance.now() : 0
    this.rafId = requestAnimationFrame(this.tick)
  }

  destroy(): void {
    this.destroyed = true
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    this.sprites.clear()
  }

  private tick = (now: number): void => {
    this.rafId = null
    if (this.destroyed) return

    const dtSec = this.lastTimestamp > 0 ? Math.min(0.05, Math.max(0.001, (now - this.lastTimestamp) / 1000)) : 1 / 60
    this.lastTimestamp = now

    let needsNextFrame = false

    // 1. 相机弹簧动画
    if (this.camSprings) {
      const movingX = stepSpring(this.camSprings.x, dtSec, 210, 26, 0.25)
      const movingY = stepSpring(this.camSprings.y, dtSec, 210, 26, 0.25)
      const movingZ = stepSpring(this.camSprings.zoom, dtSec, 210, 26, 0.001)
      this.camera = {
        x: this.camSprings.x.value,
        y: this.camSprings.y.value,
        zoom: this.camSprings.zoom.value
      }
      if (movingX || movingY || movingZ) {
        needsNextFrame = true
      } else {
        this.camSprings = null
      }
      this.dirty = true
    }

    // 2. 聚焦连线单次渐显（300ms）
    if (this.focusProgress < 1) {
      this.focusProgress = stepLinearProgress(this.focusProgress, dtSec, FOCUS_FADE_DURATION_SEC)
      this.dirty = true
      if (this.focusProgress < 1) {
        needsNextFrame = true
      }
    }

    if (this.dirty) {
      this.dirty = false
      this.render()
      this.onFrame?.(this.getCamera(), this.getViewport())
    }

    if (needsNextFrame && !this.destroyed) {
      this.rafId = requestAnimationFrame(this.tick)
    }
  }

  private render(): void {
    const ctx = this.ctx
    if (!ctx || this.viewport.width <= 0 || this.viewport.height <= 0) return

    const palette = MAP_PALETTES[this.theme]
    const { width, height } = this.viewport

    ctx.save()
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)

    // 1. 背景底色 + 柔和点阵
    ctx.fillStyle = palette.background
    ctx.fillRect(0, 0, width, height)
    this.drawDotGrid(ctx, palette.dotColor)

    // 2. 构建可见节点索引与聚焦邻域集合
    const { nodes, edges, focusedNodeId, focusedEdgeId, hoveredNodeId, hoveredEdgeId, isolatedVisible } = this.state
    const visibleNodes: RenderTagNode[] = []
    const nodeById = new Map<string, RenderTagNode>()
    let maxWeight = 1
    for (const edge of edges) {
      if (edge.weight > maxWeight) maxWeight = edge.weight
    }

    for (const node of nodes) {
      if (!isolatedVisible && node.isolated) continue
      visibleNodes.push(node)
      nodeById.set(node.id, node)
    }

    const activeFocusNodeId = focusedNodeId
    const activeFocusEdgeId = focusedEdgeId
    const hasFocus = Boolean(activeFocusNodeId || activeFocusEdgeId)

    const neighborIds = new Set<string>()
    const incidentEdgeIds = new Set<string>()

    if (activeFocusNodeId) {
      neighborIds.add(activeFocusNodeId)
      for (const edge of edges) {
        if (edge.sourceId === activeFocusNodeId) {
          neighborIds.add(edge.targetId)
          incidentEdgeIds.add(edge.id)
        } else if (edge.targetId === activeFocusNodeId) {
          neighborIds.add(edge.sourceId)
          incidentEdgeIds.add(edge.id)
        }
      }
    } else if (activeFocusEdgeId) {
      const targetEdge = edges.find(e => e.id === activeFocusEdgeId)
      if (targetEdge) {
        neighborIds.add(targetEdge.sourceId)
        neighborIds.add(targetEdge.targetId)
        incidentEdgeIds.add(targetEdge.id)
      }
    }

    const hoverIncidentEdgeIds = new Set<string>()
    if (hoveredNodeId) {
      for (const edge of edges) {
        if (edge.sourceId === hoveredNodeId || edge.targetId === hoveredNodeId) {
          hoverIncidentEdgeIds.add(edge.id)
        }
      }
    }

    const worldBounds = getViewportWorldBounds(this.camera, this.viewport, 96)
    const fadeFactor = easeOutCubic(this.focusProgress)

    // 3. 世界空间绘制（边 -> 节点）
    ctx.save()
    ctx.translate(width / 2, height / 2)
    ctx.scale(this.camera.zoom, this.camera.zoom)
    ctx.translate(-this.camera.x, -this.camera.y)

    // 3a. 先画普通/弱化边，再画高亮边（层次清晰）
    const highlightedEdges: RenderTagEdge[] = []
    for (const edge of edges) {
      const src = nodeById.get(edge.sourceId)
      const dst = nodeById.get(edge.targetId)
      if (!src || !dst) continue

      const edgeMinX = Math.min(src.x, dst.x) - 40
      const edgeMaxX = Math.max(src.x, dst.x) + 40
      const edgeMinY = Math.min(src.y, dst.y) - 40
      const edgeMaxY = Math.max(src.y, dst.y) + 40
      if (
        edgeMaxX < worldBounds.minX ||
        edgeMinX > worldBounds.maxX ||
        edgeMaxY < worldBounds.minY ||
        edgeMinY > worldBounds.maxY
      ) {
        continue
      }

      const isIncident = incidentEdgeIds.has(edge.id)
      const isHovered = edge.id === hoveredEdgeId || hoverIncidentEdgeIds.has(edge.id)
      if (isIncident || isHovered) {
        highlightedEdges.push(edge)
        continue
      }

      this.drawEdge(ctx, src, dst, edge, maxWeight, hasFocus ? 'dim' : 'idle', 1)
    }

    for (const edge of highlightedEdges) {
      const src = nodeById.get(edge.sourceId)
      const dst = nodeById.get(edge.targetId)
      if (!src || !dst) continue
      const isEmphasized = edge.id === activeFocusEdgeId || edge.id === hoveredEdgeId
      this.drawEdge(ctx, src, dst, edge, maxWeight, isEmphasized ? 'emphasis' : 'highlight', fadeFactor)
    }

    // 3b. 绘制节点（普通 -> 邻域/预览 -> 悬停/聚焦/拖拽）
    const topNodes: RenderTagNode[] = []
    for (const node of visibleNodes) {
      if (
        node.x + node.radius + 40 < worldBounds.minX ||
        node.x - node.radius - 40 > worldBounds.maxX ||
        node.y + node.radius + 40 < worldBounds.minY ||
        node.y - node.radius - 40 > worldBounds.maxY
      ) {
        continue
      }
      const isTop = node.id === activeFocusNodeId || node.id === hoveredNodeId || node.id === this.state.draggingNodeId
      if (isTop) {
        topNodes.push(node)
        continue
      }
      const dimmed = hasFocus && !neighborIds.has(node.id)
      const isSearchHit = this.state.searchPreviewIds.has(node.id)
      this.drawNode(ctx, node, { dimmed, focused: false, hovered: false, isSearchHit })
    }

    for (const node of topNodes) {
      const isFocused = node.id === activeFocusNodeId
      const isHovered = node.id === hoveredNodeId || node.id === this.state.draggingNodeId
      const isSearchHit = this.state.searchPreviewIds.has(node.id)
      this.drawNode(ctx, node, { dimmed: false, focused: isFocused, hovered: isHovered, isSearchHit })
    }

    ctx.restore()

    // 4. 屏幕空间绘制（边权重徽章 + 离散缩放 LOD 标签，文字始终像素对齐清晰）
    const activeBadgeEdgeId = hoveredEdgeId ?? activeFocusEdgeId
    if (activeBadgeEdgeId) {
      const edge = edges.find(e => e.id === activeBadgeEdgeId)
      if (edge) {
        const src = nodeById.get(edge.sourceId)
        const dst = nodeById.get(edge.targetId)
        if (src && dst) {
          this.drawEdgeBadge(ctx, src, dst, edge.weight)
        }
      }
    }

    this.drawLabels(ctx, visibleNodes, worldBounds, hasFocus, neighborIds)

    ctx.restore()
  }

  private drawDotGrid(ctx: CanvasRenderingContext2D, color: string): void {
    const zoom = this.camera.zoom
    let spacing = DOT_BASE_SPACING * zoom
    while (spacing < 18) spacing *= 2
    while (spacing > 56) spacing /= 2

    const { width, height } = this.viewport
    const originX = (width / 2 - this.camera.x * zoom) % spacing
    const originY = (height / 2 - this.camera.y * zoom) % spacing
    const startX = originX < 0 ? originX + spacing : originX
    const startY = originY < 0 ? originY + spacing : originY
    const dotRadius = zoom < 0.45 ? 0.9 : 1.15

    ctx.fillStyle = color
    for (let y = startY; y < height; y += spacing) {
      for (let x = startX; x < width; x += spacing) {
        ctx.fillRect(x - dotRadius * 0.5, y - dotRadius * 0.5, dotRadius, dotRadius)
      }
    }
  }

  private drawEdge(
    ctx: CanvasRenderingContext2D,
    src: RenderTagNode,
    dst: RenderTagNode,
    edge: RenderTagEdge,
    maxWeight: number,
    mode: 'idle' | 'dim' | 'highlight' | 'emphasis',
    fadeFactor: number
  ): void {
    const palette = MAP_PALETTES[this.theme]
    const cp = computeEdgeControlPoint(src.x, src.y, dst.x, dst.y)
    const weightRatio = maxWeight > 1 ? Math.log1p(edge.weight) / Math.log1p(maxWeight) : 0.5
    const baseWidth = 1.15 + weightRatio * 1.9

    ctx.save()
    ctx.beginPath()
    ctx.moveTo(src.x, src.y)
    ctx.quadraticCurveTo(cp.x, cp.y, dst.x, dst.y)
    ctx.lineCap = 'round'

    if (mode === 'dim') {
      ctx.strokeStyle = palette.edgeDim
      ctx.lineWidth = Math.max(0.85, baseWidth * 0.75)
    } else if (mode === 'idle') {
      ctx.strokeStyle = palette.edgeIdle
      ctx.lineWidth = baseWidth
    } else {
      const srcSpec = getNodeColorSpec(this.theme, src.color)
      const dstSpec = getNodeColorSpec(this.theme, dst.color)
      const grad = ctx.createLinearGradient(src.x, src.y, dst.x, dst.y)
      grad.addColorStop(0, srcSpec.fill)
      grad.addColorStop(1, dstSpec.fill)
      ctx.strokeStyle = grad
      ctx.globalAlpha = mode === 'emphasis' ? 0.92 : 0.25 + 0.6 * fadeFactor
      ctx.lineWidth = mode === 'emphasis' ? baseWidth + 1.6 : baseWidth + 0.8
    }

    ctx.stroke()
    ctx.restore()
  }

  private drawNode(
    ctx: CanvasRenderingContext2D,
    node: RenderTagNode,
    flags: { dimmed: boolean; focused: boolean; hovered: boolean; isSearchHit: boolean }
  ): void {
    const spec = getNodeColorSpec(this.theme, node.color)
    const palette = MAP_PALETTES[this.theme]
    const r = node.radius

    ctx.save()
    if (flags.dimmed) {
      ctx.globalAlpha = 0.24
    }

    // 1. 离屏光晕（悬停 / 聚焦 / 搜索预览或较大节点柔和外光）
    if (!flags.dimmed && (flags.focused || flags.hovered || flags.isSearchHit || !node.isolated)) {
      const strong = flags.focused || flags.hovered
      const glow = this.sprites.getGlow(node.color, strong)
      if (glow) {
        const glowRadius = strong ? r * 2.55 : r * 1.75
        ctx.save()
        ctx.globalAlpha = strong ? 0.95 : 0.42
        ctx.drawImage(glow, node.x - glowRadius, node.y - glowRadius, glowRadius * 2, glowRadius * 2)
        ctx.restore()
      }
    }

    // 2. 节点主体（严格使用矢量 arc，任意缩放清晰锐利）
    ctx.beginPath()
    ctx.arc(node.x, node.y, r, 0, Math.PI * 2)
    if (node.isolated) {
      ctx.fillStyle = spec.fillSoft
      ctx.fill()
      ctx.save()
      ctx.setLineDash([4.5, 3.5])
      ctx.lineWidth = 1.6
      ctx.strokeStyle = spec.fill
      ctx.stroke()
      ctx.restore()
    } else {
      ctx.fillStyle = spec.fill
      ctx.fill()

      // C 端柔和内高光（左上轻柔反光，立体而不厚重）
      const hlGrad = ctx.createRadialGradient(node.x - r * 0.32, node.y - r * 0.32, r * 0.1, node.x, node.y, r)
      hlGrad.addColorStop(0, this.theme === 'dark' ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.42)')
      hlGrad.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = hlGrad
      ctx.fill()

      ctx.lineWidth = flags.focused ? 2 : 1.25
      ctx.strokeStyle = flags.focused ? spec.ring : spec.stroke
      ctx.stroke()
    }

    // 3. 聚焦外环 / 搜索命中外环
    if (flags.focused) {
      ctx.beginPath()
      ctx.arc(node.x, node.y, r + 4.5, 0, Math.PI * 2)
      ctx.lineWidth = 2.2
      ctx.strokeStyle = spec.ring
      ctx.stroke()
    } else if (flags.isSearchHit) {
      ctx.beginPath()
      ctx.arc(node.x, node.y, r + 4, 0, Math.PI * 2)
      ctx.lineWidth = 2
      ctx.strokeStyle = palette.searchRing
      ctx.stroke()
    }

    ctx.restore()
  }

  private drawEdgeBadge(ctx: CanvasRenderingContext2D, src: RenderTagNode, dst: RenderTagNode, weight: number): void {
    const palette = MAP_PALETTES[this.theme]
    const cp = computeEdgeControlPoint(src.x, src.y, dst.x, dst.y)
    const midWorld = evalQuadraticBezier(src, cp, dst, 0.5)
    const mid = worldToScreen(midWorld, this.camera, this.viewport)
    const text = String(weight)

    ctx.save()
    ctx.font = BADGE_FONT
    const tw = ctx.measureText(text).width
    const w = Math.max(22, tw + 12)
    const h = 20
    const x = mid.x - w / 2
    const y = mid.y - h / 2

    this.roundRectPath(ctx, x, y, w, h, 10)
    ctx.fillStyle = palette.edgeBadgeBg
    ctx.fill()
    ctx.lineWidth = 1
    ctx.strokeStyle = palette.edgeBadgeBorder
    ctx.stroke()

    ctx.fillStyle = palette.edgeBadgeText
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, mid.x, mid.y + 0.5)
    ctx.restore()
  }

  private drawLabels(
    ctx: CanvasRenderingContext2D,
    visibleNodes: readonly RenderTagNode[],
    worldBounds: { minX: number; maxX: number; minY: number; maxY: number },
    hasFocus: boolean,
    neighborIds: ReadonlySet<string>
  ): void {
    const palette = MAP_PALETTES[this.theme]
    const zoom = this.camera.zoom
    const { focusedNodeId, hoveredNodeId, draggingNodeId, searchPreviewIds } = this.state

    // 离散缩放阶梯 LOD：避免缩放过程中文字高频闪烁
    let lodThresholdCount = 0
    if (zoom < 0.42) {
      lodThresholdCount = this.percentileCount(visibleNodes, 0.85)
    } else if (zoom < 0.72) {
      lodThresholdCount = this.percentileCount(visibleNodes, 0.55)
    }

    ctx.save()
    ctx.font = LABEL_FONT
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    for (const node of visibleNodes) {
      if (
        node.x + node.radius + 48 < worldBounds.minX ||
        node.x - node.radius - 48 > worldBounds.maxX ||
        node.y + node.radius + 48 < worldBounds.minY ||
        node.y - node.radius - 48 > worldBounds.maxY
      ) {
        continue
      }

      const isPriority =
        node.id === focusedNodeId ||
        node.id === hoveredNodeId ||
        node.id === draggingNodeId ||
        searchPreviewIds.has(node.id) ||
        (hasFocus && neighborIds.has(node.id))

      if (!isPriority && node.resourceCount < lodThresholdCount) {
        continue
      }

      const dimmed = hasFocus && !neighborIds.has(node.id) && !isPriority
      const screen = worldToScreen(node, this.camera, this.viewport)
      const labelY = screen.y + node.radius * zoom + 13
      const text = this.truncateText(ctx, node.name, MAX_LABEL_PX)
      const textWidth = ctx.measureText(text).width
      const padX = 7
      const boxW = textWidth + padX * 2
      const boxH = 20

      ctx.save()
      if (dimmed) ctx.globalAlpha = 0.35

      this.roundRectPath(ctx, screen.x - boxW / 2, labelY - boxH / 2, boxW, boxH, 8)
      ctx.fillStyle = palette.labelBg
      ctx.fill()
      ctx.lineWidth = 1
      ctx.strokeStyle = palette.labelBorder
      ctx.stroke()

      ctx.fillStyle = dimmed ? palette.labelMutedText : palette.labelText
      ctx.fillText(text, screen.x, labelY + 0.5)
      ctx.restore()
    }

    ctx.restore()
  }

  private percentileCount(nodes: readonly RenderTagNode[], ratio: number): number {
    if (nodes.length <= 12) return 0
    const counts = nodes.map(n => n.resourceCount).sort((a, b) => a - b)
    const idx = Math.min(counts.length - 1, Math.floor(counts.length * ratio))
    return counts[idx] ?? 0
  }

  private truncateText(ctx: CanvasRenderingContext2D, text: string, maxPx: number): string {
    if (ctx.measureText(text).width <= maxPx) return text
    const ellipsis = '…'
    const ellipsisW = ctx.measureText(ellipsis).width
    let lo = 0
    let hi = text.length
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      if (ctx.measureText(text.slice(0, mid)).width + ellipsisW <= maxPx) {
        lo = mid
      } else {
        hi = mid - 1
      }
    }
    return `${text.slice(0, Math.max(1, lo))}${ellipsis}`
  }

  private roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    const radius = Math.min(r, w / 2, h / 2)
    ctx.beginPath()
    ctx.moveTo(x + radius, y)
    ctx.arcTo(x + w, y, x + w, y + h, radius)
    ctx.arcTo(x + w, y + h, x, y + h, radius)
    ctx.arcTo(x, y + h, x, y, radius)
    ctx.arcTo(x, y, x + w, y, radius)
    ctx.closePath()
  }
}
