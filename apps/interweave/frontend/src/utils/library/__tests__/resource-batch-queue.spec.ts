import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { LibraryRuntime, RestoreSourceInputDTO, RestoreSourceResultDTO } from '@/services/library'

import { SourceType } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import {
  getResourceDeleteBatchQueue,
  getResourceRestoreBatchQueue,
  resetResourceBatchQueuesForTests,
  restoreResourceSources
} from '../resource-batch-queue'

function createRuntime(
  overrides: {
    removeMany?: LibraryRuntime['resources']['removeMany']
    restoreSources?: LibraryRuntime['sources']['restoreSources']
  } = {}
): LibraryRuntime {
  return fromPartial<LibraryRuntime>({
    isAvailable: true,
    resources: {
      removeMany:
        overrides.removeMany ??
        (async (resourceIds: string[]) => ({ deleted_ids: [...resourceIds], failed_ids: [], failed_items: [] }))
    },
    sources: {
      restoreSources:
        overrides.restoreSources ??
        (async (inputs: RestoreSourceInputDTO[]): Promise<RestoreSourceResultDTO[]> =>
          inputs.map((_input, index) => ({ index, result: { conflicts: [], displaced_resources: [] } })))
    }
  })
}

function restoreInput(sourceId: string, location: string, snapshot?: string): RestoreSourceInputDTO {
  return {
    source_id: sourceId,
    target_type: SourceType.SourceTypeFile,
    location,
    ...(snapshot ? { snapshot } : {})
  }
}

afterEach(() => {
  resetResourceBatchQueuesForTests()
})

