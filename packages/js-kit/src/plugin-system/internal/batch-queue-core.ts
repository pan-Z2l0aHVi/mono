type TimerHandle = ReturnType<typeof globalThis.setTimeout>

export type BatchSchedule =
  | { kind: 'immediate' }
  | { kind: 'microtask' }
  | { kind: 'macrotask' }
  | { kind: 'delay'; ms: number }

export interface BatchEnqueueOptions {
  schedule?: BatchSchedule
}

export interface BatchQueueBaseOptions {
  schedule?: BatchSchedule
  maxBatchSize?: number | null
  maxInFlight?: number
}

export interface BatchQueueOptions<T, R> extends BatchQueueBaseOptions {
  mode: 'result'
  onBatch: (items: readonly T[]) => readonly R[] | PromiseLike<readonly R[]>
  onBatchError?: (error: unknown, items: readonly T[]) => unknown
}

export interface BatchVoidQueueOptions<T> extends BatchQueueBaseOptions {
  mode: 'void'
  onBatch: (items: readonly T[]) => void | PromiseLike<void>
  onBatchError?: (error: unknown, items: readonly T[]) => unknown
}

export interface BatchQueueController<T, R> {
  enqueue(item: T, options?: BatchEnqueueOptions): Promise<R>
  flush(): Promise<void>
  pause(): void
  resume(): void
}

export interface BatchVoidQueueController<T> {
  enqueue(item: T, options?: BatchEnqueueOptions): void
  flush(): Promise<void>
  pause(): void
  resume(): void
}

export type BatchCoreOptions<T, R> =
  | (BatchQueueOptions<T, R> & { mode: 'result' })
  | (BatchVoidQueueOptions<T> & { mode: 'void' })

interface BatchEntry<T, R> {
  seq: number
  item: T
  resolve?: (value: R) => void
  reject?: (reason: unknown) => void
}

type BatchKind = 'window' | 'immediate' | 'flush'

interface DispatchBatch<T, R> {
  entries: BatchEntry<T, R>[]
  flushOwned: boolean
  kind: BatchKind
}

interface InFlightBatch<T, R> extends DispatchBatch<T, R> {
  settled: boolean
}

interface ActiveWindow<T, R> {
  schedule: BatchSchedule
  deadline: number
  timer: TimerHandle | null
  acceptsSameTurnEntries: boolean
  entries: BatchEntry<T, R>[]
}

interface FlushWaiter {
  boundary: number
  resolve: () => void
}

const DEFAULT_MAX_BATCH_SIZE = 100
const DEFAULT_MAX_IN_FLIGHT = 1
const MAX_TIMER_DELAY_MS = 2_147_483_647

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) return false
  return typeof (value as { then?: unknown }).then === 'function'
}

function isPositiveFiniteInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && Number.isInteger(value)
}

function clampDelayMs(ms: number): number {
  return Math.min(Math.max(0, ms), MAX_TIMER_DELAY_MS)
}

export function validateBatchSchedule(schedule: unknown): BatchSchedule {
  if (typeof schedule !== 'object' || schedule === null) {
    throw new TypeError('schedule 必须是合法的批量调度配置')
  }
  const candidate = schedule as { kind?: unknown; ms?: unknown }
  switch (candidate.kind) {
    case 'immediate':
    case 'microtask':
    case 'macrotask':
      return { kind: candidate.kind }
    case 'delay': {
      if (typeof candidate.ms !== 'number' || !Number.isFinite(candidate.ms) || candidate.ms < 0) {
        throw new TypeError('delay.ms 必须是有限非负数')
      }
      return { kind: 'delay', ms: clampDelayMs(candidate.ms) }
    }
    default:
      throw new TypeError('未知的批量调度 kind')
  }
}

function validateOptions<T, R>(options: BatchCoreOptions<T, R>) {
  if (typeof options !== 'object' || options === null) {
    throw new TypeError('批量队列配置必须是对象')
  }
  if (options.mode !== 'result' && options.mode !== 'void') {
    throw new TypeError('mode 必须是 result 或 void')
  }
  if (typeof options.onBatch !== 'function') {
    throw new TypeError('onBatch 必须是函数')
  }
  if (options.maxBatchSize !== undefined && options.maxBatchSize !== null) {
    if (!isPositiveFiniteInteger(options.maxBatchSize)) {
      throw new TypeError('maxBatchSize 必须是正有限整数或 null')
    }
  }
  if (options.maxInFlight !== undefined && !isPositiveFiniteInteger(options.maxInFlight)) {
    throw new TypeError('maxInFlight 必须是正有限整数')
  }
  if (options.onBatchError !== undefined && typeof options.onBatchError !== 'function') {
    throw new TypeError('onBatchError 必须是函数')
  }
  if (options.schedule !== undefined) {
    validateBatchSchedule(options.schedule)
  }
}

