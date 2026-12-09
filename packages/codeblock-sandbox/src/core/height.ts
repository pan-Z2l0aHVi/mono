import { clamp } from '@greypan/js-kit'

export const SANDBOX_MIN_HEIGHT = 48
export const SANDBOX_MAX_HEIGHT = 2400

export function resolveHeightBounds(minHeight?: number, maxHeight?: number): { min: number; max: number } {
  const min =
    typeof minHeight === 'number' && Number.isFinite(minHeight) && minHeight >= 0
      ? Math.ceil(minHeight)
      : SANDBOX_MIN_HEIGHT
  const maxCandidate =
    typeof maxHeight === 'number' && Number.isFinite(maxHeight) && maxHeight >= 0
      ? Math.ceil(maxHeight)
      : SANDBOX_MAX_HEIGHT
  return {
    min,
    max: Math.max(min, maxCandidate)
  }
}

/** 保留非有限数与 `min > max` 守卫后，复用 `@greypan/js-kit` `clamp` 钳制高度。 */
export function clampSandboxHeight(
  height: number,
  minHeight: number = SANDBOX_MIN_HEIGHT,
  maxHeight: number = SANDBOX_MAX_HEIGHT
): number {
  const { min, max } = resolveHeightBounds(minHeight, maxHeight)
  if (!Number.isFinite(height)) return min
  return clamp(Math.ceil(height), min, max)
}
