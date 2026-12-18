export interface SpringState {
  value: number
  target: number
  velocity: number
}

/**
 * 临界阻尼弹簧单步推进（解析近似，dt 钳制到 50ms 防止切后台归来跳变）。
 * 返回 true 表示尚未收敛、下一帧仍需驱动；false 表示已贴合目标，可停止 rAF。
 */
export function stepSpring(state: SpringState, dtSec: number, stiffness = 220, damping = 26, epsilon = 0.001): boolean {
  const dt = Math.min(0.05, Math.max(0.001, dtSec))
  const displacement = state.value - state.target
  const force = -stiffness * displacement - damping * state.velocity
  state.velocity += force * dt
  state.value += state.velocity * dt

  if (Math.abs(state.value - state.target) < epsilon && Math.abs(state.velocity) < epsilon) {
    state.value = state.target
    state.velocity = 0
    return false
  }
  return true
}

/** 单次缓动进度推进（用于聚焦连线 300ms 渐显等无无限循环的微动效）。 */
export function stepLinearProgress(current: number, dtSec: number, durationSec: number): number {
  if (current >= 1) return 1
  const next = current + Math.min(0.05, Math.max(0, dtSec)) / Math.max(0.01, durationSec)
  return next >= 1 ? 1 : next
}

export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t))
  const inv = 1 - clamped
  return 1 - inv * inv * inv
}
