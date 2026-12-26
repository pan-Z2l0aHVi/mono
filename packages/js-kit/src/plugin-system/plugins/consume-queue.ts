import { definePlugin } from '../core'
import { createSingleQueueCore } from '../internal/single-queue-core'
import type { SingleQueueController, SingleQueueOptions } from '../internal/single-queue-core'

export type { SingleQueueConsumeResult, SingleQueueController, SingleQueueOptions } from '../internal/single-queue-core'

/**
 * 定义“交付即消费”的单条 FIFO 队列。
 *
 * 调用 `onConsume` 后条目立即视为完成，不等待它返回的 Promise；若 Promise rejection，
 * 只通过 `onConsumeError` 观察，不会把条目重新放回队列。
 */
export function defineConsumeQueue<T>(options: SingleQueueOptions<T>) {
  return definePlugin<SingleQueueController<T>, object>(() => createSingleQueueCore({ ...options, mode: 'consume' }))
}
