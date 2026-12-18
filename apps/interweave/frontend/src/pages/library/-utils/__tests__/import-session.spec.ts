import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vite-plus/test'

import { useConfirmQueue } from '@/composables/use-confirm-queue'
import type { LibraryRuntime } from '@/services/library'
import { createPreviewLease } from '@/utils/library/preview-lease'

import type { ResourceDTO } from '../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import { ResourceKind } from '../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import { createImportSession, IMPORT_CONFIRM_THRESHOLD } from '../import-session'

function makePaths(prefix: string, count: number) {
  return Array.from({ length: count }, (_, idx) => `/${prefix}/${idx + 1}.png`)
}

function createFakeRuntime(
  overrides: {
    expandImportEntries?: LibraryRuntime['resources']['expandImportEntries']
    findLocationMatches?: LibraryRuntime['resources']['findLocationMatches']
    getClipboardFilePaths?: LibraryRuntime['system']['getClipboardFilePaths']
    readClipboardContent?: LibraryRuntime['system']['readClipboardContent']
    create?: LibraryRuntime['resources']['create']
  } = {}
) {
  const expandImportEntries = vi.fn<LibraryRuntime['resources']['expandImportEntries']>(
    overrides.expandImportEntries ?? (async entries => ({ files: entries, folders: 0 }))
  )
  const findLocationMatches = vi.fn<LibraryRuntime['resources']['findLocationMatches']>(
    overrides.findLocationMatches ?? (async () => [])
  )
  const prepareFilePreview = vi.fn<LibraryRuntime['resources']['prepareFilePreview']>(async path => ({
    kind: ResourceKind.ResourceKindImage,
    token: `tok:${path}`,
    media_url: `/media${path}`
  }))
  const releaseFilePreview = vi.fn<LibraryRuntime['resources']['releaseFilePreview']>(async () => undefined)
  const create = vi.fn<LibraryRuntime['resources']['create']>(
    overrides.create ?? (async () => fromPartial<ResourceDTO>({ id: 'res-1' }))
  )
  const createMany = vi.fn<LibraryRuntime['resources']['createMany']>(async () => [])
  const cancelBatch = vi.fn<LibraryRuntime['resources']['cancelBatch']>(async () => undefined)
  const getClipboardFilePaths = vi.fn<LibraryRuntime['system']['getClipboardFilePaths']>(
    overrides.getClipboardFilePaths ?? (async () => [])
  )
  const readClipboardContent = vi.fn<LibraryRuntime['system']['readClipboardContent']>(
    overrides.readClipboardContent ?? (async () => ({ text: '', html: '', base_url: '' }))
  )

  const runtime = fromPartial<LibraryRuntime>({
    isAvailable: true,
    resources: {
      expandImportEntries,
      findLocationMatches,
      prepareFilePreview,
      releaseFilePreview,
      create,
      createMany,
      cancelBatch
    },
    events: {
      onPreviewRevoked: () => () => {},
      onResourceBatchProgress: () => () => {}
    },
    system: {
      chooseFilePaths: vi.fn<() => Promise<string[]>>(async () => []),
      chooseFilesOnly: vi.fn<() => Promise<string[]>>(async () => []),
      chooseDirectories: vi.fn<() => Promise<string[]>>(async () => []),
      getClipboardFilePaths,
      readClipboardContent
    }
  })

  return {
    runtime,
    expandImportEntries,
    findLocationMatches,
    prepareFilePreview,
    releaseFilePreview,
    create,
    createMany,
    getClipboardFilePaths,
    readClipboardContent
  }
}

