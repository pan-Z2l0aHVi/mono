import { toast, type ToastAction } from '@greypan/web-ui/components/toast'
import { computed, ref } from 'vue'

import { clearResourceDownloadProgress, setResourceDownloadProgress } from '@/composables/download-progress'
import {
  createLibraryRuntime,
  type BatchTagMutationResultDTO,
  type LibraryRuntime,
  type ReplaceSourceResultDTO,
  type RestoreSourceInputDTO,
  type RestoreSourceResultDTO,
  type SourceLocationConflictDTO
} from '@/services/library'
import { userMessage } from '@/services/library/user-message'
import type { ResourceKind, ResourceSourceView, ResourceView } from '@/stores/library'
import {
  convertibleUrlSource,
  downloadableUrlSource,
  primarySource,
  suggestedDownloadFilename
} from '@/utils/library/presentation'
import {
  enqueueResourceDelete,
  isResourceNotFoundMessage,
  restoreResourceSources
} from '@/utils/library/resource-batch-queue'
import { clearThumbnailStateForSource } from '@/utils/library/thumbnail-state'

import { SourceProbeOutcome } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import type { ResourceDTO } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import { SourceType } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

export interface ResourceActionsSuccessOptions {
  duration?: number
  detail?: string
  action?: ToastAction
}

export interface ResourceActionsNotifier {
  error: (message: string) => void
  success: (message: string, options?: ResourceActionsSuccessOptions) => void
  warning: (message: string, detail?: string) => void
}

export const DOWNLOAD_SUCCESS_TOAST_DURATION_MS = 6000
const PLAYBACK_PROBE_INCONCLUSIVE_COOLDOWN_MS = 5000
const PLAYBACK_PROBE_DEFINITIVE_COOLDOWN_MS = 60_000

export interface ResourceActionsOptions {
  notifier?: ResourceActionsNotifier
}

export interface DeleteResourcesResult {
  deletedIds: string[]
  failedIds: string[]
  error?: unknown
}

export function isResourceNotFoundError(cause: unknown): boolean {
  return isResourceNotFoundMessage(cause)
}

export type ConvertToLocalFileResult =
  | { status: 'converted'; resource: ResourceDTO; displacedResources: ResourceDTO[]; savedPath: string }
  | {
      status: 'conflict'
      resource: ResourceView
      source: ResourceSourceView
      savedPath: string
      conflicts: SourceLocationConflictDTO[]
    }
  | { status: 'cancelled' }
  | { status: 'failed'; stage: 'download' | 'replace'; savedPath?: string }

// 跨路由共享的下载/转换/替换互斥与禁用态（纯 Vue 响应式，零 Pinia 耦合）。
const convertingResourceIds = ref<string[]>([])
const activeDownloadResourceIds = new Set<string>()
const activeReplacingSourceIds = new Set<string>()

function setConverting(resourceId: string, converting: boolean) {
  const ids = new Set(convertingResourceIds.value)
  if (converting) ids.add(resourceId)
  else ids.delete(resourceId)
  convertingResourceIds.value = [...ids]
}

// mediaMetaIncomplete 判断直链是否仍缺后端可补齐的展示字段；web/未知类型不触发补探。
function mediaMetaIncomplete(kind: ResourceKind | undefined, source: ResourceSourceView): boolean {
  switch (kind) {
    case 'image':
      return (source.width ?? 0) <= 0 || (source.height ?? 0) <= 0
    case 'video':
      return (source.width ?? 0) <= 0 || (source.height ?? 0) <= 0 || (source.durationMs ?? 0) <= 0
    case 'audio':
      return (source.durationMs ?? 0) <= 0
    default:
      return false
  }
}

function defaultErrorFallback() {
  return '操作失败，请稍后重试'
}

