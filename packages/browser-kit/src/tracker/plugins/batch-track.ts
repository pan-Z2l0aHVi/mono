// 扩展 core track(data) 为 track(data, batchDelay?)，支持聚合上报
// batchDelay <= 0 时跳过批处理，直接逐条上报
import { defineBatchQueue, definePlugin, safeCall } from '@greypan/js-kit'

import type { FlushCapability, TrackCapability } from '../capabilities'
import { getTrackerInternals, type TrackHandler } from '../internal'

export type BatchDropReason = 'unserializable' | 'oversized'

export interface BatchTrackOptions {
  defaultBatchDelay?: number
  /**
   * 单个分片（单次传输）目标上限（KB）。上限的绝对值取决于 transport：默认 beaconTransport 受
   * sendBeacon / fetch keepalive 的 64KB 约束；更换 transport 时按其承载能力调整。
   */
  maxChunkKB?: number
  /** 单个分片最大条数（默认 2000）。 */
  maxChunkItems?: number
  /** 单条数据超过 maxChunkKB 时是否丢弃；默认 false（仍 best-effort 投递）。 */
  dropOversized?: boolean
  /** 条目因无法序列化或（开启 dropOversized 时）超限被丢弃时的回调。 */
  onDrop?: (item: object, reason: BatchDropReason, error?: unknown) => void
}

const DEFAULT_BATCH_DELAY = 500
const DEFAULT_MAX_CHUNK_KB = 64
const DEFAULT_MAX_CHUNK_ITEMS = 2000
const MAX_TIMER_DELAY_MS = 2_147_483_647

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null

function utf8ByteLength(value: string): number {
  if (textEncoder) return textEncoder.encode(value).byteLength
  return new Blob([value]).size
}

function normalizePositiveFinite(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

function normalizeDelay(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  if (value <= 0) return value
  return Math.min(value, MAX_TIMER_DELAY_MS)
}

function normalizeMaxChunkItems(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_MAX_CHUNK_ITEMS
  return Math.max(1, Math.floor(value))
}

interface SizedItem {
  item: object
  bytes: number
}

export function defineBatchTrack(options?: BatchTrackOptions) {
  return definePlugin((ctx: TrackCapability & FlushCapability) => {
    const defaultBatchDelay = normalizeDelay(options?.defaultBatchDelay, DEFAULT_BATCH_DELAY)
    const maxChunkKB = normalizePositiveFinite(options?.maxChunkKB, DEFAULT_MAX_CHUNK_KB)
    const maxChunkBytes = maxChunkKB * 1024
    const maxChunkItems = normalizeMaxChunkItems(options?.maxChunkItems)
    const dropOversized = options?.dropOversized ?? false
    const onDrop = options?.onDrop

    const internals = getTrackerInternals(ctx)
    const transform = internals?.transform ?? ((data: object) => data)

    function dropItem(item: object, reason: BatchDropReason, error?: unknown) {
      if (onDrop) {
        safeCall(() => onDrop(item, reason, error))
        return
      }
      try {
        if (error !== undefined) console.warn(error, `[batch-track] 已丢弃事件（${reason}）`)
        else console.warn(`[batch-track] 已丢弃事件（${reason}）`, item)
      } catch {
        // console 被宿主替换时不能让分片路径抛错。
      }
    }

    let nextTrack: TrackHandler = (data: object | object[]) => ctx.track(data)

    function splitChunk(chunk: object[]) {
      const mid = Math.floor(chunk.length / 2)
      emitChunk(chunk.slice(0, mid))
      emitChunk(chunk.slice(mid))
    }

    function emitChunk(chunk: object[]) {
      if (chunk.length === 0) return

      let envelopeBytes: number
      try {
        const transformed = transform(chunk)
        // 默认恒等 transform：切分阶段已精确校验 JSON 数组字节数，无需重复序列化。
        if (transformed === chunk) {
          nextTrack(chunk)
          return
        }
        const serialized = JSON.stringify(transformed)
        if (serialized === undefined) throw new TypeError('Transformed batch serialized to undefined')
        envelopeBytes = utf8ByteLength(serialized)
      } catch (error) {
        if (chunk.length === 1) {
          dropItem(chunk[0], 'unserializable', error)
          return
        }
        splitChunk(chunk)
        return
      }

      if (envelopeBytes > maxChunkBytes) {
        if (chunk.length === 1) {
          if (dropOversized) {
            dropItem(chunk[0], 'oversized')
            return
          }
          nextTrack(chunk)
          return
        }
        splitChunk(chunk)
        return
      }

      nextTrack(chunk)
    }

    function sliceTrack(dataList: readonly object[]) {
      if (dataList.length === 0) return

      // O(N) 单条预序列化：隔离循环引用/BigInt 等脏条目，避免整批失败。
      const sizedItems: SizedItem[] = []
      for (const item of dataList) {
        let serialized: string | undefined
        try {
          serialized = JSON.stringify(item)
        } catch (error) {
          dropItem(item, 'unserializable', error)
          continue
        }
        if (serialized === undefined) {
          dropItem(item, 'unserializable')
          continue
        }

        const bytes = utf8ByteLength(serialized)
        if (dropOversized && 2 + bytes > maxChunkBytes) {
          dropItem(item, 'oversized')
          continue
        }

        sizedItems.push({ item, bytes })
      }

      if (sizedItems.length === 0) return

      // 线性按 maxChunkItems 与 2 + sum(itemBytes) + (count - 1) <= maxChunkBytes 切分。
      let chunk: object[] = []
      let chunkBytes = 2

      for (const { item, bytes } of sizedItems) {
        const addedBytes = chunk.length === 0 ? bytes : bytes + 1
        if (chunk.length > 0 && (chunk.length >= maxChunkItems || chunkBytes + addedBytes > maxChunkBytes)) {
          emitChunk(chunk)
          chunk = [item]
          chunkBytes = 2 + bytes
        } else {
          chunk.push(item)
          chunkBytes += addedBytes
        }
      }

      if (chunk.length > 0) emitChunk(chunk)
    }

    const batchQueue = defineBatchQueue<object>({
      mode: 'void',
      schedule: { kind: 'delay', ms: defaultBatchDelay > 0 ? defaultBatchDelay : DEFAULT_BATCH_DELAY },
      maxBatchSize: null,
      onBatch: sliceTrack
    }).make()

    function runTrack(data: object | object[], batchDelay = defaultBatchDelay) {
      if (!data) return
      const delay = normalizeDelay(batchDelay, defaultBatchDelay)
      if (delay <= 0) {
        nextTrack(data)
        return
      }
      batchQueue.enqueue(data, { schedule: { kind: 'delay', ms: delay } })
    }

    if (internals) {
      internals.wrapTrack(next => {
        nextTrack = next
        return runTrack
      })
      internals.wrapFlush(next => () => {
        void batchQueue.flush()
        return next()
      })
      internals.onStop(() => {
        void batchQueue.flush()
      })

      return {
        track(data: object, batchDelay = defaultBatchDelay) {
          internals.dispatchTrack(data, batchDelay)
        },
        flush: () => ctx.flush()
      }
    }

    return {
      track(data: object, batchDelay = defaultBatchDelay) {
        runTrack(data, batchDelay)
      },
      flush() {
        void batchQueue.flush()
        return ctx.flush()
      }
    }
  })
}
