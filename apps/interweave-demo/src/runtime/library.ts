import {
  ResourceBatchStatus,
  SourceProbeOutcome,
  type AddSyncExclusionPathsResultDTO,
  type AddRSSFeedInputDTO,
  type AddSyncFolderInputDTO,
  type BatchTagMutationFailureDTO,
  type BatchTagMutationResultDTO,
  type BridgeResourcesDTO,
  type CometDTO,
  type CooccurringTagDTO,
  type CreateResourceBatchResultDTO,
  type CreateResourceInputDTO,
  type DeleteResourcesResultDTO,
  type FilePreviewDTO,
  type GravityLinkDTO,
  type LibraryChangedEventDTO,
  type LocalMapDTO,
  type OrbitDTO,
  type PlanetDTO,
  type ReplaceSourceResultDTO,
  type ResourceBatchProgressDTO,
  type ResourceDTO,
  type ResourceLocationMatchDTO,
  type RestoreSourceInputDTO,
  type RestoreSourceResultDTO,
  type RSSFeedDTO,
  type RSSFeedEventDTO,
  type RSSFeedPreviewDTO,
  type SourceAvailabilityEventDTO,
  type SourceLocationConflictDTO,
  type SourceProbeResultDTO,
  type StarDTO,
  type StarSystemDTO,
  type SyncBatchEventDTO,
  type SyncExclusionDTO,
  type SyncExclusionInputDTO,
  type SyncFolderDTO,
  type SyncFolderEventDTO,
  type SyncPrescanResultDTO,
  type SyncReconcileResultDTO,
  type SyncSubdirCountDTO,
  type TagDTO,
  type UniverseBoundsDTO,
  type UniverseDTO
} from '../../../interweave/frontend/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import {
  IngestionOrigin,
  ResourceKind,
  RSSFeedStatus,
  SourceType,
  SyncFolderStatus,
  TagColor
} from '../../../interweave/frontend/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import type { ClipboardContentDTO } from '../../../interweave/frontend/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service'
import type {
  LibraryEventCapabilities,
  LibraryMediaCapabilities,
  LibraryRSSCapabilities,
  LibraryRuntime,
  LibrarySourceCapabilities,
  LibrarySyncCapabilities,
  LibrarySystemCapabilities
} from '../../../interweave/frontend/src/services/library/types'
import type { RecoveryScanUpdate } from '../../../interweave/frontend/src/utils/library/restore'
import { buildBridgeResources, buildLocalMapPage, buildUniverseDTO } from '../data/map-layout'
import {
  createInitialDemoResources,
  getLocalizedDemoResourceCopy,
  getLocalizedDemoSourceMediaUrl,
  getLocalizedDemoTagName
} from '../data/resources'

import { createSettingsRuntime, getDemoSettingsSnapshotSync, type ResolvedLocale } from './settings'

export {
  isDownloadProgressEvent,
  isLibraryChangedEvent,
  IngestionOrigin,
  isPreviewRevokedEvent,
  isRSSFeedEvent,
  isResourceBatchProgressEvent,
  isSourceAvailabilityEvent,
  isSyncBatchEvent,
  isSyncFolderEvent,
  isUIFilterCommandEvent,
  requireFilePreviewDTO,
  requireMapDTO,
  requireResourceDTO,
  requireSourceProbeResultDTO,
  RSSFeedStatus,
  SyncExclusionKind,
  SyncFolderStatus,
  type DownloadProgressEventDTO,
  type FilePickerOptions,
  type ImportExpansion,
  type LibraryEventCapabilities,
  type LibraryMapCapabilities,
  type LibraryMediaCapabilities,
  type LibraryQueueItem,
  type LibraryQueueItemStatus,
  type LibraryResourceCapabilities,
  type LibraryRSSCapabilities,
  type LibraryRuntime,
  type LibrarySourceCapabilities,
  type LibrarySyncCapabilities,
  type LibrarySystemCapabilities,
  type LibraryUICapabilities,
  type UIFilterCommandDTO,
  type UIFilterCriteriaDTO,
  type UIGalleryFilterStateDTO,
  type UILibraryFilterStateDTO,
  type UIViewStateDTO
} from '../../../interweave/frontend/src/services/library/types'