function createDefaultNotifier(): ResourceActionsNotifier {
  return {
    error: message => {
      toast.error(message, { position: 'top-center' })
    },
    success: (message, options) => {
      toast.success(message, {
        position: 'top-center',
        ...(options?.duration !== undefined ? { duration: options.duration } : {}),
        ...(options?.detail ? { message: options.detail } : {}),
        ...(options?.action !== undefined ? { action: options.action } : {})
      })
    },
    warning: (message, detail) => {
      toast.warning(message, detail ? { position: 'top-center', message: detail } : { position: 'top-center' })
    }
  }
}

/**
 * 资料库与图谱页共享的资源操作模块：零 Pinia、零 KeepAlive 耦合。
 * 所有单条变更与探测均返回最新 ResourceDTO（删除返回 `{ deletedIds, error? }`），
 * 由调用页决定如何回写各自数据源（Pinia store 或 Map 局部抽屉状态）。
 */
export function useResourceActions(injectedRuntime?: LibraryRuntime, options?: ResourceActionsOptions) {
  const runtime = injectedRuntime ?? createLibraryRuntime()
  const notifier = options?.notifier ?? createDefaultNotifier()

  const pendingResourceIds = ref<string[]>([])
  const refreshingSourceIds = ref<string[]>([])
  const replacingSourceIds = ref<string[]>([])

  // 同一个失败可能先被动作层上报、再由外层工作流 catch 看见；按 cause 去重，只弹一次 toast。
  const reportedErrors = new WeakSet<object>()
  function reportError(cause: unknown, fallback = defaultErrorFallback()) {
    if (cause && (typeof cause === 'object' || typeof cause === 'function')) {
      if (reportedErrors.has(cause as object)) return
      reportedErrors.add(cause as object)
    }
    notifier.error(userMessage(cause, fallback))
  }

  const isBusy = computed(
    () =>
      pendingResourceIds.value.length > 0 ||
      refreshingSourceIds.value.length > 0 ||
      replacingSourceIds.value.length > 0 ||
      convertingResourceIds.value.length > 0
  )

  function setPending(resourceId: string, pending: boolean) {
    const ids = new Set(pendingResourceIds.value)
    if (pending) ids.add(resourceId)
    else ids.delete(resourceId)
    pendingResourceIds.value = [...ids]
  }

  function setPendingMany(resourceIds: string[], pending: boolean) {
    const ids = new Set(pendingResourceIds.value)
    for (const resourceId of resourceIds) {
      if (pending) ids.add(resourceId)
      else ids.delete(resourceId)
    }
    pendingResourceIds.value = [...ids]
  }

  /** 文件管理器真实图标进程内不变：解析一次供菜单与抽屉共享。 */
  const fileManagerIconUrl = ref<string | null>(null)
  async function fileManagerIcon(): Promise<string | null> {
    if (!runtime.isAvailable) return null
    return await runtime.system.fileManagerIcon()
  }
  if (runtime.isAvailable) {
    void fileManagerIcon().then(icon => {
      fileManagerIconUrl.value = icon
    })
  }

  async function renameResource(resourceId: string, newTitle: string): Promise<ResourceDTO> {
    setPending(resourceId, true)
    try {
      return await runtime.resources.updateTitle(resourceId, newTitle)
    } catch (cause) {
      reportError(cause)
      throw cause
    } finally {
      setPending(resourceId, false)
    }
  }

  async function updateResourceNote(resourceId: string, note: string): Promise<ResourceDTO> {
    setPending(resourceId, true)
    try {
      return await runtime.resources.updateNote(resourceId, note)
    } catch (cause) {
      reportError(cause)
      throw cause
    } finally {
      setPending(resourceId, false)
    }
  }

  async function saveTags(resourceId: string, nextTagNames: string[]): Promise<ResourceDTO> {
    setPending(resourceId, true)
    try {
      return await runtime.resources.setTags(resourceId, nextTagNames)
    } catch (cause) {
      reportError(cause)
      throw cause
    } finally {
      setPending(resourceId, false)
    }
  }

  async function batchAddTags(resourceIds: string[], tagNames: string[]): Promise<BatchTagMutationResultDTO> {
    setPendingMany(resourceIds, true)
    try {
      if (!runtime.resources.batchAddTags) {
        const message = '当前环境不支持批量添加标签'
        throw new Error(message)
      }
      return await runtime.resources.batchAddTags(resourceIds, tagNames)
    } catch (cause) {
      reportError(cause)
      throw cause
    } finally {
      setPendingMany(resourceIds, false)
    }
  }

  async function batchRemoveTags(resourceIds: string[], tagNames: string[]): Promise<BatchTagMutationResultDTO> {
    setPendingMany(resourceIds, true)
    try {
      if (!runtime.resources.batchRemoveTags) {
        const message = '当前环境不支持批量移除标签'
        throw new Error(message)
      }
      return await runtime.resources.batchRemoveTags(resourceIds, tagNames)
    } catch (cause) {
      reportError(cause)
      throw cause
    } finally {
      setPendingMany(resourceIds, false)
    }
  }

  /**
   * 批量删除经共享 js-kit 批量队列合并：同一同步动作内的多个 ID 会在微任务批中合并为一次
   * `runtime.resources.removeMany(ids)` 调用，并返回结构化结果 `{ deletedIds, failedIds, error? }`：
   * - 首个 await 前同步将全部 ID 入队，保证同轮次请求进入同一微任务批；
   * - 后端把 `resource not found` 视为幂等已删除；队列层也保留同一兜底语义；
   * - 遇到真实错误时不中断剩余项，结束后统一上报首个真实错误一次。
   */
  async function deleteResources(resourceIds: string[]): Promise<DeleteResourcesResult> {
    if (resourceIds.length === 0) return { deletedIds: [], failedIds: [] }
    const deletedIds: string[] = []
    const failedIds: string[] = []
    let firstError: unknown
    resourceIds.forEach(id => setPending(id, true))
    try {
      const settled = await Promise.allSettled(
        resourceIds.map(resourceId => enqueueResourceDelete(runtime, resourceId))
      )
      settled.forEach((result, index) => {
        const resourceId = resourceIds[index]!
        if (result.status === 'fulfilled') {
          if (result.value.deleted) {
            deletedIds.push(resourceId)
            return
          }
          failedIds.push(resourceId)
          if (firstError === undefined) {
            firstError = new Error(result.value.error ?? '')
          }
          return
        }
        if (isResourceNotFoundError(result.reason)) {
          deletedIds.push(resourceId)
          return
        }
        failedIds.push(resourceId)
        if (firstError === undefined) firstError = result.reason
      })
      if (firstError !== undefined) {
        reportError(firstError)
        return { deletedIds, failedIds, error: firstError }
      }
      return { deletedIds, failedIds }
    } finally {
      resourceIds.forEach(id => setPending(id, false))
    }
  }

  async function refreshSource(source: Pick<ResourceSourceView, 'id'>): Promise<ResourceDTO> {
    const sourceId = source.id
    refreshingSourceIds.value = [...new Set([...refreshingSourceIds.value, sourceId])]
    try {
      return await runtime.sources.refreshSource(sourceId)
    } catch (cause) {
      reportError(cause)
      throw cause
    } finally {
      refreshingSourceIds.value = refreshingSourceIds.value.filter(id => id !== sourceId)
    }
  }

  async function replaceResourceSource(
    sourceId: string,
    targetType: SourceType,
    input: string,
    forceTakeover = false
  ): Promise<ReplaceSourceResultDTO> {
    activeReplacingSourceIds.add(sourceId)
    replacingSourceIds.value = [...new Set([...replacingSourceIds.value, sourceId])]
    try {
      const result = await runtime.sources.replaceResourceSource(sourceId, targetType, input, forceTakeover)
      if (!result.conflicts || result.conflicts.length === 0) {
        clearThumbnailStateForSource(sourceId)
        for (const displaced of result.displaced_resources ?? []) {
          for (const src of displaced.sources) clearThumbnailStateForSource(src.id)
        }
      }
      return result
    } catch (cause) {
      reportError(cause)
      throw cause
    } finally {
      activeReplacingSourceIds.delete(sourceId)
      replacingSourceIds.value = replacingSourceIds.value.filter(id => id !== sourceId)
    }
  }

  async function replaceScannedFileSource(sourceId: string, path: string, snapshot: string): Promise<ResourceDTO> {
    activeReplacingSourceIds.add(sourceId)
    replacingSourceIds.value = [...new Set([...replacingSourceIds.value, sourceId])]
    try {
      const updated = await runtime.sources.replaceScannedFile(sourceId, path, snapshot)
      clearThumbnailStateForSource(sourceId)
      return updated
    } catch (cause) {
      reportError(cause)
      throw cause
    } finally {
      activeReplacingSourceIds.delete(sourceId)
      replacingSourceIds.value = replacingSourceIds.value.filter(id => id !== sourceId)
    }
  }

  /**
   * 批量找回统一入口：经共享微任务批量队列合并成一次 restoreSources 调用，
   * 并补齐与单条 replace wrapper 一致的在途状态与成功后缩略图缓存清理。
   */
  async function restoreSources(inputs: RestoreSourceInputDTO[]): Promise<RestoreSourceResultDTO[]> {
    const sourceIds = [...new Set(inputs.map(input => input.source_id))]
    sourceIds.forEach(id => activeReplacingSourceIds.add(id))
    replacingSourceIds.value = [...new Set([...replacingSourceIds.value, ...sourceIds])]
    try {
      const results = await restoreResourceSources(runtime, inputs)
      for (const result of results) {
        const input = inputs[result.index]
        const payload = result.result
        if (result.error || !payload || (payload.conflicts?.length ?? 0) > 0) continue
        if (input) clearThumbnailStateForSource(input.source_id)
        for (const displaced of payload.displaced_resources ?? []) {
          for (const src of displaced.sources) clearThumbnailStateForSource(src.id)
        }
      }
      return results
    } catch (cause) {
      reportError(cause)
      throw cause
    } finally {
      sourceIds.forEach(id => activeReplacingSourceIds.delete(id))
      const sourceIdSet = new Set(sourceIds)
      replacingSourceIds.value = replacingSourceIds.value.filter(id => !sourceIdSet.has(id))
    }
  }

  async function defaultOpenWith(target: string): Promise<string> {
    if (!runtime.isAvailable) return ''
    try {
      return await runtime.system.defaultOpenWith(target)
    } catch {
      return ''
    }
  }

  async function defaultOpenWithIcon(target: string): Promise<string | null> {
    if (!runtime.isAvailable) return null
    try {
      return await runtime.system.defaultOpenWithIcon(target)
    } catch {
      return null
    }
  }

  function resolveDefaultOpenWith(resource: ResourceView): Promise<string> {
    const preferred = resource.preferred
    if (!preferred?.location) return Promise.resolve('')
    if (preferred.type !== 'url' && !resource.available) return Promise.resolve('')
    return defaultOpenWith(preferred.location)
  }

  function resolveDefaultOpenWithIcon(resource: ResourceView | null): Promise<string | null> {
    const preferred = resource?.preferred
    if (!preferred?.location || (preferred.type !== 'url' && !resource?.available)) return Promise.resolve(null)
    return defaultOpenWithIcon(preferred.location)
  }

  async function openExternal(target: string): Promise<void> {
    try {
      await runtime.system.openExternal(target)
    } catch (cause) {
      reportError(cause)
      throw cause
    }
  }

  async function openWebPreview(url: string, title?: string): Promise<void> {
    try {
      if (runtime.system.openWebPreview) {
        await runtime.system.openWebPreview(url, title)
      } else {
        await runtime.system.openExternal(url)
      }
    } catch (cause) {
      reportError(cause)
      throw cause
    }
  }

  async function openResource(resource: ResourceView): Promise<void> {
    const preferred = resource.preferred
    if (!preferred?.location) return
    if (preferred.type !== 'url' && !resource.available) return
    await openExternal(preferred.location)
  }

  async function showPathInFileManager(filePath: string): Promise<void> {
    try {
      await runtime.system.showInFileManager(filePath)
    } catch (cause) {
      console.error('无法在文件管理器中打开文件', cause)
      notifier.warning('无法打开文件位置', '请检查文件是否还在原处')
    }
  }

  async function showInFileManager(source: ResourceSourceView): Promise<void> {
    await showPathInFileManager(source.location)
  }

  async function copyResource(resource: ResourceView): Promise<void> {
    const source = resource.preferred?.available
      ? resource.preferred
      : (resource.sources.find(item => item.available) ?? primarySource(resource))
    if (!source || !source.location) return
    if (source.type === 'file' && !source.available) return
    try {
      if (source.type === 'file') {
        await runtime.system.writeClipboardFilePath(source.location)
      } else {
        await runtime.system.writeClipboardText(source.location)
      }
      notifier.success('已复制到剪贴板')
    } catch (cause) {
      console.error('复制资源到剪贴板失败', cause)
      notifier.warning('无法复制到剪贴板，请稍后重试')
    }
  }

  async function copyLocation(source: ResourceSourceView): Promise<void> {
    if (!source.location) return
    try {
      await runtime.system.writeClipboardText(source.location)
      notifier.success('已复制到剪贴板')
    } catch (cause) {
      console.error('复制资源位置到剪贴板失败', cause)
      notifier.warning('无法复制到剪贴板，请稍后重试')
    }
  }

  async function setWallpaper(resource: ResourceView): Promise<void> {
    const source = primarySource(resource)
    if (!source) return
    if (source.type !== 'url' && !source.available) return
    if (source.type === 'url' && !source.location) return
    try {
      await runtime.system.setWallpaper(source.location, source.type === 'url')
      notifier.success('已设为桌面壁纸')
    } catch (cause) {
      console.error('设置桌面壁纸失败', cause)
      notifier.warning('无法设置桌面壁纸，请稍后重试')
    }
  }

  async function downloadUrlWithProgress(
    resource: ResourceView,
    source: ResourceSourceView,
    destinationPath: string
  ): Promise<string> {
    let stopListening: (() => void) | null = null
    setResourceDownloadProgress(resource.id, { bytesWritten: 0, totalBytes: -1, percent: null })
    try {
      stopListening =
        runtime.events.onDownloadProgress?.(event => {
          if (event.resource_id !== resource.id) return
          if (event.status === 'completed' || event.status === 'failed') {
            clearResourceDownloadProgress(resource.id)
            return
          }
          setResourceDownloadProgress(resource.id, {
            bytesWritten: event.bytes_written,
            totalBytes: event.total_bytes,
            percent: event.percent >= 0 ? Math.min(100, Math.max(0, Math.round(event.percent))) : null
          })
        }) ?? null
      return await runtime.system.downloadURLToPath(source.location, destinationPath, resource.id)
    } finally {
      stopListening?.()
      clearResourceDownloadProgress(resource.id)
    }
  }

  async function downloadResource(resource: ResourceView): Promise<void> {
    const source = downloadableUrlSource(resource)
    if (!source || activeDownloadResourceIds.has(resource.id)) return
    let destinationPath: string | null = null
    try {
      destinationPath = await runtime.system.chooseSavePath({
        filename: suggestedDownloadFilename(resource, source)
      })
    } catch (cause) {
      console.error('下载资源失败', cause)
      notifier.warning('下载失败，请稍后重试')
      return
    }
    if (!destinationPath || activeDownloadResourceIds.has(resource.id)) return
    activeDownloadResourceIds.add(resource.id)
    try {
      const savedPath = await downloadUrlWithProgress(resource, source, destinationPath)
      notifier.success('下载完成', {
        duration: DOWNLOAD_SUCCESS_TOAST_DURATION_MS,
        action: {
          label: '查看',
          onClick: () => showPathInFileManager(savedPath)
        }
      })
    } catch (cause) {
      console.error('下载资源失败', cause)
      notifier.warning('下载失败，请稍后重试')
    } finally {
      activeDownloadResourceIds.delete(resource.id)
    }
  }

  async function convertResourceToLocalFile(resource: ResourceView): Promise<ConvertToLocalFileResult> {
    const source = convertibleUrlSource(resource)
    if (!source) return { status: 'cancelled' }
    const isBusyForTarget = () => activeDownloadResourceIds.has(resource.id) || activeReplacingSourceIds.has(source.id)
    if (isBusyForTarget()) return { status: 'cancelled' }

    let destinationPath: string | null = null
    try {
      destinationPath = await runtime.system.chooseSavePath({
        title: '转换到本地文件',
        filename: suggestedDownloadFilename(resource, source)
      })
    } catch (cause) {
      console.error('转换到本地文件失败', cause)
      notifier.warning('转换失败，请稍后重试')
      return { status: 'failed', stage: 'download' }
    }
    if (!destinationPath || isBusyForTarget()) return { status: 'cancelled' }

    activeDownloadResourceIds.add(resource.id)
    setConverting(resource.id, true)
    let savedPath = ''
    try {
      try {
        savedPath = await downloadUrlWithProgress(resource, source, destinationPath)
      } catch (cause) {
        console.error('下载并转换到本地文件失败', cause)
        notifier.warning('转换失败，请稍后重试')
        return { status: 'failed', stage: 'download' }
      }

      try {
        const result = await replaceResourceSource(source.id, SourceType.SourceTypeFile, savedPath, false)
        if (result.conflicts && result.conflicts.length > 0) {
          return {
            status: 'conflict',
            resource,
            source,
            savedPath,
            conflicts: result.conflicts
          }
        }
        if (!result.resource) {
          notifier.warning('转换失败，请稍后重试')
          return { status: 'failed', stage: 'replace', savedPath }
        }
        notifier.success('已转换为本地文件', {
          duration: DOWNLOAD_SUCCESS_TOAST_DURATION_MS,
          action: {
            label: '查看',
            onClick: () => showPathInFileManager(savedPath)
          }
        })
        return {
          status: 'converted',
          resource: result.resource,
          displacedResources: result.displaced_resources ?? [],
          savedPath
        }
      } catch {
        // replaceResourceSource 已通过 reportError 上报错误，保留已下载文件且不重复弹 toast。
        return { status: 'failed', stage: 'replace', savedPath }
      }
    } finally {
      activeDownloadResourceIds.delete(resource.id)
      setConverting(resource.id, false)
    }
  }

  /**
   * 打开详情时的 URL 探测：不可用来源必探测；可用但媒体字段不全的直链也会补探。
   * 结论为 available/unavailable 时返回最新 ResourceDTO；inconclusive 时返回 null，
   * 其中不可用来源上报提示，可用来源的 best-effort 探测静默；请求错误统一上报。
   */
  async function probeURLSourceOnOpen(
    preferred: ResourceSourceView | null,
    kind?: ResourceKind
  ): Promise<ResourceDTO | null> {
    if (!runtime.isAvailable) return null
    if (!preferred || preferred.type !== 'url') return null
    if (preferred.available && !mediaMetaIncomplete(kind, preferred)) return null
    // 已可用来源只为补齐展示字段而探测，失败是 best-effort，不弹可用性告警。
    const recheckingAvailability = !preferred.available
    try {
      const result = await runtime.sources.probeOnOpen(preferred.id)
      if (result.outcome === SourceProbeOutcome.SourceProbeOutcomeInconclusive) {
        if (recheckingAvailability) {
          reportError(result.message, '暂时无法检测该链接，请检查网络后重试')
        }
        return null
      }
      return result.resource ?? null
    } catch (cause) {
      reportError(cause)
      return null
    }
  }

  const playbackErrorProbes = new Map<string, Promise<ResourceDTO | null>>()
  const playbackErrorProbeCooldownUntil = new Map<string, number>()

  /**
   * 媒体播放失败时的静默 URL 复检：
   * - 仅对当前仍标记为 available 的 URL 来源触发；
   * - 同源在途并发合并，并按结果区分冷却（inconclusive 5s / 确定结果 60s），避免反复悬停产生请求风暴；
   * - 失败或 inconclusive 静默返回 null，状态更新时返回最新 ResourceDTO 供调用页同步。
   */
  function probeURLSourceOnPlaybackError(preferred: ResourceSourceView | null): Promise<ResourceDTO | null> {
    if (!runtime.isAvailable) return Promise.resolve(null)
    if (!preferred || preferred.type !== 'url' || !preferred.available) return Promise.resolve(null)

    const key = `${preferred.id}:${preferred.location}`
    const inFlight = playbackErrorProbes.get(key)
    if (inFlight) return inFlight

    const now = Date.now()
    for (const [entryKey, until] of playbackErrorProbeCooldownUntil) {
      if (until <= now) playbackErrorProbeCooldownUntil.delete(entryKey)
    }
    const cooldownUntil = playbackErrorProbeCooldownUntil.get(key)
    if (cooldownUntil !== undefined && now < cooldownUntil) {
      return Promise.resolve(null)
    }

    const probe = runtime.sources
      .probeOnOpen(preferred.id)
      .then(result => {
        if (result.outcome === SourceProbeOutcome.SourceProbeOutcomeInconclusive) {
          playbackErrorProbeCooldownUntil.set(key, Date.now() + PLAYBACK_PROBE_INCONCLUSIVE_COOLDOWN_MS)
          return null
        }
        playbackErrorProbeCooldownUntil.set(key, Date.now() + PLAYBACK_PROBE_DEFINITIVE_COOLDOWN_MS)
        return result.resource ?? null
      })
      .catch(() => {
        playbackErrorProbeCooldownUntil.set(key, Date.now() + PLAYBACK_PROBE_INCONCLUSIVE_COOLDOWN_MS)
        return null
      })
      .finally(() => {
        playbackErrorProbes.delete(key)
      })
    playbackErrorProbes.set(key, probe)
    return probe
  }

  const thumbnailSaves = new Map<string, Promise<boolean>>()

  function saveSourceThumbnail(thumbnailUrl: string, jpeg: Blob): Promise<boolean> {
    const inFlight = thumbnailSaves.get(thumbnailUrl)
    if (inFlight) return inFlight
    const save = runtime.media
      .saveThumbnail(thumbnailUrl, jpeg)
      .then(() => true)
      .catch(() => false)
      .finally(() => {
        thumbnailSaves.delete(thumbnailUrl)
      })
    thumbnailSaves.set(thumbnailUrl, save)
    return save
  }

  return {
    runtime,
    isBusy,
    pendingResourceIds,
    refreshingSourceIds,
    replacingSourceIds,
    convertingResourceIds,
    fileManagerIconUrl,
    reportError,
    renameResource,
    updateResourceNote,
    saveTags,
    batchAddTags,
    batchRemoveTags,
    deleteResources,
    refreshSource,
    replaceResourceSource,
    replaceScannedFileSource,
    restoreSources,
    defaultOpenWith,
    defaultOpenWithIcon,
    fileManagerIcon,
    resolveDefaultOpenWith,
    resolveDefaultOpenWithIcon,
    openExternal,
    openWebPreview,
    openResource,
    showInFileManager,
    copyResource,
    copyLocation,
    downloadResource,
    convertResourceToLocalFile,
    setWallpaper,
    probeURLSourceOnOpen,
    probeURLSourceOnPlaybackError,
    saveSourceThumbnail
  }
}
