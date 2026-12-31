import { computed, effectScope, ref, watch, type ComputedRef, type Ref } from 'vue'

import type {
  ReplaceSourceResultDTO,
  RestoreSourceInputDTO,
  RestoreSourceResultDTO,
  SourceLocationConflictDTO
} from '@/services/library'
import { userMessage } from '@/services/library/user-message'
import type { ResourceSourceView } from '@/stores/library'

import type { ResourceDTO } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import { SourceType } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

import type { PreviewLease, PreviewLeaseEntry } from './preview-lease'
import { createRecoveryScanController, type RecoveryScanTimers } from './recovery-scan'
import {
  restoreLibraryQueue,
  type LibraryRestoreQueueItem,
  type RecoveryCandidate,
  type RecoveryScanUpdate
} from './restore'

export function formatMatchReason(reason: string): string {
  const labels: Record<string, string> = {
    identity: '可能是原文件',
    hash: '内容一致',
    name: '文件名一致'
  }
  return labels[reason] ?? '可能匹配'
}

/** 候选自动预选优先级：原文件（identity）> 内容一致（hash）> 文件名一致（name）。 */
function candidateRank(candidate: RecoveryCandidate): number {
  if (candidate.matchReasons.includes('identity')) return 3
  if (candidate.matchReasons.includes('hash')) return 2
  if (candidate.matchReasons.includes('name')) return 1
  return 0
}

function pickBestCandidate(list: RecoveryCandidate[]): RecoveryCandidate {
  let best = list[0]!
  let bestRank = candidateRank(best)
  for (let i = 1; i < list.length; i += 1) {
    const current = list[i]!
    const rank = candidateRank(current)
    if (rank > bestRank) {
      best = current
      bestRank = rank
    }
  }
  return best
}

function isResourceDTO(value: unknown): value is ResourceDTO {
  return typeof value === 'object' && value !== null && typeof (value as { id?: unknown }).id === 'string'
}

/**
 * 找回弹窗会话所需的最小窄端口：只收文件/目录选择、扫描会话、入口替换、预览租约与通知回调，
 * 不直接依赖 Wails 运行时、Pinia store 或组件事件总线。
 */
export interface RestorePorts {
  chooseFilePath(): Promise<string | null>
  chooseDirectory(): Promise<string | null>
  startScan(ids: string[], directory: string): Promise<string>
  pollScan(id: string): Promise<RecoveryScanUpdate>
  cancelScan(id: string): Promise<void>
  discardScan(id: string): Promise<void>
  replaceSource?: (sourceId: string, input: string) => Promise<unknown>
  replaceResourceSource?: (
    sourceId: string,
    targetType: SourceType,
    input: string,
    forceTakeover?: boolean
  ) => Promise<ReplaceSourceResultDTO>
  replaceScannedFileSource(sourceId: string, inputPath: string, snapshot: string): Promise<unknown>
  /** 批量找回端口：一次提交合并为一次批量 API 调用，结果按输入下标对齐。 */
  restoreSources?: (items: RestoreSourceInputDTO[]) => Promise<RestoreSourceResultDTO[]>
  upsertResources?: (resources: ResourceDTO[]) => void
  lease: PreviewLease
  notifyInfo?: (message: string) => void
  notifyWarning?: (message: string) => void
  notifyError?: (message: string) => void
  reportError?: (cause: unknown, fallback: string) => void
  timers?: RecoveryScanTimers
}

export interface RestoreSessionInput {
  allUnavailableFiles: () => LibraryRestoreQueueItem[]
}

export interface RestoreConflictPrompt {
  item: LibraryRestoreQueueItem
  replacementLocation: string
  conflicts: SourceLocationConflictDTO[]
}

