import type { RecoveryCandidate } from '../core'
import type { ResourceKind, SourceType, SyncExclusionKind, SyncFolderStatus, TagColor } from '../storage'

export type { ResourceKind, SyncExclusionKind, SyncFolderStatus }

export type RecoveryCandidateDTO = RecoveryCandidate

export interface TagDTO {
  id: string
  name: string
  created_at: number
  color: TagColor
}

export interface SourceMetadataDTO {
  title: string
  site_name: string
  description: string
  favicon_url: string
  embed_blocked?: boolean
}

export interface SourceDTO {
  id: string
  resource_id: string
  type: SourceType
  location: string
  available: boolean
  media_url?: string
  thumbnail_url?: string
  is_preferred: boolean
  order_index: number
  metadata?: SourceMetadataDTO | null
  width?: number
  height?: number
  duration_ms?: number
  created_at: number
  updated_at: number
}

export interface ResourceDTO {
  id: string
  title: string
  kind?: ResourceKind
  size_bytes?: number | null
  manual: boolean
  note: string
  created_at: number
  updated_at: number
  sources: SourceDTO[]
  tags: TagDTO[]
}

export interface CreateResourceInputDTO {
  kind: SourceType
  location: string
  title?: string
  tags?: string[]
}

export interface CreateResourceBatchResultDTO {
  index: number
  resource?: ResourceDTO | null
  error?: string
  skipped?: boolean
  cancelled?: boolean
}

export declare enum ResourceBatchStatus {
  $zero = '',
  ResourceBatchStatusCreated = 'created',
  ResourceBatchStatusSkipped = 'skipped',
  ResourceBatchStatusFailed = 'failed',
  ResourceBatchStatusCancelled = 'cancelled'
}

export interface ResourceBatchProgressDTO {
  batch_id: string
  index: number
  status: ResourceBatchStatus
  done: number
  total: number
  resource?: ResourceDTO | null
  error?: string
}

export interface FilePreviewDTO {
  kind: ResourceKind
  token?: string
  media_url?: string
  thumbnail_url?: string
}

export interface ImportExpansionDTO {
  files: string[]
  folders: number
}

export interface LibraryChangedEventDTO {
  scope: string
  resource_ids: string[]
  origin: string
}

export interface ResourceLocationMatchDTO {
  resource_id: string
  title: string
  location: string
}

export interface SourceAvailabilityEventDTO {
  source_id: string
  resource_id: string
  type: SourceType
  available: boolean
  size_bytes?: number | null
  changed_at: number
}

export interface SourceLocationConflictDTO {
  resource_id: string
  resource_title: string
  source_id: string
  location: string
}

export interface ReplaceSourceResultDTO {
  resource?: ResourceDTO | null
  displaced_resources?: ResourceDTO[]
  conflicts?: SourceLocationConflictDTO[]
}

export declare enum SourceProbeOutcome {
  $zero = '',
  SourceProbeOutcomeAvailable = 'available',
  SourceProbeOutcomeUnavailable = 'unavailable',
  SourceProbeOutcomeInconclusive = 'inconclusive'
}

export interface SourceProbeResultDTO {
  source?: SourceDTO | null
  resource?: ResourceDTO | null
  outcome: SourceProbeOutcome
  message?: string
}

export interface RecoveryScanUpdateDTO {
  candidates: RecoveryCandidateDTO[]
  checked: number
  currentDirectory: string
  skipped: number
  done: boolean
  cancelled: boolean
  error: string
}

export interface SyncExclusionDTO {
  id: string
  folder_id: string
  kind: SyncExclusionKind
  pattern: string
  created_at: number
}

export interface SyncExclusionInputDTO {
  kind: SyncExclusionKind
  pattern: string
}

export interface SyncFolderDTO {
  id: string
  root_path: string
  enabled: boolean
  status: SyncFolderStatus
  last_error: string
  last_synced_at: number
  created_at: number
  synced_count: number
  exclusions: SyncExclusionDTO[]
  breaker_missing_count: number
  breaker_generation: number
}

export interface AddSyncExclusionPathsResultDTO {
  folder: SyncFolderDTO
  added_count: number
  skipped_outside_count: number
  skipped_missing_count: number
}

export interface AddSyncFolderInputDTO {
  root_path: string
  exclusions?: SyncExclusionInputDTO[]
}

