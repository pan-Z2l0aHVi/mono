// 纯浏览器演示环境使用的 Wails Go bindings 运行时枚举与事件常量 stub。
// 字段值与 apps/interweave/backend 下的 Go 枚举逐字一致，避免纯 JS 构建依赖 Go/Wails 代码生成。

export const LibraryChanged = 'library:changed'
export const LibraryFilesDropped = 'library:files-dropped'
export const LibraryPreviewsRevoked = 'library:previews-revoked'
export const LibraryResourceBatchProgress = 'library:resource-batch-progress'
export const LibrarySourceAvailabilityChanged = 'library:source-availability-changed'
export const LibrarySyncBatchApplied = 'library:sync-batch-applied'
export const LibrarySyncFolderChanged = 'library:sync-folder-changed'
export const LibraryUrlsDropped = 'library:urls-dropped'
export const MenuCommand = 'menu:command'
export const MenuTreeChanged = 'menu:tree-changed'
export const SettingsChanged = 'settings:changed'
export const ExtensionsEvent = 'extensions:event'

export enum ResourceKind {
  $zero = '',
  ResourceKindImage = 'image',
  ResourceKindVideo = 'video',
  ResourceKindAudio = 'audio',
  ResourceKindDocument = 'document',
  ResourceKindArchive = 'archive',
  ResourceKindWeb = 'web',
  ResourceKindJSON = 'json',
  ResourceKindFile = 'file'
}

export enum SourceType {
  $zero = '',
  SourceTypeFile = 'file',
  SourceTypeURL = 'url'
}

export enum SyncExclusionKind {
  $zero = '',
  SyncExclusionKindDir = 'dir',
  SyncExclusionKindFile = 'file',
  SyncExclusionKindGlob = 'glob',
  SyncExclusionKindDeletedFile = 'deleted_file'
}

export enum SyncFolderStatus {
  $zero = '',
  SyncFolderStatusActive = 'active',
  SyncFolderStatusPausedRootMissing = 'paused_root_missing',
  SyncFolderStatusPausedMassDelete = 'paused_mass_delete',
  SyncFolderStatusDegraded = 'degraded'
}

export enum TagColor {
  $zero = '',
  TagColorBlue = 'blue',
  TagColorEmerald = 'emerald',
  TagColorTeal = 'teal',
  TagColorCyan = 'cyan',
  TagColorSky = 'sky',
  TagColorIndigo = 'indigo',
  TagColorViolet = 'violet',
  TagColorPurple = 'purple',
  TagColorPink = 'pink',
  TagColorRed = 'red',
  TagColorOrange = 'orange',
  TagColorAmber = 'amber',
  TagColorYellow = 'yellow',
  TagColorGray = 'gray'
}

export enum SourceProbeOutcome {
  $zero = '',
  SourceProbeOutcomeAvailable = 'available',
  SourceProbeOutcomeUnavailable = 'unavailable',
  SourceProbeOutcomeInconclusive = 'inconclusive'
}

export enum ResourceBatchStatus {
  $zero = '',
  ResourceBatchStatusCreated = 'created',
  ResourceBatchStatusSkipped = 'skipped',
  ResourceBatchStatusFailed = 'failed',
  ResourceBatchStatusCancelled = 'cancelled'
}

export enum Command {
  $zero = '',
  CommandAddResource = 'add-resource',
  CommandImportFromClipboard = 'import-from-clipboard',
  CommandImportFromLink = 'import-from-link',
  CommandToggleSidebar = 'toggle-sidebar',
  CommandToggleFilterBar = 'toggle-filter-bar',
  CommandFocusSearch = 'focus-search',
  CommandNavigateBack = 'navigate-back',
  CommandNavigateForward = 'navigate-forward',
  CommandOpenSettings = 'open-settings',
  CommandOpenExtensions = 'open-extensions',
  CommandCheckForUpdates = 'check-for-updates',
  CommandOpenWebsite = 'open-website',
  CommandOpenDocumentation = 'open-documentation',
  CommandReloadWindow = 'reload-window',
  CommandCopyAsPlainText = 'copy-as-plain-text',
  CommandPasteAsPlainText = 'paste-as-plain-text',
  CommandMaximiseWindow = 'maximise-window',
  CommandToggleWindowMode = 'toggle-window-mode',
  CommandZoomIn = 'zoom-in',
  CommandZoomOut = 'zoom-out',
  CommandZoomReset = 'zoom-reset'
}

export enum Appearance {
  $zero = '',
  AppearanceLight = 'light',
  AppearanceDark = 'dark',
  AppearanceSystem = 'system'
}

export enum Locale {
  $zero = '',
  LocaleSystem = 'system',
  LocaleZhCN = 'zh-CN',
  LocaleEn = 'en'
}

export enum MCPState {
  $zero = '',
  MCPStateStopped = 'stopped',
  MCPStateRunning = 'running',
  MCPStateError = 'error'
}

export enum ResolvedLocale {
  $zero = '',
  ResolvedLocaleZhCN = 'zh-CN',
  ResolvedLocaleEn = 'en'
}

export async function GetMenu(): Promise<never[]> {
  return []
}

export async function InvokeMenuItem(_command: Command, _role: string): Promise<void> {}

export async function ReportDisabledCommands(_disabled: Command[]): Promise<void> {}
