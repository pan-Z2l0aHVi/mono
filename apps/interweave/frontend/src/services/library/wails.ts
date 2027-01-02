import { Dialogs, Events } from '@wailsio/runtime'

import {
  LibraryDownloadProgress,
  LibraryFilesDropped,
  LibraryPreviewsRevoked,
  LibraryResourceBatchProgress,
  LibraryRssFeedChanged,
  LibrarySourceAvailabilityChanged,
  LibraryChanged,
  LibrarySyncBatchApplied,
  LibrarySyncFolderChanged,
  LibraryUiFilterCommand,
  LibraryUrlsDropped
} from '../../../bindings/events'
import {
  MapService,
  ResourceService,
  RSSService,
  SourceService,
  SyncService,
  TagService,
  type AddRSSFeedInputDTO,
  type AddSyncFolderInputDTO,
  type CreateResourceInputDTO,
  type RestoreSourceInputDTO,
  type SyncExclusionInputDTO,
  type SyncExclusionKind
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import type { SourceType } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import { OSService } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service'
import { hasWailsRuntime, isLinuxPlatform } from '../runtime'

import {
  isPreviewRevokedEvent,
  isResourceBatchProgressEvent,
  isDownloadProgressEvent,
  isSourceAvailabilityEvent,
  isLibraryChangedEvent,
  isSyncBatchEvent,
  isRSSFeedEvent,
  isSyncFolderEvent,
  isUIFilterCommandEvent,
  requireFilePreviewDTO,
  requireMapDTO,
  requireResourceDTO,
  requireSourceProbeResultDTO,
  type LibraryRuntime,
  type FilePickerOptions,
  type ResourceBatchProgressDTO,
  type DownloadProgressEventDTO,
  type SourceAvailabilityEventDTO,
  type LibraryChangedEventDTO,
  type SyncBatchEventDTO,
  type RSSFeedEventDTO,
  type SyncFolderEventDTO,
  type UIFilterCommandDTO,
  type UIViewStateDTO
} from './types'

function fileDialogTitle(
  kind: 'importAny' | 'importFiles' | 'importFolders' | 'replaceFile' | 'scanFolder' | 'downloadResource'
): string {
  switch (kind) {
    case 'importAny':
      return '选择要导入的文件或文件夹'
    case 'importFiles':
      return '选择要导入的文件'
    case 'importFolders':
      return '选择要导入的文件夹'
    case 'replaceFile':
      return '选择替换后的文件'
    case 'scanFolder':
      return '选择扫描文件夹'
    case 'downloadResource':
      return '下载资源'
  }
}

/*
 * 「打开方式」前缀的真实图标是进程内常量（同一 target 的默认应用在一次会话里不会变），
 * data URL 也不小：按 target 缓存失败降级后的结果，右键多行时不再反复过 CGO。
 * 负结果（null）同样缓存：平台未实现时每次查询都注定失败，没必要重复尝试。
 * 缓存有上界并做插入序淘汰：不同文件路径的 target 数量没有天然上限，不能让它随会话无限增长。
 */
const OPEN_WITH_ICON_CACHE_LIMIT = 32
const openWithIconCache = new Map<string, Promise<string | null>>()
let fileManagerIconPromise: Promise<string | null> | null = null

class WailsLibraryRuntime implements LibraryRuntime {
  readonly isAvailable = hasWailsRuntime()

  readonly resources = {
    list: () => ResourceService.ListResources(),
    get: async (resourceId: string) => requireResourceDTO(await ResourceService.GetResource(resourceId), '读取资源'),
    getByIds: (resourceIds: string[]) => ResourceService.GetResourcesByIDs(resourceIds),
    create: async (input: CreateResourceInputDTO) =>
      requireResourceDTO(await ResourceService.CreateResource(input), '创建资源'),
    // 批量纳入的逐项失败是数据而不是异常：结果里带 index 与 error，调用方按项结算。
    createMany: (batchId: string, inputs: CreateResourceInputDTO[]) => ResourceService.CreateResources(batchId, inputs),
    cancelBatch: async (batchId: string) => {
      await ResourceService.CancelResourceBatch(batchId)
    },
    updateTitle: async (resourceId: string, newTitle: string) =>
      requireResourceDTO(await ResourceService.UpdateResourceTitle(resourceId, newTitle), '更新资源名称'),
    updateNote: async (resourceId: string, note: string) =>
      requireResourceDTO(await ResourceService.UpdateResourceNote(resourceId, note), '更新资源备注'),
    remove: async (resourceId: string) => {
      await ResourceService.DeleteResource(resourceId)
    },
    removeMany: (resourceIds: string[]) => ResourceService.DeleteResources(resourceIds),
    setTags: async (resourceId: string, tagNames: string[]) =>
      requireResourceDTO(await TagService.SetResourceTags(resourceId, tagNames), '保存标签'),
    batchAddTags: (resourceIds: string[], tagNames: string[]) =>
      TagService.BatchAddTagsToResources(resourceIds, tagNames),
    batchRemoveTags: (resourceIds: string[], tagNames: string[]) =>
      TagService.BatchRemoveTagsFromResources(resourceIds, tagNames),
    findLocationMatches: (input: string, sourceType: SourceType) =>
      ResourceService.FindResourceLocationMatches(input, sourceType),
    // 只取两个字段，页面拿到的是本地 ImportExpansion 而不是生成的模型实例。
    expandImportEntries: async (paths: string[]) => {
      const expansion = await ResourceService.ExpandImportPaths(paths)
      return { files: expansion.files, folders: expansion.folders }
    },
    prepareFilePreview: async (inputPath: string) =>
      requireFilePreviewDTO(await ResourceService.PrepareFilePreview(inputPath), '准备文件预览'),
    releaseFilePreview: async (token: string) => {
      await ResourceService.ReleaseFilePreview(token)
    },
    releaseFilePreviews: async (tokens: string[]) => {
      if (tokens.length > 0) await ResourceService.ReleaseFilePreviews(tokens)
    }
  }

  readonly sources = {
    refreshSource: async (sourceId: string) =>
      requireResourceDTO(await SourceService.RefreshSource(sourceId), '检查入口'),
    replaceResourceSource: async (sourceId: string, targetType: SourceType, input: string, forceTakeover = false) => {
      const result = await SourceService.ReplaceResourceSource(sourceId, targetType, input, forceTakeover)
      if (!result) throw new Error('更换资源未返回结果')
      return result
    },
    reportSourceMediaMeta: async (
      sourceId: string,
      location: string,
      width: number,
      height: number,
      durationMs: number
    ) => {
      await SourceService.ReportSourceMediaMeta(sourceId, location, width, height, durationMs)
    },
    startRecoveryScan: (sourceIds: string[], directory: string) =>
      SourceService.StartRecoveryScan(sourceIds, directory),
    pollRecoveryScan: async (scanId: string) => {
      const result = await SourceService.PollRecoveryScan(scanId)
      if (!result) throw new Error('读取扫描进度未返回结果')
      return result
    },
    cancelRecoveryScan: async (scanId: string) => {
      await SourceService.CancelRecoveryScan(scanId)
    },
    discardRecoveryScan: async (scanId: string) => {
      await SourceService.DiscardRecoveryScan(scanId)
    },
    replaceScannedFile: async (sourceId: string, path: string, snapshot: string) =>
      requireResourceDTO(await SourceService.ReplaceScannedFileSource(sourceId, path, snapshot), '更新文件位置'),
    restoreSources: (items: RestoreSourceInputDTO[]) => SourceService.RestoreSources(items),
    probeOnOpen: async (sourceId: string) =>
      requireSourceProbeResultDTO(await SourceService.ProbeURLSourceOnOpen(sourceId), '检查网络链接')
  }

  readonly sync = {
    listFolders: () => SyncService.ListSyncFolders(),
    prescanFolder: (rawPath: string, exclusions: SyncExclusionInputDTO[] = []) =>
      SyncService.PrescanSyncFolder(rawPath, exclusions),
    addFolder: (input: AddSyncFolderInputDTO) => SyncService.AddSyncFolder(input),
    removeFolder: (folderId: string, removeUnedited = false) => SyncService.RemoveSyncFolder(folderId, removeUnedited),
    setFolderEnabled: (folderId: string, enabled: boolean) => SyncService.SetSyncFolderEnabled(folderId, enabled),
    addExclusion: (folderId: string, kind: SyncExclusionKind, rawPattern: string) =>
      SyncService.AddSyncExclusion(folderId, kind, rawPattern),
    chooseExclusionPaths: (folderId: string, mode: 'any' | 'dir' | 'file' = 'any') =>
      SyncService.ChooseSyncExclusionPaths(folderId, mode),
    addExclusionPaths: (folderId: string, rawPaths: string[]) => SyncService.AddSyncExclusionPaths(folderId, rawPaths),
    removeExclusion: (exclusionId: string) => SyncService.RemoveSyncExclusion(exclusionId),
    clearDeletedFileExclusions: (folderId: string) => SyncService.ClearDeletedFileExclusions(folderId),
    retryFolder: (folderId: string) => SyncService.RetrySyncFolder(folderId),
    confirmMassDelete: (folderId: string, generation: number) =>
      SyncService.ConfirmSyncFolderMassDelete(folderId, generation)
  }

  readonly rss = {
    listFeeds: () => RSSService.ListRSSFeeds(),
    previewFeed: (rawUrl: string) => RSSService.PreviewRSSFeed(rawUrl),
    addFeed: (input: AddRSSFeedInputDTO) => RSSService.AddRSSFeed(input),
    removeFeed: (feedId: string, removeUnedited = false) => RSSService.RemoveRSSFeed(feedId, removeUnedited),
    setFeedEnabled: (feedId: string, enabled: boolean) => RSSService.SetRSSFeedEnabled(feedId, enabled),
    refreshFeed: (feedId: string) => RSSService.RefreshRSSFeed(feedId)
  }

  readonly map = {
    getUniverse: async () => requireMapDTO(await MapService.GetUniverse(), '加载星图'),
    getUniverseSkeleton: async () => requireMapDTO(await MapService.GetUniverseSkeleton(), '加载星图骨架'),
    getUniverseSystemPlanets: async (topologyHash: string, systemIds: number[], limit = 0, offset = 0) =>
      requireMapDTO(await MapService.GetUniverseSystemPlanets(topologyHash, systemIds, limit, offset), '加载星系行星'),
    getUntaggedResources: async (limit: number, offset: number) =>
      requireMapDTO(await MapService.GetUntaggedResources(limit, offset), '加载未分类资源'),
    searchMapResources: async (query: string, limit = 20) => MapService.SearchMapResources(query, limit),
    getLocalMapPage: async (tagId: string, limit: number, offset: number) =>
      requireMapDTO(await MapService.GetLocalMapPage(tagId, limit, offset), '加载标签资源'),
    getBridgeResources: async (tagAId: string, tagBId: string, limit: number, offset: number) =>
      requireMapDTO(await MapService.GetBridgeResources(tagAId, tagBId, limit, offset), '加载桥接资源')
  }

  readonly media = {
    saveThumbnail: async (thumbnailUrl: string, jpeg: Blob) => {
      const response = await fetch(thumbnailUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'image/jpeg' },
        body: jpeg
      })
      if (!response.ok) throw new Error(`保存缩略图失败：${response.status}`)
    }
  }

  readonly events = {
    // 没有桥接时 Events.On 无处注册；返回空 disposer 让调用方不必重复判空。
    onFilesDropped: (listener: (paths: string[]) => void) => {
      if (!this.isAvailable) return () => {}
      return Events.On(LibraryFilesDropped, event => {
        if (Array.isArray(event.data) && event.data.every(path => typeof path === 'string')) {
          listener(event.data)
        }
      })
    },
    onURLsDropped: (listener: (urls: string[]) => void) => {
      if (!this.isAvailable) return () => {}
      return Events.On(LibraryUrlsDropped, event => {
        if (Array.isArray(event.data) && event.data.every(url => typeof url === 'string')) {
          listener(event.data)
        }
      })
    },
    onSourceAvailability: (listener: (event: SourceAvailabilityEventDTO) => void) => {
      if (!this.isAvailable) return () => {}
      return Events.On(LibrarySourceAvailabilityChanged, event => {
        if (isSourceAvailabilityEvent(event.data)) listener(event.data)
      })
    },
    onPreviewRevoked: (listener: (tokens: string[]) => void) => {
      if (!this.isAvailable) return () => {}
      return Events.On(LibraryPreviewsRevoked, event => {
        if (isPreviewRevokedEvent(event.data)) listener(event.data)
      })
    },
    onResourceBatchProgress: (listener: (event: ResourceBatchProgressDTO) => void) => {
      if (!this.isAvailable) return () => {}
      return Events.On(LibraryResourceBatchProgress, event => {
        if (isResourceBatchProgressEvent(event.data)) listener(event.data)
      })
    },
    onSyncBatchApplied: (listener: (event: SyncBatchEventDTO) => void) => {
      if (!this.isAvailable) return () => {}
      return Events.On(LibrarySyncBatchApplied, event => {
        if (isSyncBatchEvent(event.data)) listener(event.data)
      })
    },
    onLibraryChanged: (listener: (event: LibraryChangedEventDTO) => void) => {
      if (!this.isAvailable) return () => {}
      return Events.On(LibraryChanged, event => {
        if (isLibraryChangedEvent(event.data)) listener(event.data)
      })
    },
    onSyncFolderChanged: (listener: (event: SyncFolderEventDTO) => void) => {
      if (!this.isAvailable) return () => {}
      return Events.On(LibrarySyncFolderChanged, event => {
        if (isSyncFolderEvent(event.data)) listener(event.data)
      })
    },
    onRSSFeedChanged: (listener: (event: RSSFeedEventDTO) => void) => {
      if (!this.isAvailable) return () => {}
      return Events.On(LibraryRssFeedChanged, event => {
        if (isRSSFeedEvent(event.data)) listener(event.data)
      })
    },
    onDownloadProgress: (listener: (event: DownloadProgressEventDTO) => void) => {
      if (!this.isAvailable) return () => {}
      return Events.On(LibraryDownloadProgress, event => {
        if (isDownloadProgressEvent(event.data)) listener(event.data)
      })
    },
    onUIFilterCommand: (listener: (event: UIFilterCommandDTO) => void) => {
      if (!this.isAvailable) return () => {}
      return Events.On(LibraryUiFilterCommand, event => {
        if (isUIFilterCommandEvent(event.data)) listener(event.data)
      })
    }
  }

  readonly ui = {
    reportViewState: async (state: UIViewStateDTO) => {
      if (!this.isAvailable) return
      await ResourceService.ReportUIViewState(state)
    }
  }

  readonly system = {
    chooseFilePaths: async (options?: FilePickerOptions) => {
      // 文件与文件夹统一从这一个面板进入（macOS NSOpenPanel 原生支持混合多选）。
      // Windows 端因 IFileOpenDialog 优先走目录模式，在 AddDialog 中拆为独立的文件/文件夹入口；
      // 无论返回文件还是目录，页面都经 ExpandImportPaths 统一展开，不依赖面板行为。
      const selected = await Dialogs.OpenFile({
        Title: options?.title ?? fileDialogTitle('importAny'),
        CanChooseFiles: true,
        CanChooseDirectories: true,
        AllowsMultipleSelection: true,
        ...(options?.defaultDirectory ? { Directory: options.defaultDirectory } : {})
      })
      if (Array.isArray(selected)) return selected
      return selected ? [selected] : []
    },
    chooseFilesOnly: async (options?: FilePickerOptions) => {
      const selected = await Dialogs.OpenFile({
        Title: options?.title ?? fileDialogTitle('importFiles'),
        CanChooseFiles: true,
        CanChooseDirectories: false,
        AllowsMultipleSelection: true,
        ...(options?.defaultDirectory ? { Directory: options.defaultDirectory } : {})
      })
      if (Array.isArray(selected)) return selected
      return selected ? [selected] : []
    },
    chooseDirectories: async (options?: FilePickerOptions) => {
      const selected = await Dialogs.OpenFile({
        Title: options?.title ?? fileDialogTitle('importFolders'),
        CanChooseFiles: false,
        CanChooseDirectories: true,
        AllowsMultipleSelection: true,
        ...(options?.defaultDirectory ? { Directory: options.defaultDirectory } : {})
      })
      if (Array.isArray(selected)) return selected
      return selected ? [selected] : []
    },
    chooseFilePath: async () => {
      const selected = await Dialogs.OpenFile({
        Title: fileDialogTitle('replaceFile'),
        CanChooseFiles: true,
        CanChooseDirectories: false,
        AllowsMultipleSelection: false
      })
      if (Array.isArray(selected)) return selected[0] ?? null
      return selected ?? null
    },
    chooseDirectory: async () => {
      const selected = await Dialogs.OpenFile({
        Title: fileDialogTitle('scanFolder'),
        CanChooseFiles: false,
        CanChooseDirectories: true,
        AllowsMultipleSelection: false
      })
      if (Array.isArray(selected)) return selected[0] ?? null
      return selected ?? null
    },
    getClipboardFilePaths: () => OSService.GetClipboardFilePaths(),
    writeClipboardFilePath: async (path: string) => {
      await OSService.WriteClipboardFilePath(path)
    },
    readClipboardText: () => OSService.ReadClipboardText(),
    readClipboardContent: async () => {
      const content = await OSService.ReadClipboardContent()
      return content ?? { text: '' }
    },
    writeClipboardText: async (text: string) => {
      await OSService.WriteClipboardText(text)
    },
    defaultOpenWith: (target: string) => OSService.DefaultOpenWith(target),
    defaultOpenWithIcon: (target: string) => {
      if (isLinuxPlatform()) return Promise.resolve(null)
      const hit = openWithIconCache.get(target)
      if (hit) {
        // 命中即刷新插入顺序，长时间会话里保留最近用到的图标。
        openWithIconCache.delete(target)
        openWithIconCache.set(target, hit)
        return hit
      }
      const pending = OSService.DefaultOpenWithIcon(target).then(
        icon => (icon ? icon : null),
        () => null
      )
      openWithIconCache.set(target, pending)
      if (openWithIconCache.size > OPEN_WITH_ICON_CACHE_LIMIT) {
        const oldest = openWithIconCache.keys().next().value
        if (oldest !== undefined) openWithIconCache.delete(oldest)
      }
      return pending
    },
    fileManagerIcon: () => {
      if (isLinuxPlatform()) return Promise.resolve(null)
      fileManagerIconPromise ??= OSService.FileManagerIcon().then(
        icon => (icon ? icon : null),
        () => null
      )
      return fileManagerIconPromise
    },
    showInFileManager: async (path: string) => {
      await OSService.ShowInFileManager(path)
    },
    openExternal: async (target: string) => {
      await OSService.OpenExternal(target)
    },
    openWebPreview: async (url: string, title?: string) => {
      if (!this.isAvailable) {
        window.open(url, '_blank', 'noopener,noreferrer')
        return
      }
      await OSService.OpenWebPreview(url, title ?? '')
    },
    closeWebPreview: async () => {
      if (!this.isAvailable) return
      await OSService.CloseWebPreview()
    },
    setWallpaper: async (location: string, remote: boolean) => {
      await OSService.SetWallpaper(location, remote)
    },
    chooseSavePath: async (options?: { filename?: string; title?: string }) => {
      const selected = await Dialogs.SaveFile({
        Title: options?.title ?? fileDialogTitle('downloadResource'),
        Filename: options?.filename,
        CanCreateDirectories: true
      })
      return selected ? selected : null
    },
    downloadURLToPath: async (url: string, destinationPath: string, resourceId?: string) => {
      const savedPath = resourceId
        ? await OSService.DownloadResourceURLToPath(resourceId, url, destinationPath)
        : await OSService.DownloadURLToPath(url, destinationPath)
      const trimmed = typeof savedPath === 'string' ? savedPath.trim() : ''
      if (!trimmed) throw new Error('下载未返回保存路径')
      return trimmed
    }
  }
}

export function createWailsLibraryRuntime(): LibraryRuntime {
  return new WailsLibraryRuntime()
}
