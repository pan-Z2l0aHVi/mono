export const SPIRAL_ARMS = 3
export const SPIRAL_R0 = 620
export const SPIRAL_K = 0.52
export const SPIRAL_KNEE_T = 4.2
export const SPIRAL_KNEE_R = SPIRAL_R0 * Math.exp(SPIRAL_K * SPIRAL_KNEE_T)
export const SPIRAL_KNEE_SLOPE = SPIRAL_K * SPIRAL_KNEE_R

const SPIRAL_MIN_T = -0.9

export interface SpiralStrokeMetrics {
  bandWorldWidth: number
  minT: number
}

/**
 * C¹ 连续混合对数-阿基米德螺线半径（与 Go 后端 maplayout/orbit_math.go 完全一致）：
 * t <= SPIRAL_KNEE_T 保持对数螺线旋涡感，t > SPIRAL_KNEE_T 转为等臂距线性扩展。
 */
export function spiralRadius(t: number): number {
  if (t <= SPIRAL_KNEE_T) {
    return SPIRAL_R0 * Math.exp(SPIRAL_K * t)
  }
  return SPIRAL_KNEE_R + SPIRAL_KNEE_SLOPE * (t - SPIRAL_KNEE_T)
}

/**
 * spiralRadius 的精确闭式逆函数（对所有 r >= 1.0 成立）。
 */
export function spiralTForRadius(r: number): number {
  if (r <= SPIRAL_KNEE_R) {
    return Math.log(Math.max(r, 1) / SPIRAL_R0) / SPIRAL_K
  }
  return SPIRAL_KNEE_T + (r - SPIRAL_KNEE_R) / SPIRAL_KNEE_SLOPE
}

export function computeSpiralStrokeMetrics(targetOuterR = 1000): SpiralStrokeMetrics {
  const bandWorldWidth = Math.max(360, Math.min(targetOuterR * 0.13, 680))
  return {
    bandWorldWidth,
    minT: SPIRAL_MIN_T
  }
}

export const LABEL_HIDE_BELOW_ZOOM = 0.28
export const LABEL_FULL_AT_ZOOM = 0.42

export const FOCUS_DIM_ALPHAS = {
  body: 0.42,
  orbit: 0.32,
  gravity: 0.28,
  spiral: 1,
  label: 0
} as const

export interface MicroPlanetRingMetrics {
  thumbnailRadius: number
  ringWidth: number
  ringRadius: number
  outerRadius: number
}

export interface HighlightSets {
  hasActive: boolean
  highlightedStars: Set<string>
  highlightedPlanets: Set<string>
  highlightedComets: Set<string>
  highlightedLinks: Set<string>
  highlightedOrbits: Set<string>
  highlightedCometOrbits: Set<string>
  highlightedNodeIds?: Set<string>
  forcedLabelIds: Set<string>
}

export interface ViewWorldBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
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
  const thumbnailRadius = radius * 0.92
  const ringWidth = shared ? (emphasized ? 3.4 : 2.8) : emphasized ? 3.0 : 2.4
  const ringRadius = thumbnailRadius + ringWidth * 0.5
  const outerRadius = thumbnailRadius + ringWidth
  return { thumbnailRadius, ringWidth, ringRadius, outerRadius }
}

export const MACRO_PLANET_CULL_MIN_DIAMETER_PX = 0.5