export interface RestoreSession {
  open: Ref<boolean>
  conflictPrompt: Ref<RestoreConflictPrompt | null>
  queue: Ref<LibraryRestoreQueueItem[]>
  busy: Ref<boolean>
  activeItemId: Ref<string | null>
  scanChoiceOpen: Ref<boolean>
  includeOtherUnavailable: Ref<boolean>
  otherUnavailableFiles: ComputedRef<LibraryRestoreQueueItem[]>
  candidateItem: Ref<LibraryRestoreQueueItem | null>
  candidates: Ref<Record<string, RecoveryCandidate[]>>
  snapshots: Ref<Record<string, string>>
  scanProgress: Ref<RecoveryScanUpdate | null>
  scanning: Ref<boolean>
  stopping: Ref<boolean>
  scanIncomplete: Ref<boolean>
  prepared: Ref<Record<string, string>>
  picking: Ref<string | null>
  editingUrlItem: Ref<LibraryRestoreQueueItem | null>
  urlDraft: Ref<string>
  previews: ComputedRef<Readonly<Record<string, PreviewLeaseEntry | undefined>>>
  pendingItems: ComputedRef<LibraryRestoreQueueItem[]>
  readyItems: ComputedRef<LibraryRestoreQueueItem[]>
  locked: ComputedRef<boolean>
  canClose: ComputedRef<boolean>
  openWith(items: LibraryRestoreQueueItem[]): void
  setOpen(open: boolean): void
  openScanChoice(): void
  closeScanChoice(): void
  scanAllDisks(): void
  chooseScanDirectory(): Promise<void>
  requestStopScan(): void
  openCandidates(item: LibraryRestoreQueueItem): void
  closeCandidates(): void
  chooseCandidate(candidate: RecoveryCandidate): void
  prepare(item: LibraryRestoreQueueItem): Promise<void>
  completeUrl(value: string): void
  closeUrlEditor(): void
  cancelPrepare(item: LibraryRestoreQueueItem): void
  submit(): Promise<void>
  confirmConflictTakeover(): Promise<void>
  dismissConflictPrompt(): void
  previewSource(id: string): ResourceSourceView | null
  matchReasonsFor(id: string): string[]
  dispose(): void
}

/**
 * 找回资源弹窗的会话状态机：收口开关与队列状态、扫描会话、候选冲突裁决、
 * 手动文件/链接准备、提交结算（含部分成功/失败清理）与预览租约归属，
 * 让 RestoreDialog.vue 退回仅接收 open/mobile/session 的纯声明式视图。
 */
