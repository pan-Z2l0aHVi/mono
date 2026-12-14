import { describe, expect, it } from 'vite-plus/test'

import { computeSpiralStrokeMetrics } from '../renderer'

describe('map/engine/renderer', () => {
  it('旋臂光带宽度保持世界坐标恒定并随缩放收缩，起点弦距大于光带宽度且虚线在超远景下钳制', () => {
    const close = computeSpiralStrokeMetrics(1.0)
    const mid = computeSpiralStrokeMetrics(0.35)
    const far = computeSpiralStrokeMetrics(0.08)

    // 光带世界宽度恒定，屏幕表观宽度随缩放单调收缩
    expect(close.bandWorldWidth).toBe(mid.bandWorldWidth)
    expect(mid.bandWorldWidth).toBe(far.bandWorldWidth)
    expect(far.bandWorldWidth * 0.08).toBeLessThan(mid.bandWorldWidth * 0.35)
    expect(mid.bandWorldWidth * 0.35).toBeLessThan(close.bandWorldWidth * 1.0)

    // 起点半径处三旋臂相邻弦距严格大于光带宽度（避免银心处三臂重叠）
    const startR = 320 * Math.exp(0.34 * close.minT)
    const adjacentChord = 2 * startR * Math.sin(Math.PI / 3)
    expect(adjacentChord).toBeGreaterThan(close.bandWorldWidth)

    // 虚线流线在 zoom <= 0.25 时保持统一钳制上限，不再继续膨胀
    const atClamp = computeSpiralStrokeMetrics(0.25)
    expect(far.lineWorldWidth).toBeCloseTo(atClamp.lineWorldWidth, 6)
    expect(far.dashWorld[0]).toBeCloseTo(atClamp.dashWorld[0], 6)
    expect(far.dashWorld[1]).toBeCloseTo(atClamp.dashWorld[1], 6)
  })
})
