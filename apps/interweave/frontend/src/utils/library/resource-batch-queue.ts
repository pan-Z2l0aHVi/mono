import { defineBatchQueue, type BatchQueueController } from '@greypan/js-kit'

import type { LibraryRuntime, RestoreSourceInputDTO, RestoreSourceResultDTO } from '@/services/library'

/**
 * 删除/找回批量调度统一使用微任务：同一同步动作内入队的多个条目在微任务清空前合并为一次批量 RPC，
 * 不同用户动作之间自然隔离（不会因人为时间窗口误合并）。
 */

export interface ResourceDeleteBatchItemResult {
  id: string
  deleted: boolean
  error?: string
}

export type ResourceBatchQueueController<TItem, TResult> = BatchQueueController<TItem, TResult>

interface RuntimeBatchQueues {
  deletes: ResourceBatchQueueController<string, ResourceDeleteBatchItemResult>
  restores: ResourceBatchQueueController<RestoreSourceInputDTO, RestoreSourceResultDTO>
}

let runtimeQueues = new WeakMap<LibraryRuntime, RuntimeBatchQueues>()

export function isResourceNotFoundMessage(cause: unknown): boolean {
  const raw = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : ''
  return raw.toLowerCase().includes('resource not found')
}

function mapDeleteResult(
  ids: readonly string[],
  result: Awaited<ReturnType<LibraryRuntime['resources']['removeMany']>>
): ResourceDeleteBatchItemResult[] {
  const failedErrors = new Map<string, string>()
  for (const item of result.failed_items) failedErrors.set(item.id, item.error)
  const failed = new Set(result.failed_ids)
  const deleted = new Set(result.deleted_ids)
  return ids.map(id => {
    const failureMessage = failedErrors.get(id)
    if (failed.has(id) || failureMessage !== undefined) {
      if (isResourceNotFoundMessage(failureMessage)) return { id, deleted: true }
      return { id, deleted: false, error: failureMessage || '删除资源失败' }
    }
    if (!deleted.has(id)) {
      return { id, deleted: false, error: '删除资源失败' }
    }
    return { id, deleted: true }
  })
}

function mapRestoreResults(
  inputs: readonly RestoreSourceInputDTO[],
  results: readonly RestoreSourceResultDTO[]
): RestoreSourceResultDTO[] {
  const byIndex = new Map<number, RestoreSourceResultDTO>()
  results.forEach((item, position) => {
    const index = typeof item?.index === 'number' ? item.index : position
    byIndex.set(index, item)
  })
  return inputs.map((_input, index) => {
    const item = byIndex.get(index) ?? results[index]
    if (!item) {
      return { index, error: '批量找回未返回结果' }
    }
    if (item.index === index) return item
    return {
      index,
      ...(item.result ? { result: item.result } : {}),
      ...(item.error ? { error: item.error } : {})
    }
  })
}

function createDeleteQueue(
  runtime: LibraryRuntime
): ResourceBatchQueueController<string, ResourceDeleteBatchItemResult> {
  return defineBatchQueue<string, ResourceDeleteBatchItemResult>({
    mode: 'result',
    schedule: { kind: 'microtask' },
    maxBatchSize: null,
    onBatch: async ids => mapDeleteResult(ids, await runtime.resources.removeMany([...ids]))
  }).make()
}

function createRestoreQueue(
  runtime: LibraryRuntime
): ResourceBatchQueueController<RestoreSourceInputDTO, RestoreSourceResultDTO> {
  return defineBatchQueue<RestoreSourceInputDTO, RestoreSourceResultDTO>({
    mode: 'result',
    schedule: { kind: 'microtask' },
    maxBatchSize: null,
    onBatch: async inputs => mapRestoreResults(inputs, await runtime.sources.restoreSources([...inputs]))
  }).make()
}

function getRuntimeQueues(runtime: LibraryRuntime): RuntimeBatchQueues {
  let queues = runtimeQueues.get(runtime)
  if (!queues) {
    queues = {
      deletes: createDeleteQueue(runtime),
      restores: createRestoreQueue(runtime)
    }
    runtimeQueues.set(runtime, queues)
  }
  return queues
}

export function getResourceDeleteBatchQueue(
  runtime: LibraryRuntime
): ResourceBatchQueueController<string, ResourceDeleteBatchItemResult> {
  return getRuntimeQueues(runtime).deletes
}

export function getResourceRestoreBatchQueue(
  runtime: LibraryRuntime
): ResourceBatchQueueController<RestoreSourceInputDTO, RestoreSourceResultDTO> {
  return getRuntimeQueues(runtime).restores
}

export function enqueueResourceDelete(
  runtime: LibraryRuntime,
  resourceId: string
): Promise<ResourceDeleteBatchItemResult> {
  return getResourceDeleteBatchQueue(runtime).enqueue(resourceId)
}

export function enqueueResourceRestore(
  runtime: LibraryRuntime,
  input: RestoreSourceInputDTO
): Promise<RestoreSourceResultDTO> {
  return getResourceRestoreBatchQueue(runtime).enqueue(input)
}

/**
 * 把一批找回输入逐项入队并在同一调度窗口内合并为一次 `restoreSources` 调用。
 * 返回结果与输入下标严格对齐，供 restore-session 按 item 结算冲突与 upsert。
 */
export async function restoreResourceSources(
  runtime: LibraryRuntime,
  inputs: RestoreSourceInputDTO[]
): Promise<RestoreSourceResultDTO[]> {
  if (inputs.length === 0) return []
  const queue = getResourceRestoreBatchQueue(runtime)
  const results = await Promise.all(inputs.map(input => queue.enqueue(input)))
  // 队列可能把并发调用合并为一次后端批量请求；后端 index 是合并批的全局下标，
  // 这里必须改回本次调用内部的局部下标，调用方才能按自己的 inputs 对齐。
  return results.map((result, index) =>
    result.index === index ? result : { index, result: result.result, error: result.error }
  )
}

/** 测试隔离 helper：丢弃所有已建立的 runtime 队列，避免跨用例共享窗口与 in-flight 状态。 */
export function resetResourceBatchQueuesForTests(): void {
  runtimeQueues = new WeakMap()
}
