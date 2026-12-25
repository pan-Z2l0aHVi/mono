export const GALLERY_SPINNER_SIZE_RATIO = 0.14
export const GALLERY_SPINNER_MIN_SIZE = 20
export const GALLERY_SPINNER_MAX_SIZE = 48
export const GALLERY_SPINNER_FIT_RATIO = 0.75
export const GALLERY_SPINNER_MIN_FIT_SIZE = 12

/**
 * 按画廊卡片封面容器的实际渲染短边计算加载指示器尺寸：
 * - 常规尺寸按短边 ~14% 连续缩放并钳制在 [20, 48]px；
 * - 极扁或极小容器按短边 75%（下限 12px）收窄上限，避免溢出卡片边界；
 * - 非法或非正尺寸回退到默认下限。
 */
export function computeGallerySpinnerSize(width: number, height: number): number {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return GALLERY_SPINNER_MIN_SIZE
  }
  const shortEdge = Math.min(width, height)
  const maxFit = Math.max(GALLERY_SPINNER_MIN_FIT_SIZE, Math.floor(shortEdge * GALLERY_SPINNER_FIT_RATIO))
  const lowerBound = Math.min(GALLERY_SPINNER_MIN_SIZE, maxFit)
  const upperBound = Math.min(GALLERY_SPINNER_MAX_SIZE, maxFit)
  const scaled = Math.round(shortEdge * GALLERY_SPINNER_SIZE_RATIO)
  return Math.min(upperBound, Math.max(lowerBound, scaled))
}
