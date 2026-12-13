export type TrackHandler = (data: object | object[], batchDelay?: number) => void
export type FlushHandler = () => void | Promise<void>

export interface TrackerInternals {
  readonly transform: (data: object) => object
  readonly dispatchTrack: (data: object | object[], batchDelay?: number) => void
  readonly wrapTrack: (wrapper: (next: TrackHandler) => TrackHandler) => void
  readonly wrapFlush: (wrapper: (next: FlushHandler) => FlushHandler) => void
  readonly onStop: (cleanup: () => void) => void
}

/** 以 core 稳定暴露的 `pause` 函数引用作为 WeakMap 键，跨 `.use()` 浅合并传递私有通道。 */
const internalsMap = new WeakMap<() => void, TrackerInternals>()

export function registerTrackerInternals(pauseHandle: () => void, internals: TrackerInternals): void {
  internalsMap.set(pauseHandle, internals)
}

export function getTrackerInternals(ctx: unknown): TrackerInternals | undefined {
  if (typeof ctx !== 'object' || ctx === null) return undefined
  const pauseHandle = (ctx as { pause?: unknown }).pause
  if (typeof pauseHandle !== 'function') return undefined
  return internalsMap.get(pauseHandle as () => void)
}

function composeStandaloneStop(previous: (() => void) | undefined, dispose: () => void): () => void {
  let stopped = false
  return () => {
    if (stopped) return
    stopped = true
    try {
      dispose()
    } finally {
      previous?.()
    }
  }
}

/**
 * 向 Tracker core 注册清理回调；若插件通过 `.make(customCtx)` 独立实例化，
 * 则回落到组合式 `stop()`，且绝不覆盖 `core` 带重载签名的 `stop(options?)`。
 */
export function registerStop(ctx: Partial<{ stop(): void }>, dispose: () => void): { stop(): void } {
  const internals = getTrackerInternals(ctx)
  if (internals) {
    internals.onStop(dispose)
    return {} as { stop(): void }
  }
  return { stop: composeStandaloneStop(ctx.stop?.bind(ctx), dispose) }
}
