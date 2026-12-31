import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { getResourceDownloadProgress, resetAllResourceDownloadProgress } from '@/composables/download-progress'
import type { LibraryRuntime } from '@/services/library'
import { toResourceView, type ResourceSourceView } from '@/stores/library'
import { getResourceDeleteBatchQueue, resetResourceBatchQueuesForTests } from '@/utils/library/resource-batch-queue'
import { clearThumbnailStateForSource } from '@/utils/library/thumbnail-state'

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
import {
  DOWNLOAD_SUCCESS_TOAST_DURATION_MS,
  useResourceActions,
  type ResourceActionsNotifier,
  type ResourceActionsSuccessOptions
} from '../use-resource-actions'

vi.mock('@/utils/library/thumbnail-state', () => ({
  clearThumbnailStateForSource: vi.fn<(sourceId: string) => void>()
}))

function createResource(overrides: Partial<ResourceDTO> = {}): ResourceDTO {
  return ResourceDTO.createFrom({
    id: 'resource-inline',
    title: 'Inline resource',
    note: '',
    kind: ResourceKind.ResourceKindDocument,
    created_at: 1712000000,
    updated_at: 1712000000,
    available: true,
    sources: [
      SourceDTO.createFrom({
        id: 'source-inline',
        resource_id: 'resource-inline',
        type: SourceType.SourceTypeFile,
        location: '/Users/demo/notes.md',
        display_name: 'notes.md',
        available: true,
        is_preferred: true,
        order_index: 0,
        created_at: 1712000000,
        updated_at: 1712000000
      })
    ],
    tags: [],
    ...overrides
  })
}

function createRuntime(
  overrides: {
    isAvailable?: boolean
    resources?: Partial<LibraryRuntime['resources']>
    sources?: Partial<LibraryRuntime['sources']>
    media?: Partial<LibraryRuntime['media']>
    events?: Partial<LibraryRuntime['events']>
    system?: Partial<LibraryRuntime['system']>
  } = {}
): LibraryRuntime {
  return {
    isAvailable: overrides.isAvailable ?? true,
    resources: {
      list: async () => [],
      get: async () => createResource(),
      getByIds: async () => [],
      create: async () => createResource(),
      createMany: async () => [],
      cancelBatch: async () => {},
      updateTitle: async () => createResource(),
      updateNote: async () => createResource(),
      remove: async () => {},
      removeMany: async () => ({ deleted_ids: [], failed_ids: [], failed_items: [] }),
      setTags: async () => createResource(),
      findLocationMatches: async () => [],
      expandImportEntries: async () => ({ files: [], folders: 0 }),
      prepareFilePreview: async () => FilePreviewDTO.createFrom({}),
      releaseFilePreview: async () => {},
      ...overrides.resources
    },
    sources: fromPartial<LibraryRuntime['sources']>({
      refreshSource: async () => createResource(),
      replaceResourceSource: async () => ({ resource: createResource(), conflicts: [], displaced_resources: [] }),
      replaceScannedFile: async () => createResource(),
      startRecoveryScan: async () => 'scan-1',
      pollRecoveryScan: async () => ({
        status: 'done',
        scanned_files: 0,
        matched_count: 0,
        matches: [],
        error: ''
      }),
      cancelRecoveryScan: async () => {},
      discardRecoveryScan: async () => {},
      probeOnOpen: async () =>
        SourceProbeResultDTO.createFrom({ outcome: SourceProbeOutcome.SourceProbeOutcomeAvailable, message: '' }),
      ...overrides.sources
    }),
    sync: fromPartial<LibraryRuntime['sync']>({}),
    media: {
      saveThumbnail: async () => {},
      ...overrides.media
    },
    events: {
      onFilesDropped: () => () => {},
      onURLsDropped: () => () => {},
      onSourceAvailability: () => () => {},
      onPreviewRevoked: () => () => {},
      onResourceBatchProgress: () => () => {},
      onSyncBatchApplied: () => () => {},
      onLibraryChanged: () => () => {},
      onSyncFolderChanged: () => () => {},
      onDownloadProgress: () => () => {},
      ...overrides.events
    },
    system: {
      chooseFilePaths: async () => [],
      chooseFilesOnly: async () => [],
      chooseDirectories: async () => [],
      chooseFilePath: async () => null,
      chooseDirectory: async () => null,
      getClipboardFilePaths: async () => [],
      writeClipboardFilePath: async () => {},
      readClipboardText: async () => '',
      readClipboardContent: async () => ({ text: '', html: '' }),
      writeClipboardText: async () => {},
      defaultOpenWith: async () => '',
      defaultOpenWithIcon: async () => null,
      fileManagerIcon: async () => null,
      openExternal: async () => {},
      showInFileManager: async () => {},
      setWallpaper: async () => {},
      chooseSavePath: async () => null,
      downloadURLToPath: async (_url, destinationPath) => destinationPath,
      ...overrides.system
    }
  }
}