describe('resource delete batch queue', () => {
  it('同一同步动作内两次入队在微任务批中合并为一次 removeMany，按输入顺序回填结果', async () => {
    const removeMany = vi.fn<LibraryRuntime['resources']['removeMany']>(async resourceIds => ({
      deleted_ids: [...resourceIds],
      failed_ids: [],
      failed_items: []
    }))
    const queue = getResourceDeleteBatchQueue(createRuntime({ removeMany }))

    const first = queue.enqueue('r-1')
    const second = queue.enqueue('r-2')
    expect(removeMany).not.toHaveBeenCalled()
    const results = await Promise.all([first, second])

    expect(removeMany).toHaveBeenCalledExactlyOnceWith(['r-1', 'r-2'])
    expect(results).toEqual([
      { id: 'r-1', deleted: true },
      { id: 'r-2', deleted: true }
    ])
  })

  it('不同同步轮次的独立入队不会合并，各自发起一次 removeMany', async () => {
    const removeMany = vi.fn<LibraryRuntime['resources']['removeMany']>(async resourceIds => ({
      deleted_ids: [...resourceIds],
      failed_ids: [],
      failed_items: []
    }))
    const queue = getResourceDeleteBatchQueue(createRuntime({ removeMany }))

    const first = queue.enqueue('r-1')
    const second = queue.enqueue('r-2')
    expect(await first).toEqual({ id: 'r-1', deleted: true })
    // 模拟独立用户动作：上一批微任务已结算后再入队
    const third = queue.enqueue('r-3')
    expect(await second).toEqual({ id: 'r-2', deleted: true })
    expect(await third).toEqual({ id: 'r-3', deleted: true })

    expect(removeMany).toHaveBeenCalledTimes(2)
    expect(removeMany).toHaveBeenNthCalledWith(1, ['r-1', 'r-2'])
    expect(removeMany).toHaveBeenNthCalledWith(2, ['r-3'])
  })

  it('跨微任务才入队的请求不会合并到上一批', async () => {
    const removeMany = vi.fn<LibraryRuntime['resources']['removeMany']>(async resourceIds => ({
      deleted_ids: [...resourceIds],
      failed_ids: [],
      failed_items: []
    }))
    const queue = getResourceDeleteBatchQueue(createRuntime({ removeMany }))

    const first = queue.enqueue('r-1')
    await Promise.resolve()
    const second = queue.enqueue('r-2')
    await Promise.all([first, second])

    expect(removeMany).toHaveBeenCalledTimes(2)
    expect(removeMany).toHaveBeenNthCalledWith(1, ['r-1'])
    expect(removeMany).toHaveBeenNthCalledWith(2, ['r-2'])
  })

  it('逐项映射 failed_items 与 not-found 幂等语义，缺失明细保持失败', async () => {
    const removeMany = vi.fn<LibraryRuntime['resources']['removeMany']>(async () => ({
      deleted_ids: ['r-1'],
      failed_ids: ['r-2', 'r-gone', 'r-unknown'],
      failed_items: [
        { id: 'r-2', error: 'disk full' },
        { id: 'r-gone', error: 'resource not found' }
      ]
    }))
    const queue = getResourceDeleteBatchQueue(createRuntime({ removeMany }))

    const pending = Promise.all([
      queue.enqueue('r-1'),
      queue.enqueue('r-2'),
      queue.enqueue('r-gone'),
      queue.enqueue('r-unknown')
    ])
    await queue.flush()
    const results = await pending

    expect(removeMany).toHaveBeenCalledExactlyOnceWith(['r-1', 'r-2', 'r-gone', 'r-unknown'])
    expect(results).toEqual([
      { id: 'r-1', deleted: true },
      { id: 'r-2', deleted: false, error: 'disk full' },
      { id: 'r-gone', deleted: true },
      { id: 'r-unknown', deleted: false, error: '删除资源失败' }
    ])
  })

  it('既不在 deleted_ids 也不在失败集合中的 ID 视为失败，不误判删除成功', async () => {
    const removeMany = vi.fn<LibraryRuntime['resources']['removeMany']>(async () => ({
      deleted_ids: ['r-deleted'],
      failed_ids: [],
      failed_items: []
    }))
    const queue = getResourceDeleteBatchQueue(createRuntime({ removeMany }))

    const pending = Promise.all([queue.enqueue('r-deleted'), queue.enqueue('r-missing')])
    await queue.flush()
    const results = await pending

    expect(results).toEqual([
      { id: 'r-deleted', deleted: true },
      { id: 'r-missing', deleted: false, error: '删除资源失败' }
    ])
  })

  it('按 runtime 隔离队列，不同 runtime 各自只收到自己的批量调用', async () => {
    const firstRemoveMany = vi.fn<LibraryRuntime['resources']['removeMany']>(async resourceIds => ({
      deleted_ids: [...resourceIds],
      failed_ids: [],
      failed_items: []
    }))
    const secondRemoveMany = vi.fn<LibraryRuntime['resources']['removeMany']>(async resourceIds => ({
      deleted_ids: [...resourceIds],
      failed_ids: [],
      failed_items: []
    }))
    const firstQueue = getResourceDeleteBatchQueue(createRuntime({ removeMany: firstRemoveMany }))
    const secondQueue = getResourceDeleteBatchQueue(createRuntime({ removeMany: secondRemoveMany }))

    const first = firstQueue.enqueue('r-a')
    const second = secondQueue.enqueue('r-b')
    await Promise.all([firstQueue.flush(), secondQueue.flush()])
    await Promise.all([first, second])

    expect(firstRemoveMany).toHaveBeenCalledExactlyOnceWith(['r-a'])
    expect(secondRemoveMany).toHaveBeenCalledExactlyOnceWith(['r-b'])
  })

  it('暂停队列时入队不触发批量调用，恢复后按同一批结算', async () => {
    const removeMany = vi.fn<LibraryRuntime['resources']['removeMany']>(async resourceIds => ({
      deleted_ids: [...resourceIds],
      failed_ids: [],
      failed_items: []
    }))
    const queue = getResourceDeleteBatchQueue(createRuntime({ removeMany }))
    queue.pause()
    const first = queue.enqueue('r-1')
    await Promise.resolve()
    expect(removeMany).not.toHaveBeenCalled()

    queue.resume()
    await queue.flush()
    expect(await first).toEqual({ id: 'r-1', deleted: true })
    expect(removeMany).toHaveBeenCalledExactlyOnceWith(['r-1'])
  })
})

