import type {
  AccentPreset as AccentPresetDTO,
  MCPStatus as MCPStatusDTO,
  Snapshot as SnapshotDTO,
  ZoomPreset as ZoomPresetDTO
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/settings'

/**
 * 设置领域纯类型契约（零 Wails 运行时依赖），供主应用与 interweave-demo 共享。
 *
 * 对外用的是字面量联合类型而不是生成的 enum：appearance 与 locale 在组件里走 attribute 与
 * compare 的都是字符串，enum 会让每个使用点都得多一次类型断言，收益为零。
 */
export type Appearance = 'light' | 'dark' | 'system'

export type LocalePreference = 'system' | 'zh-CN' | 'en'

export type ResolvedLocale = 'zh-CN' | 'en'

export type AccentPreset = AccentPresetDTO

/** 界面缩放的档位：`value` 是百分比，`label` 是设置里的刻度文案。 */
export type ZoomPreset = ZoomPresetDTO

export type MCPState = 'stopped' | 'running' | 'error'

export interface MCPStatus extends Omit<MCPStatusDTO, 'state'> {
  state: MCPState
}

/** 与 Go 侧 settings.Snapshot 对齐；appearance 与 locale 收窄成字面量联合。 */
export interface Snapshot extends Omit<
  SnapshotDTO,
  'locale' | 'resolvedLocale' | 'locales' | 'appearance' | 'appearances'
> {
  locale: LocalePreference
  resolvedLocale: ResolvedLocale
  locales: LocalePreference[]
  appearance: Appearance
  appearances: Appearance[]
}

export interface SettingsPatchInput {
  locale?: LocalePreference
  appearance?: Appearance
  accent?: string
  reducedMotion?: boolean
  videoThumbnailRandomFrame?: boolean
  minimizeToTrayOnClose?: boolean
  autoLaunch?: boolean
  autoCheckUpdates?: boolean
  zoom?: number
  uiFontSize?: number
  codeFontSize?: number
  mcpEnabled?: boolean
  mcpPort?: number
}

/** 设置分区：用于把对应分区恢复默认值；字段归属与默认值由 Go 侧 settings.Service.ResetSettings 决定。 */
export type SettingsResetSection = 'general' | 'appearance'

export interface SettingsRuntime {
  readonly isAvailable: boolean
  get(): Promise<Snapshot>
  update(patch: SettingsPatchInput): Promise<Snapshot>
  /** 恢复指定分区默认值；省略或传空数组时恢复全部设置。 */
  resetSettings(sections?: SettingsResetSection[]): Promise<Snapshot>
  /** 订阅变更推送；返回 unsubscribe。 */
  onChanged(listener: (snapshot: Snapshot) => void): () => void
  getMCPStatus(): Promise<MCPStatus>
  retryMCP(): Promise<void>
  onMCPStatusChanged(listener: (status: MCPStatus) => void): () => void
}
