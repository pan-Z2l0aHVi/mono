export interface AccentPreset {
  value: string
  label: string
  onAccent: string
}

export declare enum Appearance {
  $zero = '',
  AppearanceLight = 'light',
  AppearanceDark = 'dark',
  AppearanceSystem = 'system'
}

export declare enum Locale {
  $zero = '',
  LocaleSystem = 'system',
  LocaleZhCN = 'zh-CN',
  LocaleEn = 'en'
}

export declare enum MCPState {
  $zero = '',
  MCPStateStopped = 'stopped',
  MCPStateRunning = 'running',
  MCPStateError = 'error'
}

export interface MCPStatus {
  state: MCPState
  listenAddr: string
  desiredPort: number
  lastError: string
  updatedAt: string
}

export declare enum ResolvedLocale {
  $zero = '',
  ResolvedLocaleZhCN = 'zh-CN',
  ResolvedLocaleEn = 'en'
}

export interface SettingsPatch {
  locale: Locale | null
  appearance: Appearance | null
  accent: string | null
  reducedMotion: boolean | null
  videoThumbnailRandomFrame: boolean | null
  minimizeToTrayOnClose: boolean | null
  autoLaunch: boolean | null
  autoCheckUpdates: boolean | null
  zoom: number | null
  mcpEnabled: boolean | null
  mcpPort: number | null
}

export interface ZoomPreset {
  value: number
  label: string
}

export interface Snapshot {
  locale: Locale
  resolvedLocale: ResolvedLocale
  appearance: Appearance
  accent: string
  reducedMotion: boolean
  videoThumbnailRandomFrame: boolean
  minimizeToTrayOnClose: boolean
  autoLaunch: boolean
  autoCheckUpdates: boolean
  zoom: number
  mcpEnabled: boolean
  mcpPort: number
  warnings: string[]
  presets: AccentPreset[]
  appearances: Appearance[]
  locales: Locale[]
  zoomPresets: ZoomPreset[]
}
