export type DelayedVisibilityPhase = 'idle' | 'pending' | 'done' | 'error'

export interface DelayedVisibilitySnapshot {
  readonly phase: DelayedVisibilityPhase
  readonly visible: boolean
}

export interface DelayedVisibilityClock {
  now: () => number
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
}

export interface DelayedVisibilityOptions {
  /** start 之后超过该时长仍未完成才显示（默认 250ms；非有限或负数回退默认值）。 */
  showDelay?: number
  /** 一旦显示后至少停留的时长（默认 300ms；非有限或负数回退默认值）。 */
  minVisible?: number
  /** 可选自定义时钟；缺省每次调用时读取 `globalThis`，兼容创建后安装的 fake timers。 */
  clock?: DelayedVisibilityClock
}

export interface DelayedVisibilityCore {
  start: (taskId?: number | string) => void
  done: (taskId?: number | string) => void
  fail: (taskId?: number | string) => void
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => DelayedVisibilitySnapshot
  dispose: () => void
}

const DEFAULT_SHOW_DELAY = 250
const DEFAULT_MIN_VISIBLE = 300
const IDLE_VISIBILITY: DelayedVisibilitySnapshot = Object.freeze({ phase: 'idle', visible: false })

const defaultClock: DelayedVisibilityClock = {
  now: () => globalThis.Date.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: handle => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>)
}

function resolveDelay(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback
}

/**
 * 通用延迟显隐控制器（供局部 loading / 异步渲染组件 / 骨架屏复用）：
 * - `< showDelay`（默认 250ms）内完成：永不变为 `visible: true`；
 * - 一旦进入 `visible: true`：至少维持 `minVisible`（默认 300ms）才隐藏，且停留期内重入立即复用可见态；
 * - 调用 `dispose()` 清理挂起定时器并移除全部监听（幂等，销毁后其余操作均为安全 no-op）。
 */
export function createDelayedVisibility(options: DelayedVisibilityOptions = {}): DelayedVisibilityCore {
  const showDelay = resolveDelay(options.showDelay, DEFAULT_SHOW_DELAY)
  const minVisible = resolveDelay(options.minVisible, DEFAULT_MIN_VISIBLE)
  const clock = options.clock ?? defaultClock

  let snapshot = IDLE_VISIBILITY
  let currentId: number | string | undefined
  let autoSeq = 0
  let shownAt = 0
  let showTimer: unknown
  let hideTimer: unknown
  let disposed = false
  const listeners = new Set<() => void>()

  const set = (next: DelayedVisibilitySnapshot) => {
    if (disposed) return
    if (next.phase === snapshot.phase && next.visible === snapshot.visible) return
    snapshot = Object.freeze(next)
    for (const listener of listeners) listener()
  }

  const clearShow = () => {
    if (showTimer !== undefined) clock.clearTimeout(showTimer)
    showTimer = undefined
  }

  const clearHide = () => {
    if (hideTimer !== undefined) clock.clearTimeout(hideTimer)
    hideTimer = undefined
  }

  const reveal = () => {
    shownAt = clock.now()
    set({ phase: 'pending', visible: true })
  }

  return {
    start(taskId) {
      if (disposed) return
      currentId = taskId ?? ++autoSeq
      clearShow()
      if (snapshot.visible) {
        clearHide()
        reveal()
        return
      }
      set({ phase: 'pending', visible: false })
      showTimer = clock.setTimeout(() => {
        showTimer = undefined
        reveal()
      }, showDelay)
    },
    done(taskId) {
      if (disposed) return
      if (taskId !== undefined && taskId !== currentId) return
      clearShow()
      if (!snapshot.visible) {
        set(IDLE_VISIBILITY)
        return
      }
      set({ phase: 'done', visible: true })
      clearHide()
      const wait = Math.max(0, minVisible - (clock.now() - shownAt))
      hideTimer = clock.setTimeout(() => {
        hideTimer = undefined
        set(IDLE_VISIBILITY)
      }, wait)
    },
    fail(taskId) {
      if (disposed) return
      if (taskId !== undefined && taskId !== currentId) return
      clearShow()
      clearHide()
      set({ phase: 'error', visible: false })
    },
    subscribe(listener) {
      if (disposed) return () => {}
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => snapshot,
    dispose() {
      if (disposed) return
      disposed = true
      clearShow()
      clearHide()
      listeners.clear()
    }
  }
}
