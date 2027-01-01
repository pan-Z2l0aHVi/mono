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
  isRSSFeedEvent,
  isSyncBatchEvent,
  isSyncFolderEvent,
  isUIFilterCommandEvent,
  IngestionOrigin,
  type AddRSSFeedInputDTO,
  type AddSyncExclusionPathsResultDTO,
  type AddSyncFolderInputDTO,
  type BatchTagMutationFailureDTO,
  type BatchTagMutationResultDTO,
  type BridgeResourcesDTO,
  type ClipboardContentDTO,
  type CometDTO,
  type CooccurringTagDTO,
  type CreateResourceBatchResultDTO,
  type DeleteResourcesResultDTO,
  type GravityLinkDTO,
  type ImportExpansion,
  type LibraryChangedEventDTO,
  type LibraryMapCapabilities,
  type LibraryQueueItem,
  type LibraryQueueItemStatus,
  type LibraryRSSCapabilities,
  type LibraryRuntime,
  type LocalMapDTO,
  type OrbitDTO,
  type PlanetDTO,
  type ResourceBatchProgressDTO,
  type ResourceDTO,
  type RestoreSourceInputDTO,
  type RestoreSourceResultDTO,
  type RSSFeedDTO,
  type RSSFeedEventDTO,
  type RSSFeedPreviewDTO,
  RSSFeedStatus,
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
  type LibraryUICapabilities,
  type UIFilterCommandDTO,
  type UIFilterCriteriaDTO,
  type UIGalleryFilterStateDTO,
  type UILibraryFilterStateDTO,
  type UIViewStateDTO,
  type UniverseBoundsDTO,
  type UniverseDTO
} from './types'

export type {
  ReplaceSourceResultDTO,
  SourceLocationConflictDTO
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
