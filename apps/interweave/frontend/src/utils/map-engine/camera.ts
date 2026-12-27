import { resolveTargetWorldPosition } from './kinematics'
import type {
  CameraState,
  CelestialBodyKind,
  EvaluatedUniversePositions,
  LodTier,
  RenderUniverse,
  UniverseBounds,
  UniverseFocusTarget,
  ViewportSize
} from './types'

export const BASE_MIN_ZOOM = 0.18
export const ABSOLUTE_MIN_ZOOM = 0.00002
export const MAX_ZOOM = 2.8
export const DEFAULT_FIT_PADDING = 72
const SYSTEMS_FOCUS_MARGIN = 40

export const LOD_MACRO_THRESHOLD = 0.22
export const LOD_MICRO_THRESHOLD = 0.72
export const LOD_HYSTERESIS = 0.02

export function clampZoom(zoom: number, minZoom = ABSOLUTE_MIN_ZOOM): number {
  const floor = Math.max(ABSOLUTE_MIN_ZOOM, Math.min(BASE_MIN_ZOOM, minZoom))
  return Math.max(floor, Math.min(MAX_ZOOM, zoom))
}

/**
 * 按绝对 zoom 锚定三档 LOD，并附 ±0.02 迟滞带防止临界缩放抖动。
 */
export function resolveLodTier(zoom: number, current: LodTier | null = null): LodTier {
  if (current === null) {
    if (zoom < LOD_MACRO_THRESHOLD) return 'macro'
    if (zoom < LOD_MICRO_THRESHOLD) return 'meso'
    return 'micro'
  }
  if (current === 'macro') {
    if (zoom >= LOD_MICRO_THRESHOLD + LOD_HYSTERESIS) return 'micro'
    if (zoom >= LOD_MACRO_THRESHOLD + LOD_HYSTERESIS) return 'meso'
    return 'macro'
  }
  if (current === 'micro') {
    if (zoom < LOD_MACRO_THRESHOLD - LOD_HYSTERESIS) return 'macro'
    if (zoom < LOD_MICRO_THRESHOLD - LOD_HYSTERESIS) return 'meso'
    return 'micro'
  }
  // current === 'meso'
  if (zoom < LOD_MACRO_THRESHOLD - LOD_HYSTERESIS) return 'macro'
  if (zoom >= LOD_MICRO_THRESHOLD + LOD_HYSTERESIS) return 'micro'
  return 'meso'
}

export function worldToScreen(
  point: { x: number; y: number },
  camera: CameraState,
  viewport: ViewportSize
): { x: number; y: number } {
  return {
    x: (point.x - camera.x) * camera.zoom + viewport.width * 0.5,
    y: (point.y - camera.y) * camera.zoom + viewport.height * 0.5
  }
}

export function screenToWorld(
  point: { x: number; y: number },
  camera: CameraState,
  viewport: ViewportSize
): { x: number; y: number } {
  return {
    x: (point.x - viewport.width * 0.5) / camera.zoom + camera.x,
    y: (point.y - viewport.height * 0.5) / camera.zoom + camera.y
  }
}

/**
 * 将左侧悬浮侧边栏水平侵入宽度归一为非负有限像素值。
 */
export function normalizeLeftInset(px?: number): number {
  return typeof px === 'number' && Number.isFinite(px) && px > 0 ? px : 0
}

/**
 * 将目标世界 X 坐标按左侧悬浮遮挡宽度偏移为相机 X，使目标落在未遮挡区域水平中心
 * `leftInset + (viewport.width - leftInset) / 2`。
 */
export function applyLeftInsetToCameraX(worldX: number, zoom: number, leftInset = 0): number {
  const inset = normalizeLeftInset(leftInset)
  if (inset <= 0 || !Number.isFinite(zoom) || zoom <= 0) return worldX
  return worldX - (inset * 0.5) / zoom
}

/**
 * 计算星系主体（不含外围游离彗星）的世界 AABB 包围盒，供首次加载与无聚焦「适应画布」使用；
 * 0 恒星纯彗星库回退至完整 `universe.bounds`。
 */
