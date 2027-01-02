import type { RecoveryScanUpdate } from '@/utils/library/restore'

import type {
  AddRSSFeedInputDTO,
  AddSyncExclusionPathsResultDTO,
  AddSyncFolderInputDTO,
  BatchTagMutationFailureDTO,
  BatchTagMutationResultDTO,
  BridgeResourcesDTO,
  CometDTO,
  CooccurringTagDTO,
  CreateResourceBatchResultDTO,
  CreateResourceInputDTO,
  DeleteResourcesResultDTO,
  FilePreviewDTO,
  GravityLinkDTO,
  LibraryChangedEventDTO,
  LocalMapDTO,
  MapSearchResourceDTO,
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
  UIFilterCommandDTO,
  UIFilterCriteriaDTO,
  UIGalleryFilterStateDTO,
  UILibraryFilterStateDTO,
  UIViewStateDTO,
  UniverseBoundsDTO,
  UniverseDTO,
  UniverseSkeletonDTO,
  UniverseSystemPlanetsDTO,
  UntaggedResourcesDTO
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import {
  IngestionOrigin,
  RSSFeedStatus,
  SyncExclusionKind,
  SyncFolderStatus,
  type ResourceKind,
  type SourceType
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import type {
  ClipboardContentDTO,
  DownloadProgressEvent
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service'

/**
 * 可用性翻转的推送载荷。类型直接取生成绑定，事件名与字段名因此只有 Go 一份源。
 *
 * 只推 file source：URL 没有目录监听，其可用性由打开时探测走返回值回流。
 * size_bytes 只在翻转的正是该 Resource 的首选 file source 时有值——size 由首选
 * source 派生，带上它可以让前端不必为刷新一个数字再往返一次。
 */
export type { ReplaceSourceResultDTO, SourceAvailabilityEventDTO, SourceLocationConflictDTO }

/** 批量删除、批量标签与批量找回的入参/结果；类型取生成绑定，前后端契约只有 Go 一份源。 */
export type {
  BatchTagMutationFailureDTO,
  BatchTagMutationResultDTO,
  DeleteResourcesResultDTO,
  ResourceDTO,
  RestoreSourceInputDTO,
  RestoreSourceResultDTO
}

/** 批量纳入的逐项结果与逐项进度；类型取生成绑定，前后端契约只有 Go 一份源。 */
export type { CreateResourceBatchResultDTO, ResourceBatchProgressDTO }

export { IngestionOrigin, RSSFeedStatus, SyncExclusionKind, SyncFolderStatus }

/** 本地文件夹自动同步 DTO 与事件载荷；类型取生成绑定。 */
/** RSS/Atom/JSON Feed 订阅 DTO 与事件载荷；类型取生成绑定。 */
export type { AddRSSFeedInputDTO, RSSFeedDTO, RSSFeedEventDTO, RSSFeedPreviewDTO }

export type {
  AddSyncExclusionPathsResultDTO,
  AddSyncFolderInputDTO,
  LibraryChangedEventDTO,
  SyncBatchEventDTO,
  SyncExclusionDTO,
  SyncExclusionInputDTO,
  SyncFolderDTO,
  SyncFolderEventDTO,
  SyncPrescanResultDTO,
  SyncReconcileResultDTO,
  SyncSubdirCountDTO
}

/** 剪贴板一次读取的完整内容（纯文本 + 可选 HTML 与来源地址）。 */
export type { ClipboardContentDTO }

/** 星系图谱 DTO；类型直接取生成绑定，前后端契约只有 Go 一份源。 */
export type {
  BridgeResourcesDTO,
  CometDTO,
  CooccurringTagDTO,
  GravityLinkDTO,
  LocalMapDTO,
  MapSearchResourceDTO,
  OrbitDTO,
  PlanetDTO,
  StarDTO,
  StarSystemDTO,
  UIFilterCommandDTO,
  UIFilterCriteriaDTO,
  UIGalleryFilterStateDTO,
  UILibraryFilterStateDTO,
  UIViewStateDTO,
  UniverseBoundsDTO,
  UniverseDTO,
  UniverseSkeletonDTO,
  UniverseSystemPlanetsDTO,
  UntaggedResourcesDTO
}

/** 星系图谱只读查询能力（原子接口，与后端 MapService 一一对应）。 */
export interface LibraryMapCapabilities {
  getUniverse(): Promise<UniverseDTO>
  getUniverseSkeleton?(): Promise<UniverseSkeletonDTO>
  getUniverseSystemPlanets?(
    topologyHash: string,
    systemIds: number[],
    limit?: number,
    offset?: number
  ): Promise<UniverseSystemPlanetsDTO>
  getUntaggedResources?(limit: number, offset: number): Promise<UntaggedResourcesDTO>
  searchMapResources?(query: string, limit?: number): Promise<MapSearchResourceDTO[]>
  getLocalMapPage(tagId: string, limit: number, offset: number): Promise<LocalMapDTO>
  getBridgeResources(tagAId: string, tagBId: string, limit: number, offset: number): Promise<BridgeResourcesDTO>
}

/** 一次批量导入展开的结果：文件清单 + 实际递归展开的顶层文件夹数。 */
export interface ImportExpansion {
  files: string[]
  folders: number
}

/** Resource 本体的读写与标签集合；纳入新 Resource 的唯一入口也在这里。 */
export interface LibraryResourceCapabilities {
  list(): Promise<ResourceDTO[]>
  get(resourceId: string): Promise<ResourceDTO>
  /** 按 ID 列表局部拉取最新 Resource 视图，供自动同步增量事件合并刷新。 */
  getByIds(resourceIds: string[]): Promise<ResourceDTO[]>
  /** 归一化、可用性探测与初始标签由后端单事务建齐。 */
  create(input: CreateResourceInputDTO): Promise<ResourceDTO>
  /**
   * 批量纳入：并发探测与写入由后端承载，逐项结果按输入下标对齐；单条失败不阻断其余项。
   * 进度经 events.onResourceBatchProgress 推送，取消用 cancelBatch。
   */
  createMany(batchId: string, inputs: CreateResourceInputDTO[]): Promise<CreateResourceBatchResultDTO[]>
  /** 请求停止后续项；已在途的项按各自结果结算。 */
  cancelBatch(batchId: string): Promise<void>
  updateTitle(resourceId: string, newTitle: string): Promise<ResourceDTO>
  updateNote(resourceId: string, note: string): Promise<ResourceDTO>
  remove(resourceId: string): Promise<void>
  /** 批量删除：单条失败不阻断其余项；不存在视为幂等成功，结果按输入去重顺序对齐。 */
  removeMany(resourceIds: string[]): Promise<DeleteResourcesResultDTO>
  /** 替换式集合语义：提交的名称集合成为该 Resource 的完整标签集合，规则在后端。 */
  setTags(resourceId: string, tagNames: string[]): Promise<ResourceDTO>
  /** 批量追加标签：仅作用于存在且可用的资源；跳过不可用资源，单事务落库。 */
  batchAddTags?(resourceIds: string[], tagNames: string[]): Promise<BatchTagMutationResultDTO>
  /** 批量移除标签：仅作用于存在且可用的资源；跳过不可用资源与受保护标签，单事务落库。 */
  batchRemoveTags?(resourceIds: string[], tagNames: string[]): Promise<BatchTagMutationResultDTO>
  findLocationMatches(input: string, sourceType: SourceType): Promise<ResourceLocationMatchDTO[]>
  /**
   * 把一批文件与文件夹展开为可纳入的文件位置清单；隐藏项、符号链接由后端过滤。
   * folders 是实际递归展开的顶层文件夹数，页面据此判断确认文案是否补展开说明。
   */
  expandImportEntries(paths: string[]): Promise<ImportExpansion>
  /** 本地文件预览；DTO.media_url 是可直接渲染的临时地址。 */
  prepareFilePreview(inputPath: string): Promise<FilePreviewDTO>
  releaseFilePreview(token: string): Promise<void>
  releaseFilePreviews?(tokens: string[]): Promise<void>
}

/**
 * 单个入口的刷新与替换（入口类型沿用存量行，不能经替换改变）：直接回传变更后的完整 Resource 视图，调用方 upsert 后即完成回流，
 * 变更后的 Source 在 resource.sources 里按 id 可取。
 */
export interface LibrarySourceCapabilities {
  /** 类型由后端按存量入口派生，调用方不再区分文件与网页。 */
  refreshSource(sourceId: string): Promise<ResourceDTO>
  replaceResourceSource(
    sourceId: string,
    targetType: SourceType,
    input: string,
    forceTakeover?: boolean
  ): Promise<ReplaceSourceResultDTO>
  reportSourceMediaMeta?(
    sourceId: string,
    location: string,
    width: number,
    height: number,
    durationMs: number
  ): Promise<void>
  startRecoveryScan(sourceIds: string[], directory: string): Promise<string>
  pollRecoveryScan(scanId: string): Promise<RecoveryScanUpdate>
  cancelRecoveryScan(scanId: string): Promise<void>
  discardRecoveryScan(scanId: string): Promise<void>
  replaceScannedFile(sourceId: string, path: string, snapshot: string): Promise<ResourceDTO>
  /** 批量找回：逐项顺序执行，冲突返回该 item 的 result.conflicts，单项失败不阻断整批。 */
  restoreSources(items: RestoreSourceInputDTO[]): Promise<RestoreSourceResultDTO[]>
  probeOnOpen(sourceId: string): Promise<SourceProbeResultDTO>
}

/** 本地文件夹自动同步管理能力。 */
export interface LibrarySyncCapabilities {
  listFolders(): Promise<SyncFolderDTO[]>
  prescanFolder(rawPath: string, exclusions?: SyncExclusionInputDTO[]): Promise<SyncPrescanResultDTO>
  addFolder(input: AddSyncFolderInputDTO): Promise<SyncFolderDTO>
  removeFolder(folderId: string, removeUnedited?: boolean): Promise<string[]>
  setFolderEnabled(folderId: string, enabled: boolean): Promise<SyncFolderDTO>
  addExclusion(folderId: string, kind: SyncExclusionKind, rawPattern: string): Promise<SyncFolderDTO>
  chooseExclusionPaths?(folderId: string, mode?: 'any' | 'dir' | 'file'): Promise<string[]>
  addExclusionPaths(folderId: string, rawPaths: string[]): Promise<AddSyncExclusionPathsResultDTO>
  removeExclusion(exclusionId: string): Promise<SyncFolderDTO>
  clearDeletedFileExclusions(folderId: string): Promise<SyncFolderDTO>
  retryFolder(folderId: string): Promise<SyncReconcileResultDTO>
  confirmMassDelete(folderId: string, generation: number): Promise<SyncReconcileResultDTO>
}

/** RSS/Atom/JSON Feed 订阅管理能力。 */
export interface LibraryRSSCapabilities {
  listFeeds(): Promise<RSSFeedDTO[]>
  previewFeed(rawUrl: string): Promise<RSSFeedPreviewDTO>
  addFeed(input: AddRSSFeedInputDTO): Promise<RSSFeedDTO>
  removeFeed(feedId: string, removeUnedited?: boolean): Promise<string[]>
  setFeedEnabled(feedId: string, enabled: boolean): Promise<RSSFeedDTO>
  refreshFeed(feedId: string): Promise<RSSFeedDTO>
}

export interface LibraryMediaCapabilities {
  /** 回填前端捕获的缩略图（JPEG）；地址来自 SourceDTO.thumbnail_url。 */
  saveThumbnail(thumbnailUrl: string, jpeg: Blob): Promise<void>
}

export interface DownloadProgressEventDTO extends Omit<DownloadProgressEvent, 'status'> {
  status: 'downloading' | 'completed' | 'failed'
}

/** 订阅返回 unsubscribe；不可用的运行时返回空 disposer，调用方无需自行判空。 */
export interface LibraryEventCapabilities {
  onFilesDropped(listener: (paths: string[]) => void): () => void
  onURLsDropped(listener: (urls: string[]) => void): () => void
  onSourceAvailability(listener: (event: SourceAvailabilityEventDTO) => void): () => void
  /** 后端 LRU 淘汰的 pending 预览 token；持有方据此卸载预览而不是把 404 当成文件消失。 */
  onPreviewRevoked(listener: (tokens: string[]) => void): () => void
  /** 批量纳入的逐项结算进度；batch_id 用于把事件对齐到当前批次。 */
  onResourceBatchProgress(listener: (event: ResourceBatchProgressDTO) => void): () => void
  /** 自动同步引擎节流聚合后的资源库增量变更事件。 */
  onSyncBatchApplied(listener: (event: SyncBatchEventDTO) => void): () => void
  onLibraryChanged(listener: (event: LibraryChangedEventDTO) => void): () => void
  /** 同步文件夹状态、进度与诊断信息变更事件。 */
  onSyncFolderChanged(listener: (event: SyncFolderEventDTO) => void): () => void
  /** RSS 订阅状态与轮询进度变更事件。 */
  onRSSFeedChanged?(listener: (event: RSSFeedEventDTO) => void): () => void
  /** 网络链接资源的实时下载进度事件。 */
  onDownloadProgress?(listener: (event: DownloadProgressEventDTO) => void): () => void
  /** 内嵌 MCP 下发的资源库/画廊筛选同步指令事件。 */
  onUIFilterCommand?(listener: (event: UIFilterCommandDTO) => void): () => void
}

export interface LibraryUICapabilities {
  /** 上报当前活跃视图与易失筛选态快照到桌面内存桥接器。 */
  reportViewState(state: UIViewStateDTO): Promise<void>
}

export interface FilePickerOptions {
  title?: string
  defaultDirectory?: string
}

/** 与操作系统交互：文件选择、文本剪贴板、默认应用与外链。 */
export interface LibrarySystemCapabilities {
  chooseFilePaths(options?: FilePickerOptions): Promise<string[]>
  /** 仅选择文件（多选）；Windows 原生面板无法混选文件与文件夹，独立入口避免被目录模式吞掉。 */
  chooseFilesOnly(options?: FilePickerOptions): Promise<string[]>
  /** 仅选择文件夹（多选）；与 chooseFilesOnly 配对供 Windows 导入菜单使用。 */
  chooseDirectories(options?: FilePickerOptions): Promise<string[]>
  chooseFilePath(): Promise<string | null>
  chooseDirectory(): Promise<string | null>
  getClipboardFilePaths(): Promise<string[]>
  /** 将本地文件或目录以文件对象写入剪贴板，便于在系统文件管理器等处粘贴。 */
  writeClipboardFilePath(path: string): Promise<void>
  /** 纯文本读取走 Go：WebView 里的 navigator.clipboard 受安全上下文与权限约束。 */
  readClipboardText(): Promise<string>
  /**
   * 一次读取纯文本与 HTML：HTML 是多链接提取的增强（锚点与相对链接解析），
   * 缺失时调用方仍可全文扫描 text。
   */
  readClipboardContent(): Promise<ClipboardContentDTO>
  /** 纯文本写入；失败必须抛出，界面据此提示而不是假装复制成功。 */
  writeClipboardText(text: string): Promise<void>
  defaultOpenWith(target: string): Promise<string>
  /**
   * 默认应用的真实图标（PNG data URL），供「打开方式」菜单项前缀展示；
   * 平台未实现或查询失败时返回 null，调用方回落抽象图标。
   */
  defaultOpenWithIcon(target: string): Promise<string | null>
  /** 系统文件管理器（macOS 为访达）的真实图标（PNG data URL）；未实现平台返回 null。 */
  fileManagerIcon(): Promise<string | null>
  openExternal(target: string): Promise<void>
  /** 在独立原生网页窗口中打开 HTTP(S) 页面（退役 iframe，规避 X-Frame-Options / CSP 限制）。 */
  openWebPreview?(url: string, title?: string): Promise<void>
  /** 打开抽屉、进入多选或切路由时关闭当前网页预览窗。 */
  closeWebPreview?(): Promise<void>
  showInFileManager(path: string): Promise<void>
  /** 设为桌面壁纸：location 为原始路径或链接；remote=true 时后端先下载到缓存再设置。 */
  setWallpaper(location: string, remote: boolean): Promise<void>
  /** 弹出系统保存对话框选择保存路径；用户取消时返回 null。 */
  chooseSavePath(options?: { filename?: string; title?: string }): Promise<string | null>
  /** 将远端网络链接流式下载到指定本地路径，并返回实际落盘文件路径。 */
  downloadURLToPath(url: string, destinationPath: string, resourceId?: string): Promise<string>
}

/**
 * 桌面能力按领域分簇：新增一类能力只扩一个子对象，调用点按簇名即可读出语义。
 * 媒体地址不在这里——它们是后端 DTO 上的完整 URL，不再由前端拼接。
 */
export interface LibraryRuntime {
  readonly isAvailable: boolean
  readonly resources: LibraryResourceCapabilities
  readonly sources: LibrarySourceCapabilities
  readonly sync: LibrarySyncCapabilities
  readonly rss?: LibraryRSSCapabilities
  readonly media: LibraryMediaCapabilities
  readonly events: LibraryEventCapabilities
  readonly system: LibrarySystemCapabilities
  readonly map?: LibraryMapCapabilities
  readonly ui?: LibraryUICapabilities
}

/**
 * 事件载荷守卫。抽成纯函数是为了能在 Node 环境单测，不必拉起 Wails runtime；
 * 畸形载荷必须静默忽略而不是抛出去——推送不可信，一行坏数据不该打断列表。
 */
export function isSourceAvailabilityEvent(value: unknown): value is SourceAvailabilityEventDTO {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const event = value as Record<string, unknown>
  if (typeof event.source_id !== 'string' || !event.source_id) return false
  if (typeof event.resource_id !== 'string' || !event.resource_id) return false
  if (typeof event.type !== 'string') return false
  if (typeof event.available !== 'boolean') return false
  if (typeof event.changed_at !== 'number') return false
  // size_bytes 缺省即「这次翻转与 size 无关」，有值时必须是数字。
  if (event.size_bytes !== undefined && event.size_bytes !== null && typeof event.size_bytes !== 'number') return false
  return true
}

/** 预览淘汰事件载荷是失效 token 列表；畸形载荷静默忽略，与可用性事件同一口径。 */
export function isPreviewRevokedEvent(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(token => typeof token === 'string' && token.length > 0)
}

/** 批量进度载荷守卫：字段缺失或类型不对的推送静默忽略，不让一行坏数据打断队列。 */
export function isResourceBatchProgressEvent(value: unknown): value is ResourceBatchProgressDTO {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const event = value as Record<string, unknown>
  if (typeof event.batch_id !== 'string' || !event.batch_id) return false
  if (typeof event.index !== 'number' || typeof event.done !== 'number' || typeof event.total !== 'number') return false
  return (
    event.status === 'created' ||
    event.status === 'skipped' ||
    event.status === 'failed' ||
    event.status === 'cancelled'
  )
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

/** 同步增量批次事件载荷守卫。 */
export function isSyncBatchEvent(value: unknown): value is SyncBatchEventDTO {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const event = value as Record<string, unknown>
  if (typeof event.folder_id !== 'string') return false
  if (!isStringArray(event.added_ids) || !isStringArray(event.updated_ids) || !isStringArray(event.removed_ids)) {
    return false
  }
  return typeof event.full_reload === 'boolean'
}

/** 同步文件夹状态事件载荷守卫。 */
export function isSyncFolderEvent(value: unknown): value is SyncFolderEventDTO {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const event = value as Record<string, unknown>
  if (typeof event.folder !== 'object' || event.folder === null || Array.isArray(event.folder)) return false
  const folder = event.folder as Record<string, unknown>
  if (typeof folder.id !== 'string' || !folder.id) return false
  if (typeof folder.root_path !== 'string') return false
  if (typeof event.syncing !== 'boolean') return false
  return typeof event.progress_done === 'number' && typeof event.progress_total === 'number'
}

/** RSS 订阅状态事件载荷守卫。 */
export function isRSSFeedEvent(value: unknown): value is RSSFeedEventDTO {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const event = value as Record<string, unknown>
  if (typeof event.feed !== 'object' || event.feed === null || Array.isArray(event.feed)) return false
  const feed = event.feed as Record<string, unknown>
  if (typeof feed.id !== 'string' || !feed.id) return false
  if (typeof feed.feed_url !== 'string') return false
  return typeof event.syncing === 'boolean'
}

/** 队列项在提交过程中的状态：失败项留在队列里可重试。 */
export type LibraryQueueItemStatus = 'pending' | 'importing' | 'created' | 'failed'

export interface LibraryQueueItem {
  id: string
  kind: 'file' | 'url'
  resourceKind: ResourceKind
  title: string
  location: string
  tags: string[]
  previewToken: string | null
  mediaUrl: string | null
  thumbnailUrl?: string | null
  /** 提交后的结算状态；入队时为 pending。 */
  status?: LibraryQueueItemStatus
  /** 失败原因（用户可见文案）；仅 status='failed' 时有值。 */
  error?: string | null
}

export function requireFilePreviewDTO(value: FilePreviewDTO | null, action: string): FilePreviewDTO {
  if (value) return value
  throw new Error(`${action}未返回文件预览`)
}

export function requireResourceDTO(value: ResourceDTO | null, action: string): ResourceDTO {
  if (value) return value
  throw new Error(`${action}没有完成，请重试`)
}

export function requireSourceProbeResultDTO(value: SourceProbeResultDTO | null, action: string): SourceProbeResultDTO {
  if (value) return value
  throw new Error(`${action}未返回结果`)
}

export function requireMapDTO<T>(value: T | null, action: string): T {
  if (value) return value
  throw new Error(`${action}未返回结果`)
}

export function isLibraryChangedEvent(value: unknown): value is LibraryChangedEventDTO {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return typeof record.scope === 'string' && isStringArray(record.resource_ids) && typeof record.origin === 'string'
}

/** 下载进度事件载荷守卫：字段缺失或类型不对时静默忽略。 */
export function isDownloadProgressEvent(value: unknown): value is DownloadProgressEventDTO {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const event = value as Record<string, unknown>
  if (typeof event.resource_id !== 'string' || !event.resource_id) return false
  if (
    typeof event.bytes_written !== 'number' ||
    typeof event.total_bytes !== 'number' ||
    typeof event.percent !== 'number'
  ) {
    return false
  }
  return event.status === 'downloading' || event.status === 'completed' || event.status === 'failed'
}

function isOptionalSettingsTab(value: unknown): boolean {
  return value === undefined || value === '' || value === 'general' || value === 'appearance' || value === 'library'
}

function isOptionalSettingsSubPage(value: unknown): boolean {
  return value === undefined || value === '' || value === 'root' || value === 'sync' || value === 'rss'
}

/** MCP UI 控制指令（筛选 / 导航 / 抽屉）事件载荷守卫：畸形载荷静默忽略。 */
export function isUIFilterCommandEvent(value: unknown): value is UIFilterCommandDTO {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const cmd = value as Record<string, unknown>
  if (typeof cmd.windowGeneration !== 'number' || !Number.isFinite(cmd.windowGeneration) || cmd.windowGeneration < 0) {
    return false
  }
  if (typeof cmd.commandSeq !== 'number' || !Number.isFinite(cmd.commandSeq) || cmd.commandSeq < 0) {
    return false
  }
  if (typeof cmd.source !== 'string') return false

  switch (cmd.action) {
    case 'apply':
      if (cmd.targetView !== 'library' && cmd.targetView !== 'gallery' && cmd.targetView !== 'all') return false
      if (
        cmd.criteria !== undefined &&
        cmd.criteria !== null &&
        (typeof cmd.criteria !== 'object' || Array.isArray(cmd.criteria))
      ) {
        return false
      }
      return true
    case 'clear':
      if (cmd.targetView !== 'library' && cmd.targetView !== 'gallery' && cmd.targetView !== 'all') return false
      return cmd.resetKind === undefined || typeof cmd.resetKind === 'boolean'
    case 'navigate':
      if (
        cmd.targetView !== 'library' &&
        cmd.targetView !== 'gallery' &&
        cmd.targetView !== 'map' &&
        cmd.targetView !== 'extensions' &&
        cmd.targetView !== 'settings'
      ) {
        return false
      }
      return isOptionalSettingsTab(cmd.settingsTab) && isOptionalSettingsSubPage(cmd.settingsSubPage)
    case 'open_drawer':
      if (cmd.targetView !== undefined && typeof cmd.targetView !== 'string') return false
      if (cmd.drawerKind !== 'preview' && cmd.drawerKind !== 'detail') return false
      return typeof cmd.resourceId === 'string' && cmd.resourceId.trim().length > 0
    case 'close_drawer':
      if (cmd.targetView !== undefined && typeof cmd.targetView !== 'string') return false
      return (
        cmd.drawerKind === undefined ||
        cmd.drawerKind === '' ||
        cmd.drawerKind === 'preview' ||
        cmd.drawerKind === 'detail' ||
        cmd.drawerKind === 'settings' ||
        cmd.drawerKind === 'all'
      )
    default:
      return false
  }
}
