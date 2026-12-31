import { Events } from '@wailsio/runtime'

import { SettingsChanged } from '../../../bindings/events'
import type {
  AccentPreset as AccentPresetDTO,
  MCPStatus as MCPStatusDTO,
  Snapshot as SnapshotDTO,
  ZoomPreset as ZoomPresetDTO
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/settings'
import { Service as SettingsService } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/settings'
import { hasWailsRuntime } from '../runtime'

/**
 * 设置的真值在 Go 侧；这里只做绑定封装。
 *
 * 浏览器预览没有 Wails runtime，读取直接回一份与 Go 默认值一致的快照，
 * 让界面在 dev 下照常可渲染。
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

const MCP_STATUS_CHANGED_EVENT = 'mcp:status-changed'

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

function resolveBrowserPreviewLocale(pref: LocalePreference): ResolvedLocale {
  if (pref === 'zh-CN' || pref === 'en') return pref
  const lang = typeof navigator !== 'undefined' ? navigator.language || '' : 'zh-CN'
  return lang.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

/**
 * 延迟求值占位快照里的强调色名称，避免在模块顶层（wuchale catalog 尚未加载前）
 * 提前调用翻译函数并把 `[i18n-404:*]` 永久固化进常量；同时让语种切换后读取即时生效。
 */
function createPlaceholderPresets(): AccentPreset[] {
  return [
    { value: '#0088fe', label: '蓝', onAccent: '#ffffff' },
    { value: '#a54ca4', label: '紫', onAccent: '#ffffff' },
    { value: '#f54096', label: '粉', onAccent: '#ffffff' },
    { value: '#ff4b53', label: '红', onAccent: '#ffffff' },
    { value: '#ff8616', label: '橙', onAccent: '#ffffff' },
    { value: '#ffbe00', label: '黄', onAccent: '#000000' },
    { value: '#61bf45', label: '绿', onAccent: '#000000' },
    { value: '#8c8c8c', label: '灰', onAccent: '#ffffff' }
  ]
}

/** 延迟求值占位快照里的界面缩放刻度文案，避免模块导入期固化 `[i18n-404:*]`。 */
function createPlaceholderZoomPresets(): ZoomPreset[] {
  return [
    { value: 90, label: '高效' },
    { value: 100, label: '标准' },
    { value: 110, label: '舒适' },
    { value: 120, label: '关怀' }
  ]
}

/**
 * 快照到达之前的占位。
 *
 * 它只在两种窗口里可见：Go 还没返回，或读取彻底失败。正常路径上 Go 的快照会立刻覆盖它，
 * 所以这里不是第二份真相，而是一份「至少别渲染成空」的兜底。强调色的白名单、缩放的档位
 * 与默认值仍由 Go 拥有（backend/settings），新增色板或档位只需改 Go。
 *
 * `presets` 与 `zoomPresets` 通过 getter 在读取期才触发 wuchale 翻译，避免模块初始化早于
 * `applyLocale()` 时固化 `[i18n-404:*]` 占位符。
 */
export const PLACEHOLDER_SNAPSHOT: Snapshot = {
  locale: 'system',
  resolvedLocale: 'zh-CN',
  locales: ['system', 'zh-CN', 'en'],
  appearance: 'system',
  accent: '#0088fe',
  reducedMotion: false,
  videoThumbnailRandomFrame: false,
  minimizeToTrayOnClose: false,
  autoLaunch: false,
  autoCheckUpdates: false,
  zoom: 100,
  uiFontSize: 14,
  codeFontSize: 12,
  mcpEnabled: false,
  mcpPort: 38416,
  warnings: [],
  get presets(): AccentPreset[] {
    return createPlaceholderPresets()
  },
  appearances: ['light', 'dark', 'system'],
  get zoomPresets(): ZoomPreset[] {
    return createPlaceholderZoomPresets()
  }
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

/**
 * 把生成的 DTO 收窄成本地 Snapshot。
 *
 * 生成的 enum 与字面量联合在运行时是同一批字符串，差别只在类型层；这里显式过一次，
 * 让外部（事件推送、Service 返回值）进来的值都经过同一个收窄点。
 */
function toSnapshot(value: SnapshotDTO): Snapshot {
  const locale = asLocalePreference(value.locale) ?? 'system'
  const resolvedLocale = asResolvedLocale(value.resolvedLocale) ?? resolveBrowserPreviewLocale(locale)
  const locales = (value.locales ?? [])
    .map(asLocalePreference)
    .filter((item): item is LocalePreference => item !== null)
  return {
    locale,
    resolvedLocale,
    locales: locales.length > 0 ? locales : ['system', 'zh-CN', 'en'],
    appearance: asAppearance(value.appearance) ?? 'system',
    accent: value.accent,
    reducedMotion: value.reducedMotion,
    videoThumbnailRandomFrame: value.videoThumbnailRandomFrame ?? false,
    minimizeToTrayOnClose: value.minimizeToTrayOnClose,
    autoLaunch: value.autoLaunch ?? false,
    autoCheckUpdates: value.autoCheckUpdates ?? false,
    zoom: value.zoom,
    uiFontSize: value.uiFontSize ?? 14,
    codeFontSize: value.codeFontSize ?? 12,
    mcpEnabled: value.mcpEnabled ?? false,
    mcpPort: value.mcpPort ?? 38416,
    warnings: value.warnings ?? [],
    presets: value.presets,
    appearances: (value.appearances ?? []).map(asAppearance).filter((item): item is Appearance => item !== null),
    zoomPresets: value.zoomPresets
  }
}

function asAppearance(value: unknown): Appearance | null {
  return value === 'light' || value === 'dark' || value === 'system' ? value : null
}

function asLocalePreference(value: unknown): LocalePreference | null {
  return value === 'system' || value === 'zh-CN' || value === 'en' ? value : null
}

function asResolvedLocale(value: unknown): ResolvedLocale | null {
  return value === 'zh-CN' || value === 'en' ? value : null
}

class WailsSettingsRuntime implements SettingsRuntime {
  readonly isAvailable = true

  async get(): Promise<Snapshot> {
    return toSnapshot(await SettingsService.GetSettings())
  }

  async update(patch: SettingsPatchInput): Promise<Snapshot> {
    // 生成类型要求全部字段都在，缺省显式写 null：Go 侧把 null 解释为「不改这一项」。
    return toSnapshot(
      await SettingsService.UpdateSettings({
        locale: (patch.locale ?? null) as SnapshotDTO['locale'] | null,
        appearance: (patch.appearance ?? null) as SnapshotDTO['appearance'] | null,
        accent: patch.accent ?? null,
        reducedMotion: patch.reducedMotion ?? null,
        videoThumbnailRandomFrame: patch.videoThumbnailRandomFrame ?? null,
        minimizeToTrayOnClose: patch.minimizeToTrayOnClose ?? null,
        autoLaunch: patch.autoLaunch ?? null,
        autoCheckUpdates: patch.autoCheckUpdates ?? null,
        zoom: patch.zoom ?? null,
        uiFontSize: patch.uiFontSize ?? null,
        codeFontSize: patch.codeFontSize ?? null,
        mcpEnabled: patch.mcpEnabled ?? null,
        mcpPort: patch.mcpPort ?? null
      })
    )
  }

  async resetSettings(sections: SettingsResetSection[] = []): Promise<Snapshot> {
    return toSnapshot(await SettingsService.ResetSettings(sections))
  }

  onChanged(listener: (snapshot: Snapshot) => void): () => void {
    return Events.On(SettingsChanged, event => {
      if (isSnapshot(event.data)) listener(toSnapshot(event.data))
    })
  }

  async getMCPStatus(): Promise<MCPStatus> {
    return toMCPStatus(await SettingsService.GetMCPStatus())
  }

  async retryMCP(): Promise<void> {
    await SettingsService.RetryMCP()
  }

  onMCPStatusChanged(listener: (status: MCPStatus) => void): () => void {
    return Events.On(MCP_STATUS_CHANGED_EVENT, event => {
      if (isMCPStatus(event.data)) listener(toMCPStatus(event.data))
    })
  }
}

type PreviewSnapshotState = Omit<Snapshot, 'presets' | 'zoomPresets'>

class PreviewSettingsRuntime implements SettingsRuntime {
  readonly isAvailable = false
  private state: PreviewSnapshotState = {
    locale: PLACEHOLDER_SNAPSHOT.locale,
    resolvedLocale: PLACEHOLDER_SNAPSHOT.resolvedLocale,
    locales: [...PLACEHOLDER_SNAPSHOT.locales],
    appearance: PLACEHOLDER_SNAPSHOT.appearance,
    accent: PLACEHOLDER_SNAPSHOT.accent,
    reducedMotion: PLACEHOLDER_SNAPSHOT.reducedMotion,
    videoThumbnailRandomFrame: PLACEHOLDER_SNAPSHOT.videoThumbnailRandomFrame,
    minimizeToTrayOnClose: PLACEHOLDER_SNAPSHOT.minimizeToTrayOnClose,
    autoLaunch: PLACEHOLDER_SNAPSHOT.autoLaunch,
    autoCheckUpdates: PLACEHOLDER_SNAPSHOT.autoCheckUpdates,
    zoom: PLACEHOLDER_SNAPSHOT.zoom,
    uiFontSize: PLACEHOLDER_SNAPSHOT.uiFontSize,
    codeFontSize: PLACEHOLDER_SNAPSHOT.codeFontSize,
    mcpEnabled: PLACEHOLDER_SNAPSHOT.mcpEnabled,
    mcpPort: PLACEHOLDER_SNAPSHOT.mcpPort,
    warnings: [...PLACEHOLDER_SNAPSHOT.warnings],
    appearances: [...PLACEHOLDER_SNAPSHOT.appearances]
  }
  private listeners = new Set<(snapshot: Snapshot) => void>()

  private buildSnapshot(): Snapshot {
    // 每次返回的新快照保留 getter，确保 presets / zoomPresets 随 wuchale 响应式 catalog 即时切换语种。
    return {
      ...this.state,
      get presets(): AccentPreset[] {
        return createPlaceholderPresets()
      },
      get zoomPresets(): ZoomPreset[] {
        return createPlaceholderZoomPresets()
      }
    }
  }

  async get(): Promise<Snapshot> {
    return this.buildSnapshot()
  }

  async update(patch: SettingsPatchInput): Promise<Snapshot> {
    const nextLocale = patch.locale ?? this.state.locale
    this.state = {
      ...this.state,
      ...(patch.locale === undefined
        ? {}
        : { locale: nextLocale, resolvedLocale: resolveBrowserPreviewLocale(nextLocale) }),
      ...(patch.appearance === undefined ? {} : { appearance: patch.appearance }),
      ...(patch.accent === undefined ? {} : { accent: patch.accent }),
      ...(patch.reducedMotion === undefined ? {} : { reducedMotion: patch.reducedMotion }),
      ...(patch.videoThumbnailRandomFrame === undefined
        ? {}
        : { videoThumbnailRandomFrame: patch.videoThumbnailRandomFrame }),
      ...(patch.minimizeToTrayOnClose === undefined ? {} : { minimizeToTrayOnClose: patch.minimizeToTrayOnClose }),
      ...(patch.autoLaunch === undefined ? {} : { autoLaunch: patch.autoLaunch }),
      ...(patch.autoCheckUpdates === undefined ? {} : { autoCheckUpdates: patch.autoCheckUpdates }),
      ...(patch.zoom === undefined ? {} : { zoom: patch.zoom }),
      ...(patch.uiFontSize === undefined ? {} : { uiFontSize: patch.uiFontSize }),
      ...(patch.codeFontSize === undefined ? {} : { codeFontSize: patch.codeFontSize }),
      ...(patch.mcpEnabled === undefined ? {} : { mcpEnabled: patch.mcpEnabled }),
      ...(patch.mcpPort === undefined ? {} : { mcpPort: patch.mcpPort })
    }
    const next = this.buildSnapshot()
    for (const listener of this.listeners) listener(next)
    return next
  }

  async resetSettings(sections: SettingsResetSection[] = []): Promise<Snapshot> {
    const resetAll = sections.length === 0
    const resetGeneral = resetAll || sections.includes('general')
    const resetAppearance = resetAll || sections.includes('appearance')
    this.state = {
      ...this.state,
      ...(resetGeneral
        ? {
            locale: PLACEHOLDER_SNAPSHOT.locale,
            resolvedLocale: resolveBrowserPreviewLocale(PLACEHOLDER_SNAPSHOT.locale),
            minimizeToTrayOnClose: PLACEHOLDER_SNAPSHOT.minimizeToTrayOnClose,
            autoLaunch: PLACEHOLDER_SNAPSHOT.autoLaunch,
            autoCheckUpdates: PLACEHOLDER_SNAPSHOT.autoCheckUpdates,
            mcpEnabled: PLACEHOLDER_SNAPSHOT.mcpEnabled,
            mcpPort: PLACEHOLDER_SNAPSHOT.mcpPort
          }
        : {}),
      ...(resetAppearance
        ? {
            appearance: PLACEHOLDER_SNAPSHOT.appearance,
            accent: PLACEHOLDER_SNAPSHOT.accent,
            reducedMotion: PLACEHOLDER_SNAPSHOT.reducedMotion,
            videoThumbnailRandomFrame: PLACEHOLDER_SNAPSHOT.videoThumbnailRandomFrame,
            zoom: PLACEHOLDER_SNAPSHOT.zoom,
            uiFontSize: PLACEHOLDER_SNAPSHOT.uiFontSize,
            codeFontSize: PLACEHOLDER_SNAPSHOT.codeFontSize
          }
        : {})
    }
    const next = this.buildSnapshot()
    for (const listener of this.listeners) listener(next)
    return next
  }

  onChanged(listener: (snapshot: Snapshot) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async getMCPStatus(): Promise<MCPStatus> {
    return {
      state: 'stopped',
      listenAddr: '',
      desiredPort: this.state.mcpPort,
      lastError: '',
      updatedAt: ''
    }
  }

  async retryMCP(): Promise<void> {}

  onMCPStatusChanged(_listener: (status: MCPStatus) => void): () => void {
    return () => {}
  }
}

function asMCPState(value: unknown): MCPState {
  return value === 'running' || value === 'error' ? value : 'stopped'
}

function toMCPStatus(value: MCPStatusDTO): MCPStatus {
  return {
    state: asMCPState(value.state),
    listenAddr: value.listenAddr ?? '',
    desiredPort: value.desiredPort ?? 0,
    lastError: value.lastError ?? '',
    updatedAt: value.updatedAt ?? ''
  }
}

function isMCPStatus(value: unknown): value is MCPStatusDTO {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const status = value as Record<string, unknown>
  return typeof status.state === 'string'
}

/** 快照守卫：推送载荷不可信，字段类型不对就整条丢弃。 */
export function isSnapshot(value: unknown): value is Snapshot {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const snapshot = value as Record<string, unknown>
  if (snapshot.locale !== undefined && typeof snapshot.locale !== 'string') return false
  if (snapshot.resolvedLocale !== undefined && typeof snapshot.resolvedLocale !== 'string') return false
  if (typeof snapshot.appearance !== 'string') return false
  if (typeof snapshot.accent !== 'string') return false
  if (typeof snapshot.reducedMotion !== 'boolean') return false
  if (snapshot.videoThumbnailRandomFrame !== undefined && typeof snapshot.videoThumbnailRandomFrame !== 'boolean') {
    return false
  }
  if (typeof snapshot.minimizeToTrayOnClose !== 'boolean') return false
  if (snapshot.autoLaunch !== undefined && typeof snapshot.autoLaunch !== 'boolean') return false
  if (snapshot.autoCheckUpdates !== undefined && typeof snapshot.autoCheckUpdates !== 'boolean') return false
  if (typeof snapshot.zoom !== 'number') return false
  if (!Array.isArray(snapshot.presets) || !Array.isArray(snapshot.appearances)) return false
  if (!Array.isArray(snapshot.zoomPresets)) return false
  return true
}

const previewRuntime = new PreviewSettingsRuntime()

export function createSettingsRuntime(): SettingsRuntime {
  if (import.meta.env.DEV && !hasWailsRuntime()) return previewRuntime
  return new WailsSettingsRuntime()
}
