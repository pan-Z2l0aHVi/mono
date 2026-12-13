import { toast } from '@greypan/web-ui/components/toast'
import { computed, onScopeDispose, ref } from 'vue'

import { primarySource } from '@/components/library/presentation'
import { createPreviewLease } from '@/components/library/previewLease'
import { clearThumbnailStateForSource } from '@/components/library/thumbnailState'
import { createLibraryRuntime, type SourceLocationConflictDTO } from '@/services/library'
import { userMessage } from '@/services/library/userMessage'
import { useLibraryStore, type ResourceSourceView, type ResourceView } from '@/stores/library'

import type { SourceType } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

export interface ReplaceResourceTarget {
  resource: ResourceView
  source: ResourceSourceView
}

const open = ref(false)
const target = ref<ReplaceResourceTarget | null>(null)
const busy = ref(false)
const conflicts = ref<SourceLocationConflictDTO[]>([])

const replacingSourceIds = computed(() => (busy.value && target.value ? [target.value.source.id] : []))

export function openReplaceResource(resource: ResourceView, source?: ResourceSourceView | null) {
  if (busy.value) return
  const resolvedSource = source ?? primarySource(resource)
  if (!resolvedSource) return
  target.value = { resource, source: resolvedSource }
  conflicts.value = []
  open.value = true
}

export function closeReplaceResource() {
  if (busy.value) return
  open.value = false
  conflicts.value = []
}

export function clearReplaceResourceConflicts() {
  conflicts.value = []
}

export function resetReplaceResourceHost() {
  open.value = false
  target.value = null
  busy.value = false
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
        conflicts.value = []
        open.value = false
        toast.warning(userMessage(cause, '来源已替换，但名称或标签更新失败'))
        return
      }

      void previewLease.clear()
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
    replacingSourceIds,
    previewLease,
    openReplaceResource,
    closeReplaceResource,
    clearReplaceResourceConflicts,
    submitReplace,
    chooseFilePath,
    readClipboardText
  }
}
