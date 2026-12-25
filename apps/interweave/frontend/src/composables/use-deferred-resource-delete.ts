import type { DeleteResourcesResult } from '@/composables/use-resource-actions'
import { scheduleUndoable } from '@/composables/use-undo-toast'
import { useLibraryStore, type ResourceView } from '@/stores/library'

export interface DeferredResourceDeleteDeps {
  deleteResources: (resourceIds: string[]) => Promise<DeleteResourcesResult>
}

export interface ScheduleDeleteResourcesOptions {
  resources: readonly ResourceView[]
  /** 乐观隐藏后立即执行的页面 UI 收尾（如关闭详情/预览抽屉、退出多选、焦点归还）。 */
  onAfterHide?: (acceptedIds: string[]) => void
}

/**
 * 资源库、画廊与星图共享的延迟删除 helper：
 * 1. 先通过 libraryStore.markPendingDelete 乐观隐藏并过滤已待删 ID；
 * 2. 立即执行调用页 UI 收尾；
 * 3. 弹出 5s 可撤销 toast，撤销时无损恢复，到期时原子落库并按 failedIds 精确回滚。
 */
export function useDeferredResourceDelete(deps: DeferredResourceDeleteDeps) {
  const store = useLibraryStore()

  function scheduleDeleteResources(options: ScheduleDeleteResourcesOptions): string[] {
    if (options.resources.length === 0) return []
    const requestedIds = options.resources.map(resource => resource.id)
    const acceptedIds = store.markPendingDelete(requestedIds)
    if (acceptedIds.length === 0) return []

    const acceptedSet = new Set(acceptedIds)
    const acceptedResources = options.resources.filter(resource => acceptedSet.has(resource.id))

    options.onAfterHide?.(acceptedIds)

    const heading =
      acceptedIds.length === 1
        ? `已删除「${acceptedResources[0]?.title ?? ''}」`
        : `已删除 ${acceptedIds.length} 个资源`

    scheduleUndoable({
      scope: 'global',
      heading,
      onUndo: () => {
        store.restorePendingDelete(acceptedIds)
      },
      onCommit: async () => {
        try {
          const { deletedIds, failedIds } = await deps.deleteResources(acceptedIds)
          if (deletedIds.length > 0) {
            store.commitPendingDelete(deletedIds)
          }
          if (failedIds.length > 0) {
            store.restorePendingDelete(failedIds)
          }
        } catch (err) {
          store.restorePendingDelete(acceptedIds)
          throw err
        }
      }
    })

    return acceptedIds
  }

  return {
    scheduleDeleteResources
  }
}
