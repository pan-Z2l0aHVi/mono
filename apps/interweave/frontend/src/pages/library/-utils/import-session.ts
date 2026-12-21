import { ref, type ComputedRef, type Ref } from 'vue'

import type { ConfirmRequest } from '@/composables/use-confirm-queue'
import { currentLocale } from '@/i18n'
import type { LibraryQueueItem, LibraryRuntime } from '@/services/library'
import {
  createLibraryAddQueue,
  type LibraryAddQueueController,
  type LibraryBatchSettlement,
  type LibraryBatchTask
} from '@/utils/library/add-queue'
import { extractImportLinks } from '@/utils/library/link-import'
import { formatBatchTimeEstimate } from '@/utils/library/presentation'
import type { PreviewLease } from '@/utils/library/preview-lease'

import type {
  CreateResourceInputDTO,
  ResourceDTO
} from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import { SourceType } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import type { ClipboardContentDTO } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service'

/**
 * 单批导入的确认阈值，按展开后的文件总数计（文件多选、文件夹递归、两者混选同一条链）。
 *
 * 数值依据：目标是「点导入 → 待导入列表就绪」不超过 1s，超过就该先拦下来征得同意。
 */
export const IMPORT_CONFIRM_THRESHOLD = 20

export interface ImportSessionPorts {
  confirm(request: ConfirmRequest): void
  upsertResources(resources: ResourceDTO[]): void
  reportError(cause: unknown, fallback?: string): void
  notifyWarning(message: string): void
}

export interface ImportSession {
  open: Ref<boolean>
  queue: LibraryAddQueueController['queue']
  duplicatePrompt: LibraryAddQueueController['duplicatePrompt']
  duplicatePrompts: LibraryAddQueueController['duplicatePrompts']
  submitting: Ref<boolean>
  progress: ComputedRef<{ done: number; total: number }>
  openDialog(): void
  setOpen(open: boolean): void
  handleClosed(): void
  handleWindowFileDrops(batches: string[][]): void
  handleWindowURLDrops(batches: string[][]): void
  pasteFilePaths(clipboardText?: string): Promise<void>
  requestAddURLs(urls: string[]): void
  enqueueImportEntries(entries: string[]): Promise<void>
  pickFiles(): Promise<void>
  pickFilesOnly(): Promise<void>
  pickDirectories(): Promise<void>
  removeItem(itemId: string): Promise<void>
  renameItem(itemId: string, title: string): void
  setItemTags(itemId: string, tags: string[]): void
  resolveDuplicate(accept: boolean): void
  resolveDuplicates(acceptedLocations: string[]): void
  submit(): Promise<void>
  dispose(): void
}

function isResourceDTO(value: unknown): value is ResourceDTO {
  return typeof value === 'object' && value !== null && typeof (value as { id?: unknown }).id === 'string'
}

/**
 * 资源库导入会话：组合底层 `createLibraryAddQueue` 与 `LibraryRuntime`，
 * 统一收口拖入/剪贴板/选择器入队、阈值确认、提交期间拦截与批量落库回流。
 */
