import { describe, expect, it, vi } from 'vite-plus/test'

import type { ResourceDTO } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import { IngestionOrigin } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import { createSyncBatchConsumer } from '../sync-batch-consumer'

function fakeResource(id: string): ResourceDTO {
  return {
    id,
    title: `Res ${id}`,
    manual: false,
    ingestion_origin: IngestionOrigin.IngestionOriginSyncFolder,
    note: '',
    created_at: 1,
    updated_at: 1,
    sources: [],
    tags: []
  }
}

describe('createSyncBatchConsumer', () => {
  it('合并在途期间的增量事件，且删除优先剥离同 ID 待拉取项', async () => {
    let resolveFirst!: (items: ResourceDTO[]) => void
    const fetchByIds = vi
      .fn<(ids: string[]) => Promise<ResourceDTO[]>>()
      .mockImplementationOnce(
        () =>
          new Promise<ResourceDTO[]>(resolve => {
            resolveFirst = resolve
          })
      )
      .mockImplementation(async ids => ids.map(fakeResource))

    const applyUpsert = vi.fn<(items: ResourceDTO[]) => void>()
    const applyRemove = vi.fn<(ids: string[]) => void>()
    const applyAll = vi.fn<(items: ResourceDTO[]) => void>()

    const consumer = createSyncBatchConsumer({
      fetchByIds,
      fetchAll: vi.fn<() => Promise<ResourceDTO[]>>(async () => []),
      applyUpsert,
      applyRemove,
      applyAll
    })

    // 第一批触发在途 fetchByIds(['r1'])
    consumer.enqueue({
      folder_id: 'f1',
      added_ids: ['r1'],
      updated_ids: [],
      removed_ids: [],
      full_reload: false
    })

    // 在途期间连续到达：新增 r2、删除 r2（应剥离 r2 的待拉取）、删除 r1（应剥离第一批回包里的 r1）
    consumer.enqueue({
      folder_id: 'f1',
      added_ids: ['r2', 'r3'],
      updated_ids: [],
      removed_ids: [],
      full_reload: false
    })
    consumer.enqueue({
      folder_id: 'f1',
      added_ids: [],
      updated_ids: [],
      removed_ids: ['r2', 'r1'],
      full_reload: false
    })

    resolveFirst([fakeResource('r1')])
    await consumer.whenIdle()

    // r1 在回包前已收到删除事件，不应写回
    expect(applyUpsert).toHaveBeenCalledTimes(1)
    expect(applyUpsert).toHaveBeenCalledWith([fakeResource('r3')])
    expect(applyRemove).toHaveBeenCalledWith(['r2', 'r1'])
    expect(fetchByIds).toHaveBeenNthCalledWith(1, ['r1'])
    expect(fetchByIds).toHaveBeenNthCalledWith(2, ['r3'])
  })

  it('full_reload 清空局部集合并只走整表刷新', async () => {
    const fetchByIds = vi.fn<(ids: string[]) => Promise<ResourceDTO[]>>(async () => [])
    const fetchAll = vi.fn<() => Promise<ResourceDTO[]>>(async () => [fakeResource('all-1')])
    const applyAll = vi.fn<(items: ResourceDTO[]) => void>()

    const consumer = createSyncBatchConsumer({
      fetchByIds,
      fetchAll,
      applyUpsert: vi.fn<(items: ResourceDTO[]) => void>(),
      applyRemove: vi.fn<(ids: string[]) => void>(),
      applyAll
    })

    consumer.enqueue({
      folder_id: 'f1',
      added_ids: ['r1'],
      updated_ids: [],
      removed_ids: [],
      full_reload: true
    })
    await consumer.whenIdle()

    expect(fetchByIds).not.toHaveBeenCalled()
    expect(fetchAll).toHaveBeenCalledTimes(1)
    expect(applyAll).toHaveBeenCalledWith([fakeResource('all-1')])
  })
})
