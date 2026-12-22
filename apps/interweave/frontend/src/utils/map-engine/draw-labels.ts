import { worldToScreen } from './camera'
import {
  computeMicroPlanetRingMetrics,
  computePermanentLabelAlpha,
  FOCUS_DIM_ALPHAS,
  type HighlightSets
} from './metrics'
import { getNodeColorSpec, type CanvasThemePalette } from './palette'
import type {
  CameraState,
  EvaluatedUniversePositions,
  LodTier,
  MapTheme,
  RenderComet,
  RenderPlanet,
  RenderStar,
  UniverseVisualState,
  ViewportSize
} from './types'

interface Box2D {
  x: number
  y: number
  w: number
  h: number
}

function boxesOverlap(a: Box2D, b: Box2D, pad: number): boolean {
  return a.x - pad < b.x + b.w && a.x + a.w + pad > b.x && a.y - pad < b.y + b.h && a.y + a.h + pad > b.y
}

export interface DrawLabelsParams {
  theme: MapTheme
  palette: CanvasThemePalette
  camera: CameraState
  viewport: ViewportSize
  lod: LodTier
  state: UniverseVisualState
  visibleStars: readonly RenderStar[]
  visiblePlanets: readonly RenderPlanet[]
  visibleComets: readonly RenderComet[]
  positions: EvaluatedUniversePositions
  hl: HighlightSets
}

/**
 * 屏幕空间标签碰撞避让与分层绘制（固定优先级 + 正下方→正上方双位探测 + hover 变色）。
 */