describe('resource restore batch queue', () => {
  it('同一同步动作内多项在微任务批中合并为一次 restoreSources，并按返回 index 对齐输入顺序', async () => {
    const inputs = [restoreInput('s-1', '/new/a.txt'), restoreInput('s-2', '/new/b.txt', 'snap-b')]
    const restoreSources = vi.fn<LibraryRuntime['sources']['restoreSources']>(async () => [
      fromPartial<RestoreSourceResultDTO>({
        index: 1,
        result: { resource: { id: 'res-b' }, conflicts: [], displaced_resources: [] }
      }),
      fromPartial<RestoreSourceResultDTO>({
        index: 0,
        result: { resource: { id: 'res-a' }, displaced_resources: [{ id: 'res-displaced' }], conflicts: [] }
      })
    ])
    const queue = getResourceRestoreBatchQueue(createRuntime({ restoreSources }))

    const first = queue.enqueue(inputs[0]!)
    const second = queue.enqueue(inputs[1]!)
    expect(restoreSources).not.toHaveBeenCalled()
    const [firstResult, secondResult] = await Promise.all([first, second])

    expect(restoreSources).toHaveBeenCalledExactlyOnceWith(inputs)
    expect(firstResult.index).toBe(0)
    expect(firstResult.result?.resource?.id).toBe('res-a')
    expect(secondResult.index).toBe(1)
    expect(secondResult.result?.resource?.id).toBe('res-b')
  })

  it('单项错误作为该入队项结果保留，不拒绝其他项', async () => {
    const restoreSources = vi.fn<LibraryRuntime['sources']['restoreSources']>(async () => [
      fromPartial<RestoreSourceResultDTO>({ index: 0, result: { resource: { id: 'res-ok' }, conflicts: [] } }),
      fromPartial<RestoreSourceResultDTO>({ index: 1, error: 'source not found' })
    ])
    const queue = getResourceRestoreBatchQueue(createRuntime({ restoreSources }))

    const pending = Promise.all([
      queue.enqueue(restoreInput('s-ok', '/new/a.txt')),
      queue.enqueue(restoreInput('s-missing', '/new/b.txt'))
    ])
    await queue.flush()
    const [okResult, errorResult] = await pending

    expect(okResult.result?.resource?.id).toBe('res-ok')
    expect(errorResult).toMatchObject({ index: 1, error: 'source not found' })
  })

  it('整批 restoreSources 拒绝时所有在途项一起失败', async () => {
    const failure = new Error('ipc down')
    const restoreSources = vi.fn<LibraryRuntime['sources']['restoreSources']>(async () => {
      throw failure
    })
    const queue = getResourceRestoreBatchQueue(createRuntime({ restoreSources }))

    const first = queue.enqueue(restoreInput('s-1', '/new/a.txt'))
    const second = queue.enqueue(restoreInput('s-2', '/new/b.txt'))
    await queue.flush()
    const settled = await Promise.allSettled([first, second])

    expect(restoreSources).toHaveBeenCalledOnce()
    expect(settled).toEqual([
      { status: 'rejected', reason: failure },
      { status: 'rejected', reason: failure }
    ])
  })

  it('restoreResourceSources 将并发批次合并为一次调用并分别按输入对齐返回', async () => {
    const restoreSources = vi.fn<LibraryRuntime['sources']['restoreSources']>(async inputs =>
      inputs.map((input, index) =>
        fromPartial<RestoreSourceResultDTO>({
          index,
          result: { resource: { id: `res-${input.source_id}` }, conflicts: [], displaced_resources: [] }
        })
      )
    )
    const runtime = createRuntime({ restoreSources })

    const first = restoreResourceSources(runtime, [restoreInput('s-1', '/new/a.txt')])
    const second = restoreResourceSources(runtime, [
      restoreInput('s-2', '/new/b.txt'),
      restoreInput('s-3', '/new/c.txt', 'snap-c')
    ])
    expect(restoreSources).not.toHaveBeenCalled()
    await getResourceRestoreBatchQueue(runtime).flush()
    const [firstResult, secondResult] = await Promise.all([first, second])

    expect(restoreSources).toHaveBeenCalledExactlyOnceWith([
      restoreInput('s-1', '/new/a.txt'),
      restoreInput('s-2', '/new/b.txt'),
      restoreInput('s-3', '/new/c.txt', 'snap-c')
    ])
    expect(firstResult.map(item => item.result?.resource?.id)).toEqual(['res-s-1'])
    expect(secondResult.map(item => item.result?.resource?.id)).toEqual(['res-s-2', 'res-s-3'])
    // 合并批按全局下标返回，restoreResourceSources 必须按每次调用局部重编号，否则调用方按 index 对齐会错配/丢失。
    expect(firstResult.map(item => item.index)).toEqual([0])
    expect(secondResult.map(item => item.index)).toEqual([0, 1])
    await expect(restoreResourceSources(runtime, [])).resolves.toEqual([])
  })
})