export function computeSystemsFocusBounds(
  universe: RenderUniverse,
  positions?: EvaluatedUniversePositions
): UniverseBounds {
  if (universe.systems.length === 0) {
    return universe.bounds
  }

  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  for (const sys of universe.systems) {
    const pos = positions?.systems.get(sys.id)
    const cx = pos ? pos.x : sys.centerX
    const cy = pos ? pos.y : sys.centerY
    const r = Math.max(0, sys.boundingRadius)
    if (cx - r < minX) minX = cx - r
    if (cx + r > maxX) maxX = cx + r
    if (cy - r < minY) minY = cy - r
    if (cy + r > maxY) maxY = cy + r
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minY) || !Number.isFinite(maxY)) {
    return universe.bounds
  }

  return {
    minX: minX - SYSTEMS_FOCUS_MARGIN,
    maxX: maxX + SYSTEMS_FOCUS_MARGIN,
    minY: minY - SYSTEMS_FOCUS_MARGIN,
    maxY: maxY + SYSTEMS_FOCUS_MARGIN
  }
}

/**
 * 以指定包围盒计算适应视口的 fitView 相机。
 */
export function computeFitViewCamera(
  bounds: UniverseBounds,
  viewport: ViewportSize,
  padding = DEFAULT_FIT_PADDING,
  leftInset = 0
): CameraState {
  const spanX = bounds.maxX - bounds.minX
  const spanY = bounds.maxY - bounds.minY
  if (spanX <= 0 || spanY <= 0 || viewport.width <= 0 || viewport.height <= 0) {
    return { x: 0, y: 0, zoom: 0.5 }
  }

  const inset = normalizeLeftInset(leftInset)
  const availW = Math.max(120, viewport.width - inset - padding * 2)
  const availH = Math.max(120, viewport.height - padding * 2)
  const rawZoom = Math.min(availW / spanX, availH / spanY)
  const zoom = clampZoom(Math.min(rawZoom, 1.1), ABSOLUTE_MIN_ZOOM)

  return {
    x: applyLeftInsetToCameraX((bounds.minX + bounds.maxX) * 0.5, zoom, inset),
    y: (bounds.minY + bounds.maxY) * 0.5,
    zoom
  }
}

/**
 * 动态 MIN_ZOOM：仍基于全宇宙包围盒（含外围彗星），保证用户可缩出浏览全部彗星并留出约 15% 缩小余量。
 */
export function computeMinZoom(
  bounds: UniverseBounds,
  viewport: ViewportSize,
  padding = DEFAULT_FIT_PADDING,
  leftInset = 0
): number {
  const fit = computeFitViewCamera(bounds, viewport, padding, leftInset)
  return Math.max(ABSOLUTE_MIN_ZOOM, Math.min(BASE_MIN_ZOOM, fit.zoom * 0.85))
}

/**
 * 分级飞镜：
 * - 恒星 / 引力线 → 中观星系视野（~0.52，若已在合适中观区间则温和保持）
 * - 行星 / 彗星 → 微观近景视野（≥ 0.96，触发微观 LOD 缩略图与短标题）
 */
export function computeTieredFlyToCamera(
  target: { x: number; y: number },
  kind: CelestialBodyKind | 'gravityLink',
  currentZoom: number,
  minZoom = ABSOLUTE_MIN_ZOOM,
  leftInset = 0
): CameraState {
  if (kind === 'planet' || kind === 'comet') {
    const zoom = clampZoom(Math.max(currentZoom, 1.05), minZoom)
    return { x: applyLeftInsetToCameraX(target.x, zoom, leftInset), y: target.y, zoom }
  }
  const desired = kind === 'star' ? 0.52 : 0.46
  const zoom =
    currentZoom >= 0.36 && currentZoom <= 0.68 ? clampZoom(currentZoom, minZoom) : clampZoom(desired, minZoom)
  return { x: applyLeftInsetToCameraX(target.x, zoom, leftInset), y: target.y, zoom }
}

