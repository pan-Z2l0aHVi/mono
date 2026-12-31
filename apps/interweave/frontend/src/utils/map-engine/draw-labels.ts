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

const LABEL_COLLISION_PAD = 4
const COLLISION_CELL_SIZE = 64
const COLLISION_CELL_BIAS = 16384
const COLLISION_CELL_STRIDE = 32768

type CollisionGrid = Map<number, Box2D[]>

const measureCacheByCtx = new WeakMap<CanvasRenderingContext2D, Map<string, number>>()

function boxesOverlap(a: Box2D, b: Box2D, pad: number): boolean {
  return a.x - pad < b.x + b.w && a.x + a.w + pad > b.x && a.y - pad < b.y + b.h && a.y + a.h + pad > b.y
}

function gridCellKey(cx: number, cy: number): number {
  return (cx + COLLISION_CELL_BIAS) * COLLISION_CELL_STRIDE + (cy + COLLISION_CELL_BIAS)
}

function insertGridBox(grid: CollisionGrid, box: Box2D, pad: number): void {
  const x0 = Math.floor((box.x - pad) / COLLISION_CELL_SIZE)
  const x1 = Math.floor((box.x + box.w + pad) / COLLISION_CELL_SIZE)
  const y0 = Math.floor((box.y - pad) / COLLISION_CELL_SIZE)
  const y1 = Math.floor((box.y + box.h + pad) / COLLISION_CELL_SIZE)
  for (let cx = x0; cx <= x1; cx++) {
    for (let cy = y0; cy <= y1; cy++) {
      const key = gridCellKey(cx, cy)
      let bucket = grid.get(key)
      if (!bucket) {
        bucket = []
        grid.set(key, bucket)
      }
      bucket.push(box)
    }
  }
}

/**
 * 网格只做候选裁剪，最终仍走与暴力版完全一致的 boxesOverlap 判定，
 * 因而冲突结果与线性扫描严格等价，同时把万级标签避让从 O(n²) 降为近似 O(n)。
 */
function overlapsGrid(grid: CollisionGrid, box: Box2D, pad: number): boolean {
  const x0 = Math.floor(box.x / COLLISION_CELL_SIZE)
  const x1 = Math.floor((box.x + box.w) / COLLISION_CELL_SIZE)
  const y0 = Math.floor(box.y / COLLISION_CELL_SIZE)
  const y1 = Math.floor((box.y + box.h) / COLLISION_CELL_SIZE)
  for (let cx = x0; cx <= x1; cx++) {
    for (let cy = y0; cy <= y1; cy++) {
      const bucket = grid.get(gridCellKey(cx, cy))
      if (!bucket) continue
      for (const existing of bucket) {
        if (boxesOverlap(box, existing, pad)) return true
      }
    }
  }
  return false
}