export function createImportSession(
  runtime: LibraryRuntime,
  previewLease: PreviewLease,
  ports: ImportSessionPorts
): ImportSession {
  const addQueue = createLibraryAddQueue(runtime, previewLease)
  const open = ref(false)

  function openDialog() {
    open.value = true
  }

  function setOpen(nextOpen: boolean) {
    open.value = nextOpen
    if (!nextOpen) addQueue.resolveDuplicate(false)
  }

  function handleClosed() {
    if (open.value) return
    void addQueue.close()
  }

  function warnImportInProgress() {
    ports.notifyWarning('正在导入当前批次，请等它完成再继续添加')
  }

  function requestAddURLs(urls: string[]) {
    if (!urls.length) return
    if (addQueue.submitting.value) {
      warnImportInProgress()
      return
    }
    void addQueue.enqueueURLs(urls)
  }

  async function enqueueImportEntries(entries: string[]) {
    if (addQueue.submitting.value) {
      warnImportInProgress()
      return
    }
    const expansion = await runtime.resources.expandImportEntries(entries)
    if (!open.value) return
    // 大目录展开可能跨过用户点提交的时刻：返回后复查一次，别把这一批塞进正在结算的队列。
    if (addQueue.submitting.value) {
      warnImportInProgress()
      return
    }
    const paths = expansion.files
    if (!paths.length) {
      ports.notifyWarning('所选内容里没有可导入的文件')
      return
    }
    if (paths.length > IMPORT_CONFIRM_THRESHOLD) {
      const expanded = expansion.folders > 0 ? `（${expansion.folders} 个文件夹已递归展开）` : ''
      const estimate = formatBatchTimeEstimate(paths.length)
      const estimateSuffix = estimate ? `${currentLocale.value === 'en' ? ', ' : '，'}${estimate}` : ''
      ports.confirm({
        title: '批量导入',
        busyTitle: '正在扫描',
        message: `共 ${paths.length} 个文件将加入待导入列表${expanded}${estimateSuffix}。`,
        confirmLabel: `导入 ${paths.length} 个文件`,
        danger: false,
        busyCancelLabel: '终止扫描',
        busyConfirmLabel: () => `${addQueue.progress.value.done} / ${paths.length}`,
        onBusyCancel: () => addQueue.stopEnqueue(),
        action: () => {
          addQueue.prepareBatchProgress(paths.length)
          return addQueue.enqueueFileLocations(paths)
        }
      })
      return
    }
    await addQueue.enqueueFileLocations(paths)
  }

  function handleWindowFileDrops(batches: string[][]) {
    if (!batches.length) return
    open.value = true
    for (const entries of batches) {
      enqueueImportEntries(entries).catch(cause => {
        ports.reportError(cause, '读取文件失败')
      })
    }
  }

  function handleWindowURLDrops(batches: string[][]) {
    if (!batches.length) return
    open.value = true
    requestAddURLs(batches.flat())
  }

  async function pasteFilePaths(clipboardText?: string) {
    try {
      const paths = await runtime.system.getClipboardFilePaths()
      if (!open.value) return
      if (paths.length) {
        await enqueueImportEntries(paths)
        return
      }
      const content: Pick<ClipboardContentDTO, 'text' | 'html' | 'base_url'> =
        clipboardText === undefined ? await runtime.system.readClipboardContent() : { text: clipboardText }
      if (!open.value) return
      const { candidates } = extractImportLinks({
        text: content.text,
        html: content.html,
        baseUrl: content.base_url
      })
      if (candidates.length) {
        requestAddURLs(candidates.map(candidate => candidate.url))
        return
      }
      ports.notifyWarning('剪切板中没有可导入的文件或有效链接')
    } catch {
      ports.notifyWarning('无法读取剪切板，请重试')
    }
  }

  async function pickFrom(chooser: () => Promise<string[]>, fallbackError: string) {
    try {
      const entries = await chooser()
      if (!entries.length || !open.value) return
      await enqueueImportEntries(entries)
    } catch (cause) {
      ports.reportError(cause, fallbackError)
    }
  }

  function pickFiles() {
    return pickFrom(() => runtime.system.chooseFilePaths(), '选择文件失败')
  }

  function pickFilesOnly() {
    return pickFrom(() => runtime.system.chooseFilesOnly(), '选择文件失败')
  }

  function pickDirectories() {
    return pickFrom(() => runtime.system.chooseDirectories(), '选择文件夹失败')
  }

  async function addFileResource(item: LibraryQueueItem): Promise<ResourceDTO> {
    try {
      return await runtime.resources.create({
        kind: item.kind === 'file' ? SourceType.SourceTypeFile : SourceType.SourceTypeURL,
        location: item.location,
        title: item.title,
        tags: item.tags
      })
    } catch (cause) {
      ports.reportError(cause)
      throw cause
    }
  }

  function createURLBatch(
    items: LibraryQueueItem[],
    settle: (itemId: string, settlement: LibraryBatchSettlement) => void,
    recordUpsert: (resource: ResourceDTO) => void
  ): LibraryBatchTask {
    const batchId = `batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const inputs: CreateResourceInputDTO[] = items.map(item => ({
      kind: SourceType.SourceTypeURL,
      location: item.location,
      title: item.title,
      tags: item.tags
    }))
    const unsubscribe = runtime.events.onResourceBatchProgress(event => {
      if (event.batch_id !== batchId) return
      const item = items[event.index]
      if (!item) return
      if (event.status === 'created') {
        if (event.resource) recordUpsert(event.resource)
        settle(item.id, { ok: true })
        return
      }
      if (event.status === 'cancelled') {
        settle(item.id, { ok: false, cancelled: true })
        return
      }
      if (event.status === 'skipped') {
        settle(item.id, { ok: false, error: event.error || '资源库中已存在同一来源，已自动跳过' })
        return
      }
      settle(item.id, { ok: false, error: event.error ?? '导入失败' })
    })
    const done = (async () => {
      try {
        const results = await runtime.resources.createMany(batchId, inputs)
        results.forEach((result, index) => {
          const item = items[index]
          if (!item) return
          if (result.cancelled) {
            settle(item.id, { ok: false, cancelled: true })
            return
          }
          if (result.skipped) {
            settle(item.id, { ok: false, error: result.error || '资源库中已存在同一来源，已自动跳过' })
            return
          }
          settle(item.id, { ok: Boolean(result.resource) && !result.error, error: result.error })
          if (result.resource) recordUpsert(result.resource)
        })
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : '批量导入失败'
        items.forEach(item => settle(item.id, { ok: false, error: message }))
      } finally {
        unsubscribe()
      }
    })()
    return { done, cancel: () => void runtime.resources.cancelBatch(batchId) }
  }

  async function submit() {
    const pendingUpserts: ResourceDTO[] = []
    const pendingUpsertIds = new Set<string>()
    function recordUpsert(resource: ResourceDTO) {
      if (pendingUpsertIds.has(resource.id)) return
      pendingUpsertIds.add(resource.id)
      pendingUpserts.push(resource)
    }
    try {
      const completed = await addQueue.submit(
        async item => {
          const saved = await addFileResource(item)
          if (isResourceDTO(saved)) recordUpsert(saved)
        },
        (items, settle): LibraryBatchTask => createURLBatch(items, settle, recordUpsert)
      )
      if (completed) {
        open.value = false
        return
      }
      if (addQueue.failureCount.value > 0) {
        ports.notifyWarning(`${addQueue.failureCount.value} 项导入失败，可在待导入列表重试`)
      }
    } catch (cause) {
      ports.reportError(cause, '导入资源失败，请稍后重试')
    } finally {
      if (pendingUpserts.length) ports.upsertResources(pendingUpserts)
    }
  }

  return {
    open,
    queue: addQueue.queue,
    duplicatePrompt: addQueue.duplicatePrompt,
    duplicatePrompts: addQueue.duplicatePrompts,
    submitting: addQueue.submitting,
    progress: addQueue.progress,
    openDialog,
    setOpen,
    handleClosed,
    handleWindowFileDrops,
    handleWindowURLDrops,
    pasteFilePaths,
    requestAddURLs,
    enqueueImportEntries,
    pickFiles,
    pickFilesOnly,
    pickDirectories,
    removeItem: itemId => addQueue.removeItem(itemId),
    renameItem: (itemId, title) => addQueue.renameItem(itemId, title),
    setItemTags: (itemId, tags) => addQueue.setItemTags(itemId, tags),
    resolveDuplicate: accept => addQueue.resolveDuplicate(accept),
    resolveDuplicates: locations => addQueue.resolveDuplicates(locations),
    submit,
    dispose: () => {
      void addQueue.close()
    }
  }
}
