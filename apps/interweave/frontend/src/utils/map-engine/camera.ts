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

export const BASE_MIN_ZOOM = 0.22
export const ABSOLUTE_MIN_ZOOM = 0.1
export const MAX_ZOOM = 2.8
export const DEFAULT_FIT_PADDING = 72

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
 * 以全宇宙包围盒（含外环彗星）计算适应视口的 fitView 相机。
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
 * 动态 MIN_ZOOM：随全宇宙包围盒缩放，保证首屏 fitView 完整框住全宇宙并留出约 15% 缩小余量。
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
 * - 无聚焦目标：框住全宇宙包围盒；
 * - 恒星：以恒星包络半径（下限 190）框选，zoom 限制在 [0.45, 0.88]；
 * - 引力线：框选所属星系包围圆，zoom 上限 0.72；
 * - 行星 / 彗星（或其余可定位目标）：使用分级飞镜；
 * - 找不到目标坐标时兜底回到全宇宙视野。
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
    return computeFitViewCamera(universe.bounds, viewport, DEFAULT_FIT_PADDING, inset)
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

  return computeFitViewCamera(universe.bounds, viewport, DEFAULT_FIT_PADDING, inset)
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
