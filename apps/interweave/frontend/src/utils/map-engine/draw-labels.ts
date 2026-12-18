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
  const placedBoxes: Box2D[] = []

  // 将视口内所有可见天体圆盘包围盒纳入碰撞集，避免文字压住相邻天体
  for (const s of visibleStars) {
    const p = positions.stars.get(s.id)
    if (!p) continue
    const pt = worldToScreen(p, camera, viewport)
    const sr = s.radius * z
    placedBoxes.push({ x: pt.x - sr, y: pt.y - sr, w: sr * 2, h: sr * 2 })
  }
  if (lod === 'micro') {
    for (const pl of visiblePlanets) {
      const p = positions.planets.get(pl.id)
      if (!p) continue
      const pt = worldToScreen(p, camera, viewport)
      const ring = computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, false)
      const sr = ring.outerRadius * z
      placedBoxes.push({ x: pt.x - sr, y: pt.y - sr, w: sr * 2, h: sr * 2 })
    }
    for (const cm of visibleComets) {
      const p = positions.comets.get(cm.id)
      if (!p) continue
      const pt = worldToScreen(p, camera, viewport)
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
    const box: Box2D = { x: pt.x - bw * 0.5, y: pt.y + screenR + 6, w: bw, h: bh }
    if (!tryReserve(box, force)) return
    ctx.fillStyle = spec.labelText
    ctx.fillText(text, pt.x, box.y + bh * 0.5 + 0.5)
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

    let chosen: Box2D | null = null
    if (tryReserve(below, force)) {
      chosen = below
    } else if (!force && tryReserve(above, false)) {
      chosen = above
    }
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

  // 优先级 1：悬停 / 聚焦 / 搜索命中的强制标签
  for (const s of visibleStars) {
    if (forcedIds.has(s.id)) drawStarLabel(s, true)
  }
  for (const pl of visiblePlanets) {
    if (!forcedIds.has(pl.id) || hoveredResourceHandledByDom('planet', pl.id)) continue
    const p = positions.planets.get(pl.id)
    if (!p) continue
    const labelR =
      lod === 'micro'
        ? computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, false).outerRadius
        : pl.radius
    const isHovered = state.hoveredTarget?.kind === 'planet' && state.hoveredTarget.id === pl.id
    drawResourceLabel(p.x, p.y, labelR, pl.title, isHovered ? palette.labelHover : palette.planetLabel, true)
  }
  for (const cm of visibleComets) {
    if (!forcedIds.has(cm.id) || hoveredResourceHandledByDom('comet', cm.id)) continue
    const p = positions.comets.get(cm.id)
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
      const ring = computeMicroPlanetRingMetrics(pl.radius, pl.starIds.length >= 2, false)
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