/** 仅供单测验证网格裁剪与暴力扫描严格等价。 */
export const __labelCollisionInternals = { boxesOverlap, insertGridBox, overlapsGrid }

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
  const basePermAlpha = computePermanentLabelAlpha(z)

  // 宏观概览且无强制标签时，常显文字整体隐藏：跳过全部碰撞集构建（万级天体热路径）。
  if (forcedIds.size === 0 && basePermAlpha <= 0.01) return

  const nodeGrid: CollisionGrid = new Map()
  const labelGrid: CollisionGrid = new Map()

  const isInViewport = (box: Box2D): boolean =>
    !(box.x + box.w < 0 || box.x > width || box.y + box.h < 0 || box.y > height)

  // 将视口内所有可见天体圆盘包围盒纳入节点碰撞集，避免文字压住相邻天体
  for (const s of visibleStars) {
    const p = positions.stars.get(s.id)
    if (!p) continue
    const sx = (p.x - camera.x) * z + width * 0.5
    const sy = (p.y - camera.y) * z + height * 0.5
    const sr = s.radius * z
    insertGridBox(nodeGrid, { x: sx - sr, y: sy - sr, w: sr * 2, h: sr * 2 }, LABEL_COLLISION_PAD)
  }
  if (lod === 'micro') {
    for (const pl of visiblePlanets) {
      const p = positions.planets.get(pl.id)
      if (!p) continue
      const sx = (p.x - camera.x) * z + width * 0.5
      const sy = (p.y - camera.y) * z + height * 0.5
      const ring = computeMicroPlanetRingMetrics(pl.radius, pl.shared && pl.starIds.length >= 2, false)
      const sr = ring.outerRadius * z
      insertGridBox(nodeGrid, { x: sx - sr, y: sy - sr, w: sr * 2, h: sr * 2 }, LABEL_COLLISION_PAD)
    }
    for (const cm of visibleComets) {
      const p = positions.comets.get(cm.id)
      if (!p) continue
      const sx = (p.x - camera.x) * z + width * 0.5
      const sy = (p.y - camera.y) * z + height * 0.5
      const sr = cm.radius * z
      insertGridBox(nodeGrid, { x: sx - sr, y: sy - sr, w: sr * 2, h: sr * 2 }, LABEL_COLLISION_PAD)
    }
  }

  // 优先避开「天体 + 已绘制标签」；强制标签在双位均压到天体时允许压过天体圆盘，
  // 但绝不与更高优先级的已绘制标签互相叠字，避免搜索命中或邻近天体文字不可读。
  const tryReserveCandidates = (candidates: readonly Box2D[], force = false): Box2D | null => {
    for (const box of candidates) {
      if (!isInViewport(box)) continue
      if (!overlapsGrid(nodeGrid, box, LABEL_COLLISION_PAD) && !overlapsGrid(labelGrid, box, LABEL_COLLISION_PAD)) {
        insertGridBox(labelGrid, box, LABEL_COLLISION_PAD)
        return box
      }
    }
    if (!force) return null
    for (const box of candidates) {
      if (!isInViewport(box)) continue
      if (!overlapsGrid(labelGrid, box, LABEL_COLLISION_PAD)) {
        insertGridBox(labelGrid, box, LABEL_COLLISION_PAD)
        return box
      }
    }
    return null
  }

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  let currentFont = ''
  const setFont = (font: string) => {
    if (currentFont === font) return
    currentFont = font
    ctx.font = font
  }
  const measureLabel = (text: string): number => {
    let cache = measureCacheByCtx.get(ctx)
    if (!cache) {
      cache = new Map()
      measureCacheByCtx.set(ctx, cache)
    }
    const key = `${currentFont}\u0000${text}`
    const hit = cache.get(key)
    if (hit !== undefined) return hit
    const widthPx = ctx.measureText(text).width
    if (cache.size >= 8192) cache.clear()
    cache.set(key, widthPx)
    return widthPx
  }

  const starFs = lod === 'macro' ? 12 : 13
  const starFont = `700 ${starFs}px -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif`
  const starCountFont = `700 ${starFs}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace`
  const resourceFont = '500 12px -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif'

  const drawStarLabel = (s: RenderStar, force: boolean, alpha = 1) => {
    const p = positions.stars.get(s.id)
    if (!p) return
    const sx = (p.x - camera.x) * z + width * 0.5
    const sy = (p.y - camera.y) * z + height * 0.5
    const screenR = s.radius * z
    const spec = getNodeColorSpec(theme, s.color)
    const name = s.name
    const countText = ` (${s.resourceCount})`
    setFont(starFont)
    const nameW = measureLabel(name)
    setFont(starCountFont)
    const countW = measureLabel(countText)
    const tw = nameW + countW
    const bw = tw + 14
    const bh = starFs + 8
    const below: Box2D = { x: sx - bw * 0.5, y: sy + screenR + 6, w: bw, h: bh }
    const above: Box2D = { x: sx - bw * 0.5, y: sy - screenR - bh - 6, w: bw, h: bh }
    const chosen = tryReserveCandidates([below, above], force)
    if (!chosen) return
    const x = sx - tw * 0.5
    const baselineY = chosen.y + bh * 0.5 + 0.5
    ctx.globalAlpha = alpha
    ctx.fillStyle = spec.labelText
    ctx.textAlign = 'left'
    setFont(starFont)
    ctx.fillText(name, x, baselineY)
    setFont(starCountFont)
    ctx.fillText(countText, x + nameW, baselineY)
    ctx.textAlign = 'center'
  }

  const drawResourceLabel = (
    wx: number,
    wy: number,
    wr: number,
    title: string,
    color: string,
    force: boolean,
    alpha = 1
  ) => {
    const sx = (wx - camera.x) * z + width * 0.5
    const sy = (wy - camera.y) * z + height * 0.5
    if (sx < -240 || sx > width + 240 || sy < -30 || sy > height + 30) return
    setFont(resourceFont)
    const tw = measureLabel(title)
    const bw = tw + 8
    const bh = 18
    const screenR = wr * z

    // 严格按「正下方 → 正上方」双位探测，均冲突则隐藏
    const below: Box2D = { x: sx - bw * 0.5, y: sy + screenR + 5, w: bw, h: bh }
    const above: Box2D = { x: sx - bw * 0.5, y: sy - screenR - bh - 5, w: bw, h: bh }

    const chosen = tryReserveCandidates([below, above], force)
    if (!chosen) return

    ctx.globalAlpha = alpha
    ctx.fillStyle = color
    ctx.fillText(title, sx, chosen.y + bh * 0.5)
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
        const sx = (pos.x - camera.x) * z + width * 0.5
        const sy = (pos.y - camera.y) * z + height * 0.5
        setFont(resourceFont)
        const bw = measureLabel(target.title) + 12
        const bh = 20
        const screenR = target.radius * z
        const domBox: Box2D = { x: sx - bw * 0.5, y: sy + screenR + 5, w: bw, h: bh }
        if (isInViewport(domBox)) insertGridBox(labelGrid, domBox, LABEL_COLLISION_PAD)
      }
    }
  }

  if (forcedIds.size > 0) {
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
  }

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
    drawStarLabel(s, false, alpha)
  }

  // 优先级 3–5（仅微观 LOD）：共享行星 → 专属行星 → 彗星（同级按 id 稳定序）
  if (lod === 'micro' && basePermAlpha > 0.01) {
    const drawResourceIfVisible = (wx: number, wy: number, wr: number, title: string, color: string, isHl: boolean) => {
      const alpha = hl.hasActive && !isHl ? basePermAlpha * FOCUS_DIM_ALPHAS.label : basePermAlpha
      if (alpha <= 0.01) return
      drawResourceLabel(wx, wy, wr, title, color, false, alpha)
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

  ctx.globalAlpha = 1
}
