export const DEFAULT_TIER_DOWNGRADE_RATIO = 0.92
export const DEFAULT_TIER_DOWNGRADE_MIN_DELTA = 16

const FLOAT_EPSILON = 1e-6

export interface SelectSizeTierOptions {
  dpr?: number
  currentTier?: number
  downgradeRatio?: number
  downgradeMinDelta?: number
}

function resolveDpr(dpr?: number): number {
  const raw = dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1)
  return Number.isFinite(raw) && raw > 0 ? Math.max(1, raw) : 1
}

function normalizeTiers(tiers: readonly number[]): number[] {
  const valid = new Set<number>()
  for (const tier of tiers) {
    if (Number.isFinite(tier) && tier > 0) valid.add(tier)
  }
  return [...valid].sort((a, b) => a - b)
}

function resolveRatio(ratio: number | undefined): number {
  return ratio !== undefined && Number.isFinite(ratio) && ratio > 0 && ratio <= 1 ? ratio : DEFAULT_TIER_DOWNGRADE_RATIO
}

function resolveMinDelta(minDelta: number | undefined): number {
  return minDelta !== undefined && Number.isFinite(minDelta) && minDelta >= 0
    ? minDelta
    : DEFAULT_TIER_DOWNGRADE_MIN_DELTA
}

/**
 * 将 CSS 逻辑尺寸乘以 DPR 后向上取档，并在 `currentTier` 为有效预设档位且目标降档时应用滞后阈值
 * （防止边界振荡）。
 */
export function selectSizeTier(cssSize: number, tiers: readonly number[], options: SelectSizeTierOptions = {}): number {
  const sortedTiers = normalizeTiers(tiers)
  if (sortedTiers.length === 0 || !Number.isFinite(cssSize) || cssSize <= 0) return 0

  const maxTier = sortedTiers[sortedTiers.length - 1]!
  const physical = cssSize * resolveDpr(options.dpr)
  // 先截断到最大档位，避免两个有限正数相乘溢出为 Infinity。
  const clamped = Math.min(physical, maxTier)
  const rounded = Math.ceil(clamped - FLOAT_EPSILON)

  let target = maxTier
  for (const tier of sortedTiers) {
    if (rounded <= tier) {
      target = tier
      break
    }
  }

  const current = options.currentTier
  if (current === undefined || !Number.isFinite(current) || !sortedTiers.includes(current) || target >= current) {
    return target
  }

  const ratio = resolveRatio(options.downgradeRatio)
  const minDelta = resolveMinDelta(options.downgradeMinDelta)
  for (const candidate of sortedTiers) {
    if (candidate < target) continue
    if (candidate >= current) return current
    if (physical <= candidate * ratio && candidate - physical >= minDelta) {
      return candidate
    }
  }
  return current
}
