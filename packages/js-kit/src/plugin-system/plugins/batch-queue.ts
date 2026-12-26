import { definePlugin, type Plugin } from '../core'
import {
  createBatchQueueCore,
  type BatchCoreOptions,
  type BatchQueueController,
  type BatchQueueOptions,
  type BatchVoidQueueController,
  type BatchVoidQueueOptions
} from '../internal/batch-queue-core'

export type {
  BatchEnqueueOptions,
  BatchQueueController,
  BatchQueueOptions,
  BatchSchedule,
  BatchVoidQueueController,
  BatchVoidQueueOptions
} from '../internal/batch-queue-core'

/**
 * 定义批量队列：同一调度窗口内的条目合并为一次 `onBatch` 调用。
 *
 * result 模式按输入顺序把结果回填给每个 `enqueue` 返回的 Promise；
 * void 模式用于 fire-and-forget，`enqueue` 返回 `void`，错误交给 `onBatchError`。
 */
export function defineBatchQueue<T, R>(options: BatchQueueOptions<T, R>): Plugin<BatchQueueController<T, R>, object>
export function defineBatchQueue<T>(options: BatchVoidQueueOptions<T>): Plugin<BatchVoidQueueController<T>, object>
export function defineBatchQueue<T, R>(options: BatchQueueOptions<T, R> | BatchVoidQueueOptions<T>) {
  return definePlugin<BatchQueueController<T, R> | BatchVoidQueueController<T>, object>(() =>
    createBatchQueueCore<T, R>(options as BatchCoreOptions<T, R>)
  )
}
