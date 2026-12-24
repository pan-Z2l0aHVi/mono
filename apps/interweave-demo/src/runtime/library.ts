import type { RecoveryScanUpdate } from '../../../interweave/frontend/src/utils/library/restore'
import { buildBridgeResources, buildLocalMapPage, buildUniverseDTO } from '../data/map-layout'
import { createInitialDemoResources, getLocalizedDemoResourceCopy, getLocalizedDemoTagName } from '../data/resources'
import {
  ResourceBatchStatus,
  ResourceKind,
  SourceProbeOutcome,
  SourceType,
  SyncFolderStatus,
  TagColor
} from '../stubs/bindings'
import type {
  AddSyncExclusionPathsResultDTO,
  AddSyncFolderInputDTO,
  BridgeResourcesDTO,
  CometDTO,
  CooccurringTagDTO,
  CreateResourceBatchResultDTO,
  CreateResourceInputDTO,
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
} from '../stubs/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import type { ClipboardContentDTO } from '../stubs/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service'

import { createSettingsRuntime, getDemoSettingsSnapshotSync, type ResolvedLocale } from './settings'

export {
  isDownloadProgressEvent,
  isLibraryChangedEvent,
  isPreviewRevokedEvent,
  isResourceBatchProgressEvent,
  isSourceAvailabilityEvent,
  isSyncBatchEvent,
  isSyncFolderEvent,
  isUIFilterCommandEvent,
  requireFilePreviewDTO,
  requireMapDTO,
  requireResourceDTO,
  requireSourceProbeResultDTO,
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
  AddSyncExclusionPathsResultDTO,
  AddSyncFolderInputDTO,
  BridgeResourcesDTO,
  ClipboardContentDTO,
  CometDTO,
  CooccurringTagDTO,
  CreateResourceBatchResultDTO,
  GravityLinkDTO,
  LibraryChangedEventDTO,
  LocalMapDTO,
  OrbitDTO,
  PlanetDTO,
  ReplaceSourceResultDTO,
  ResourceBatchProgressDTO,
  SourceAvailabilityEventDTO,
  SourceLocationConflictDTO,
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
  UniverseBoundsDTO,
  UniverseDTO
}

import type { LibraryRuntime } from '../../../interweave/frontend/src/services/library/types'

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

function cloneResource(resource: ResourceDTO): ResourceDTO {
  return {
    ...resource,
    sources: resource.sources.map(source => ({
      ...source,
      metadata: source.metadata ? { ...source.metadata } : source.metadata
    })),
    tags: resource.tags.map(tag => ({ ...tag }))
  }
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
  if (isUrl) {
    return ResourceKind.ResourceKindWeb
  }
  if (['md', 'markdown', 'pdf', 'txt', 'csv', 'docx'].includes(ext)) return ResourceKind.ResourceKindDocument
  if (['json', 'ts', 'tsx', 'js', 'vue', 'go', 'py', 'rs'].includes(ext)) return ResourceKind.ResourceKindJSON
  return ResourceKind.ResourceKindFile
}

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
  const segment = location.split(/[/\\]/).filter(Boolean).pop()
  return segment || location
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

