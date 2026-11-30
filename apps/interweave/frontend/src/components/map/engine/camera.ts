import type { CameraState, MapBounds, RenderTagNode, ScreenPoint, ViewportSize, WorldPoint } from './types'

export const MIN_ZOOM = 0.22
export const MAX_ZOOM = 3.2
export const DEFAULT_ZOOM = 1
export const FIT_VIEW_PADDING = 72
export const FLY_TO_MIN_ZOOM = 0.92
export const FLY_TO_MAX_ZOOM = 1.45

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return DEFAULT_ZOOM
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom))
}

export function worldToScreen(world: WorldPoint, camera: CameraState, viewport: ViewportSize): ScreenPoint {
  return {
    x: (world.x - camera.x) * camera.zoom + viewport.width / 2,
    y: (world.y - camera.y) * camera.zoom + viewport.height / 2
  }
}

export function screenToWorld(screen: ScreenPoint, camera: CameraState, viewport: ViewportSize): WorldPoint {
  return {
    x: (screen.x - viewport.width / 2) / camera.zoom + camera.x,
    y: (screen.y - viewport.height / 2) / camera.zoom + camera.y
  }
}

/** 以指定屏幕坐标为锚点缩放，保持鼠标下的世界点不发生漂移。 */
export function zoomAtScreenPoint(
  camera: CameraState,
  viewport: ViewportSize,
  anchor: ScreenPoint,
  factor: number
): CameraState {
  const nextZoom = clampZoom(camera.zoom * factor)
  if (Math.abs(nextZoom - camera.zoom) < 1e-6) return camera
  const before = screenToWorld(anchor, camera, viewport)
  const nextX = before.x - (anchor.x - viewport.width / 2) / nextZoom
  const nextY = before.y - (anchor.y - viewport.height / 2) / nextZoom
  return { x: nextX, y: nextY, zoom: nextZoom }
}

/** 计算当前可见节点的包围盒；无可见节点时返回 null。 */
export function computeVisibleBounds(
  nodes: readonly Pick<RenderTagNode, 'x' | 'y' | 'radius' | 'isolated'>[],
  isolatedVisible: boolean
): MapBounds | null {
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let found = false

  for (const node of nodes) {
    if (!isolatedVisible && node.isolated) continue
    found = true
    const pad = node.radius + 26
    if (node.x - pad < minX) minX = node.x - pad
    if (node.x + pad > maxX) maxX = node.x + pad
    if (node.y - pad < minY) minY = node.y - pad
    if (node.y + pad > maxY) maxY = node.y + pad
  }

  if (!found) return null
  return { minX, maxX, minY, maxY }
}

/** 计算将可见节点恰好装入视口的目标相机状态。 */
export function computeFitViewCamera(
  nodes: readonly Pick<RenderTagNode, 'x' | 'y' | 'radius' | 'isolated'>[],
  isolatedVisible: boolean,
  viewport: ViewportSize,
  padding = FIT_VIEW_PADDING
): CameraState {
  const bounds = computeVisibleBounds(nodes, isolatedVisible)
  if (!bounds || viewport.width <= 0 || viewport.height <= 0) {
    return { x: 0, y: 0, zoom: DEFAULT_ZOOM }
  }

  const cx = (bounds.minX + bounds.maxX) / 2
  const cy = (bounds.minY + bounds.maxY) / 2
  const spanX = Math.max(120, bounds.maxX - bounds.minX)
  const spanY = Math.max(120, bounds.maxY - bounds.minY)
  const availW = Math.max(80, viewport.width - padding * 2)
  const availH = Math.max(80, viewport.height - padding * 2)
  const rawZoom = Math.min(availW / spanX, availH / spanY)
  // 防止稀疏图放大过度，fitView 上限收在 1.25 保持画面呼吸感。
  const zoom = clampZoom(Math.min(1.25, rawZoom))
  return { x: cx, y: cy, zoom }
}

/** 计算飞行聚焦到指定世界坐标时的目标相机状态。 */
export function computeFlyToCamera(target: WorldPoint, currentZoom: number): CameraState {
  const zoom = clampZoom(Math.max(FLY_TO_MIN_ZOOM, Math.min(FLY_TO_MAX_ZOOM, currentZoom)))
  return { x: target.x, y: target.y, zoom }
}

/** 获取当前视口在世界坐标系下的 AABB（用于视锥剔除）。 */
export function getViewportWorldBounds(camera: CameraState, viewport: ViewportSize, marginPx = 80): MapBounds {
  const topLeft = screenToWorld({ x: -marginPx, y: -marginPx }, camera, viewport)
  const bottomRight = screenToWorld({ x: viewport.width + marginPx, y: viewport.height + marginPx }, camera, viewport)
  return {
    minX: topLeft.x,
    maxX: bottomRight.x,
    minY: topLeft.y,
    maxY: bottomRight.y
  }
}