/**
 * 上下文适应视野（Contextual Fit View）：
 * - 无聚焦目标：聚焦星系主体 AABB（不含外围游离彗星；0 恒星时回退全宇宙包围盒）；
 * - 恒星：以恒星包络半径（下限 190）框选，zoom 限制在 [0.45, 0.88]；
 * - 引力线：框选所属星系包围圆，zoom 上限 0.72；
 * - 行星 / 彗星（或其余可定位目标）：使用分级飞镜；
 * - 找不到目标坐标时兜底回到星系主体视野。
 */
export function computeContextualFitCamera(
  universe: RenderUniverse,
  focusedTarget: UniverseFocusTarget | null,
  positions: EvaluatedUniversePositions,
  viewport: ViewportSize,
  minZoom = ABSOLUTE_MIN_ZOOM,
  leftInset = 0
): CameraState {
  const inset = normalizeLeftInset(leftInset)
  if (!focusedTarget) {
    return computeFitViewCamera(computeSystemsFocusBounds(universe, positions), viewport, DEFAULT_FIT_PADDING, inset)
  }

  if (focusedTarget.kind === 'star') {
    const star = universe.stars.find(s => s.id === focusedTarget.id)
    const starPos = positions.stars.get(focusedTarget.id)
    if (star && starPos) {
      const r = Math.max(star.envelopeRadius * 1.18, 190)
      const fit = computeFitViewCamera(
        { minX: starPos.x - r, maxX: starPos.x + r, minY: starPos.y - r, maxY: starPos.y + r },
        viewport,
        48,
        inset
      )
      const zoom = Math.max(0.45, Math.min(fit.zoom, 0.88))
      return {
        x: zoom === fit.zoom ? fit.x : applyLeftInsetToCameraX(starPos.x, zoom, inset),
        y: fit.y,
        zoom
      }
    }
  }

  if (focusedTarget.kind === 'gravityLink') {
    const link = universe.gravityLinks.find(l => l.id === focusedTarget.id)
    const sys = link ? universe.systems.find(s => s.id === link.systemId) : undefined
    const sysPos = sys ? positions.systems.get(sys.id) : undefined
    if (sys && sysPos && sys.boundingRadius > 0) {
      const r = sys.boundingRadius
      const fit = computeFitViewCamera(
        { minX: sysPos.x - r, maxX: sysPos.x + r, minY: sysPos.y - r, maxY: sysPos.y + r },
        viewport,
        DEFAULT_FIT_PADDING,
        inset
      )
      const zoom = Math.min(fit.zoom, 0.72)
      return {
        x: zoom === fit.zoom ? fit.x : applyLeftInsetToCameraX(sysPos.x, zoom, inset),
        y: fit.y,
        zoom
      }
    }
  }

  const worldPos = resolveTargetWorldPosition(focusedTarget, positions)
  if (worldPos) {
    return computeTieredFlyToCamera(worldPos, focusedTarget.kind, 0.96, minZoom, inset)
  }

  return computeFitViewCamera(computeSystemsFocusBounds(universe, positions), viewport, DEFAULT_FIT_PADDING, inset)
}

/**
 * 以指定屏幕锚点为中心缩放相机，保持锚点对应的世界坐标不动。
 */
export function zoomAtScreenPoint(
  camera: CameraState,
  viewport: ViewportSize,
  screenPoint: { x: number; y: number },
  factor: number,
  minZoom = ABSOLUTE_MIN_ZOOM
): CameraState {
  const nextZoom = clampZoom(camera.zoom * factor, minZoom)
  if (nextZoom === camera.zoom) return camera

  const anchorWorld = screenToWorld(screenPoint, camera, viewport)
  return {
    x: anchorWorld.x - (screenPoint.x - viewport.width * 0.5) / nextZoom,
    y: anchorWorld.y - (screenPoint.y - viewport.height * 0.5) / nextZoom,
    zoom: nextZoom
  }
}
