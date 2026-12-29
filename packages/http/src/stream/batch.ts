import { AppHttpError } from '../errors'

export interface BatchAsyncIterableOptions {
  /** Max time (ms) to buffer items before flushing a batch. Default: 50. */
  flushIntervalMs?: number
  /** Max items per batch before flushing immediately. Default: 50. */
  maxBatchSize?: number
  signal?: AbortSignal
}

const TIMER_SIGNAL = Symbol('batch-timer')
const ABORT_SIGNAL = Symbol('batch-abort')

/**
 * Batches high-frequency async iterable items by count or max-wait time window to reduce UI re-renders.
 * Maintains a single in-flight `iterator.next()` promise so items are never lost or double-pulled.
 */
export async function* batchAsyncIterable<T>(
  source: AsyncIterable<T>,
  options: BatchAsyncIterableOptions = {}
): AsyncGenerator<T[]> {
  const flushIntervalMs = options.flushIntervalMs ?? 50
  const maxBatchSize = Math.max(1, options.maxBatchSize ?? 50)
  const { signal } = options

  if (signal?.aborted) {
    throw new AppHttpError({ kind: 'abort', message: 'Batched stream aborted before start' })
  }

  const iterator = source[Symbol.asyncIterator]()
  let batch: T[] = []
  let batchStartTime: number | undefined
  let pendingNext: Promise<IteratorResult<T>> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  let resolveAbort: (() => void) | undefined
  const abortPromise = signal
    ? new Promise<typeof ABORT_SIGNAL>(resolve => {
        resolveAbort = () => resolve(ABORT_SIGNAL)
        if (signal.aborted) {
          resolve(ABORT_SIGNAL)
        } else {
          signal.addEventListener('abort', resolveAbort, { once: true })
        }
      })
    : null

  const clearRoundTimer = () => {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }

  const flushBatch = (): T[] => {
    const toEmit = batch
    batch = []
    batchStartTime = undefined
    return toEmit
  }

  try {
    while (true) {
      if (signal?.aborted) {
        throw new AppHttpError({ kind: 'abort', message: 'Batched stream aborted' })
      }

      if (batch.length > 0 && flushIntervalMs > 0 && batchStartTime !== undefined) {
        const remaining = flushIntervalMs - (Date.now() - batchStartTime)
        if (remaining <= 0) {
          yield flushBatch()
          continue
        }
      }

      if (!pendingNext) {
        pendingNext = iterator.next()
      }

      const racers: Array<Promise<IteratorResult<T> | typeof TIMER_SIGNAL | typeof ABORT_SIGNAL>> = [pendingNext]

      if (batch.length > 0 && flushIntervalMs > 0 && batchStartTime !== undefined) {
        const remaining = Math.max(0, flushIntervalMs - (Date.now() - batchStartTime))
        racers.push(
          new Promise<typeof TIMER_SIGNAL>(resolve => {
            timer = setTimeout(() => {
              timer = undefined
              resolve(TIMER_SIGNAL)
            }, remaining)
          })
        )
      }

      if (abortPromise) {
        racers.push(abortPromise)
      }

      let winner: IteratorResult<T> | typeof TIMER_SIGNAL | typeof ABORT_SIGNAL
      try {
        winner = await Promise.race(racers)
      } finally {
        clearRoundTimer()
      }

      if (winner === ABORT_SIGNAL) {
        throw new AppHttpError({ kind: 'abort', message: 'Batched stream aborted' })
      }

      if (winner === TIMER_SIGNAL) {
        if (batch.length > 0) {
          yield flushBatch()
        }
        continue
      }

      // `pendingNext` won — clear it before processing or yielding.
      pendingNext = null

      if (winner.done) {
        if (batch.length > 0) {
          yield flushBatch()
        }
        return
      }

      if (batch.length === 0) {
        batchStartTime = Date.now()
      }
      batch.push(winner.value)
      if (batch.length >= maxBatchSize) {
        yield flushBatch()
      }
    }
  } finally {
    clearRoundTimer()
    if (signal && resolveAbort) {
      signal.removeEventListener('abort', resolveAbort)
    }
    if (typeof iterator.return === 'function') {
      await iterator.return().catch(() => {})
    }
  }
}