function createDemoLibraryRuntime(): LibraryRuntime {
  let currentLocale: ResolvedLocale = getDemoSettingsSnapshotSync().resolvedLocale
  const resources: ResourceDTO[] = createInitialDemoResources(currentLocale)
  const customizedTitleIds = new Set<string>()
  const customizedNoteIds = new Set<string>()
  const knownTagsByName = new Map<string, TagDTO>()
  for (const res of resources) {
    for (const tag of res.tags) {
      knownTagsByName.set(tag.name.toLowerCase(), { ...tag })
    }
  }

  let seq = 100
  const cancelledBatches = new Set<string>()
  const libraryChangedListeners = new Set<(event: LibraryChangedEventDTO) => void>()
  const batchProgressListeners = new Set<(event: ResourceBatchProgressDTO) => void>()

  const emitLibraryChanged = (scope: string, resourceIds: string[]) => {
    const event: LibraryChangedEventDTO = {
      scope,
      resource_ids: resourceIds,
      origin: 'demo'
    }
    for (const listener of libraryChangedListeners) listener(event)
  }

  const emitBatchProgress = (event: ResourceBatchProgressDTO) => {
    for (const listener of batchProgressListeners) listener(event)
  }

  const syncLocale = (nextLocale: ResolvedLocale) => {
    if (nextLocale === currentLocale) return
    currentLocale = nextLocale
    const existingTags = Array.from(knownTagsByName.values())
    knownTagsByName.clear()
    for (const tag of existingTags) {
      const nextName = getLocalizedDemoTagName(tag.id, currentLocale) ?? tag.name
      knownTagsByName.set(nextName.toLowerCase(), { ...tag, name: nextName })
    }
    for (let i = 0; i < resources.length; i += 1) {
      const res = resources[i]
      const localized = getLocalizedDemoResourceCopy(res.id, currentLocale)
      const nextTags = res.tags.map(tag => {
        const nextName = getLocalizedDemoTagName(tag.id, currentLocale) ?? tag.name
        const updatedTag = { ...tag, name: nextName }
        knownTagsByName.set(nextName.toLowerCase(), { ...updatedTag })
        return updatedTag
      })
      resources[i] = {
        ...res,
        title: !customizedTitleIds.has(res.id) && localized ? localized.title : res.title,
        note: !customizedNoteIds.has(res.id) && localized ? localized.note : res.note,
        tags: nextTags
      }
    }
    emitLibraryChanged(
      'resource',
      resources.map(r => r.id)
    )
  }

  createSettingsRuntime().onChanged(snapshot => {
    syncLocale(snapshot.resolvedLocale)
  })

  const resolveTags = (tagNames: string[]): TagDTO[] => {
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
          color: colorForTagName(name)
        }
        knownTagsByName.set(key, tag)
      }
      resolved.push({ ...tag })
    }
    return resolved
  }

  const createSingleResource = (input: CreateResourceInputDTO): ResourceDTO => {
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

  return {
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
        resources[idx] = {
          ...resources[idx],
          title: trimmed || resources[idx].title,
          updated_at: Math.floor(Date.now() / 1000)
        }
        emitLibraryChanged('resource', [resourceId])
        return cloneResource(resources[idx])
      },

      async updateNote(resourceId, note) {
        const idx = findResourceIndex(resourceId)
        if (idx === -1) throw new Error('资源不存在')
        if (note !== resources[idx].note) {
          customizedNoteIds.add(resourceId)
        }
        resources[idx] = {
          ...resources[idx],
          note,
          updated_at: Math.floor(Date.now() / 1000)
        }
        emitLibraryChanged('resource', [resourceId])
        return cloneResource(resources[idx])
      },

      async remove(resourceId) {
        const idx = findResourceIndex(resourceId)
        if (idx === -1) return
        resources.splice(idx, 1)
        emitLibraryChanged('resource', [resourceId])
      },

      async setTags(resourceId, tagNames) {
        const idx = findResourceIndex(resourceId)
        if (idx === -1) throw new Error('资源不存在')
        resources[idx] = {
          ...resources[idx],
          tags: resolveTags(tagNames),
          updated_at: Math.floor(Date.now() / 1000)
        }
        emitLibraryChanged('tags', [resourceId])
        return cloneResource(resources[idx])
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

      async expandImportEntries(_paths) {
        return { files: [], folders: 0 }
      },

      async prepareFilePreview(_inputPath): Promise<FilePreviewDTO> {
        return { kind: ResourceKind.ResourceKindFile }
      },

      async releaseFilePreview(_token) {},
      async releaseFilePreviews(_tokens) {}
    },

    sources: {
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
        const updated: ResourceDTO = {
          ...resources[idx],
          updated_at: now,
          sources: resources[idx].sources.map(s =>
            s.id === sourceId ? { ...s, type: targetType, location: loc, updated_at: now } : s
          )
        }
        resources[idx] = updated
        emitLibraryChanged('resource', [updated.id])
        return { resource: cloneResource(updated), displaced_resources: [], conflicts: [] }
      },

      async reportSourceMediaMeta() {},

      async startRecoveryScan(_sourceIds, _directory) {
        return 'demo-scan'
      },

      async pollRecoveryScan(_scanId): Promise<RecoveryScanUpdate> {
        return {
          candidates: [],
          checked: 0,
          currentDirectory: '',
          skipped: 0,
          done: true,
          cancelled: false,
          error: ''
        }
      },

      async cancelRecoveryScan(_scanId) {},
      async discardRecoveryScan(_scanId) {},

      async replaceScannedFile(sourceId, _path, _snapshot) {
        const found = resources.find(r => r.sources.some(s => s.id === sourceId))
        if (!found) throw new Error('来源不存在')
        return cloneResource(found)
      },

      async probeOnOpen(_sourceId): Promise<SourceProbeResultDTO> {
        return {
          outcome: SourceProbeOutcome.SourceProbeOutcomeInconclusive,
          resource: null,
          message: ''
        }
      }
    },

    sync: {
      async listFolders() {
        return []
      },
      async prescanFolder(rawPath) {
        return { root_path: rawPath, total_files: 0, subdirs: [] }
      },
      async addFolder(input) {
        return emptySyncFolder({
          id: 'demo-sync-folder',
          root_path: input.root_path,
          created_at: Math.floor(Date.now() / 1000)
        })
      },
      async removeFolder() {
        return []
      },
      async setFolderEnabled(folderId, enabled) {
        return emptySyncFolder({ id: folderId, enabled })
      },
      async addExclusion(folderId) {
        return emptySyncFolder({ id: folderId })
      },
      async chooseExclusionPaths() {
        return []
      },
      async addExclusionPaths(folderId) {
        return {
          folder: emptySyncFolder({ id: folderId }),
          added_count: 0,
          skipped_outside_count: 0,
          skipped_missing_count: 0
        }
      },
      async removeExclusion() {
        return emptySyncFolder()
      },
      async clearDeletedFileExclusions(folderId) {
        return emptySyncFolder({ id: folderId })
      },
      async retryFolder() {
        return { added_ids: [], updated_ids: [], removed_ids: [] }
      },
      async confirmMassDelete() {
        return { added_ids: [], updated_ids: [], removed_ids: [] }
      }
    },

    media: {
      async saveThumbnail(_thumbnailUrl, _jpeg) {}
    },

    events: {
      onFilesDropped() {
        return () => {}
      },
      onURLsDropped() {
        return () => {}
      },
      onSourceAvailability() {
        return () => {}
      },
      onPreviewRevoked() {
        return () => {}
      },
      onResourceBatchProgress(listener) {
        batchProgressListeners.add(listener)
        return () => batchProgressListeners.delete(listener)
      },
      onSyncBatchApplied() {
        return () => {}
      },
      onLibraryChanged(listener) {
        libraryChangedListeners.add(listener)
        return () => libraryChangedListeners.delete(listener)
      },
      onSyncFolderChanged() {
        return () => {}
      },
      onDownloadProgress() {
        return () => {}
      }
    },

    system: {
      async chooseFilePaths() {
        return []
      },
      async chooseFilesOnly() {
        return []
      },
      async chooseDirectories() {
        return []
      },
      async chooseFilePath() {
        return null
      },
      async chooseDirectory() {
        return null
      },
      async getClipboardFilePaths() {
        return []
      },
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
      async defaultOpenWith() {
        return ''
      },
      async defaultOpenWithIcon() {
        return null
      },
      async fileManagerIcon() {
        return null
      },
      async openExternal(target) {
        if (typeof window !== 'undefined' && /^https?:\/\//i.test(target)) {
          window.open(target, '_blank', 'noopener')
        }
      },
      async openWebPreview(url) {
        if (typeof window !== 'undefined' && /^https?:\/\//i.test(url)) {
          window.open(url, '_blank', 'noopener')
        }
      },
      async closeWebPreview() {},
      async showInFileManager() {},
      // 浏览器端无法设桌面壁纸：保持静默无反应（不 resolve 假成功，不 reject 弹错误 toast）。
      // 注意：若未来上游调用方在 setWallpaper 外层加入带 loading 态的 finally，需同步调整。
      setWallpaper() {
        return new Promise<void>(() => {})
      },
      async chooseSavePath() {
        return null
      },
      async downloadURLToPath(_url, destinationPath) {
        return destinationPath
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
}

const demoLibraryRuntime = createDemoLibraryRuntime()

export function createLibraryRuntime(): LibraryRuntime {
  return demoLibraryRuntime
}
