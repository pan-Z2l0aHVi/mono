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
  type CometDTO,
  type CooccurringTagDTO,
  type CreateResourceBatchResultDTO,
  type GravityLinkDTO,
  type ImportExpansion,
  type LibraryChangedEventDTO,
  type LibraryMapCapabilities,
  type LibraryQueueItem,
  type LibraryQueueItemStatus,
  type LibraryRuntime,
  type LocalMapDTO,
  type OrbitDTO,
  type PlanetDTO,
  type ResourceBatchProgressDTO,
  type SourceAvailabilityEventDTO,
  type StarDTO,
  type StarSystemDTO,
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
  type UniverseBoundsDTO,
  type UniverseDTO
} from './types'
