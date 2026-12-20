import { describe, expect, it } from 'vite-plus/test'

import type { TagColor } from '@/stores/library'

import { evaluateStarPosition, STAR_N_BODY_MAX_OFFSET } from '../kinematics'
import { SPIRAL_ARMS, SPIRAL_KNEE_SLOPE, SPIRAL_KNEE_T, spiralRadius, spiralTForRadius } from '../metrics'
import type { RenderStar } from '../types'

describe('map/engine/spiral-and-n-body', () => {
  it('混合对数-阿基米德螺线在拐点处 C1 连续且正逆函数全定义域互逆', () => {
    const eps = 1e-5
    const rLeft = spiralRadius(SPIRAL_KNEE_T - eps)
    const rMid = spiralRadius(SPIRAL_KNEE_T)
    const rRight = spiralRadius(SPIRAL_KNEE_T + eps)
    const dLeft = (rMid - rLeft) / eps
    const dRight = (rRight - rMid) / eps
    expect(Math.abs(dLeft - dRight)).toBeLessThan(0.05)

    for (const t of [-1.4, -0.3, 0, 1.8, SPIRAL_KNEE_T, 6.5, 18.0, 40.0]) {
      const r = spiralRadius(t)
      expect(spiralTForRadius(r)).toBeCloseTo(t, 6)
    }

    const expectedArmGap = ((2 * Math.PI) / SPIRAL_ARMS) * SPIRAL_KNEE_SLOPE
    const actualArmGap = spiralRadius(12 + (2 * Math.PI) / SPIRAL_ARMS) - spiralRadius(12)
    expect(actualArmGap).toBeCloseTo(expectedArmGap, 6)
  })

  it('多星 N-body 偏移在任意时刻严格受平滑饱和包络 (< 36px) 约束', () => {
    const star: RenderStar = {
      id: 'star-n-body-test',
      name: 'Alpha',
      color: 'blue' as TagColor,
      systemId: 1,
      x: 500,
      y: -300,
      localX: 500,
      localY: -300,
      radius: 26,
      envelopeRadius: 240,
      tiltAngle: 0.2,
      degree: 3,
      resourceCount: 12,
      topPriority: true
    }

    const originSys = { x: 0, y: 0, coreAngle: 0 }
    // t=0 时严格等于静态坐标
    expect(evaluateStarPosition(star, originSys, 0, true)).toEqual({ x: 500, y: -300 })

    let maxDisp = 0
    for (let t = 0.5; t <= 500; t += 1.7) {
      const p = evaluateStarPosition(star, originSys, t, true)
      const disp = Math.hypot(p.x - star.localX, p.y - star.localY)
      if (disp > maxDisp) maxDisp = disp
      expect(disp).toBeLessThan(STAR_N_BODY_MAX_OFFSET)
    }
    expect(maxDisp).toBeGreaterThan(5)
  })
})