describe('createImportSession', () => {
  it('超过阈值弹出批量导入确认，busy 停止只中止剩余入队并保留排队批', async () => {
    let releaseLookup: (() => void) | undefined
    const ctx = createFakeRuntime({
      expandImportEntries: async entries => ({ files: entries, folders: entries.length > 22 ? 2 : 0 })
    })
    const lease = createPreviewLease(ctx.runtime)
    const reportError = vi.fn<(cause: unknown, fallback?: string) => void>()
    const notifyWarning = vi.fn<(message: string) => void>()
    const upsertResources = vi.fn<(resources: ResourceDTO[]) => void>()
    const confirmQueue = useConfirmQueue({ reportError })
    const session = createImportSession(ctx.runtime, lease, {
      confirm: confirmQueue.openDialog,
      upsertResources,
      reportError,
      notifyWarning
    })

    try {
      session.openDialog()

      // 未超阈值直接入队，不弹确认
      const small = makePaths('small', IMPORT_CONFIRM_THRESHOLD)
      await session.enqueueImportEntries(small)
      expect(confirmQueue.open.value).toBe(false)
      expect(session.queue.value).toHaveLength(IMPORT_CONFIRM_THRESHOLD)

      // 并发两批超阈值：第一批弹出，第二批排队
      const batchA = makePaths('a', IMPORT_CONFIRM_THRESHOLD + 1)
      const batchB = makePaths('b', IMPORT_CONFIRM_THRESHOLD + 5)
      await session.enqueueImportEntries(batchA)
      await session.enqueueImportEntries(batchB)

      expect(confirmQueue.open.value).toBe(true)
      expect(confirmQueue.request.value?.title).toBe('批量导入')
      expect(confirmQueue.request.value?.busyTitle).toBe('正在扫描')
      expect(confirmQueue.request.value?.busyCancelLabel).toBe('终止扫描')
      expect(confirmQueue.request.value?.message).toContain(`共 ${batchA.length} 个文件`)
      expect(confirmQueue.request.value?.message).not.toContain('递归展开')

      // 第一项正常入队，挂起第二项查重以便在 busy 期间触发「终止扫描」
      ctx.findLocationMatches.mockResolvedValueOnce([]).mockImplementationOnce(
        () =>
          new Promise(resolve => {
            releaseLookup = () => resolve([])
          })
      )

      const running = confirmQueue.confirm()
      expect(confirmQueue.busy.value).toBe(true)
      expect(confirmQueue.buttonLabel.value).toBe(`0 / ${batchA.length}`)

      await vi.waitFor(() => expect(releaseLookup).toBeDefined())

      // busy 期间点「终止扫描」仅中止剩余入队，不提前关闭弹窗也不丢弃 batchB
      confirmQueue.cancel()
      expect(confirmQueue.open.value).toBe(true)

      releaseLookup!()
      await running

      // batchA 结算后自动弹出排队的 batchB（带文件夹递归展开说明）
      expect(confirmQueue.open.value).toBe(true)
      expect(confirmQueue.request.value?.message).toContain('2 个文件夹已递归展开')
      expect(confirmQueue.buttonLabel.value).toBe(`导入 ${batchB.length} 个文件`)
      // 已入队项保留（small 的 20 项 + batchA 在途结算的 1 项），剩余未扫项不再入队
      expect(session.queue.value.length).toBe(IMPORT_CONFIRM_THRESHOLD + 1)
    } finally {
      lease.dispose()
    }
  })

  it('提交期间统一拦截 URL、文件展开前后与拖入入队，剪贴板按文件优先再回退有效链接', async () => {
    let releaseCreate: ((dto: ResourceDTO) => void) | undefined
    const ctx = createFakeRuntime({
      create: () =>
        new Promise<ResourceDTO>(resolve => {
          releaseCreate = resolve
        })
    })
    const lease = createPreviewLease(ctx.runtime)
    const reportError = vi.fn<(cause: unknown, fallback?: string) => void>()
    const notifyWarning = vi.fn<(message: string) => void>()
    const upsertResources = vi.fn<(resources: ResourceDTO[]) => void>()
    const confirmQueue = useConfirmQueue({ reportError })
    const session = createImportSession(ctx.runtime, lease, {
      confirm: confirmQueue.openDialog,
      upsertResources,
      reportError,
      notifyWarning
    })

    try {
      session.openDialog()
      await session.enqueueImportEntries(['/seed.png'])
      const submitting = session.submit()
      expect(session.submitting.value).toBe(true)

      // submitting=true 时拦截 URL 与文件入队
      session.requestAddURLs(['https://example.com/blocked'])
      await session.enqueueImportEntries(['/a.png'])
      expect(notifyWarning).toHaveBeenCalledTimes(2)
      expect(ctx.expandImportEntries).toHaveBeenCalledTimes(1)

      await vi.waitFor(() => expect(releaseCreate).toBeDefined())
      releaseCreate!(fromPartial<ResourceDTO>({ id: 'res-seed' }))
      await submitting
      expect(upsertResources).toHaveBeenCalledWith([{ id: 'res-seed' }])
      expect(session.open.value).toBe(false)

      // 重新打开后测试剪贴板链接回退与无效文本提示
      session.openDialog()
      ctx.getClipboardFilePaths.mockResolvedValueOnce([])
      ctx.readClipboardContent.mockResolvedValueOnce({ text: ' https://example.com/ok ', html: '', base_url: '' })
      await session.pasteFilePaths()
      await vi.waitFor(() => expect(session.queue.value.map(i => i.location)).toEqual(['https://example.com/ok']))

      ctx.getClipboardFilePaths.mockResolvedValueOnce([])
      await session.pasteFilePaths('not-a-url')
      expect(notifyWarning).toHaveBeenLastCalledWith('剪切板中没有可导入的文件或有效链接')
    } finally {
      lease.dispose()
    }
  })

  it('剪贴板 HTML 锚点与文本合并后批量入队，相对链接按来源地址解析', async () => {
    const ctx = createFakeRuntime()
    const lease = createPreviewLease(ctx.runtime)
    const session = createImportSession(ctx.runtime, lease, {
      confirm: () => {},
      upsertResources: () => {},
      reportError: () => {},
      notifyWarning: () => {}
    })

    try {
      session.openDialog()
      ctx.getClipboardFilePaths.mockResolvedValueOnce([])
      ctx.readClipboardContent.mockResolvedValueOnce({
        text: 'https://b.com/y',
        html: '<a href="/docs/a">a</a>',
        base_url: 'https://example.com/base/'
      })
      await session.pasteFilePaths()

      await vi.waitFor(() =>
        expect(session.queue.value.map(i => i.location)).toEqual(['https://example.com/docs/a', 'https://b.com/y'])
      )
    } finally {
      lease.dispose()
    }
  })
})