export interface SyncBatchEventDTO {
  folder_id: string
  added_ids: string[]
  updated_ids: string[]
  removed_ids: string[]
  full_reload: boolean
}

export interface SyncFolderEventDTO {
  folder: SyncFolderDTO
  syncing: boolean
  progress_done: number
  progress_total: number
}

export interface SyncSubdirCountDTO {
  rel_path: string
  name: string
  file_count: number
}

export interface SyncPrescanResultDTO {
  root_path: string
  total_files: number
  subdirs: SyncSubdirCountDTO[]
}

export interface SyncReconcileResultDTO {
  added_ids: string[]
  updated_ids: string[]
  removed_ids: string[]
  tripped_state?: SyncFolderStatus
}

export interface OrbitDTO {
  kind: string
  semi_major: number
  semi_minor: number
  focus_shift: number
  rotation: number
  initial_phase: number
  angular_speed: number
}

export interface StarSystemDTO {
  id: number
  multi_star: boolean
  arm_index: number
  spiral_t: number
  center_x: number
  center_y: number
  orbit_radius: number
  initial_angle: number
  angular_speed: number
  core_angular_speed: number
  bounding_radius: number
  star_ids: string[]
}

export interface StarDTO {
  tag_id: string
  name: string
  color: TagColor
  system_id: number
  x: number
  y: number
  local_x: number
  local_y: number
  radius: number
  envelope_radius: number
  tilt_angle: number
  degree: number
  resource_count: number
  top_priority: boolean
}

export interface PlanetDTO {
  resource_id: string
  title: string
  kind: ResourceKind
  thumbnail_url?: string
  available: boolean
  system_id: number
  star_ids: string[]
  shared: boolean
  x: number
  y: number
  radius: number
  orbit: OrbitDTO
}

export interface CometDTO {
  resource_id: string
  title: string
  kind: ResourceKind
  thumbnail_url?: string
  available: boolean
  x: number
  y: number
  radius: number
  tail_angle: number
  orbit: OrbitDTO
}

export interface GravityLinkDTO {
  source_tag_id: string
  target_tag_id: string
  system_id: number
  weight: number
}

export interface UniverseBoundsDTO {
  min_x: number
  max_x: number
  min_y: number
  max_y: number
}

export interface UniverseDTO {
  systems: StarSystemDTO[]
  stars: StarDTO[]
  planets: PlanetDTO[]
  comets: CometDTO[]
  gravity_links: GravityLinkDTO[]
  systems_envelope_radius: number
  max_spiral_t: number
  galactic_angular_speed: number
  total_resource_count: number
  bounds: UniverseBoundsDTO
  topology_hash: string
}

export interface CooccurringTagDTO {
  tag_id: string
  name: string
  color: TagColor
  resource_count: number
}

export interface LocalMapDTO {
  focused_tag: TagDTO
  resources: ResourceDTO[]
  total: number
  has_more: boolean
  cooccurring_tags: CooccurringTagDTO[]
}

export interface BridgeResourcesDTO {
  tag_a: TagDTO
  tag_b: TagDTO
  resources: ResourceDTO[]
  total: number
  has_more: boolean
}

export interface UIFilterCriteriaDTO {
  query?: string
  tags?: string[]
  tagMatchMode?: string
  excludeTags?: string[]
  untaggedOnly?: boolean
  kind?: string
  formats?: string[]
  sourceType?: string
  available?: boolean | null
  sortBy?: string
  sortOrder?: string
}

export interface UIFilterCommandDTO {
  windowGeneration: number
  commandSeq: number
  action: string
  targetView: string
  criteria?: UIFilterCriteriaDTO | null
  resetKind?: boolean
  source: string
}

export interface UILibraryFilterStateDTO {
  query: string
  tags: string[]
  tagMatchMode: string
  excludeTags: string[]
  untaggedOnly: boolean
  kind: string
  formats: string[]
  sourceType: string
  available?: boolean | null
  sortBy: string
  sortOrder: string
}

export interface UIGalleryFilterStateDTO {
  query: string
  tags: string[]
  tagMatchMode: string
  excludeTags: string[]
  untaggedOnly: boolean
  kind: string
  formats: string[]
  sourceType: string
  sortBy: string
  sortOrder: string
}

export interface UIViewStateDTO {
  windowGeneration: number
  commandSeq: number
  activeView: string
  library: UILibraryFilterStateDTO
  gallery: UIGalleryFilterStateDTO
  updatedAt: number
}