export type {
  AddRSSFeedInputDTO,
  AddSyncExclusionPathsResultDTO,
  AddSyncFolderInputDTO,
  BatchTagMutationFailureDTO,
  BatchTagMutationResultDTO,
  BridgeResourcesDTO,
  ClipboardContentDTO,
  CometDTO,
  CooccurringTagDTO,
  CreateResourceBatchResultDTO,
  CreateResourceInputDTO,
  DeleteResourcesResultDTO,
  FilePreviewDTO,
  GravityLinkDTO,
  LibraryChangedEventDTO,
  LocalMapDTO,
  OrbitDTO,
  PlanetDTO,
  ReplaceSourceResultDTO,
  ResourceBatchProgressDTO,
  ResourceDTO,
  ResourceLocationMatchDTO,
  RestoreSourceInputDTO,
  RestoreSourceResultDTO,
  RSSFeedDTO,
  RSSFeedEventDTO,
  RSSFeedPreviewDTO,
  SourceAvailabilityEventDTO,
  SourceLocationConflictDTO,
  SourceProbeResultDTO,
  StarDTO,
  StarSystemDTO,
  SyncBatchEventDTO,
  SyncExclusionDTO,
  SyncExclusionInputDTO,
  SyncFolderDTO,
  SyncFolderEventDTO,
  SyncPrescanResultDTO,
  SyncReconcileResultDTO,
  SyncSubdirCountDTO,
  TagDTO,
  UniverseBoundsDTO,
  UniverseDTO
}

const ASSIGNABLE_TAG_COLORS: readonly TagColor[] = [
  TagColor.TagColorBlue,
  TagColor.TagColorEmerald,
  TagColor.TagColorTeal,
  TagColor.TagColorCyan,
  TagColor.TagColorSky,
  TagColor.TagColorIndigo,
  TagColor.TagColorViolet,
  TagColor.TagColorPurple,
  TagColor.TagColorPink,
  TagColor.TagColorRed,
  TagColor.TagColorOrange,
  TagColor.TagColorAmber,
  TagColor.TagColorYellow,
  TagColor.TagColorGray
]

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif']
const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov', 'mkv']
const AUDIO_EXTENSIONS = ['mp3', 'wav', 'flac', 'ogg', 'm4a']
const ARCHIVE_EXTENSIONS = ['zip', 'tar', 'gz', '7z', 'rar', 'tgz', 'bz2', 'xz', 'zst']

function colorForTagName(name: string): TagColor {
  let hash = 0
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  }
  return ASSIGNABLE_TAG_COLORS[hash % ASSIGNABLE_TAG_COLORS.length]
}

function copy<T extends object>(obj: T, patch?: Partial<T>): T {
  return Object.assign({}, obj, patch)
}

function cloneResource(resource: ResourceDTO): ResourceDTO {
  return copy(resource, {
    sources: resource.sources.map(source =>
      copy(source, {
        metadata: source.metadata ? copy(source.metadata) : source.metadata
      })
    ),
    tags: resource.tags.map(tag => copy(tag))
  })
}

function normalizeLocation(raw: string): string {
  return raw.trim()
}

