import { toast } from '@greypan/web-ui/components/toast'
import { computed, onScopeDispose, type Ref } from 'vue'

import { openReplaceResource, useReplaceResourceHost } from '@/composables/use-replace-resource-host'
import type {
  LibraryRuntime,
  ReplaceSourceResultDTO,
  RestoreSourceInputDTO,
  RestoreSourceResultDTO
} from '@/services/library'
import { useLibraryStore, type ResourceSourceView, type ResourceView } from '@/stores/library'
import { isEmptySource } from '@/utils/library/presentation'
import { createPreviewLease, type PreviewLease } from '@/utils/library/preview-lease'
import { createLibraryRestoreQueue, createLibraryRestoreQueueItem } from '@/utils/library/restore'
import { createRestoreSession, type RestoreSession } from '@/utils/library/restore-session'

import type { ResourceDTO } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import type { SourceType } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

export interface RestoreDialogHostOptions {
  runtime: LibraryRuntime
  replacingSourceIds: Ref<string[]>
  replaceResourceSource: (
    sourceId: string,
    targetType: SourceType,
    input: string,
    forceTakeover?: boolean
  ) => Promise<ReplaceSourceResultDTO>
  replaceScannedFileSource: (sourceId: string, path: string, snapshot: string) => Promise<ResourceDTO>
  restoreSources: (inputs: RestoreSourceInputDTO[]) => Promise<RestoreSourceResultDTO[]>
  reportError: (cause: unknown, fallback?: string) => void
  previewLease?: PreviewLease
}

/**
 * 统一托管找回资源会话（RestoreDialog）与「更换资源」触发入口，
 * 供资源库（LibraryPage）与画廊（GalleryPage）共享，避免页面重复接线。
 */
export function useRestoreDialogHost(options: RestoreDialogHostOptions) {
  const store = useLibraryStore()
  const replaceHost = useReplaceResourceHost()
  const ownsLease = !options.previewLease
  const lease = options.previewLease ?? createPreviewLease(options.runtime)

  const restoreSession: RestoreSession = createRestoreSession(
    {
      allUnavailableFiles: () =>
        store.activeResources.flatMap(resource =>
          resource.sources
            .filter(source => source.type === 'file' && !source.available && !isEmptySource(source))
            .map(source => createLibraryRestoreQueueItem(resource, source))
        )
    },
    {
      chooseFilePath: () => options.runtime.system.chooseFilePath(),
      chooseDirectory: () => options.runtime.system.chooseDirectory(),
      startScan: (ids, directory) => options.runtime.sources.startRecoveryScan(ids, directory),
      pollScan: id => options.runtime.sources.pollRecoveryScan(id),
      cancelScan: id => options.runtime.sources.cancelRecoveryScan(id),
      discardScan: id => options.runtime.sources.discardRecoveryScan(id),
      replaceResourceSource: (sourceId, targetType, input, forceTakeover = false) =>
        options.replaceResourceSource(sourceId, targetType, input, forceTakeover),
      replaceScannedFileSource: (sourceId, path, snapshot) =>
        options.replaceScannedFileSource(sourceId, path, snapshot),
      restoreSources: inputs => options.restoreSources(inputs),
      upsertResources: resources => store.upsertResources(resources),
      lease,
      notifyInfo: message => toast.info(message, { position: 'top-center' }),
      notifyWarning: message => toast.warning(message, { position: 'top-center' }),
      notifyError: message => toast.error(message, { position: 'top-center' }),
      reportError: options.reportError
    }
  )

  onScopeDispose(() => {
    restoreSession.dispose()
    if (ownsLease) lease.dispose()
  })

  const combinedReplacingSourceIds = computed(() => [
    ...options.replacingSourceIds.value,
    ...replaceHost.replacingSourceIds.value
  ])

  function handleReplaceSource(source: ResourceSourceView) {
    const resource = store.activeResources.find(item => item.sources.some(itemSource => itemSource.id === source.id))
    if (!resource) return
    openReplaceResource(resource, source)
  }

  function handleRecoverSource(source: ResourceSourceView) {
    const resource = store.activeResources.find(item => item.sources.some(itemSource => itemSource.id === source.id))
    if (!resource) return
    restoreSession.openWith([createLibraryRestoreQueueItem(resource, source)])
  }

  function handleBatchRestore(resources: ResourceView[]) {
    const items = createLibraryRestoreQueue(resources)
    if (!items.length) return
    restoreSession.openWith(items)
  }

  return {
    restoreSession,
    combinedReplacingSourceIds,
    handleReplaceSource,
    handleRecoverSource,
    handleBatchRestore
  }
}