export function drawUniverseLabels(ctx: CanvasRenderingContext2D, params: DrawLabelsParams): void {
  const { theme, palette, camera, viewport, lod, state, visibleStars, visiblePlanets, visibleComets, positions, hl } =
    params
  const forcedIds = hl.forcedLabelIds
  const { width, height } = viewport
  const z = camera.zoom
  const nodeBoxes: Box2D[] = []
  const labelBoxes: Box2D[] = []

  // 将视口内所有可见天体圆盘包围盒纳入节点碰撞集，避免文字压住相邻天体
  for (const s of visibleStars) {
    const p = positions.stars.get(s.id)
    if (!p) continue
    const pt = worldToScreen(p, camera, viewport)
    const sr = s.radius * z
    nodeBoxes.push({ x: pt.x - sr, y: pt.y - sr, w: sr * 2, h: sr * 2 })
  }
  if (lod === 'micro') {
    for (const pl of visiblePlanets) {
      const p = positions.planets.get(pl.id)
      if (!p) continue
      const pt = worldToScreen(p, camera, viewport)
      const ring = computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, false)
      const sr = ring.outerRadius * z
      nodeBoxes.push({ x: pt.x - sr, y: pt.y - sr, w: sr * 2, h: sr * 2 })
    }
    for (const cm of visibleComets) {
      const p = positions.comets.get(cm.id)
      if (!p) continue
      const pt = worldToScreen(p, camera, viewport)
      const sr = cm.radius * z
      nodeBoxes.push({ x: pt.x - sr, y: pt.y - sr, w: sr * 2, h: sr * 2 })
    }
  }

  const isInViewport = (box: Box2D): boolean =>
    !(box.x + box.w < 0 || box.x > width || box.y + box.h < 0 || box.y > height)

  const overlapsAny = (box: Box2D, boxes: readonly Box2D[], pad = 4): boolean => {
    for (const existing of boxes) {
      if (boxesOverlap(box, existing, pad)) return true
    }
    return false
  }

  // 优先避开「天体 + 已绘制标签」；强制标签在双位均压到天体时允许压过天体圆盘，
  // 但绝不与更高优先级的已绘制标签互相叠字，避免搜索命中或邻近天体文字不可读。
  const tryReserveCandidates = (candidates: readonly Box2D[], force = false): Box2D | null => {
    for (const box of candidates) {
      if (!isInViewport(box)) continue
      if (!overlapsAny(box, nodeBoxes) && !overlapsAny(box, labelBoxes)) {
        labelBoxes.push(box)
        return box
      }
    }
    if (!force) return null
    for (const box of candidates) {
      if (!isInViewport(box)) continue
      if (!overlapsAny(box, labelBoxes)) {
        labelBoxes.push(box)
        return box
      }
    }
    return null
  }

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  const starFs = lod === 'macro' ? 12 : 13
  const drawStarLabel = (s: RenderStar, force: boolean) => {
    const p = positions.stars.get(s.id)
    if (!p) return
    const pt = worldToScreen(p, camera, viewport)
    const screenR = s.radius * z
    const spec = getNodeColorSpec(theme, s.color)
    ctx.font = `700 ${starFs}px -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif`
    const text = `${s.name} (${s.resourceCount})`
    const tw = ctx.measureText(text).width
    const bw = tw + 14
    const bh = starFs + 8
    const below: Box2D = { x: pt.x - bw * 0.5, y: pt.y + screenR + 6, w: bw, h: bh }
    const above: Box2D = { x: pt.x - bw * 0.5, y: pt.y - screenR - bh - 6, w: bw, h: bh }
    const chosen = tryReserveCandidates([below, above], force)
    if (!chosen) return
    ctx.fillStyle = spec.labelText
    ctx.fillText(text, pt.x, chosen.y + bh * 0.5 + 0.5)
  }

  const drawResourceLabel = (wx: number, wy: number, wr: number, title: string, color: string, force: boolean) => {
    const pt = worldToScreen({ x: wx, y: wy }, camera, viewport)
    if (pt.x < -240 || pt.x > width + 240 || pt.y < -30 || pt.y > height + 30) return
    ctx.font = '500 12px -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif'
    const tw = ctx.measureText(title).width
    const bw = tw + 8
    const bh = 18
    const screenR = wr * z

    // 严格按「正下方 → 正上方」双位探测，均冲突则隐藏
    const below: Box2D = { x: pt.x - bw * 0.5, y: pt.y + screenR + 5, w: bw, h: bh }
    const above: Box2D = { x: pt.x - bw * 0.5, y: pt.y - screenR - bh - 5, w: bw, h: bh }

    const chosen = tryReserveCandidates([below, above], force)
    if (!chosen) return

    ctx.fillStyle = color
    ctx.fillText(title, pt.x, chosen.y + bh * 0.5)
  }

  const hoveredResourceHandledByDom = (kind: 'planet' | 'comet', id: string): boolean => {
    if (lod !== 'meso') return false
    const h = state.hoveredTarget
    if (!h || h.kind !== kind || h.id !== id) return false
    const f = state.focusedTarget
    return !(f && f.kind === h.kind && f.id === h.id)
  }

  // 中观 LOD 下由 DOM 渲染的悬停资源标签预占屏幕空间，避免 Canvas 标签与其重叠
  if (lod === 'meso' && state.hoveredTarget) {
    const h = state.hoveredTarget
    if ((h.kind === 'planet' || h.kind === 'comet') && hoveredResourceHandledByDom(h.kind, h.id)) {
      const target =
        h.kind === 'planet' ? visiblePlanets.find(pl => pl.id === h.id) : visibleComets.find(cm => cm.id === h.id)
      const pos = h.kind === 'planet' ? positions.planets.get(h.id) : positions.comets.get(h.id)
      if (target && pos) {
        const pt = worldToScreen(pos, camera, viewport)
        ctx.font = '500 12px -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif'
        const bw = ctx.measureText(target.title).width + 12
        const bh = 20
        const screenR = target.radius * z
        const domBox: Box2D = { x: pt.x - bw * 0.5, y: pt.y + screenR + 5, w: bw, h: bh }
        if (isInViewport(domBox)) labelBoxes.push(domBox)
      }
    }
  }

  const starById = new Map(visibleStars.map(s => [s.id, s]))
  const planetById = new Map(visiblePlanets.map(pl => [pl.id, pl]))
  const cometById = new Map(visibleComets.map(cm => [cm.id, cm]))
  const drawnForced = new Set<string>()

  const drawForcedStar = (s: RenderStar) => {
    const key = `star:${s.id}`
    if (drawnForced.has(key)) return
    drawnForced.add(key)
    drawStarLabel(s, true)
  }

  const drawForcedPlanet = (pl: RenderPlanet) => {
    const key = `planet:${pl.id}`
    if (drawnForced.has(key) || hoveredResourceHandledByDom('planet', pl.id)) return
    drawnForced.add(key)
    const p = positions.planets.get(pl.id)
    if (!p) return
    const labelR =
      lod === 'micro'
        ? computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, false).outerRadius
        : pl.radius
    const isHovered = state.hoveredTarget?.kind === 'planet' && state.hoveredTarget.id === pl.id
    drawResourceLabel(p.x, p.y, labelR, pl.title, isHovered ? palette.labelHover : palette.planetLabel, true)
  }

  const drawForcedComet = (cm: RenderComet) => {
    const key = `comet:${cm.id}`
    if (drawnForced.has(key) || hoveredResourceHandledByDom('comet', cm.id)) return
    drawnForced.add(key)
    const p = positions.comets.get(cm.id)
    if (!p) return
    const isHovered = state.hoveredTarget?.kind === 'comet' && state.hoveredTarget.id === cm.id
    drawResourceLabel(p.x, p.y, cm.radius, cm.title, isHovered ? palette.labelHover : palette.cometLabel, true)
  }

  // 优先级 1：悬停/聚焦目标最先占位，其次为搜索命中的恒星 → 行星 → 彗星（同级按 id 稳定序）
  for (const target of [state.hoveredTarget, state.focusedTarget]) {
    if (!target || !forcedIds.has(target.id)) continue
    if (target.kind === 'star') {
      const s = starById.get(target.id)
      if (s) drawForcedStar(s)
    } else if (target.kind === 'planet') {
      const pl = planetById.get(target.id)
      if (pl) drawForcedPlanet(pl)
    } else if (target.kind === 'comet') {
      const cm = cometById.get(target.id)
      if (cm) drawForcedComet(cm)
    }
  }

  const forcedStars = visibleStars.filter(s => forcedIds.has(s.id)).sort((a, b) => a.id.localeCompare(b.id))
  for (const s of forcedStars) drawForcedStar(s)

  const forcedPlanets = visiblePlanets.filter(pl => forcedIds.has(pl.id)).sort((a, b) => a.id.localeCompare(b.id))
  for (const pl of forcedPlanets) drawForcedPlanet(pl)

  const forcedComets = visibleComets.filter(cm => forcedIds.has(cm.id)).sort((a, b) => a.id.localeCompare(b.id))
  for (const cm of forcedComets) drawForcedComet(cm)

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
    ctx.save()
    ctx.globalAlpha = alpha
    drawStarLabel(s, false)
    ctx.restore()
  }

  // 优先级 3–5（仅微观 LOD）：共享行星 → 专属行星 → 彗星（同级按 id 稳定序）
  if (lod === 'micro') {
    const drawResourceIfVisible = (wx: number, wy: number, wr: number, title: string, color: string, isHl: boolean) => {
      const alpha = hl.hasActive && !isHl ? basePermAlpha * FOCUS_DIM_ALPHAS.label : basePermAlpha
      if (alpha <= 0.01) return
      ctx.save()
      ctx.globalAlpha = alpha
      drawResourceLabel(wx, wy, wr, title, color, false)
      ctx.restore()
    }

    const sharedPlanets = visiblePlanets
      .filter(p => p.shared && !forcedIds.has(p.id))
      .sort((a, b) => a.id.localeCompare(b.id))
    for (const pl of sharedPlanets) {
      const p = positions.planets.get(pl.id)
      if (!p) continue
      const ring = computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, false)
      drawResourceIfVisible(p.x, p.y, ring.outerRadius, pl.title, palette.planetLabel, hl.highlightedPlanets.has(pl.id))
    }

    const exclusivePlanets = visiblePlanets
      .filter(p => !p.shared && !forcedIds.has(p.id))
      .sort((a, b) => a.id.localeCompare(b.id))
    for (const pl of exclusivePlanets) {
      const p = positions.planets.get(pl.id)
      if (!p) continue
      const ring = computeMicroPlanetRingMetrics(pl.radius, false, false)
      drawResourceIfVisible(p.x, p.y, ring.outerRadius, pl.title, palette.planetLabel, hl.highlightedPlanets.has(pl.id))
    }

    const comets = visibleComets.filter(c => !forcedIds.has(c.id)).sort((a, b) => a.id.localeCompare(b.id))
    for (const cm of comets) {
      const p = positions.comets.get(cm.id)
      if (p) drawResourceIfVisible(p.x, p.y, cm.radius, cm.title, palette.cometLabel, hl.highlightedComets.has(cm.id))
    }
  }
}
