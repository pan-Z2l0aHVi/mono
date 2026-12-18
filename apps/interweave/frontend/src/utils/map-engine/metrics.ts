export const SPIRAL_ARMS = 3
export const SPIRAL_R0 = 320
export const SPIRAL_K = 0.34
export const SPIRAL_BAND_WORLD_WIDTH = 150
export const SPIRAL_MIN_T = -1.4

export interface SpiralStrokeMetrics {
  bandWorldWidth: number
  minT: number
}

export function computeSpiralStrokeMetrics(): SpiralStrokeMetrics {
  return {
    bandWorldWidth: SPIRAL_BAND_WORLD_WIDTH,
    minT: SPIRAL_MIN_T
  }
}

export const LABEL_HIDE_BELOW_ZOOM = 0.28
export const LABEL_FULL_AT_ZOOM = 0.42

export const FOCUS_DIM_ALPHAS = {
  body: 0.1,
  orbit: 0.07,
  gravity: 0.07,
  spiral: 0.22,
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
  const thumbnailRadius = radius * 0.88
  const ringWidth = shared ? (emphasized ? 6.4 : 5.4) : emphasized ? 5.6 : 4.6
  const ringRadius = thumbnailRadius + ringWidth * 0.5
  const outerRadius = thumbnailRadius + ringWidth
  return { thumbnailRadius, ringWidth, ringRadius, outerRadius }
}
