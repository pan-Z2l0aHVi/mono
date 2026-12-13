import { toast } from '@greypan/web-ui/components/toast'
import { computed, ref } from 'vue'

import { primarySource } from '@/components/library/presentation'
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
      let latestResource = result.resource
      if (payload.title && payload.title !== current.resource.title) {
        latestResource = await runtime.resources.updateTitle(current.resource.id, payload.title)
      }
      if (payload.tags) {
        latestResource = await runtime.resources.setTags(current.resource.id, payload.tags)
      }
      if (latestResource) {
        store.upsertResource(latestResource)
      }
      if (result.displaced_resources && result.displaced_resources.length > 0) {
        for (const displaced of result.displaced_resources) {
          for (const src of displaced.sources) clearThumbnailStateForSource(src.id)
          store.upsertResource(displaced)
        }
      }
      conflicts.value = []
      open.value = false
      toast.success('已更换资源')
    } catch (cause) {
      toast.error(userMessage(cause, '更换资源失败，请重试'))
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
    openReplaceResource,
    closeReplaceResource,
    clearReplaceResourceConflicts,
    submitReplace,
    chooseFilePath,
    readClipboardText
  }
}
