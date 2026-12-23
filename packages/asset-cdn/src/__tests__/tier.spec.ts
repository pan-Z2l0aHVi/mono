import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { selectSizeTier } from '../tier'

const TIERS = [160, 320, 640, 960, 1280] as const

describe('selectSizeTier', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('handles empty, unsorted, duplicate, and invalid tiers', () => {
    expect(selectSizeTier(200, [])).toBe(0)
    expect(selectSizeTier(200, [0, -10, Number.NaN, Number.POSITIVE_INFINITY])).toBe(0)
    expect(selectSizeTier(200, [640, 160, 320, 320, -1], { dpr: 1 })).toBe(320)
  })

  it('returns 0 for non-positive or non-finite css sizes', () => {
    expect(selectSizeTier(0, TIERS, { dpr: 1 })).toBe(0)
    expect(selectSizeTier(-10, TIERS, { dpr: 1 })).toBe(0)
    expect(selectSizeTier(Number.NaN, TIERS, { dpr: 1 })).toBe(0)
    expect(selectSizeTier(Number.POSITIVE_INFINITY, TIERS, { dpr: 1 })).toBe(0)
  })

  it('reads window.devicePixelRatio by default and clamps invalid explicit dpr to 1', () => {
    vi.stubGlobal('window', { devicePixelRatio: 2 })
    expect(selectSizeTier(200, TIERS)).toBe(640)
    expect(selectSizeTier(200, TIERS, { dpr: 0 })).toBe(320)
    expect(selectSizeTier(200, TIERS, { dpr: -2 })).toBe(320)
    expect(selectSizeTier(200, TIERS, { dpr: Number.NaN })).toBe(320)
    expect(selectSizeTier(200, TIERS, { dpr: Number.POSITIVE_INFINITY })).toBe(320)
  })

  it('clamps finite overflow products to max tier and applies epsilon tolerance', () => {
    expect(selectSizeTier(1e308, TIERS, { dpr: 10 })).toBe(1280)
    expect(selectSizeTier(320.00000000000006, TIERS, { dpr: 1 })).toBe(320)
    expect(selectSizeTier(320.001, TIERS, { dpr: 1 })).toBe(640)
  })

  it('applies downgrade hysteresis only for valid preset currentTier values', () => {
    expect(selectSizeTier(300, TIERS, { dpr: 1, currentTier: 640 })).toBe(640)
    expect(selectSizeTier(280, TIERS, { dpr: 1, currentTier: 640 })).toBe(320)
    expect(selectSizeTier(310, TIERS, { dpr: 1, currentTier: 960 })).toBe(640)
    // 非预设档位不触发滞后降档，直接返回目标档位。
    expect(selectSizeTier(300, TIERS, { dpr: 1, currentTier: 500 })).toBe(320)
    // 非法 downgrade 参数回退默认阈值（0.92 / 16px）。
    // 使用能杀死「未回退直接比较」变异的尺寸：
    // - ratio=0 / NaN 若未回退则 280 <= 0/NaN 为 false 会卡在 640；回退 0.92 后降到 320。
    expect(selectSizeTier(280, TIERS, { dpr: 1, currentTier: 640, downgradeRatio: 0 })).toBe(320)
    expect(selectSizeTier(280, TIERS, { dpr: 1, currentTier: 640, downgradeRatio: Number.NaN })).toBe(320)
    // - ratio=1.5 若未回退则 300 <= 480 会误降到 320；回退 0.92 后保持 640。
    expect(selectSizeTier(300, TIERS, { dpr: 1, currentTier: 640, downgradeRatio: 1.5 })).toBe(640)
    // - minDelta=-5 配合 ratio=1 若未回退则 10 >= -5 会误降到 320；回退 16 后保持 640。
    expect(selectSizeTier(310, TIERS, { dpr: 1, currentTier: 640, downgradeRatio: 1, downgradeMinDelta: -5 })).toBe(640)
    expect(selectSizeTier(310, TIERS, { dpr: 1, currentTier: 640, downgradeRatio: 1, downgradeMinDelta: 0 })).toBe(320)
  })
})
