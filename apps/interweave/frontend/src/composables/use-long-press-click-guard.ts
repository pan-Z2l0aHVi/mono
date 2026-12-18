const DEFAULT_LONG_PRESS_MS = 260
const DEFAULT_DRAG_THRESHOLD_PX = 4

export interface LongPressClickGuardOptions {
  longPressMs?: number
  dragThresholdPx?: number
}

/**
 * 区分「短按点击」与「长按 / 拖动划选文本」：
 * 指针按住超过阈值或位移超过阈值时，抑制随后派发的 click 事件。
 */
export function useLongPressClickGuard(options: LongPressClickGuardOptions = {}) {
  const longPressMs = options.longPressMs ?? DEFAULT_LONG_PRESS_MS
  const dragThresholdPx = options.dragThresholdPx ?? DEFAULT_DRAG_THRESHOLD_PX

  let downPoint: { x: number; y: number; time: number } | null = null
  let suppressNextClick = false
  let resetTimer: number | null = null

  function clearResetTimer(): void {
    if (resetTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(resetTimer)
      resetTimer = null
    }
  }

  function onPointerDown(event: PointerEvent): void {
    clearResetTimer()
    if (event.button !== 0) {
      downPoint = null
      suppressNextClick = false
      return
    }
    downPoint = { x: event.clientX, y: event.clientY, time: performance.now() }
    suppressNextClick = false
  }

  function onPointerMove(event: PointerEvent): void {
    if (!downPoint || suppressNextClick) return
    if (Math.hypot(event.clientX - downPoint.x, event.clientY - downPoint.y) > dragThresholdPx) {
      suppressNextClick = true
    }
  }

  function onPointerUp(event: PointerEvent): void {
    if (!downPoint) return
    const elapsed = performance.now() - downPoint.time
    const moved = Math.hypot(event.clientX - downPoint.x, event.clientY - downPoint.y)
    if (elapsed >= longPressMs || moved > dragThresholdPx) {
      suppressNextClick = true
    }
    downPoint = null
    if (typeof window !== 'undefined') {
      clearResetTimer()
      resetTimer = window.setTimeout(() => {
        suppressNextClick = false
        resetTimer = null
      }, 0)
    }
  }

  function onPointerCancel(): void {
    clearResetTimer()
    downPoint = null
    suppressNextClick = false
  }

  function consumeSuppressedClick(): boolean {
    clearResetTimer()
    const suppressed = suppressNextClick
    suppressNextClick = false
    return suppressed
  }

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    consumeSuppressedClick
  }
}
