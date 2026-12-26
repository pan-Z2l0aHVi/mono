import { definePlugin } from '../core'
import { createSingleQueueCore } from '../internal/single-queue-core'
import type { SingleQueueController, SingleQueueOptions } from '../internal/single-queue-core'

/**
 * 定义“消费者 fulfilled 后才确认”的单条 FIFO 队列。
 *
 * 消费者 rejection 会保留当前条目并继续处理后续条目；显式 `resume()` 或 `flush()`
 * 才会再次尝试 failed 条目。
 */
export function defineAckQueue<T>(options: SingleQueueOptions<T>) {
  return definePlugin<SingleQueueController<T>, object>(() => createSingleQueueCore({ ...options, mode: 'ack' }))
}