function createNotifier(): ResourceActionsNotifier & {
  error: ReturnType<typeof vi.fn<(message: string) => void>>
  success: ReturnType<typeof vi.fn<(message: string, options?: ResourceActionsSuccessOptions) => void>>
  warning: ReturnType<typeof vi.fn<(message: string, detail?: string) => void>>
} {
  return {
    error: vi.fn<(message: string) => void>(),
    success: vi.fn<(message: string, options?: ResourceActionsSuccessOptions) => void>(),
    warning: vi.fn<(message: string, detail?: string) => void>()
  }
}

afterEach(() => {
  vi.clearAllMocks()
  resetResourceBatchQueuesForTests()
})

describe('useResourceActions', () => {
  const THUMBNAIL_URL = '/resource-thumbnail/source-inline'

  it('缩略图回填：同一地址的并发捕获只在第一个在途请求里上传，结束后释放去重槽', async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => {
      release = resolve
    })
    const saveThumbnail = vi.fn<LibraryRuntime['media']['saveThumbnail']>(async () => {
      await gate
    })
    const notifier = createNotifier()
    const actions = useResourceActions(createRuntime({ media: { saveThumbnail } }), { notifier })

    const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' })
    const first = actions.saveSourceThumbnail(THUMBNAIL_URL, blob)
    const second = actions.saveSourceThumbnail(THUMBNAIL_URL, blob)
    expect(second).toBe(first)

    release()
    await expect(Promise.all([first, second])).resolves.toEqual([true, true])
    expect(saveThumbnail).toHaveBeenCalledExactlyOnceWith(THUMBNAIL_URL, blob)

    await expect(actions.saveSourceThumbnail(THUMBNAIL_URL, blob)).resolves.toBe(true)
    expect(saveThumbnail).toHaveBeenCalledTimes(2)
  })

  it('缩略图回填失败返回 false 并释放去重槽，不触发错误上报', async () => {
    const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' })
    const saveThumbnail = vi.fn<LibraryRuntime['media']['saveThumbnail']>(async () => {
      throw new Error('disk full')
    })
    const notifier = createNotifier()
    const actions = useResourceActions(createRuntime({ media: { saveThumbnail } }), { notifier })

    await expect(actions.saveSourceThumbnail(THUMBNAIL_URL, blob)).resolves.toBe(false)
    expect(notifier.error).not.toHaveBeenCalled()
    await expect(actions.saveSourceThumbnail(THUMBNAIL_URL, blob)).resolves.toBe(false)
    expect(saveThumbnail).toHaveBeenCalledTimes(2)
  })

  it('probeURLSourceOnOpen：仅对不可用 URL 发起探测，available 返回最新 DTO，inconclusive 上报提示并返回 null', async () => {
    const recovered = createResource({ id: 'res-url' })
    const probeOnOpen = vi.fn<LibraryRuntime['sources']['probeOnOpen']>()
    const notifier = createNotifier()
    const actions = useResourceActions(createRuntime({ sources: { probeOnOpen } }), { notifier })

    const baseSrc = toResourceView(createResource()).preferred!
    const fileSrc: ResourceSourceView = {
      ...baseSrc,
      id: 's-file',
      type: 'file',
      location: '/a.md',
      available: false
    }
    const okUrlSrc: ResourceSourceView = {
      ...fileSrc,
      id: 's-url-ok',
      type: 'url',
      location: 'https://example.com',
      available: true
    }
    const deadUrlSrc: ResourceSourceView = { ...okUrlSrc, id: 's-url-dead', available: false }

    expect(await actions.probeURLSourceOnOpen(null)).toBeNull()
    expect(await actions.probeURLSourceOnOpen(fileSrc)).toBeNull()
    expect(await actions.probeURLSourceOnOpen(okUrlSrc)).toBeNull()
    expect(probeOnOpen).not.toHaveBeenCalled()

    probeOnOpen.mockResolvedValueOnce(
      SourceProbeResultDTO.createFrom({
        outcome: SourceProbeOutcome.SourceProbeOutcomeAvailable,
        message: '',
        resource: recovered
      })
    )
    expect(await actions.probeURLSourceOnOpen(deadUrlSrc)).toEqual(recovered)
    expect(probeOnOpen).toHaveBeenCalledWith('s-url-dead')
    expect(notifier.error).not.toHaveBeenCalled()

    probeOnOpen.mockResolvedValueOnce(
      SourceProbeResultDTO.createFrom({
        outcome: SourceProbeOutcome.SourceProbeOutcomeInconclusive,
        message: 'DNS 超时'
      })
    )
    expect(await actions.probeURLSourceOnOpen(deadUrlSrc)).toBeNull()
    expect(notifier.error).toHaveBeenCalledWith('DNS 超时')

    // 已可用来源只为补齐媒体字段探测时，inconclusive 是 best-effort，不再重复弹告警。
    probeOnOpen.mockResolvedValueOnce(
      SourceProbeResultDTO.createFrom({
        outcome: SourceProbeOutcome.SourceProbeOutcomeInconclusive,
        message: ''
      })
    )
    const incompleteAudio: ResourceSourceView = { ...okUrlSrc, id: 's-url-audio', durationMs: 0 }
    expect(await actions.probeURLSourceOnOpen(incompleteAudio, ResourceKind.ResourceKindAudio)).toBeNull()
    expect(probeOnOpen).toHaveBeenLastCalledWith('s-url-audio')
    expect(notifier.error).toHaveBeenCalledTimes(1)
  })

  it('probeURLSourceOnPlaybackError：并发合并、按结论区分短/长冷却且静默不弹错', async () => {
    vi.useFakeTimers()
    try {
      const markedDead = createResource({ id: 'res-video-dead' })
      let resolveProbe: ((value: SourceProbeResultDTO) => void) | null = null
      const probeOnOpen = vi.fn<LibraryRuntime['sources']['probeOnOpen']>()
      const notifier = createNotifier()
      const actions = useResourceActions(createRuntime({ sources: { probeOnOpen } }), { notifier })

      const baseSrc = toResourceView(createResource()).preferred!
      const fileSrc: ResourceSourceView = { ...baseSrc, id: 's-file', type: 'file', available: true }
      const deadUrlSrc: ResourceSourceView = {
        ...baseSrc,
        id: 's-url-dead',
        type: 'url',
        location: 'https://cdn.example.com/dead.mp4',
        available: false
      }
      const okUrlSrc: ResourceSourceView = {
        ...deadUrlSrc,
        id: 's-url-live',
        location: 'https://cdn.example.com/live.mp4',
        available: true
      }

      // 非 URL 或已标记不可用不重复触发
      expect(await actions.probeURLSourceOnPlaybackError(null)).toBeNull()
      expect(await actions.probeURLSourceOnPlaybackError(fileSrc)).toBeNull()
      expect(await actions.probeURLSourceOnPlaybackError(deadUrlSrc)).toBeNull()
      expect(probeOnOpen).not.toHaveBeenCalled()

      // 并发调用同一来源应复用在途 Promise；inconclusive 静默并进入 5s 短冷却
      probeOnOpen.mockImplementationOnce(
        () =>
          new Promise<SourceProbeResultDTO>(resolve => {
            resolveProbe = resolve
          })
      )
      const p1 = actions.probeURLSourceOnPlaybackError(okUrlSrc)
      const p2 = actions.probeURLSourceOnPlaybackError(okUrlSrc)
      expect(probeOnOpen).toHaveBeenCalledTimes(1)
      resolveProbe!(
        SourceProbeResultDTO.createFrom({
          outcome: SourceProbeOutcome.SourceProbeOutcomeInconclusive,
          message: 'timeout'
        })
      )
      expect(await p1).toBeNull()
      expect(await p2).toBeNull()
      expect(notifier.error).not.toHaveBeenCalled()

      // 5s 内冷却命中，不发起新请求
      vi.advanceTimersByTime(4000)
      expect(await actions.probeURLSourceOnPlaybackError(okUrlSrc)).toBeNull()
      expect(probeOnOpen).toHaveBeenCalledTimes(1)

      // 超过 5s 后允许重试；确定性结论返回最新 DTO 并进入 60s 长冷却
      vi.advanceTimersByTime(1500)
      probeOnOpen.mockResolvedValueOnce(
        SourceProbeResultDTO.createFrom({
          outcome: SourceProbeOutcome.SourceProbeOutcomeUnavailable,
          message: '',
          resource: markedDead
        })
      )
      expect(await actions.probeURLSourceOnPlaybackError(okUrlSrc)).toEqual(markedDead)
      expect(probeOnOpen).toHaveBeenCalledTimes(2)

      vi.advanceTimersByTime(30_000)
      expect(await actions.probeURLSourceOnPlaybackError(okUrlSrc)).toBeNull()
      expect(probeOnOpen).toHaveBeenCalledTimes(2)
      expect(notifier.error).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('renameResource / updateResourceNote / saveTags：维护在途簿记并返回最新 ResourceDTO', async () => {
    let pendingDuringCall: string[] = []
    const renamed = createResource({ id: 'resource-inline', title: 'Renamed' })
    const noted = createResource({ id: 'resource-inline', note: '新备注' })
    const tagged = createResource({ id: 'resource-inline' })
    const notifier = createNotifier()
    const actions = useResourceActions(
      createRuntime({
        resources: {
          updateTitle: async () => {
            pendingDuringCall = [...actions.pendingResourceIds.value]
            return renamed
          },
          updateNote: async () => noted,
          setTags: async () => tagged
        }
      }),
      { notifier }
    )

    expect((await actions.renameResource('resource-inline', 'Renamed')).title).toBe('Renamed')
    expect(pendingDuringCall).toEqual(['resource-inline'])
    expect(actions.pendingResourceIds.value).toEqual([])

    expect((await actions.updateResourceNote('resource-inline', '新备注')).note).toBe('新备注')
    expect(await actions.saveTags('resource-inline', ['Go'])).toEqual(tagged)
    expect(notifier.error).not.toHaveBeenCalled()
  })

  it('deleteResources 部分失败：走一次批量 API 并返回已删除 deletedIds 与 error，上报一次错误并清空簿记', async () => {
    const removeMany = vi.fn<LibraryRuntime['resources']['removeMany']>(async () => ({
      deleted_ids: ['r-1', 'r-3'],
      failed_ids: ['r-2'],
      failed_items: [{ id: 'r-2', error: '第二条删除失败' }]
    }))
    const notifier = createNotifier()
    const runtime = createRuntime({ resources: { removeMany } })
    const actions = useResourceActions(runtime, { notifier })

    const pending = actions.deleteResources(['r-1', 'r-2', 'r-3'])
    expect(actions.pendingResourceIds.value).toEqual(['r-1', 'r-2', 'r-3'])
    expect(removeMany).not.toHaveBeenCalled()
    await getResourceDeleteBatchQueue(runtime).flush()
    const result = await pending

    expect(removeMany).toHaveBeenCalledExactlyOnceWith(['r-1', 'r-2', 'r-3'])
    expect(result.deletedIds).toEqual(['r-1', 'r-3'])
    expect(result.failedIds).toEqual(['r-2'])
    expect(result.error).toBeInstanceOf(Error)
    expect((result.error as Error).message).toBe('第二条删除失败')
    expect(notifier.error).toHaveBeenCalledTimes(1)
    expect(actions.pendingResourceIds.value).toEqual([])

    // 同一 error 对象经外层重复调用 reportError 时去重不二次弹窗。
    actions.reportError(result.error)
    expect(notifier.error).toHaveBeenCalledTimes(1)
  })

  it('deleteResources 遇到 resource not found 视为幂等成功，不中断后续删除且不弹错', async () => {
    const removeMany = vi.fn<LibraryRuntime['resources']['removeMany']>(async () => ({
      deleted_ids: ['r-alive'],
      failed_ids: ['r-gone'],
      failed_items: [{ id: 'r-gone', error: 'resource not found' }]
    }))
    const notifier = createNotifier()
    const runtime = createRuntime({ resources: { removeMany } })
    const actions = useResourceActions(runtime, { notifier })

    const pending = actions.deleteResources(['r-gone', 'r-alive'])
    await getResourceDeleteBatchQueue(runtime).flush()
    const result = await pending

    expect(removeMany).toHaveBeenCalledExactlyOnceWith(['r-gone', 'r-alive'])
    expect(result.deletedIds).toEqual(['r-gone', 'r-alive'])
    expect(result.failedIds).toEqual([])
    expect(result.error).toBeUndefined()
    expect(notifier.error).not.toHaveBeenCalled()
    expect(actions.pendingResourceIds.value).toEqual([])
  })

  it('同一同步轮次内同一 runtime 的两次 deleteResources 共享队列并合并为一次 removeMany 调用', async () => {
    const removeMany = vi.fn<LibraryRuntime['resources']['removeMany']>(async resourceIds => ({
      deleted_ids: [...resourceIds],
      failed_ids: [],
      failed_items: []
    }))
    const notifier = createNotifier()
    const runtime = createRuntime({ resources: { removeMany } })
    const firstActions = useResourceActions(runtime, { notifier })
    const secondActions = useResourceActions(runtime, { notifier })

    const first = firstActions.deleteResources(['r-1'])
    const second = secondActions.deleteResources(['r-2', 'r-3'])
    expect(removeMany).not.toHaveBeenCalled()
    await getResourceDeleteBatchQueue(runtime).flush()
    const [firstResult, secondResult] = await Promise.all([first, second])

    expect(removeMany).toHaveBeenCalledExactlyOnceWith(['r-1', 'r-2', 'r-3'])
    expect(firstResult).toEqual({ deletedIds: ['r-1'], failedIds: [] })
    expect(secondResult).toEqual({ deletedIds: ['r-2', 'r-3'], failedIds: [] })
    expect(firstActions.pendingResourceIds.value).toEqual([])
    expect(secondActions.pendingResourceIds.value).toEqual([])
    expect(notifier.error).not.toHaveBeenCalled()
  })

  it('removeMany 整批异常时全部 ID 记失败、只上报一次并清空在途簿记', async () => {
    const removeMany = vi.fn<LibraryRuntime['resources']['removeMany']>(async () => {
      throw new Error('ipc down')
    })
    const notifier = createNotifier()
    const runtime = createRuntime({ resources: { removeMany } })
    const actions = useResourceActions(runtime, { notifier })

    const pending = actions.deleteResources(['r-a', 'r-b'])
    await getResourceDeleteBatchQueue(runtime).flush()
    const result = await pending

    expect(removeMany).toHaveBeenCalledOnce()
    expect(result).toEqual({
      deletedIds: [],
      failedIds: ['r-a', 'r-b'],
      error: expect.any(Error)
    })
    expect((result.error as Error).message).toBe('ipc down')
    expect(notifier.error).toHaveBeenCalledTimes(1)
    expect(actions.pendingResourceIds.value).toEqual([])
  })

  it('removeMany 整批返回 resource not found 异常时按幂等已删除处理', async () => {
    const removeMany = vi.fn<LibraryRuntime['resources']['removeMany']>(async () => {
      throw new Error('resource not found')
    })
    const notifier = createNotifier()
    const runtime = createRuntime({ resources: { removeMany } })
    const actions = useResourceActions(runtime, { notifier })

    const pending = actions.deleteResources(['r-gone', 'r-also-gone'])
    await getResourceDeleteBatchQueue(runtime).flush()
    const result = await pending

    expect(result.deletedIds).toEqual(['r-gone', 'r-also-gone'])
    expect(result.failedIds).toEqual([])
    expect(result.error).toBeUndefined()
    expect(notifier.error).not.toHaveBeenCalled()
  })

  it('refreshSource / replaceResourceSource / replaceScannedFileSource：维护在途簿记并在替换成功后清理缩略图缓存', async () => {
    const replaceResourceSource = vi.fn<LibraryRuntime['sources']['replaceResourceSource']>(async () => ({
      resource: createResource(),
      conflicts: [],
      displaced_resources: []
    }))
    const replaceScannedFile = vi.fn<LibraryRuntime['sources']['replaceScannedFile']>(async () => createResource())
    const notifier = createNotifier()
    const actions = useResourceActions(createRuntime({ sources: { replaceResourceSource, replaceScannedFile } }), {
      notifier
    })

    await actions.replaceResourceSource('source-1', SourceType.SourceTypeFile, '/new/a.png', false)
    expect(clearThumbnailStateForSource).toHaveBeenCalledWith('source-1')
    expect(actions.replacingSourceIds.value).toEqual([])

    await actions.replaceScannedFileSource('source-2', '/new/b.png', 'snap-1')
    expect(clearThumbnailStateForSource).toHaveBeenCalledWith('source-2')
    expect(actions.replacingSourceIds.value).toEqual([])
  })

  it('restoreSources 批量入口维护在途状态，并只清理成功项及被置换来源的缩略图缓存', async () => {
    let resolveBatch!: (results: Awaited<ReturnType<LibraryRuntime['sources']['restoreSources']>>) => void
    const restoreSources = vi.fn<LibraryRuntime['sources']['restoreSources']>(
      async () =>
        new Promise(resolve => {
          resolveBatch = resolve
        })
    )
    const notifier = createNotifier()
    const actions = useResourceActions(createRuntime({ sources: { restoreSources } }), { notifier })
    const inputs = [
      {
        source_id: 'source-1',
        target_type: SourceType.SourceTypeFile,
        location: '/new/a.txt'
      },
      {
        source_id: 'source-2',
        target_type: SourceType.SourceTypeFile,
        location: '/new/b.txt'
      }
    ]

    const pending = actions.restoreSources(inputs)
    expect(actions.replacingSourceIds.value).toEqual(['source-1', 'source-2'])
    expect(actions.isBusy.value).toBe(true)
    await Promise.resolve()
    resolveBatch([
      {
        index: 0,
        result: {
          resource: createResource(),
          conflicts: [],
          displaced_resources: [createResource({ sources: [{ id: 'displaced-source' }] as any })]
        }
      },
      { index: 1, error: 'source not found' }
    ])
    await expect(pending).resolves.toHaveLength(2)

    expect(clearThumbnailStateForSource).toHaveBeenCalledWith('source-1')
    expect(clearThumbnailStateForSource).toHaveBeenCalledWith('displaced-source')
    expect(clearThumbnailStateForSource).not.toHaveBeenCalledWith('source-2')
    expect(actions.replacingSourceIds.value).toEqual([])
    expect(actions.isBusy.value).toBe(false)
  })

  it('copyResource：本地文件走 writeClipboardFilePath，首选失效时回退可用来源，URL 走 writeClipboardText', async () => {
    const writeClipboardFilePath = vi.fn<LibraryRuntime['system']['writeClipboardFilePath']>(async () => {})
    const writeClipboardText = vi.fn<LibraryRuntime['system']['writeClipboardText']>(async () => {})
    const notifier = createNotifier()
    const actions = useResourceActions(createRuntime({ system: { writeClipboardFilePath, writeClipboardText } }), {
      notifier
    })

    const fileResource = toResourceView(createResource())
    await actions.copyResource(fileResource)
    expect(writeClipboardFilePath).toHaveBeenCalledWith('/Users/demo/notes.md')
    expect(notifier.success).toHaveBeenCalledWith('已复制到剪贴板')

    const fallbackResource = toResourceView(
      createResource({
        sources: [
          SourceDTO.createFrom({
            id: 's-1',
            resource_id: 'resource-inline',
            type: SourceType.SourceTypeFile,
            location: '/missing.md',
            display_name: 'missing.md',
            available: false,
            is_preferred: true,
            order_index: 0,
            created_at: 1712000000,
            updated_at: 1712000000
          }),
          SourceDTO.createFrom({
            id: 's-2',
            resource_id: 'resource-inline',
            type: SourceType.SourceTypeURL,
            location: 'https://example.com/doc',
            display_name: 'doc',
            available: true,
            is_preferred: false,
            order_index: 1,
            created_at: 1712000000,
            updated_at: 1712000000
          })
        ]
      })
    )
    await actions.copyResource(fallbackResource)
    expect(writeClipboardText).toHaveBeenCalledWith('https://example.com/doc')
  })

  it('openExternal 失败：错误上报且继续抛出', async () => {
    const notifier = createNotifier()
    const actions = useResourceActions(
      createRuntime({
        system: {
          openExternal: async () => {
            throw new Error('无法打开外部链接')
          }
        }
      }),
      { notifier }
    )

    await expect(actions.openExternal('https://example.com')).rejects.toThrow('无法打开外部链接')
    expect(notifier.error).toHaveBeenCalledWith('无法打开外部链接')
  })

  it('downloadResource：选择保存路径后下载远端链接并提示成功；取消保存时静默返回；失败时提示警告', async () => {
    const chooseSavePath = vi.fn<LibraryRuntime['system']['chooseSavePath']>()
    const downloadURLToPath = vi.fn<LibraryRuntime['system']['downloadURLToPath']>(
      async (_url, destinationPath) => destinationPath
    )
    const showInFileManager = vi.fn<LibraryRuntime['system']['showInFileManager']>(async () => {})
    const notifier = createNotifier()
    const actions = useResourceActions(
      createRuntime({ system: { chooseSavePath, downloadURLToPath, showInFileManager } }),
      { notifier }
    )

    const urlRes = toResourceView(
      createResource({
        id: 'res-dl-url',
        title: '壁纸原图',
        kind: ResourceKind.ResourceKindImage,
        sources: [
          {
            id: 'src-dl-url',
            resource_id: 'res-dl-url',
            type: SourceType.SourceTypeURL,
            location: 'https://cdn.example.com/images/hero.webp?size=full',
            available: true,
            is_preferred: true,
            order_index: 0,
            created_at: 0,
            updated_at: 0,
            metadata: null
          }
        ]
      })
    )

    // 取消保存对话框：不触发下载也不提示
    chooseSavePath.mockResolvedValueOnce(null)
    await actions.downloadResource(urlRes)
    expect(chooseSavePath).toHaveBeenCalledWith({ filename: '壁纸原图.webp' })
    expect(downloadURLToPath).not.toHaveBeenCalled()
    expect(notifier.success).not.toHaveBeenCalled()

    // 正常下载完成
    chooseSavePath.mockResolvedValueOnce('/tmp/壁纸原图.webp')
    await actions.downloadResource(urlRes)
    expect(downloadURLToPath).toHaveBeenCalledExactlyOnceWith(
      'https://cdn.example.com/images/hero.webp?size=full',
      '/tmp/壁纸原图.webp',
      'res-dl-url'
    )
    expect(notifier.success).toHaveBeenCalledExactlyOnceWith(
      '下载完成',
      expect.objectContaining({
        duration: DOWNLOAD_SUCCESS_TOAST_DURATION_MS,
        action: expect.objectContaining({
          label: '查看',
          onClick: expect.any(Function)
        })
      })
    )
    const toastOptions = notifier.success.mock.calls[0]?.[1]
    await toastOptions?.action?.onClick()
    expect(showInFileManager).toHaveBeenCalledExactlyOnceWith('/tmp/壁纸原图.webp')

    // 点击「查看」定位文件失败时给出温和告警
    const revealError = vi.spyOn(console, 'error').mockImplementation(() => {})
    showInFileManager.mockRejectedValueOnce(new Error('missing file'))
    await toastOptions?.action?.onClick()
    expect(notifier.warning).toHaveBeenCalledWith('无法打开文件位置', '请检查文件是否还在原处')
    notifier.warning.mockClear()
    revealError.mockRestore()

    // 下载异常时提示警告
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    chooseSavePath.mockResolvedValueOnce('/tmp/壁纸原图.webp')
    downloadURLToPath.mockRejectedValueOnce(new Error('network down'))
    await actions.downloadResource(urlRes)
    expect(notifier.warning).toHaveBeenCalledExactlyOnceWith('下载失败，请稍后重试')
    consoleError.mockRestore()
  })

  it('downloadResource：下载期间实时同步下载进度并在完成后清理状态', async () => {
    resetAllResourceDownloadProgress()
    const listenerHolder: { fn: Parameters<NonNullable<LibraryRuntime['events']['onDownloadProgress']>>[0] | null } = {
      fn: null
    }
    let resolveDownload!: (savedPath: string) => void
    const downloadPromise = new Promise<string>(resolve => {
      resolveDownload = resolve
    })
    const chooseSavePath = vi.fn<LibraryRuntime['system']['chooseSavePath']>(async () => '/tmp/video.mp4')
    const downloadURLToPath = vi.fn<LibraryRuntime['system']['downloadURLToPath']>(() => downloadPromise)
    const notifier = createNotifier()
    const actions = useResourceActions(
      createRuntime({
        events: {
          onDownloadProgress: listener => {
            listenerHolder.fn = listener
            return () => {
              listenerHolder.fn = null
            }
          }
        },
        system: { chooseSavePath, downloadURLToPath }
      }),
      { notifier }
    )

    const urlRes = toResourceView(
      createResource({
        id: 'res-dl-progress',
        title: '演示视频',
        kind: ResourceKind.ResourceKindVideo,
        sources: [
          {
            id: 'src-dl-progress',
            resource_id: 'res-dl-progress',
            type: SourceType.SourceTypeURL,
            location: 'https://cdn.example.com/video.mp4',
            available: true,
            is_preferred: true,
            order_index: 0,
            created_at: 0,
            updated_at: 0,
            metadata: null
          }
        ]
      })
    )

    const pending = actions.downloadResource(urlRes)
    await vi.waitFor(() => {
      expect(getResourceDownloadProgress('res-dl-progress')).toEqual({
        bytesWritten: 0,
        totalBytes: -1,
        percent: null
      })
    })

    listenerHolder.fn?.({
      resource_id: 'res-dl-progress',
      bytes_written: 512,
      total_bytes: 1024,
      percent: 50,
      status: 'downloading'
    })
    expect(getResourceDownloadProgress('res-dl-progress')).toEqual({
      bytesWritten: 512,
      totalBytes: 1024,
      percent: 50
    })

    resolveDownload('/tmp/video.mp4')
    await pending
    expect(getResourceDownloadProgress('res-dl-progress')).toBeNull()
    expect(listenerHolder.fn).toBeNull()
  })

  it('convertResourceToLocalFile：下载实际路径并替换为本地文件、冲突透传与异常隔离', async () => {
    const chooseSavePath = vi.fn<LibraryRuntime['system']['chooseSavePath']>()
    const downloadURLToPath = vi.fn<LibraryRuntime['system']['downloadURLToPath']>()
    const showInFileManager = vi.fn<LibraryRuntime['system']['showInFileManager']>(async () => {})
    const replaceResourceSource = vi.fn<LibraryRuntime['sources']['replaceResourceSource']>()
    const notifier = createNotifier()
    const actions = useResourceActions(
      createRuntime({
        sources: { replaceResourceSource },
        system: { chooseSavePath, downloadURLToPath, showInFileManager }
      }),
      { notifier }
    )

    const urlRes = toResourceView(
      createResource({
        id: 'res-convert-url',
        title: '壁纸原图',
        kind: ResourceKind.ResourceKindImage,
        sources: [
          {
            id: 'src-convert-url',
            resource_id: 'res-convert-url',
            type: SourceType.SourceTypeURL,
            location: 'https://cdn.example.com/images/hero',
            available: true,
            is_preferred: true,
            order_index: 0,
            created_at: 0,
            updated_at: 0,
            metadata: null
          }
        ]
      })
    )

    // 1. 普通网页或不可用链接直接静默取消
    const webRes = toResourceView(
      createResource({
        id: 'res-web-only',
        title: '网页',
        kind: ResourceKind.ResourceKindWeb,
        sources: [
          {
            id: 'src-web-only',
            resource_id: 'res-web-only',
            type: SourceType.SourceTypeURL,
            location: 'https://example.com/post',
            available: true,
            is_preferred: true,
            order_index: 0,
            created_at: 0,
            updated_at: 0,
            metadata: null
          }
        ]
      })
    )
    expect(await actions.convertResourceToLocalFile(webRes)).toEqual({ status: 'cancelled' })
    expect(chooseSavePath).not.toHaveBeenCalled()

    // 2. 用户取消保存对话框
    chooseSavePath.mockResolvedValueOnce(null)
    expect(await actions.convertResourceToLocalFile(urlRes)).toEqual({ status: 'cancelled' })
    expect(chooseSavePath).toHaveBeenCalledWith({ title: '转换到本地文件', filename: '壁纸原图' })
    expect(downloadURLToPath).not.toHaveBeenCalled()

    // 3. 成功链路：使用后端补全扩展名后的实际落盘路径调用 ReplaceResourceSource
    const convertedDto = createResource({
      id: 'res-convert-url',
      title: '壁纸原图',
      kind: ResourceKind.ResourceKindImage,
      sources: [
        {
          id: 'src-convert-url',
          resource_id: 'res-convert-url',
          type: SourceType.SourceTypeFile,
          location: '/tmp/壁纸原图.webp',
          available: true,
          is_preferred: true,
          order_index: 0,
          created_at: 0,
          updated_at: 0,
          metadata: null
        }
      ]
    })
    chooseSavePath.mockResolvedValueOnce('/tmp/壁纸原图')
    downloadURLToPath.mockResolvedValueOnce('/tmp/壁纸原图.webp')
    replaceResourceSource.mockResolvedValueOnce({
      resource: convertedDto,
      conflicts: [],
      displaced_resources: []
    })

    const converted = await actions.convertResourceToLocalFile(urlRes)
    expect(converted).toEqual({
      status: 'converted',
      resource: convertedDto,
      displacedResources: [],
      savedPath: '/tmp/壁纸原图.webp'
    })
    expect(replaceResourceSource).toHaveBeenCalledWith(
      'src-convert-url',
      SourceType.SourceTypeFile,
      '/tmp/壁纸原图.webp',
      false
    )
    expect(actions.convertingResourceIds.value).toEqual([])
    expect(notifier.success).toHaveBeenCalledExactlyOnceWith(
      '已转换为本地文件',
      expect.objectContaining({
        duration: DOWNLOAD_SUCCESS_TOAST_DURATION_MS,
        action: expect.objectContaining({ label: '查看', onClick: expect.any(Function) })
      })
    )
    await notifier.success.mock.calls[0]?.[1]?.action?.onClick()
    expect(showInFileManager).toHaveBeenCalledExactlyOnceWith('/tmp/壁纸原图.webp')
    notifier.success.mockClear()

    // 4. 目标路径冲突：返回 conflict 结果并释放 convertingResourceIds
    const conflictItem = {
      resource_id: 'res-other',
      resource_title: '已存在图片',
      source_id: 'src-other',
      location: '/tmp/壁纸原图.webp'
    }
    chooseSavePath.mockResolvedValueOnce('/tmp/壁纸原图.webp')
    downloadURLToPath.mockResolvedValueOnce('/tmp/壁纸原图.webp')
    replaceResourceSource.mockResolvedValueOnce({
      resource: null,
      conflicts: [conflictItem],
      displaced_resources: []
    })
    const conflictResult = await actions.convertResourceToLocalFile(urlRes)
    expect(conflictResult).toEqual({
      status: 'conflict',
      resource: urlRes,
      source: urlRes.preferred,
      savedPath: '/tmp/壁纸原图.webp',
      conflicts: [conflictItem]
    })
    expect(notifier.success).not.toHaveBeenCalled()
    expect(actions.convertingResourceIds.value).toEqual([])

    // 5. 下载失败：提示警告，不调用 replaceResourceSource
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    chooseSavePath.mockResolvedValueOnce('/tmp/壁纸原图.webp')
    downloadURLToPath.mockRejectedValueOnce(new Error('timeout'))
    replaceResourceSource.mockClear()
    const downloadFailed = await actions.convertResourceToLocalFile(urlRes)
    expect(downloadFailed).toEqual({ status: 'failed', stage: 'download' })
    expect(replaceResourceSource).not.toHaveBeenCalled()
    expect(notifier.warning).toHaveBeenCalledWith('转换失败，请稍后重试')
    consoleError.mockRestore()
    notifier.warning.mockClear()

    // 6. replace 阶段失败：由 replaceResourceSource 上报一次 error，不重复弹 warning
    chooseSavePath.mockResolvedValueOnce('/tmp/壁纸原图.webp')
    downloadURLToPath.mockResolvedValueOnce('/tmp/壁纸原图.webp')
    replaceResourceSource.mockRejectedValueOnce(new Error('db busy'))
    const replaceFailed = await actions.convertResourceToLocalFile(urlRes)
    expect(replaceFailed).toEqual({ status: 'failed', stage: 'replace', savedPath: '/tmp/壁纸原图.webp' })
    expect(notifier.error).toHaveBeenCalledTimes(1)
    expect(notifier.warning).not.toHaveBeenCalled()
  })
})
