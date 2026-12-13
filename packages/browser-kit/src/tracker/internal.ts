import type { StopCapability } from './capabilities'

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

type PreviousStop = (options?: { flush?: boolean }) => void | Promise<void>

function composeStandaloneStop(previous: PreviousStop | undefined, dispose: () => void): StopCapability['stop'] {
  let stopped = false

  function stop(): void
  function stop(options: { flush: true }): Promise<void>
  function stop(options?: { flush?: false }): void
  function stop(options?: { flush?: boolean }): void | Promise<void> {
    const shouldFlush = options?.flush === true
    if (stopped) {
      return shouldFlush ? Promise.resolve() : undefined
    }
    stopped = true

    let previousResult: void | Promise<void>
    try {
      dispose()
    } finally {
      previousResult = previous?.(options)
    }

    if (shouldFlush) {
      return Promise.resolve(previousResult)
    }
  }

  return stop
}

/**
 * 向 Tracker core 注册清理回调；若插件通过 `.make(customCtx)` 独立实例化，
 * 则回落到组合式 `stop()`，且在 `definePlugin` 的 `Overwrite` 类型合并下保留
 * `StopCapability` 的 `stop(options?)` 重载签名。
 */
export function registerStop(ctx: Partial<{ stop(): void }>, dispose: () => void): StopCapability {
  const internals = getTrackerInternals(ctx)
  if (internals) {
    internals.onStop(dispose)
    return {} as StopCapability
  }
  return { stop: composeStandaloneStop(ctx.stop?.bind(ctx) as PreviousStop | undefined, dispose) }
}