export function createRestoreSession(input: RestoreSessionInput, ports: RestorePorts): RestoreSession {
  const scope = effectScope(true)

  const open = ref(false)
  const queue = ref<LibraryRestoreQueueItem[]>([])
  const busy = ref(false)
  const activeItemId = ref<string | null>(null)
  const scanChoiceOpen = ref(false)
  const includeOtherUnavailable = ref(true)
  const candidateItem = ref<LibraryRestoreQueueItem | null>(null)
  const candidates = ref<Record<string, RecoveryCandidate[]>>({})
  const manual = ref<Record<string, boolean>>({})
  const snapshots = ref<Record<string, string>>({})
  const scanProgress = ref<RecoveryScanUpdate | null>(null)
  const drafts = ref<Record<string, string>>({})
  const prepared = ref<Record<string, string>>({})
  const picking = ref<string | null>(null)
  const editingUrlItem = ref<LibraryRestoreQueueItem | null>(null)
  const urlDraft = ref('')
  const conflictPrompt = ref<RestoreConflictPrompt | null>(null)
  /** 本次顺带扫描命中的「非原队列」失效文件；撤回时直接移出，不退回左侧「待找回」。 */
  const extraMatchedItems = ref<Record<string, LibraryRestoreQueueItem>>({})
  /** 本次扫描顺带纳入的「非原队列」候选池，仅在真正命中时才转入 extraMatchedItems。 */
  let extraScanPool = new Map<string, LibraryRestoreQueueItem>()

  // lease 与添加队列共用，这里记下本会话发起过的 key，关闭/卸载时只撤销自己的授权。
  const previewKeys = new Set<string>()
  let generation = 0

  function isTrackedItem(id: string): boolean {
    return queue.value.some(item => item.id === id) || id in extraMatchedItems.value
  }

  function releasePreview(id: string) {
    previewKeys.delete(id)
    void ports.lease.revoke(id).catch(console.error)
  }

  function clearPreviews() {
    // releasePreview 会改动集合，先取快照再逐个撤销。
    for (const id of Array.from(previewKeys)) releasePreview(id)
  }

  function clearItemState(id: string) {
    delete prepared.value[id]
    delete candidates.value[id]
    delete manual.value[id]
    delete snapshots.value[id]
    delete extraMatchedItems.value[id]
    releasePreview(id)
  }

  function prepareThumbnail(id: string, path: string, request: number) {
    previewKeys.add(id)
    void ports.lease
      .prepare(id, path, () => request === generation && prepared.value[id] === path && isTrackedItem(id))
      .catch(console.error)
  }

  function mergeCandidate(candidate: RecoveryCandidate) {
    const id = candidate.sourceID
    if (!queue.value.some(item => item.id === id)) {
      const extra = extraScanPool.get(id)
      if (!extra) return
      extraMatchedItems.value[id] = extra
    }
    const list = candidates.value[id] ?? []
    const next = [...list.filter(item => item.path !== candidate.path), candidate]
    candidates.value[id] = next
    if (manual.value[id]) return
    const best = pickBestCandidate(next)
    const previousPath = prepared.value[id]
    prepared.value[id] = best.path
    snapshots.value[id] = best.snapshot
    if (previousPath !== best.path) prepareThumbnail(id, best.path, generation)
  }

  const scan = createRecoveryScanController(
    {
      start: (ids, directory) => ports.startScan(ids, directory),
      poll: id => ports.pollScan(id),
      cancel: id => ports.cancelScan(id),
      discard: id => ports.discardScan(id)
    },
    {
      timers: ports.timers,
      onProgress: update => {
        scanProgress.value = update
        for (const candidate of update.candidates) mergeCandidate(candidate)
      },
      onDone: update => {
        if (update.error) ports.notifyError?.(userMessage(update.error, '扫描失败，请重试'))
      },
      onError: (stage, cause) => {
        if (stage === 'start') ports.notifyError?.(userMessage(cause, '启动扫描失败，请重试'))
        else if (stage === 'poll') ports.notifyError?.(userMessage(cause, '扫描失败，请重试'))
        else ports.notifyError?.(userMessage(cause, '停止扫描失败，请重试'))
      }
    }
  )

  const scanning = scan.scanning
  const stopping = scan.stopping
  const scanIncomplete = scan.incomplete

  function resetTransientState(isOpen: boolean) {
    generation += 1
    scan.stop()
    clearPreviews()
    scanChoiceOpen.value = false
    candidateItem.value = null
    editingUrlItem.value = null
    conflictPrompt.value = null
    extraScanPool = new Map()
    if (isOpen) {
      includeOtherUnavailable.value = true
      candidates.value = {}
      manual.value = {}
      snapshots.value = {}
      extraMatchedItems.value = {}
      scanProgress.value = null
      scanIncomplete.value = false
      drafts.value = {}
      prepared.value = {}
      picking.value = null
    }
  }

  const previews = computed(() => ports.lease.entries.value)
  const otherUnavailableFiles = computed(() => {
    const queueIds = new Set(queue.value.map(item => item.id))
    return input.allUnavailableFiles().filter(item => item.kind === 'file' && !queueIds.has(item.id))
  })
  const pendingItems = computed(() => queue.value.filter(item => !prepared.value[item.id]))
  const readyItems = computed(() => {
    const queueIds = new Set(queue.value.map(item => item.id))
    const fromQueue = queue.value.filter(item => !!prepared.value[item.id])
    const fromExtra = Object.values(extraMatchedItems.value).filter(
      item => !queueIds.has(item.id) && !!prepared.value[item.id]
    )
    return [...fromQueue, ...fromExtra]
  })
  const locked = computed(() => busy.value || picking.value !== null)
  const canClose = computed(() => !locked.value && !scanning.value)

  scope.run(() => {
    watch(
      () => queue.value.map(item => item.id).join('|'),
      () => {
        const activeIds = new Set([...queue.value.map(item => item.id), ...Object.keys(extraMatchedItems.value)])
        for (const id of Array.from(previewKeys)) {
          if (!activeIds.has(id)) releasePreview(id)
        }
      }
    )

    watch(
      open,
      isOpen => {
        resetTransientState(isOpen)
      },
      { immediate: true, flush: 'sync' }
    )
  })

  function openWith(items: LibraryRestoreQueueItem[]) {
    if (!items.length || busy.value) return
    const wasOpen = open.value
    queue.value = items
    activeItemId.value = null
    open.value = true
    if (wasOpen) resetTransientState(true)
  }

  function setOpen(nextOpen: boolean) {
    open.value = nextOpen
  }

  async function beginScan(directory: string) {
    // 重新发起扫描时，允许尚未选好位置的项（含之前撤回的项）重新自动归入「已找到」。
    for (const id of Object.keys(manual.value)) {
      if (!prepared.value[id]) delete manual.value[id]
    }
    const queueFiles = queue.value.filter(item => item.kind === 'file')
    const extras = includeOtherUnavailable.value ? otherUnavailableFiles.value : []
    extraScanPool = new Map(extras.map(item => [item.id, item]))
    const targetIds = [...queueFiles, ...extras].map(item => item.sourceId)
    if (!targetIds.length) {
      ports.notifyInfo?.('当前没有可扫描的失效文件')
      return
    }
    await scan.beginScan(directory, targetIds)
  }

  function openScanChoice() {
    scanChoiceOpen.value = true
  }

  function closeScanChoice() {
    scanChoiceOpen.value = false
  }

  function scanAllDisks() {
    scanChoiceOpen.value = false
    void beginScan('')
  }

  async function chooseScanDirectory() {
    const request = generation
    scanChoiceOpen.value = false
    picking.value = 'directory'
    try {
      const directory = await ports.chooseDirectory()
      if (directory && open.value && request === generation) void beginScan(directory)
    } catch (cause) {
      if (request === generation) ports.notifyError?.(userMessage(cause, '选择文件夹失败，请重试'))
    } finally {
      if (request === generation) picking.value = null
    }
  }

  function openCandidates(item: LibraryRestoreQueueItem) {
    candidateItem.value = item
  }

  function closeCandidates() {
    candidateItem.value = null
  }

  function chooseCandidate(candidate: RecoveryCandidate) {
    manual.value[candidate.sourceID] = true
    prepared.value[candidate.sourceID] = candidate.path
    snapshots.value[candidate.sourceID] = candidate.snapshot
    candidateItem.value = null
    prepareThumbnail(candidate.sourceID, candidate.path, generation)
  }

  async function prepare(item: LibraryRestoreQueueItem) {
    if (locked.value) return
    if (item.kind === 'url') {
      urlDraft.value = drafts.value[item.id] ?? ''
      editingUrlItem.value = item
      return
    }
    const request = generation
    picking.value = item.id
    try {
      const path = await ports.chooseFilePath()
      if (request === generation && path) {
        manual.value[item.id] = true
        delete snapshots.value[item.id]
        prepared.value[item.id] = path
        prepareThumbnail(item.id, path, request)
      }
    } catch (cause) {
      if (request === generation) ports.notifyError?.(userMessage(cause, '选择文件失败，请重试'))
    } finally {
      if (request === generation) picking.value = null
    }
  }

  function completeUrl(value: string) {
    const item = editingUrlItem.value
    if (!item) return
    drafts.value[item.id] = value
    prepared.value[item.id] = value
    editingUrlItem.value = null
    prepareThumbnail(item.id, value, generation)
  }

  function closeUrlEditor() {
    editingUrlItem.value = null
  }

  function cancelPrepare(item: LibraryRestoreQueueItem) {
    if (locked.value) return
    if (item.kind === 'url') drafts.value[item.id] = prepared.value[item.id]
    delete prepared.value[item.id]
    delete snapshots.value[item.id]
    releasePreview(item.id)
    if (!queue.value.some(existing => existing.id === item.id)) {
      delete extraMatchedItems.value[item.id]
      delete candidates.value[item.id]
      delete manual.value[item.id]
      return
    }
    manual.value[item.id] = true
  }

  function collectResultUpserts(result: ReplaceSourceResultDTO, target: ResourceDTO[]) {
    if (result.resource) target.push(result.resource)
    if (result.displaced_resources?.length) target.push(...result.displaced_resources)
  }

  async function submit() {
    if (locked.value || scanning.value || !readyItems.value.length) return
    const items = readyItems.value.map(item => ({
      ...item,
      replacementLocation: prepared.value[item.id] ?? '',
      scanSnapshot: snapshots.value[item.id]
    }))
    const itemBySourceId = new Map(items.map(item => [item.sourceId, item]))
    const isSingleManual = items.length === 1 && !items[0]!.scanSnapshot
    busy.value = true
    activeItemId.value = null
    const pendingUpserts: ResourceDTO[] = []
    const skippedConflictIds: string[] = []
    let pendingConflict: RestoreConflictPrompt | null = null
    try {
      const result = await restoreLibraryQueue(
        items,
        ports.restoreSources
          ? {
              restoreSources: inputs => ports.restoreSources!(inputs)
            }
          : {
              replaceSource: async (sourceId, locationInput) => {
                const current = itemBySourceId.get(sourceId)
                if (ports.replaceResourceSource) {
                  const targetType = current?.kind === 'url' ? SourceType.SourceTypeURL : SourceType.SourceTypeFile
                  const replaced = await ports.replaceResourceSource(sourceId, targetType, locationInput, false)
                  if (replaced.conflicts && replaced.conflicts.length > 0) {
                    if (isSingleManual && current) {
                      pendingConflict = {
                        item: current,
                        replacementLocation: locationInput,
                        conflicts: replaced.conflicts
                      }
                    } else if (current) {
                      skippedConflictIds.push(current.id)
                    }
                    return
                  }
                  collectResultUpserts(replaced, pendingUpserts)
                  return
                }
                const updated = await ports.replaceSource?.(sourceId, locationInput)
                if (isResourceDTO(updated)) pendingUpserts.push(updated)
              },
              replaceScannedFileSource: async (sourceId, inputPath, snapshot) => {
                const updated = await ports.replaceScannedFileSource(sourceId, inputPath, snapshot)
                if (isResourceDTO(updated)) pendingUpserts.push(updated)
              },
              onItemStart: itemId => {
                activeItemId.value = itemId
              }
            }
      )
      if (ports.restoreSources) {
        for (const { item, result: restored } of result.results) {
          const current = itemBySourceId.get(item.sourceId)
          if (restored.conflicts && restored.conflicts.length > 0) {
            if (isSingleManual && current) {
              pendingConflict = {
                item: current,
                replacementLocation: item.replacementLocation,
                conflicts: restored.conflicts
              }
            } else if (current) {
              skippedConflictIds.push(current.id)
            }
            continue
          }
          collectResultUpserts(restored, pendingUpserts)
        }
      }
      if (pendingConflict) {
        conflictPrompt.value = pendingConflict
        return
      }
      const skippedSet = new Set(skippedConflictIds)
      const completedIds = new Set(result.completedIds.filter(id => !skippedSet.has(id)))
      queue.value = queue.value.filter(item => !completedIds.has(item.id))
      for (const id of completedIds) clearItemState(id)
      for (const id of skippedConflictIds) clearItemState(id)
      if (skippedConflictIds.length) {
        const message = `有 ${skippedConflictIds.length} 项目标位置已被其他资源占用，已跳过`
        if (ports.notifyWarning) ports.notifyWarning(message)
        else ports.notifyInfo?.(message)
      }
      if (result.failures.length) {
        for (const failure of result.failures) clearItemState(failure.item.id)
        const fallback = `有 ${result.failures.length} 项找回失败，请重试`
        if (ports.reportError) ports.reportError(result.failures[0]!.cause, fallback)
        else ports.notifyError?.(userMessage(result.failures[0]!.cause, fallback))
        return
      }
      if (!queue.value.length && !readyItems.value.length) open.value = false
    } finally {
      if (pendingUpserts.length) ports.upsertResources?.(pendingUpserts)
      activeItemId.value = null
      busy.value = false
    }
  }

  async function confirmConflictTakeover() {
    const prompt = conflictPrompt.value
    if (!prompt || busy.value || !ports.replaceResourceSource) return
    busy.value = true
    activeItemId.value = prompt.item.id
    const pendingUpserts: ResourceDTO[] = []
    try {
      const targetType = prompt.item.kind === 'url' ? SourceType.SourceTypeURL : SourceType.SourceTypeFile
      const replaced = await ports.replaceResourceSource(
        prompt.item.sourceId,
        targetType,
        prompt.replacementLocation,
        true
      )
      collectResultUpserts(replaced, pendingUpserts)
      conflictPrompt.value = null
      queue.value = queue.value.filter(item => item.id !== prompt.item.id)
      clearItemState(prompt.item.id)
      if (!queue.value.length && !readyItems.value.length) open.value = false
    } catch (cause) {
      const fallback = '找回资源失败，请重试'
      if (ports.reportError) ports.reportError(cause, fallback)
      else ports.notifyError?.(userMessage(cause, fallback))
    } finally {
      if (pendingUpserts.length) ports.upsertResources?.(pendingUpserts)
      activeItemId.value = null
      busy.value = false
    }
  }

  function dismissConflictPrompt() {
    if (busy.value) return
    conflictPrompt.value = null
  }

  function previewSource(id: string): ResourceSourceView | null {
    const preview = previews.value[id]
    if (!preview) return null
    const item = queue.value.find(candidate => candidate.id === id) ?? extraMatchedItems.value[id]
    return {
      id,
      type: item?.kind ?? 'file',
      location: preview.path,
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: preview.mediaUrl,
      thumbnailUrl: preview.thumbnailUrl ?? null,
      metadata: null
    }
  }

  function matchReasonsFor(id: string): string[] {
    if (!snapshots.value[id]) return []
    const matched = candidates.value[id]?.find(candidate => candidate.path === prepared.value[id])
    return matched ? matched.matchReasons.map(formatMatchReason) : []
  }

  function dispose() {
    generation += 1
    scope.stop()
    scan.dispose()
    clearPreviews()
  }

  return {
    open,
    conflictPrompt,
    queue,
    busy,
    activeItemId,
    scanChoiceOpen,
    includeOtherUnavailable,
    otherUnavailableFiles,
    candidateItem,
    candidates,
    snapshots,
    scanProgress,
    scanning,
    stopping,
    scanIncomplete,
    prepared,
    picking,
    editingUrlItem,
    urlDraft,
    previews,
    pendingItems,
    readyItems,
    locked,
    canClose,
    openWith,
    setOpen,
    openScanChoice,
    closeScanChoice,
    scanAllDisks,
    chooseScanDirectory,
    requestStopScan: () => scan.requestStop(),
    openCandidates,
    closeCandidates,
    chooseCandidate,
    prepare,
    completeUrl,
    closeUrlEditor,
    cancelPrepare,
    submit,
    confirmConflictTakeover,
    dismissConflictPrompt,
    previewSource,
    matchReasonsFor,
    dispose
  }
}