function remainingDelay<T, R>(window: ActiveWindow<T, R>): number {
  if (window.schedule.kind !== 'delay') return 0
  return clampDelayMs(window.deadline - Date.now())
}

export function createBatchQueueCore<T, R>(
  options: BatchCoreOptions<T, R>
): BatchQueueController<T, R> | BatchVoidQueueController<T> {
  validateOptions(options)

  const resultMode = options.mode === 'result'
  const configuredSchedule = options.schedule ? validateBatchSchedule(options.schedule) : undefined
  const maxBatchSize = options.maxBatchSize === undefined ? DEFAULT_MAX_BATCH_SIZE : options.maxBatchSize
  const maxInFlight = options.maxInFlight ?? DEFAULT_MAX_IN_FLIGHT
  const onBatch = options.onBatch as (items: readonly T[]) => unknown
  const onBatchError = options.onBatchError as ((error: unknown, items: readonly T[]) => unknown) | undefined

  let nextSeq = 0
  const readyBatches: DispatchBatch<T, R>[] = []
  const inFlight = new Set<InFlightBatch<T, R>>()
  const flushWaiters: FlushWaiter[] = []
  let activeWindow: ActiveWindow<T, R> | null = null
  let paused = false
  let dispatching = false
  let pumpRequested = false
  let inErrorObserver = false
  let consumerInvocationDepth = 0

  function clearWindowTimer(window: ActiveWindow<T, R>) {
    if (window.timer !== null) {
      globalThis.clearTimeout(window.timer)
      window.timer = null
    }
  }

  function appendReadySlices(entries: readonly BatchEntry<T, R>[], kind: BatchKind, flushOwned: boolean) {
    if (entries.length === 0) return
    const limit = maxBatchSize === null ? entries.length : maxBatchSize
    for (let index = 0; index < entries.length; index += limit) {
      const slice = entries.slice(index, index + limit)
      if (slice.length === 0) continue
      readyBatches.push({
        entries: slice,
        flushOwned,
        kind
      })
    }
  }

  function freezeActiveWindow() {
    const window = activeWindow
    if (!window) return
    activeWindow = null
    clearWindowTimer(window)
    appendReadySlices(window.entries, 'window', false)
  }

  function scheduleWindowTrigger(window: ActiveWindow<T, R>) {
    clearWindowTimer(window)
    const trigger = () => {
      if (activeWindow !== window || paused) return
      freezeActiveWindow()
      pump()
    }

    if (window.schedule.kind === 'microtask') {
      queueMicrotask(trigger)
      return
    }
    if (window.schedule.kind === 'delay') {
      window.timer = globalThis.setTimeout(trigger, remainingDelay(window))
      return
    }
    window.timer = globalThis.setTimeout(trigger, 0)
  }

  function startWindow(schedule: BatchSchedule, entry: BatchEntry<T, R>) {
    const acceptsSameTurnEntries = schedule.kind === 'delay' && schedule.ms === 0
    const window: ActiveWindow<T, R> = {
      schedule,
      deadline: schedule.kind === 'delay' ? Date.now() + schedule.ms : Number.POSITIVE_INFINITY,
      timer: null,
      acceptsSameTurnEntries,
      entries: [entry]
    }
    activeWindow = window
    if (acceptsSameTurnEntries) {
      queueMicrotask(() => {
        window.acceptsSameTurnEntries = false
      })
    }
    if (!paused) scheduleWindowTrigger(window)
    return window
  }

  function expireWindowIfNeeded() {
    const window = activeWindow
    if (!window || window.schedule.kind !== 'delay') return
    if (window.schedule.ms === 0 && window.acceptsSameTurnEntries) return
    if (Date.now() >= window.deadline) freezeActiveWindow()
  }

  function hasWorkBefore(boundary: number): boolean {
    for (const batch of readyBatches) {
      if (batch.entries.some(entry => entry.seq < boundary)) return true
    }
    for (const batch of inFlight) {
      if (!batch.settled && batch.entries.some(entry => entry.seq < boundary)) return true
    }
    return false
  }

  function resolveFlushWaiters() {
    for (let index = flushWaiters.length - 1; index >= 0; index -= 1) {
      const waiter = flushWaiters[index]!
      if (!hasWorkBefore(waiter.boundary)) {
        flushWaiters.splice(index, 1)
        waiter.resolve()
      }
    }
  }

  function reportBatchError(error: unknown, items: readonly T[]) {
    if (!onBatchError) return
    inErrorObserver = true
    try {
      const maybeResult = onBatchError(error, items)
      if (isPromiseLike(maybeResult)) {
        void Promise.resolve(maybeResult).catch(() => {})
      }
    } catch {
      // 观察器失败不影响队列状态。
    } finally {
      inErrorObserver = false
    }
  }

  function settleEntries(
    batch: InFlightBatch<T, R>,
    outcome: { ok: true; values: readonly R[] } | { ok: false; error: unknown }
  ) {
    if (batch.settled) return
    batch.settled = true
    inFlight.delete(batch)

    if (outcome.ok) {
      if (resultMode) {
        for (let index = 0; index < batch.entries.length; index += 1) {
          batch.entries[index]!.resolve?.(outcome.values[index]!)
        }
      }
      resolveFlushWaiters()
      requestPump()
      return
    }

    if (resultMode) {
      for (const entry of batch.entries) entry.reject?.(outcome.error)
    }
    resolveFlushWaiters()
    reportBatchError(
      outcome.error,
      batch.entries.map(entry => entry.item)
    )
    requestPump()
  }

  function finishResolvedBatch(batch: InFlightBatch<T, R>, value: unknown) {
    if (resultMode) {
      if (!Array.isArray(value)) {
        settleEntries(batch, { ok: false, error: new TypeError('批量结果必须是数组') })
        return
      }
      const expected = batch.entries.length
      if (value.length !== expected) {
        settleEntries(batch, {
          ok: false,
          error: new Error(`批量结果数量不匹配：期望 ${expected}，实际 ${value.length}`)
        })
        return
      }
      let values: R[]
      try {
        values = []
        for (let index = 0; index < expected; index += 1) {
          values.push(value[index] as R)
        }
        if (value.length !== expected) {
          throw new Error(`批量结果数量不匹配：期望 ${expected}，实际 ${value.length}`)
        }
      } catch (error) {
        settleEntries(batch, { ok: false, error })
        return
      }
      settleEntries(batch, { ok: true, values })
      return
    }
    settleEntries(batch, { ok: true, values: [] })
  }

  function startBatch(batch: DispatchBatch<T, R>) {
    const inFlightBatch: InFlightBatch<T, R> = { ...batch, settled: false }
    inFlight.add(inFlightBatch)
    const items = batch.entries.map(entry => entry.item)

    let rawResult: unknown
    let asyncResult = false
    let didThrow = false
    let invocationError: unknown
    consumerInvocationDepth += 1
    try {
      rawResult = onBatch(items)
      asyncResult = isPromiseLike(rawResult)
    } catch (error) {
      didThrow = true
      invocationError = error
    } finally {
      consumerInvocationDepth -= 1
    }
    if (didThrow) {
      settleEntries(inFlightBatch, { ok: false, error: invocationError })
      return
    }

    if (asyncResult) {
      let promise: Promise<unknown>
      try {
        promise = new Promise<unknown>(resolve => {
          resolve(rawResult)
        })
      } catch (error) {
        settleEntries(inFlightBatch, { ok: false, error })
        return
      }
      try {
        void promise.then(
          value => {
            try {
              finishResolvedBatch(inFlightBatch, value)
            } catch (error) {
              settleEntries(inFlightBatch, { ok: false, error })
            }
          },
          error => {
            settleEntries(inFlightBatch, { ok: false, error })
          }
        )
      } catch (error) {
        settleEntries(inFlightBatch, { ok: false, error })
      }
      return
    }

    try {
      finishResolvedBatch(inFlightBatch, rawResult)
    } catch (error) {
      settleEntries(inFlightBatch, { ok: false, error })
    }
  }

  function takeNextBatch(): DispatchBatch<T, R> | null {
    const next = readyBatches[0]
    if (!next) return null
    if (paused && !next.flushOwned) return null
    return readyBatches.shift()!
  }

  function pump() {
    if (dispatching || inErrorObserver) {
      pumpRequested = true
      return
    }
    dispatching = true
    try {
      while (inFlight.size < maxInFlight) {
        const batch = takeNextBatch()
        if (!batch) break
        startBatch(batch)
        if (inFlight.size >= maxInFlight) break
      }
    } finally {
      dispatching = false
    }
    if (pumpRequested && !inErrorObserver) {
      pumpRequested = false
      pump()
    }
  }

  function requestPump() {
    if (dispatching || inErrorObserver) {
      pumpRequested = true
      return
    }
    pump()
  }

  function freezePendingForFlush(): number {
    const boundary = nextSeq
    for (const batch of readyBatches) batch.flushOwned = true
    if (activeWindow) {
      clearWindowTimer(activeWindow)
      const entries = activeWindow.entries
      activeWindow = null
      appendReadySlices(entries, 'flush', true)
    }
    for (const batch of inFlight) batch.flushOwned = true
    return boundary
  }

  function flush(): Promise<void> {
    if (consumerInvocationDepth > 0) {
      throw new Error('onBatch 不能在同步执行期间调用同一队列的 flush()；请在消费者外部触发 flush()。')
    }
    const boundary = freezePendingForFlush()
    const waiter = new Promise<void>(resolve => {
      flushWaiters.push({ boundary, resolve })
    })
    requestPump()
    resolveFlushWaiters()
    return waiter
  }

  function addImmediateEntry(entry: BatchEntry<T, R>) {
    const last = readyBatches[readyBatches.length - 1]
    const canAppend =
      last !== undefined &&
      last.kind === 'immediate' &&
      !last.flushOwned &&
      (maxBatchSize === null || last.entries.length < maxBatchSize)
    if (canAppend) {
      last.entries.push(entry)
      return
    }
    readyBatches.push({
      entries: [entry],
      flushOwned: false,
      kind: 'immediate'
    })
  }

  function maybeFreezeWindowForBatchSize() {
    if (maxBatchSize === null || !activeWindow) return
    if (activeWindow.entries.length >= maxBatchSize) freezeActiveWindow()
  }

  function enqueueEntry(item: T, enqueueOptions?: BatchEnqueueOptions): Promise<R> | undefined {
    const override = enqueueOptions?.schedule === undefined ? undefined : validateBatchSchedule(enqueueOptions.schedule)
    expireWindowIfNeeded()

    const entry: BatchEntry<T, R> = { seq: nextSeq++, item }
    let resultPromise: Promise<R> | undefined
    if (resultMode) {
      resultPromise = new Promise<R>((resolve, reject) => {
        entry.resolve = resolve
        entry.reject = reject
      })
    }

    if (activeWindow) {
      activeWindow.entries.push(entry)
      maybeFreezeWindowForBatchSize()
    } else {
      const schedule = override ?? configuredSchedule ?? { kind: 'microtask' }
      if (schedule.kind === 'immediate') {
        addImmediateEntry(entry)
      } else {
        startWindow(schedule, entry)
        maybeFreezeWindowForBatchSize()
      }
    }

    requestPump()
    return resultPromise
  }

  function enqueue(item: T, enqueueOptions?: BatchEnqueueOptions): Promise<R> | void {
    return enqueueEntry(item, enqueueOptions)
  }

  function pause() {
    paused = true
    if (activeWindow) clearWindowTimer(activeWindow)
  }

  function resume() {
    const wasPaused = paused
    paused = false
    if (wasPaused && activeWindow) {
      if (
        activeWindow.schedule.kind === 'delay' &&
        (activeWindow.schedule.ms > 0 || !activeWindow.acceptsSameTurnEntries) &&
        Date.now() >= activeWindow.deadline
      ) {
        freezeActiveWindow()
      } else {
        scheduleWindowTrigger(activeWindow)
      }
    }
    requestPump()
  }

  if (resultMode) {
    return {
      enqueue: enqueue as (item: T, options?: BatchEnqueueOptions) => Promise<R>,
      flush,
      pause,
      resume
    }
  }
  return {
    enqueue: enqueue as (item: T, options?: BatchEnqueueOptions) => void,
    flush,
    pause,
    resume
  }
}
