import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import type {
  LibraryChangedEventDTO,
  LibraryRuntime,
  SourceAvailabilityEventDTO,
  SyncBatchEventDTO
} from '@/services/library'
import { useLibraryStore } from '@/stores/library'

import {
  FilePreviewDTO,
  ResourceDTO,
  SourceDTO,
  SourceProbeOutcome,
  SourceProbeResultDTO
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import {
  ResourceKind,
  SourceType
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import { createLibraryEventSync, type LibraryEventSyncOptions } from '../library-event-sync'

function createResource(id: string, title = `Resource ${id}`, available = true): ResourceDTO {
  return ResourceDTO.createFrom({
    id,
    title,
    note: '',
    kind: ResourceKind.ResourceKindDocument,
    created_at: 1712000000,
    updated_at: 1712000000,
    available,
    sources: [
      SourceDTO.createFrom({
        id: `src-${id}`,
        resource_id: id,
        type: SourceType.SourceTypeFile,
        location: `/tmp/${id}.md`,
        display_name: `${id}.md`,
        available,
        is_preferred: true,
        order_index: 0,
        created_at: 1712000000,
        updated_at: 1712000000
      })
    ],
    tags: []
  })
}

function createHarness(
  store: ReturnType<typeof useLibraryStore>,
  overrides: {
    isAvailable?: boolean
    list?: LibraryRuntime['resources']['list']
    options?: Partial<LibraryEventSyncOptions>
  } = {}
) {
  let onAvailability: ((e: SourceAvailabilityEventDTO) => void) | null = null
  let onSyncBatch: ((e: SyncBatchEventDTO) => void) | null = null
  let onLibraryChanged: ((e: LibraryChangedEventDTO) => void) | null = null
  const stopAvailability = vi.fn<() => void>()
  const stopSyncBatch = vi.fn<() => void>()
  const stopLibraryChanged = vi.fn<() => void>()

  const list = vi.fn<LibraryRuntime['resources']['list']>(overrides.list ?? (async () => []))
  const getByIds = vi.fn<LibraryRuntime['resources']['getByIds']>(async () => [])

  const runtime: LibraryRuntime = {
    isAvailable: overrides.isAvailable ?? true,
    resources: {
      list,
      get: async () => createResource('r1'),
      getByIds,
      create: async () => createResource('r1'),
      createMany: async () => [],
      cancelBatch: async () => {},
      updateTitle: async () => createResource('r1'),
      updateNote: async () => createResource('r1'),
      remove: async () => {},
      removeMany: async () => ({ deleted_ids: [], failed_ids: [], failed_items: [] }),
      setTags: async () => createResource('r1'),
      findLocationMatches: async () => [],
      expandImportEntries: async () => ({ files: [], folders: 0 }),
      prepareFilePreview: async () => FilePreviewDTO.createFrom({}),
      releaseFilePreview: async () => {}
    },
    sources: fromPartial<LibraryRuntime['sources']>({
      refreshSource: async () => createResource('r1'),
      replaceResourceSource: async () => ({ resource: createResource('r1'), conflicts: [], displaced_resources: [] }),
      replaceScannedFile: async () => createResource('r1'),
      probeOnOpen: async () =>
        SourceProbeResultDTO.createFrom({ outcome: SourceProbeOutcome.SourceProbeOutcomeAvailable, message: '' })
    }),
    sync: fromPartial<LibraryRuntime['sync']>({}),
    media: { saveThumbnail: async () => {} },
    events: {
      onFilesDropped: () => () => {},
      onURLsDropped: () => () => {},
      onSourceAvailability: listener => {
        onAvailability = listener
        return stopAvailability
      },
      onPreviewRevoked: () => () => {},
      onResourceBatchProgress: () => () => {},
      onSyncBatchApplied: listener => {
        onSyncBatch = listener
        return stopSyncBatch
      },
      onLibraryChanged: listener => {
        onLibraryChanged = listener
        return stopLibraryChanged
      },
      onSyncFolderChanged: () => () => {}
    },
    system: fromPartial<LibraryRuntime['system']>({})
  }

  const reportError = vi.fn<(cause: unknown, fallback?: string) => void>()
  const sync = createLibraryEventSync(runtime, store, { reportError, ...overrides.options })

  return {
    runtime,
    store,
    sync,
    list,
    getByIds,
    reportError,
    stopAvailability,
    stopSyncBatch,
    stopLibraryChanged,
    emitAvailability: (e: SourceAvailabilityEventDTO) => onAvailability?.(e),
    emitSyncBatch: (e: SyncBatchEventDTO) => onSyncBatch?.(e),
    emitLibraryChanged: (e: LibraryChangedEventDTO) => onLibraryChanged?.(e)
  }
}

describe('createLibraryEventSync', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('无 Wails bridge 时清空资源并跳过 list 调用；可用时加载并收敛 isLoading', async () => {
    const unavailable = createHarness(useLibraryStore(), { isAvailable: false })
    await unavailable.sync.loadResources()
    expect(unavailable.store.resources).toEqual([])
    expect(unavailable.store.hasLoaded).toBe(true)
    expect(unavailable.list).not.toHaveBeenCalled()
    expect(unavailable.sync.isLoading.value).toBe(false)
    unavailable.sync.dispose()

    const available = createHarness(useLibraryStore(), { list: async () => [createResource('r1')] })
    await available.sync.loadResources()
    expect(available.store.resources.map(r => r.id)).toEqual(['r1'])
    expect(available.sync.isLoading.value).toBe(false)
    available.sync.dispose()
  })

  it('loadResources 失败时上报错误、收敛 isLoading 并继续抛出', async () => {
    const h = createHarness(useLibraryStore(), {
      list: async () => {
        throw new Error('列表读取失败')
      }
    })
    await expect(h.sync.loadResources()).rejects.toThrow('列表读取失败')
    expect(h.reportError).toHaveBeenCalledWith(expect.objectContaining({ message: '列表读取失败' }))
    expect(h.sync.isLoading.value).toBe(false)
    h.sync.dispose()
  })

  it('首屏加载在途期间收到三类事件（含 onSourceAvailability）时门控置脏位，落定后补跑受控全量刷新', async () => {
    let releaseFirst!: (resources: ResourceDTO[]) => void
    const firstList = new Promise<ResourceDTO[]>(resolve => {
      releaseFirst = resolve
    })
    const h = createHarness(useLibraryStore())
    h.list.mockImplementationOnce(() => firstList)
    h.list.mockResolvedValueOnce([createResource('r1', 'Fresh After Availability', false)])

    const loading = h.sync.loadResources()
    expect(h.sync.isLoading.value).toBe(true)

    // 首屏未落定时到达 onSourceAvailability -> 不在空表 no-op 丢失，而是置脏位待补刷
    h.emitAvailability({
      source_id: 'src-r1',
      resource_id: 'r1',
      type: SourceType.SourceTypeFile,
      available: false,
      size_bytes: null,
      changed_at: 1712000001
    })
    // 同时到达同步批次事件 -> 也不向空表发 getByIds
    h.emitSyncBatch({
      folder_id: 'f1',
      added_ids: ['r2'],
      updated_ids: [],
      removed_ids: [],
      full_reload: false
    })
    expect(h.getByIds).not.toHaveBeenCalled()

    releaseFirst([createResource('r1', 'Stale Snapshot', true)])
    await loading
    await Promise.resolve()
    await Promise.resolve()

    expect(h.list).toHaveBeenCalledTimes(2)
    expect(h.store.resources[0]?.title).toBe('Fresh After Availability')
    expect(h.store.resources[0]?.available).toBe(false)
    h.sync.dispose()
  })

  it('首屏加载失败且在途期间收到事件时触发尽力而为补刷；补刷若也失败则经 reportError 上报', async () => {
    let rejectFirst!: (reason?: unknown) => void
    const firstList = new Promise<ResourceDTO[]>((_resolve, reject) => {
      rejectFirst = reject
    })
    const h = createHarness(useLibraryStore())
    h.list.mockImplementationOnce(() => firstList)
    h.list.mockRejectedValueOnce(new Error('补刷依然失败'))

    const loading = h.sync.loadResources()
    h.emitLibraryChanged({ scope: 'resources', resource_ids: ['r1'], origin: 'mcp' })

    rejectFirst(new Error('首屏瞬时失败'))
    await expect(loading).rejects.toThrow('首屏瞬时失败')
    await vi.waitFor(() => expect(h.list).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => expect(h.reportError).toHaveBeenCalledTimes(2))
    expect(h.reportError).toHaveBeenNthCalledWith(1, expect.objectContaining({ message: '首屏瞬时失败' }))
    expect(h.reportError).toHaveBeenNthCalledWith(2, expect.objectContaining({ message: '补刷依然失败' }))
    h.sync.dispose()
  })

  it('首屏落定后非 gui 的 onLibraryChanged 经防抖触发全量刷新并更新 store', async () => {
    vi.useFakeTimers()
    try {
      const h = createHarness(useLibraryStore())
      h.list.mockResolvedValueOnce([createResource('r1', 'Initial', true)])
      h.list.mockResolvedValueOnce([createResource('r1', 'Updated By MCP', true)])

      await h.sync.loadResources()
      expect(h.store.resources[0]?.title).toBe('Initial')

      h.emitLibraryChanged({ scope: 'resources', resource_ids: ['r1'], origin: 'mcp' })
      await vi.runAllTimersAsync()

      expect(h.list).toHaveBeenCalledTimes(2)
      expect(h.store.resources[0]?.title).toBe('Updated By MCP')
      h.sync.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('首屏落定后 onSourceAvailability 直接更新 store 而不触发全量 list 刷新', async () => {
    const h = createHarness(useLibraryStore(), { list: async () => [createResource('r1', 'Alpha', true)] })
    await h.sync.loadResources()
    expect(h.list).toHaveBeenCalledTimes(1)

    h.emitAvailability({
      source_id: 'src-r1',
      resource_id: 'r1',
      type: SourceType.SourceTypeFile,
      available: false,
      size_bytes: null,
      changed_at: 1712000002
    })

    expect(h.store.resources[0]?.available).toBe(false)
    expect(h.list).toHaveBeenCalledTimes(1)
    h.sync.dispose()
  })

  it('dispose 释放全部三类事件监听', () => {
    const h = createHarness(useLibraryStore())
    h.sync.dispose()
    expect(h.stopAvailability).toHaveBeenCalledOnce()
    expect(h.stopSyncBatch).toHaveBeenCalledOnce()
    expect(h.stopLibraryChanged).toHaveBeenCalledOnce()
  })
})
