import type { LibraryRuntime } from './types'
import { createWailsLibraryRuntime } from './wails'

export function createLibraryRuntime(): LibraryRuntime {
  return createWailsLibraryRuntime()
}

export {
  isPreviewRevokedEvent,
  isResourceBatchProgressEvent,
  isSourceAvailabilityEvent,
  isSyncBatchEvent,
  isSyncFolderEvent,
  type AddSyncFolderInputDTO,
  type ClipboardContentDTO,
  type CreateResourceBatchResultDTO,
  type ImportExpansion,
  type LibraryQueueItem,
  type LibraryQueueItemStatus,
  type LibraryRuntime,
  type ResourceBatchProgressDTO,
  type SourceAvailabilityEventDTO,
  type SyncBatchEventDTO,
  type SyncExclusionDTO,
  type SyncExclusionInputDTO,
  SyncExclusionKind,
  type SyncFolderDTO,
  type SyncFolderEventDTO,
  SyncFolderStatus,
  type SyncPrescanResultDTO,
  type SyncReconcileResultDTO,
  type SyncSubdirCountDTO
} from './types'