function extractExtension(location: string, isUrl: boolean): string {
  let path = location
  if (isUrl) {
    try {
      path = new URL(location).pathname
    } catch {
      path = location.split(/[?#]/)[0]
    }
  }
  const base = path.split(/[/\\]/).pop() ?? ''
  const dotIdx = base.lastIndexOf('.')
  return dotIdx > 0 ? base.slice(dotIdx + 1).toLowerCase() : ''
}

function inferKindFromInput(input: CreateResourceInputDTO): ResourceKind {
  const isUrl = input.kind === SourceType.SourceTypeURL
  const ext = extractExtension(input.location, isUrl)
  if (IMAGE_EXTENSIONS.includes(ext)) return ResourceKind.ResourceKindImage
  if (VIDEO_EXTENSIONS.includes(ext)) return ResourceKind.ResourceKindVideo
  if (AUDIO_EXTENSIONS.includes(ext)) return ResourceKind.ResourceKindAudio
  if (ARCHIVE_EXTENSIONS.includes(ext)) return ResourceKind.ResourceKindArchive
  if (isUrl) return ResourceKind.ResourceKindWeb
  if (['md', 'markdown', 'pdf', 'txt', 'csv', 'docx'].includes(ext)) return ResourceKind.ResourceKindDocument
  if (['json', 'ts', 'tsx', 'js', 'vue', 'go', 'py', 'rs'].includes(ext)) return ResourceKind.ResourceKindJSON
  return ResourceKind.ResourceKindFile
}

function deriveDefaultTitle(location: string, kind: SourceType): string {
  if (kind === SourceType.SourceTypeURL) {
    try {
      const url = new URL(location)
      const tail = url.pathname.split('/').filter(Boolean).pop()
      return tail ? `${url.hostname} — ${decodeURIComponent(tail)}` : url.hostname
    } catch {
      return location
    }
  }
  return location.split(/[/\\]/).filter(Boolean).pop() || location
}

async function copyTextInBrowser(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch {
      // Fallback to execCommand in restricted iframe contexts
    }
  }
  if (typeof document !== 'undefined') {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    try {
      document.execCommand('copy')
    } finally {
      document.body.removeChild(textarea)
    }
  }
}

function openExternalInBrowser(target: string): void {
  if (typeof window !== 'undefined' && /^https?:\/\//i.test(target)) {
    window.open(target, '_blank', 'noopener')
  }
}

// --- Demo library singleton state (lazily initialized on first createLibraryRuntime call) ---

let currentLocale: ResolvedLocale = 'zh-CN'
let resources: ResourceDTO[] = []
let seq = 100
let initialized = false
let unsubscribeSettings: (() => void) | null = null

const customizedTitleIds = new Set<string>()
const customizedNoteIds = new Set<string>()
const customizedSourceIds = new Set<string>()
const knownTagsByName = new Map<string, TagDTO>()
const cancelledBatches = new Set<string>()
const libraryChangedListeners = new Set<(event: LibraryChangedEventDTO) => void>()
const batchProgressListeners = new Set<(event: ResourceBatchProgressDTO) => void>()

function seedKnownTags(items: readonly ResourceDTO[]): void {
  knownTagsByName.clear()
  for (const res of items) {
    for (const tag of res.tags) {
      knownTagsByName.set(tag.name.toLowerCase(), copy(tag))
    }
  }
}

function emitLibraryChanged(scope: string, resourceIds: string[]): void {
  const event: LibraryChangedEventDTO = {
    scope,
    resource_ids: resourceIds,
    origin: 'demo'
  }
  for (const listener of libraryChangedListeners) listener(event)
}

function emitBatchProgress(event: ResourceBatchProgressDTO): void {
  for (const listener of batchProgressListeners) listener(event)
}

function syncLocale(nextLocale: ResolvedLocale): void {
  if (nextLocale === currentLocale) return
  const prevLocale = currentLocale
  currentLocale = nextLocale
  const existingTags = Array.from(knownTagsByName.values())
  knownTagsByName.clear()
  for (const tag of existingTags) {
    const nextName = getLocalizedDemoTagName(tag.id, currentLocale) ?? tag.name
    knownTagsByName.set(nextName.toLowerCase(), copy(tag, { name: nextName }))
  }
  for (let i = 0; i < resources.length; i += 1) {
    const res = resources[i]
    const localized = getLocalizedDemoResourceCopy(res.id, currentLocale)
    const nextTags = res.tags.map(tag => {
      const nextName = getLocalizedDemoTagName(tag.id, currentLocale) ?? tag.name
      const updatedTag = copy(tag, { name: nextName })
      knownTagsByName.set(nextName.toLowerCase(), copy(updatedTag))
      return updatedTag
    })
    const nextSources = res.sources.map(source => {
      if (customizedSourceIds.has(source.id)) return source
      const prevMediaUrl = getLocalizedDemoSourceMediaUrl(res.id, source.id, prevLocale)
      const nextMediaUrl = getLocalizedDemoSourceMediaUrl(res.id, source.id, currentLocale)
      if (prevMediaUrl && nextMediaUrl && prevMediaUrl !== nextMediaUrl && source.media_url === prevMediaUrl) {
        return copy(source, { media_url: nextMediaUrl })
      }
      return source
    })
    resources[i] = copy(res, {
      title: !customizedTitleIds.has(res.id) && localized ? localized.title : res.title,
      note: !customizedNoteIds.has(res.id) && localized ? localized.note : res.note,
      sources: nextSources,
      tags: nextTags
    })
  }
  emitLibraryChanged(
    'resource',
    resources.map(r => r.id)
  )
}

function ensureInitialized(): void {
  if (!initialized) {
    currentLocale = getDemoSettingsSnapshotSync().resolvedLocale
    resources = createInitialDemoResources(currentLocale)
    seedKnownTags(resources)
    initialized = true
  }
  if (!unsubscribeSettings) {
    unsubscribeSettings = createSettingsRuntime().onChanged(snapshot => {
      syncLocale(snapshot.resolvedLocale)
    })
  }
}

function resolveTags(tagNames: string[]): TagDTO[] {
  const now = Math.floor(Date.now() / 1000)
  const seen = new Set<string>()
  const resolved: TagDTO[] = []
  for (const raw of tagNames) {
    const name = raw.trim()
    if (!name) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    let tag = knownTagsByName.get(key)
    if (!tag) {
      seq += 1
      tag = {
        id: `tag-demo-${seq}`,
        name,
        created_at: now,
        color: colorForTagName(name),
        protected: false
      }
      knownTagsByName.set(key, tag)
    }
    resolved.push(copy(tag))
  }
  return resolved
}

function createSingleResource(input: CreateResourceInputDTO): ResourceDTO {
  const now = Math.floor(Date.now() / 1000)
  const location = normalizeLocation(input.location)
  seq += 1
  const resourceId = `res-demo-${seq}`
  const sourceId = `src-demo-${seq}`
  const kind = inferKindFromInput(input)
  const title = input.title?.trim() || deriveDefaultTitle(location, input.kind)
  const resource: ResourceDTO = {
    id: resourceId,
    title,
    kind,
    size_bytes: input.kind === SourceType.SourceTypeFile ? 4096 : null,
    manual: true,
    ingestion_origin: IngestionOrigin.IngestionOriginManual,
    note: '',
    created_at: now,
    updated_at: now,
    sources: [
      {
        id: sourceId,
        resource_id: resourceId,
        type: input.kind,
        location,
        available: true,
        is_preferred: true,
        order_index: 0,
        metadata:
          input.kind === SourceType.SourceTypeURL
            ? { title, site_name: deriveDefaultTitle(location, input.kind), description: '', favicon_url: '' }
            : null,
        created_at: now,
        updated_at: now
      }
    ],
    tags: resolveTags(input.tags ?? [])
  }
  resources.unshift(resource)
  return resource
}

const findResourceIndex = (resourceId: string): number => resources.findIndex(r => r.id === resourceId)

// --- Desktop-only no-op stubs ---

const noop = () => {}
const noopUnsubscribe = () => noop
const noopAsync = async () => {}
const emptyArrayAsync = async () => []
const nullAsync = async () => null
// 浏览器端无法设桌面壁纸：保持静默无反应（不 resolve 假成功，不 reject 弹错误 toast）。
// 注意：若未来上游调用方在 setWallpaper 外层加入带 loading 态的 finally，需同步调整。
const neverSettle = () => new Promise<void>(() => {})

function emptySyncFolder(overrides: Partial<SyncFolderDTO> = {}): SyncFolderDTO {
  return {
    id: '',
    root_path: '',
    enabled: false,
    status: SyncFolderStatus.SyncFolderStatusActive,
    last_error: '',
    last_synced_at: 0,
    created_at: 0,
    synced_count: 0,
    exclusions: [],
    breaker_missing_count: 0,
    breaker_generation: 0,
    ...overrides
  }
}

const emptyReconcileAsync = async (): Promise<SyncReconcileResultDTO> => ({
  added_ids: [],
  updated_ids: [],
  removed_ids: []
})

const desktopSyncStubs: LibrarySyncCapabilities = {
  listFolders: emptyArrayAsync,
  prescanFolder: async rawPath => ({ root_path: rawPath, total_files: 0, subdirs: [] }),
  addFolder: async input =>
    emptySyncFolder({
      id: 'demo-sync-folder',
      root_path: input.root_path,
      created_at: Math.floor(Date.now() / 1000)
    }),
  removeFolder: emptyArrayAsync,
  setFolderEnabled: async (folderId, enabled) => emptySyncFolder({ id: folderId, enabled }),
  addExclusion: async folderId => emptySyncFolder({ id: folderId }),
  chooseExclusionPaths: emptyArrayAsync,
  addExclusionPaths: async folderId => ({
    folder: emptySyncFolder({ id: folderId }),
    added_count: 0,
    skipped_outside_count: 0,
    skipped_missing_count: 0
  }),
  removeExclusion: async () => emptySyncFolder(),
  clearDeletedFileExclusions: async folderId => emptySyncFolder({ id: folderId }),
  retryFolder: emptyReconcileAsync,
  confirmMassDelete: emptyReconcileAsync
}

function emptyRSSFeed(overrides: Partial<RSSFeedDTO> = {}): RSSFeedDTO {
  return {
    id: '',
    feed_url: '',
    title: '',
    site_url: '',
    tag_id: '',
    tag_name: '',
    tag_color: TagColor.TagColorGray,
    enabled: false,
    poll_interval_sec: 1800,
    initial_limit: 50,
    status: RSSFeedStatus.RSSFeedStatusActive,
    last_error: '',
    consecutive_errors: 0,
    last_polled_at: 0,
    item_count: 0,
    created_at: 0,
    ...overrides
  }
}

const desktopRSSStubs: LibraryRSSCapabilities = {
  listFeeds: emptyArrayAsync,
  previewFeed: async rawUrl => ({
    feed_url: rawUrl,
    title: rawUrl,
    site_url: '',
    item_count: 0,
    suggested_tag_name: '',
    existing_tag: false,
    tag_conflict: false
  }),
  addFeed: async input =>
    emptyRSSFeed({
      id: 'demo-rss-feed',
      feed_url: input.feed_url,
      title: input.tag_name ?? input.feed_url,
      tag_name: input.tag_name ?? '',
      enabled: true,
      poll_interval_sec: input.poll_interval_sec ?? 1800,
      initial_limit: input.initial_limit ?? 50,
      created_at: Math.floor(Date.now() / 1000)
    }),
  removeFeed: emptyArrayAsync,
  setFeedEnabled: async (feedId, enabled) => emptyRSSFeed({ id: feedId, enabled }),
  refreshFeed: async feedId => emptyRSSFeed({ id: feedId })
}

const desktopMediaStubs: LibraryMediaCapabilities = {
  saveThumbnail: noopAsync
}

const desktopEventStubs: Omit<LibraryEventCapabilities, 'onResourceBatchProgress' | 'onLibraryChanged'> = {
  onFilesDropped: noopUnsubscribe,
  onURLsDropped: noopUnsubscribe,
  onSourceAvailability: noopUnsubscribe,
  onPreviewRevoked: noopUnsubscribe,
  onSyncBatchApplied: noopUnsubscribe,
  onSyncFolderChanged: noopUnsubscribe,
  onRSSFeedChanged: noopUnsubscribe,
  onDownloadProgress: noopUnsubscribe
}

const desktopSourceRecoveryStubs: Pick<
  LibrarySourceCapabilities,
  | 'reportSourceMediaMeta'
  | 'startRecoveryScan'
  | 'pollRecoveryScan'
  | 'cancelRecoveryScan'
  | 'discardRecoveryScan'
  | 'probeOnOpen'
> = {
  reportSourceMediaMeta: noopAsync,
  startRecoveryScan: async () => 'demo-scan',
  pollRecoveryScan: async (): Promise<RecoveryScanUpdate> => ({
    candidates: [],
    checked: 0,
    currentDirectory: '',
    skipped: 0,
    done: true,
    cancelled: false,
    error: ''
  }),
  cancelRecoveryScan: noopAsync,
  discardRecoveryScan: noopAsync,
  probeOnOpen: async (): Promise<SourceProbeResultDTO> => ({
    outcome: SourceProbeOutcome.SourceProbeOutcomeInconclusive,
    resource: null,
    message: ''
  })
}

const desktopSystemPickerStubs: Pick<
  LibrarySystemCapabilities,
  | 'chooseFilePaths'
  | 'chooseFilesOnly'
  | 'chooseDirectories'
  | 'chooseFilePath'
  | 'chooseDirectory'
  | 'getClipboardFilePaths'
  | 'defaultOpenWith'
  | 'defaultOpenWithIcon'
  | 'fileManagerIcon'
  | 'closeWebPreview'
  | 'showInFileManager'
  | 'setWallpaper'
  | 'chooseSavePath'
  | 'downloadURLToPath'
> = {
  chooseFilePaths: emptyArrayAsync,
  chooseFilesOnly: emptyArrayAsync,
  chooseDirectories: emptyArrayAsync,
  chooseFilePath: nullAsync,
  chooseDirectory: nullAsync,
  getClipboardFilePaths: emptyArrayAsync,
  defaultOpenWith: async () => '',
  defaultOpenWithIcon: nullAsync,
  fileManagerIcon: nullAsync,
  closeWebPreview: noopAsync,
  showInFileManager: noopAsync,
  setWallpaper: neverSettle,
  chooseSavePath: nullAsync,
  downloadURLToPath: async (_url, destinationPath) => destinationPath
}

const demoLibraryRuntime: LibraryRuntime = {
  isAvailable: true,

  resources: {
    async list() {
      return resources.map(cloneResource)
    },

    async get(resourceId) {
      const found = resources.find(r => r.id === resourceId)
      if (!found) throw new Error('资源不存在')
      return cloneResource(found)
    },

    async getByIds(resourceIds) {
      const set = new Set(resourceIds)
      return resources.filter(r => set.has(r.id)).map(cloneResource)
    },

    async create(input) {
      const created = createSingleResource(input)
      emitLibraryChanged('resource', [created.id])
      return cloneResource(created)
    },

    async createMany(batchId, inputs) {
      cancelledBatches.delete(batchId)
      const results: CreateResourceBatchResultDTO[] = []
      const createdIds: string[] = []
      const total = inputs.length

      for (let index = 0; index < total; index += 1) {
        const item = inputs[index]
        if (cancelledBatches.has(batchId)) {
          results.push({ index, cancelled: true })
          emitBatchProgress({
            batch_id: batchId,
            index,
            status: ResourceBatchStatus.ResourceBatchStatusCancelled,
            done: index + 1,
            total
          })
          continue
        }

        const loc = normalizeLocation(item.location)
        const duplicate = resources.some(r => r.sources.some(s => s.type === item.kind && s.location === loc))
        if (duplicate) {
          results.push({ index, skipped: true })
          emitBatchProgress({
            batch_id: batchId,
            index,
            status: ResourceBatchStatus.ResourceBatchStatusSkipped,
            done: index + 1,
            total
          })
          continue
        }

        const created = createSingleResource(item)
        createdIds.push(created.id)
        const cloned = cloneResource(created)
        results.push({ index, resource: cloned })
        emitBatchProgress({
          batch_id: batchId,
          index,
          status: ResourceBatchStatus.ResourceBatchStatusCreated,
          done: index + 1,
          total,
          resource: cloned
        })
      }

      if (createdIds.length > 0) emitLibraryChanged('resource', createdIds)
      return results
    },

    async cancelBatch(batchId) {
      cancelledBatches.add(batchId)
    },

    async updateTitle(resourceId, newTitle) {
      const idx = findResourceIndex(resourceId)
      if (idx === -1) throw new Error('资源不存在')
      const trimmed = newTitle.trim()
      if (trimmed && trimmed !== resources[idx].title) {
        customizedTitleIds.add(resourceId)
      }
      resources[idx] = copy(resources[idx], {
        title: trimmed || resources[idx].title,
        updated_at: Math.floor(Date.now() / 1000)
      })
      emitLibraryChanged('resource', [resourceId])
      return cloneResource(resources[idx])
    },

    async updateNote(resourceId, note) {
      const idx = findResourceIndex(resourceId)
      if (idx === -1) throw new Error('资源不存在')
      if (note !== resources[idx].note) {
        customizedNoteIds.add(resourceId)
      }
      resources[idx] = copy(resources[idx], {
        note,
        updated_at: Math.floor(Date.now() / 1000)
      })
      emitLibraryChanged('resource', [resourceId])
      return cloneResource(resources[idx])
    },

    async remove(resourceId) {
      const idx = findResourceIndex(resourceId)
      if (idx === -1) return
      resources.splice(idx, 1)
      emitLibraryChanged('resource', [resourceId])
    },

    async removeMany(resourceIds): Promise<DeleteResourcesResultDTO> {
      const seen = new Set<string>()
      const deletedIds: string[] = []
      for (const resourceId of resourceIds) {
        if (seen.has(resourceId)) continue
        seen.add(resourceId)
        const idx = findResourceIndex(resourceId)
        if (idx !== -1) {
          resources.splice(idx, 1)
          emitLibraryChanged('resource', [resourceId])
        }
        deletedIds.push(resourceId)
      }
      return { deleted_ids: deletedIds, failed_ids: [], failed_items: [] }
    },

    async setTags(resourceId, tagNames) {
      const idx = findResourceIndex(resourceId)
      if (idx === -1) throw new Error('资源不存在')
      resources[idx] = copy(resources[idx], {
        tags: resolveTags(tagNames),
        updated_at: Math.floor(Date.now() / 1000)
      })
      emitLibraryChanged('tags', [resourceId])
      return cloneResource(resources[idx])
    },

    async batchAddTags(resourceIds, tagNames): Promise<BatchTagMutationResultDTO> {
      const tagsToAdd = resolveTags(tagNames)
      const seen = new Set<string>()
      const updatedResources: ResourceDTO[] = []
      const skippedUnavailableIds: string[] = []
      const changedIds: string[] = []
      const now = Math.floor(Date.now() / 1000)

      for (const resourceId of resourceIds) {
        if (seen.has(resourceId)) continue
        seen.add(resourceId)
        const idx = findResourceIndex(resourceId)
        if (idx === -1) continue
        const current = resources[idx]
        const available = current.sources.some(source => source.available)
        if (!available) {
          skippedUnavailableIds.push(resourceId)
          continue
        }
        const existingKeys = new Set(current.tags.map(tag => tag.name.toLowerCase()))
        const mergedTags = [...current.tags]
        let added = false
        for (const tag of tagsToAdd) {
          const key = tag.name.toLowerCase()
          if (existingKeys.has(key)) continue
          existingKeys.add(key)
          mergedTags.push(copy(tag))
          added = true
        }
        if (added) {
          resources[idx] = copy(current, { tags: mergedTags, updated_at: now })
          changedIds.push(resourceId)
        }
        updatedResources.push(cloneResource(resources[idx]))
      }

      if (changedIds.length > 0) emitLibraryChanged('tags', changedIds)
      return {
        updated_resources: updatedResources,
        failed_ids: [],
        failed_items: [],
        skipped_unavailable_ids: skippedUnavailableIds,
        skipped_protected_tags: []
      }
    },

    async batchRemoveTags(resourceIds, tagNames): Promise<BatchTagMutationResultDTO> {
      const removeKeys = new Set(tagNames.map(name => name.trim().toLowerCase()).filter(Boolean))
      const seen = new Set<string>()
      const updatedResources: ResourceDTO[] = []
      const skippedUnavailableIds: string[] = []
      const skippedProtectedSet = new Set<string>()
      const changedIds: string[] = []
      const now = Math.floor(Date.now() / 1000)

      for (const resourceId of resourceIds) {
        if (seen.has(resourceId)) continue
        seen.add(resourceId)
        const idx = findResourceIndex(resourceId)
        if (idx === -1) continue
        const current = resources[idx]
        const available = current.sources.some(source => source.available)
        if (!available) {
          skippedUnavailableIds.push(resourceId)
          continue
        }
        const nextTags = current.tags.filter(tag => {
          if (!removeKeys.has(tag.name.toLowerCase())) return true
          if (tag.protected) {
            skippedProtectedSet.add(tag.name)
            return true
          }
          return false
        })
        if (nextTags.length !== current.tags.length) {
          resources[idx] = copy(current, { tags: nextTags, updated_at: now })
          changedIds.push(resourceId)
        }
        updatedResources.push(cloneResource(resources[idx]))
      }

      if (changedIds.length > 0) emitLibraryChanged('tags', changedIds)
      return {
        updated_resources: updatedResources,
        failed_ids: [],
        failed_items: [],
        skipped_unavailable_ids: skippedUnavailableIds,
        skipped_protected_tags: Array.from(skippedProtectedSet)
      }
    },

    async findLocationMatches(input, sourceType) {
      const loc = normalizeLocation(input)
      const matches: ResourceLocationMatchDTO[] = []
      for (const res of resources) {
        const hit = res.sources.find(s => (!sourceType || s.type === sourceType) && s.location === loc)
        if (hit) {
          matches.push({ resource_id: res.id, title: res.title, location: hit.location })
        }
      }
      return matches
    },

    expandImportEntries: async () => ({ files: [], folders: 0 }),
    prepareFilePreview: async (): Promise<FilePreviewDTO> => ({ kind: ResourceKind.ResourceKindFile }),
    releaseFilePreview: noopAsync,
    releaseFilePreviews: noopAsync
  },

  sources: {
    ...desktopSourceRecoveryStubs,

    async refreshSource(sourceId) {
      const found = resources.find(r => r.sources.some(s => s.id === sourceId))
      if (!found) throw new Error('来源不存在')
      return cloneResource(found)
    },

    async replaceResourceSource(sourceId, targetType, input, _forceTakeover): Promise<ReplaceSourceResultDTO> {
      const idx = resources.findIndex(r => r.sources.some(s => s.id === sourceId))
      if (idx === -1) return { resource: null, displaced_resources: [], conflicts: [] }
      const now = Math.floor(Date.now() / 1000)
      const loc = normalizeLocation(input)
      const existingSource = resources[idx].sources.find(s => s.id === sourceId)
      if (existingSource && (targetType !== existingSource.type || loc !== existingSource.location)) {
        customizedSourceIds.add(sourceId)
      }
      const updated: ResourceDTO = copy(resources[idx], {
        updated_at: now,
        sources: resources[idx].sources.map(s =>
          s.id === sourceId ? copy(s, { type: targetType, location: loc, updated_at: now }) : s
        )
      })
      resources[idx] = updated
      emitLibraryChanged('resource', [updated.id])
      return { resource: cloneResource(updated), displaced_resources: [], conflicts: [] }
    },

    async replaceScannedFile(sourceId) {
      const found = resources.find(r => r.sources.some(s => s.id === sourceId))
      if (!found) throw new Error('来源不存在')
      return cloneResource(found)
    },

    async restoreSources(inputs): Promise<RestoreSourceResultDTO[]> {
      const results: RestoreSourceResultDTO[] = []
      for (let index = 0; index < inputs.length; index += 1) {
        const input = inputs[index]!
        const sourceId = input.source_id.trim()
        if (!sourceId) {
          results.push({ index, error: 'source id is required' })
          continue
        }
        if (!input.location.trim()) {
          results.push({ index, error: 'location is required' })
          continue
        }
        const found = resources.find(resource => resource.sources.some(source => source.id === sourceId))
        if (!found) {
          results.push({ index, error: 'source not found' })
          continue
        }
        if (input.snapshot) {
          const resource = await demoLibraryRuntime.sources.replaceScannedFile(sourceId, input.location, input.snapshot)
          results.push({ index, result: { resource, displaced_resources: [], conflicts: [] } })
          continue
        }
        const existingSource = found.sources.find(source => source.id === sourceId)!
        const targetType = input.target_type || existingSource.type
        const replaced = await demoLibraryRuntime.sources.replaceResourceSource(
          sourceId,
          targetType,
          input.location,
          false
        )
        if (!replaced.resource) {
          results.push({ index, error: 'source not found' })
          continue
        }
        results.push({ index, result: replaced })
      }
      return results
    }
  },

  sync: desktopSyncStubs,
  rss: desktopRSSStubs,
  media: desktopMediaStubs,

  events: {
    ...desktopEventStubs,
    onResourceBatchProgress(listener) {
      batchProgressListeners.add(listener)
      return () => batchProgressListeners.delete(listener)
    },
    onLibraryChanged(listener) {
      libraryChangedListeners.add(listener)
      return () => libraryChangedListeners.delete(listener)
    }
  },

  system: {
    ...desktopSystemPickerStubs,
    async writeClipboardFilePath(filePath) {
      await copyTextInBrowser(filePath)
    },
    async readClipboardText() {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        try {
          return await navigator.clipboard.readText()
        } catch {
          return ''
        }
      }
      return ''
    },
    async readClipboardContent(): Promise<ClipboardContentDTO> {
      const text = await this.readClipboardText()
      return { text, html: '', base_url: '' }
    },
    async writeClipboardText(text) {
      await copyTextInBrowser(text)
    },
    async openExternal(target) {
      openExternalInBrowser(target)
    },
    async openWebPreview(url) {
      openExternalInBrowser(url)
    }
  },

  map: {
    async getUniverse() {
      return buildUniverseDTO(resources)
    },
    async getLocalMapPage(tagId, limit, offset) {
      return buildLocalMapPage(resources, tagId, limit, offset)
    },
    async getBridgeResources(tagAId, tagBId, limit, offset) {
      return buildBridgeResources(resources, tagAId, tagBId, limit, offset)
    }
  }
}

export function resetDemoLibraryState(): void {
  unsubscribeSettings?.()
  unsubscribeSettings = null
  customizedTitleIds.clear()
  customizedNoteIds.clear()
  customizedSourceIds.clear()
  knownTagsByName.clear()
  cancelledBatches.clear()
  libraryChangedListeners.clear()
  batchProgressListeners.clear()
  seq = 100
  currentLocale = 'zh-CN'
  resources = []
  initialized = false
}

export function createLibraryRuntime(): LibraryRuntime {
  ensureInitialized()
  return demoLibraryRuntime
}

import.meta.hot?.dispose(resetDemoLibraryState)
