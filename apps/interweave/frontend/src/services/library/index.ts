import type { LibraryRuntime } from './types'
import { createWailsLibraryRuntime } from './wails'

export function createLibraryRuntime(): LibraryRuntime {
  return createWailsLibraryRuntime()
}

export {
  isPreviewRevokedEvent,
  isResourceBatchProgressEvent,
  isSourceAvailabilityEvent,
  isLibraryChangedEvent,
  isSyncBatchEvent,
  isSyncFolderEvent,
  type AddSyncExclusionPathsResultDTO,
  type AddSyncFolderInputDTO,
  type BridgeResourcesDTO,
  type ClipboardContentDTO,
  type CreateResourceBatchResultDTO,
  type GlobalMapDTO,
  type ImportExpansion,
  type LibraryMapCapabilities,
  type LibraryQueueItem,
  type LibraryQueueItemStatus,
  type LibraryRuntime,
  type LocalMapDTO,
  type MapBoundsDTO,
  type ResourceBatchProgressDTO,
  type SourceAvailabilityEventDTO,
  type LibraryChangedEventDTO,
  type SyncBatchEventDTO,
  type SyncExclusionDTO,
  type SyncExclusionInputDTO,
  SyncExclusionKind,
  type SyncFolderDTO,
  type SyncFolderEventDTO,
  SyncFolderStatus,
  type SyncPrescanResultDTO,
  type SyncReconcileResultDTO,
  type SyncSubdirCountDTO,
  type TagEdgeDTO,
  type TagNodeDTO,
  type UnconnectedResourcesDTO
} from './types'
