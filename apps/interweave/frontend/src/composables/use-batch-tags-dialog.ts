import { toast } from '@greypan/web-ui/components/toast'
import { computed, ref, watch, type Ref } from 'vue'

import type { BatchTagMutationResultDTO, ResourceDTO } from '@/services/library'
import type { ResourceView } from '@/stores/library'
import type { BatchTagsMode, BatchTagsSubmitPayload } from '@/utils/library/tags'

export interface BatchTagsDialogControllerOptions {
  selectedResources: Ref<ResourceView[]>
  visibleResources: Ref<ResourceView[]>
  selectionMode: Ref<boolean>
  batchAddTags: (resourceIds: string[], tagNames: string[]) => Promise<BatchTagMutationResultDTO>
  batchRemoveTags: (resourceIds: string[], tagNames: string[]) => Promise<BatchTagMutationResultDTO>
  upsertResources: (resources: ResourceDTO[]) => void
}

/**
 * 资料库与相册页共享的批量标签弹窗状态机：
 * - 统一派生 `batchAvailableCount` 与被筛选隐藏的已选可用数；
 * - 统一执行批量增/删、单次 `upsertResources` 回写与单条合并 toast；
 * - 随 `selectionMode` 退出（非忙态）或路由离场自动关闭弹窗，避免僵尸弹窗。
 */
export function useBatchTagsDialog(options: BatchTagsDialogControllerOptions) {
  const open = ref(false)
  const mode = ref<BatchTagsMode>('add')
  const busy = ref(false)
  let pendingCloseOnLeave = false

  const batchAvailableCount = computed(
    () => options.selectedResources.value.filter(resource => resource.available).length
  )

  const visibleIdSet = computed(() => new Set(options.visibleResources.value.map(resource => resource.id)))

  const hiddenSelectedAvailableCount = computed(
    () =>
      options.selectedResources.value.filter(resource => resource.available && !visibleIdSet.value.has(resource.id))
        .length
  )

  watch(options.selectionMode, active => {
    if (!active && !busy.value) {
      open.value = false
    }
  })

  function openBatchAddTags() {
    if (batchAvailableCount.value === 0) return
    pendingCloseOnLeave = false
    mode.value = 'add'
    open.value = true
  }

  function openBatchRemoveTags() {
    if (batchAvailableCount.value === 0) return
    pendingCloseOnLeave = false
    mode.value = 'remove'
    open.value = true
  }

  function closeOnLeave() {
    if (busy.value) {
      pendingCloseOnLeave = true
      return
    }
    open.value = false
  }

  async function handleSubmit(payload: BatchTagsSubmitPayload) {
    if (busy.value || payload.resourceIds.length === 0 || payload.tagNames.length === 0) return
    busy.value = true
    try {
      const result =
        payload.mode === 'add'
          ? await options.batchAddTags(payload.resourceIds, payload.tagNames)
          : await options.batchRemoveTags(payload.resourceIds, payload.tagNames)

      if (result.updated_resources.length > 0) {
        options.upsertResources(result.updated_resources)
      }
      open.value = false

      const updatedCount = result.updated_resources.length
      const details: string[] = []
      if (result.skipped_protected_tags.length > 0) {
        details.push(`已跳过受保护标签：${result.skipped_protected_tags.join('、')}`)
      }
      if (result.skipped_unavailable_ids.length > 0) {
        details.push(`已跳过 ${result.skipped_unavailable_ids.length} 个不可用资源`)
      }
      if (result.failed_ids.length > 0) {
        details.push(`${result.failed_ids.length} 个资源操作失败`)
      }

      if (details.length > 0) {
        const heading =
          updatedCount > 0
            ? payload.mode === 'add'
              ? `已为 ${updatedCount} 个资源添加标签`
              : `已从 ${updatedCount} 个资源移除标签`
            : '部分标签未更新'
        toast.warning(heading, { position: 'top-center', message: details.join('；') })
        return
      }

      if (updatedCount > 0) {
        toast.success(
          payload.mode === 'add' ? `已为 ${updatedCount} 个资源添加标签` : `已从 ${updatedCount} 个资源移除标签`,
          { position: 'top-center' }
        )
        return
      }

      toast.success(payload.mode === 'add' ? '所选资源已包含这些标签' : '所选资源未包含这些标签', {
        position: 'top-center'
      })
    } catch {
      // 错误已由 useResourceActions.reportError 上报；保留弹窗供用户修正重试。
    } finally {
      busy.value = false
      if (pendingCloseOnLeave || !options.selectionMode.value) {
        pendingCloseOnLeave = false
        open.value = false
      }
    }
  }

  return {
    open,
    mode,
    busy,
    batchAvailableCount,
    hiddenSelectedAvailableCount,
    openBatchAddTags,
    openBatchRemoveTags,
    closeOnLeave,
    handleSubmit
  }
}
