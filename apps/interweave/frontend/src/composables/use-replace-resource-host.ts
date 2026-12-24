import { toast } from '@greypan/web-ui/components/toast'
import { computed, onScopeDispose, ref, watch } from 'vue'

import { createLibraryRuntime, type SourceLocationConflictDTO } from '@/services/library'
import { userMessage } from '@/services/library/user-message'
import { useLibraryStore, type ResourceSourceView, type ResourceView } from '@/stores/library'
import { primarySource } from '@/utils/library/presentation'
import { createPreviewLease } from '@/utils/library/preview-lease'
import { clearThumbnailStateForSource } from '@/utils/library/thumbnail-state'

import { SourceType } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

export interface ReplaceResourceTarget {
  resource: ResourceView
  source: ResourceSourceView
}

export interface ReplaceResourceInitialState {
  targetType: SourceType
  location: string
}

const open = ref(false)
const target = ref<ReplaceResourceTarget | null>(null)
const busy = ref(false)
const conflicts = ref<SourceLocationConflictDTO[]>([])
const initialState = ref<ReplaceResourceInitialState | null>(null)

watch(
  open,
  (next, prev) => {
    if (prev && !next) {
      initialState.value = null
    }
  },
  { flush: 'sync' }
)

const replacingSourceIds = computed(() => (busy.value && target.value ? [target.value.source.id] : []))

export function openReplaceResource(resource: ResourceView, source?: ResourceSourceView | null) {
  if (busy.value) return
  const resolvedSource = source ?? primarySource(resource)
  if (!resolvedSource) return
  target.value = { resource, source: resolvedSource }
  initialState.value = null
  conflicts.value = []
  open.value = true
}

/**
 * 以预填目标位置与冲突列表打开全局「更换资源」弹窗（例如「转换到本地文件」命中唯一性冲突时）。
 * 若当前正在提交或已有弹窗打开，返回 false 以避免抢占其他操作。
 */
export interface ReplaceResourceConflictOptions {
  resource: ResourceView
  source: ResourceSourceView
  targetType: SourceType
  location: string
  conflicts: SourceLocationConflictDTO[]
}

export function openReplaceResourceWithConflict(options: ReplaceResourceConflictOptions): boolean {
  if (busy.value || open.value) return false
  target.value = { resource: options.resource, source: options.source }
  initialState.value = { targetType: options.targetType, location: options.location }
  conflicts.value = options.conflicts
  open.value = true
  return true
}

/**
 * 转换到本地文件命中库内唯一性冲突时，复用全局「更换资源」弹窗；若弹窗正忙则给出可见告警。
 */
export function openConvertToLocalConflict(payload: {
  resource: ResourceView
  source: ResourceSourceView
  savedPath: string
  conflicts: SourceLocationConflictDTO[]
}): boolean {
  const opened = openReplaceResourceWithConflict({
    resource: payload.resource,
    source: payload.source,
    targetType: SourceType.SourceTypeFile,
    location: payload.savedPath,
    conflicts: payload.conflicts
  })
  if (!opened) {
    toast.warning('文件已保存，但目标路径已被其他资源占用，请稍后通过「更换资源」处理')
  }
  return opened
}

export function closeReplaceResource() {
  if (busy.value) return
  open.value = false
  initialState.value = null
  conflicts.value = []
}

export function clearReplaceResourceConflicts() {
  conflicts.value = []
}

export function resetReplaceResourceHost() {
  open.value = false
  target.value = null
  busy.value = false
  initialState.value = null
  conflicts.value = []
}

export function useReplaceResourceHost() {
  const runtime = createLibraryRuntime()
  const store = useLibraryStore()
  const previewLease = createPreviewLease(runtime, { maxConcurrency: 1 })

  onScopeDispose(() => {
    void previewLease.clear()
    previewLease.dispose()
  })

  async function submitReplace(payload: {
    targetType: SourceType
    location: string
    forceTakeover: boolean
    title?: string
    tags?: string[]
  }) {
    const current = target.value
    if (!current || busy.value) return
    busy.value = true
    try {
      const result = await runtime.sources.replaceResourceSource(
        current.source.id,
        payload.targetType,
        payload.location,
        payload.forceTakeover
      )
      if (result.conflicts && result.conflicts.length > 0) {
        conflicts.value = result.conflicts
        return
      }
      clearThumbnailStateForSource(current.source.id)
      if (result.resource) {
        store.upsertResource(result.resource)
      }
      if (result.displaced_resources && result.displaced_resources.length > 0) {
        for (const displaced of result.displaced_resources) {
          for (const src of displaced.sources) clearThumbnailStateForSource(src.id)
          store.upsertResource(displaced)
        }
      }

      try {
        if (payload.title && payload.title !== current.resource.title) {
          const renamed = await runtime.resources.updateTitle(current.resource.id, payload.title)
          if (renamed) store.upsertResource(renamed)
        }
        if (payload.tags) {
          const tagged = await runtime.resources.setTags(current.resource.id, payload.tags)
          if (tagged) store.upsertResource(tagged)
        }
      } catch (cause) {
        void previewLease.clear()
        initialState.value = null
        conflicts.value = []
        open.value = false
        toast.warning(userMessage(cause, '来源已替换，但名称或标签更新失败'))
        return
      }

      void previewLease.clear()
      initialState.value = null
      conflicts.value = []
      open.value = false
      toast.success('已替换资源')
    } catch (cause) {
      toast.error(userMessage(cause, '替换资源失败，请重试'))
    } finally {
      busy.value = false
    }
  }

  async function chooseFilePath(): Promise<string | null> {
    try {
      return await runtime.system.chooseFilePath()
    } catch (cause) {
      toast.error(userMessage(cause, '选择文件失败，请重试'))
      return null
    }
  }

  async function readClipboardText(): Promise<string> {
    try {
      return await runtime.system.readClipboardText()
    } catch {
      return ''
    }
  }

  return {
    open,
    target,
    busy,
    conflicts,
    initialState,
    replacingSourceIds,
    previewLease,
    openReplaceResource,
    openReplaceResourceWithConflict,
    closeReplaceResource,
    clearReplaceResourceConflicts,
    submitReplace,
    chooseFilePath,
    readClipboardText
  }
}
