import type {
  AccentPreset as AccentPresetDTO,
  MCPStatus as MCPStatusDTO,
  Snapshot as SnapshotDTO,
  ZoomPreset as ZoomPresetDTO
} from '../../../interweave/frontend/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/settings'

export type Appearance = 'light' | 'dark' | 'system'
export type LocalePreference = 'system' | 'zh-CN' | 'en'
export type ResolvedLocale = 'zh-CN' | 'en'
export type AccentPreset = AccentPresetDTO
export type ZoomPreset = ZoomPresetDTO
export type MCPState = 'stopped' | 'running' | 'error'

export interface MCPStatus extends Omit<MCPStatusDTO, 'state'> {
  state: MCPState
}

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

export type SettingsResetSection = 'general' | 'appearance'

export interface SettingsRuntime {
  readonly isAvailable: boolean
  get(): Promise<Snapshot>
  update(patch: SettingsPatchInput): Promise<Snapshot>
  resetSettings(sections?: SettingsResetSection[]): Promise<Snapshot>
  onChanged(listener: (snapshot: Snapshot) => void): () => void
  getMCPStatus(): Promise<MCPStatus>
  retryMCP(): Promise<void>
  onMCPStatusChanged(listener: (status: MCPStatus) => void): () => void
}

function parseAppearance(raw: unknown): Appearance | undefined {
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw
  return undefined
}

function parseLocale(raw: unknown): LocalePreference | undefined {
  if (raw === 'zh-CN' || raw === 'en' || raw === 'system') return raw
  if (raw === 'zh') return 'zh-CN'
  return undefined
}

function resolveBrowserLocale(pref: LocalePreference): ResolvedLocale {
  if (pref === 'zh-CN' || pref === 'en') return pref
  const lang = typeof navigator !== 'undefined' ? navigator.language || '' : 'zh-CN'
  return lang.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

function parseQueryParams(): { appearance?: Appearance; locale?: LocalePreference } {
  if (typeof window === 'undefined') return {}
  const params = new URLSearchParams(window.location.search)
  return {
    appearance: parseAppearance(params.get('theme') ?? params.get('appearance')),
    locale: parseLocale(params.get('lang') ?? params.get('locale'))
  }
}

const ACCENT_PRESET_DEFS: readonly { value: string; onAccent: string; labels: Record<ResolvedLocale, string> }[] = [
  { value: '#0088fe', onAccent: '#ffffff', labels: { 'zh-CN': '蓝', en: 'Blue' } },
  { value: '#a54ca4', onAccent: '#ffffff', labels: { 'zh-CN': '紫', en: 'Purple' } },
  { value: '#f54096', onAccent: '#ffffff', labels: { 'zh-CN': '粉', en: 'Pink' } },
  { value: '#ff4b53', onAccent: '#ffffff', labels: { 'zh-CN': '红', en: 'Red' } },
  { value: '#ff8616', onAccent: '#ffffff', labels: { 'zh-CN': '橙', en: 'Orange' } },
  { value: '#ffbe00', onAccent: '#000000', labels: { 'zh-CN': '黄', en: 'Yellow' } },
  { value: '#61bf45', onAccent: '#000000', labels: { 'zh-CN': '绿', en: 'Green' } },
  { value: '#8c8c8c', onAccent: '#ffffff', labels: { 'zh-CN': '灰', en: 'Gray' } }
]

const ZOOM_PRESET_DEFS: readonly { value: number; labels: Record<ResolvedLocale, string> }[] = [
  { value: 90, labels: { 'zh-CN': '高效', en: 'Compact' } },
  { value: 100, labels: { 'zh-CN': '标准', en: 'Standard' } },
  { value: 110, labels: { 'zh-CN': '舒适', en: 'Comfortable' } },
  { value: 120, labels: { 'zh-CN': '关怀', en: 'Large' } }
]

export function buildPresets(locale: ResolvedLocale): AccentPreset[] {
  return ACCENT_PRESET_DEFS.map(({ value, onAccent, labels }) => ({ value, onAccent, label: labels[locale] }))
}

export function buildZoomPresets(locale: ResolvedLocale): ZoomPreset[] {
  return ZOOM_PRESET_DEFS.map(({ value, labels }) => ({ value, label: labels[locale] }))
}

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
  mcpPort: 38415,
  warnings: [],
  presets: buildPresets('zh-CN'),
  appearances: ['light', 'dark', 'system'],
  zoomPresets: buildZoomPresets('zh-CN')
}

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

class DemoSettingsRuntime implements SettingsRuntime {
  readonly isAvailable = true
  private snapshot: Snapshot
  private listeners = new Set<(snapshot: Snapshot) => void>()

  constructor() {
    const query = parseQueryParams()
    const initialLocale = query.locale ?? 'system'
    const resolvedLocale = resolveBrowserLocale(initialLocale)
    this.snapshot = {
      ...PLACEHOLDER_SNAPSHOT,
      locale: initialLocale,
      resolvedLocale,
      presets: buildPresets(resolvedLocale),
      zoomPresets: buildZoomPresets(resolvedLocale),
      appearance: query.appearance ?? PLACEHOLDER_SNAPSHOT.appearance
    }
  }

  getSnapshotSync(): Snapshot {
    return this.snapshot
  }

  async get(): Promise<Snapshot> {
    return this.snapshot
  }

  async update(patch: SettingsPatchInput): Promise<Snapshot> {
    const nextLocale = patch.locale ?? this.snapshot.locale
    const nextResolvedLocale =
      patch.locale === undefined ? this.snapshot.resolvedLocale : resolveBrowserLocale(nextLocale)
    this.snapshot = {
      ...this.snapshot,
      ...(patch.locale === undefined
        ? {}
        : {
            locale: nextLocale,
            resolvedLocale: nextResolvedLocale,
            presets: buildPresets(nextResolvedLocale),
            zoomPresets: buildZoomPresets(nextResolvedLocale)
          }),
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
    for (const listener of this.listeners) listener(this.snapshot)
    return this.snapshot
  }

  async resetSettings(sections: SettingsResetSection[] = []): Promise<Snapshot> {
    const resetAll = sections.length === 0
    const resetGeneral = resetAll || sections.includes('general')
    const resetAppearance = resetAll || sections.includes('appearance')
    let next = { ...this.snapshot }
    if (resetGeneral) {
      const nextLocale = PLACEHOLDER_SNAPSHOT.locale
      const nextResolvedLocale = resolveBrowserLocale(nextLocale)
      next = {
        ...next,
        locale: nextLocale,
        resolvedLocale: nextResolvedLocale,
        presets: buildPresets(nextResolvedLocale),
        zoomPresets: buildZoomPresets(nextResolvedLocale),
        minimizeToTrayOnClose: PLACEHOLDER_SNAPSHOT.minimizeToTrayOnClose,
        autoLaunch: PLACEHOLDER_SNAPSHOT.autoLaunch,
        autoCheckUpdates: PLACEHOLDER_SNAPSHOT.autoCheckUpdates,
        mcpEnabled: PLACEHOLDER_SNAPSHOT.mcpEnabled,
        mcpPort: PLACEHOLDER_SNAPSHOT.mcpPort
      }
    }
    if (resetAppearance) {
      next = {
        ...next,
        appearance: PLACEHOLDER_SNAPSHOT.appearance,
        accent: PLACEHOLDER_SNAPSHOT.accent,
        reducedMotion: PLACEHOLDER_SNAPSHOT.reducedMotion,
        videoThumbnailRandomFrame: PLACEHOLDER_SNAPSHOT.videoThumbnailRandomFrame,
        zoom: PLACEHOLDER_SNAPSHOT.zoom,
        uiFontSize: PLACEHOLDER_SNAPSHOT.uiFontSize,
        codeFontSize: PLACEHOLDER_SNAPSHOT.codeFontSize
      }
    }
    this.snapshot = next
    for (const listener of this.listeners) listener(this.snapshot)
    return this.snapshot
  }

  onChanged(listener: (snapshot: Snapshot) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async getMCPStatus(): Promise<MCPStatus> {
    return {
      state: 'stopped',
      listenAddr: '',
      desiredPort: this.snapshot.mcpPort,
      lastError: '',
      updatedAt: ''
    }
  }

  async retryMCP(): Promise<void> {}

  onMCPStatusChanged(_listener: (status: MCPStatus) => void): () => void {
    return () => {}
  }
}

let demoSettingsRuntime: DemoSettingsRuntime | null = null
let embedMessageListener: ((event: MessageEvent) => void) | null = null

function getDemoSettingsRuntime(): DemoSettingsRuntime {
  if (!demoSettingsRuntime) {
    demoSettingsRuntime = new DemoSettingsRuntime()
  }
  return demoSettingsRuntime
}

function ensureEmbedListener(): void {
  if (embedMessageListener || typeof window === 'undefined') return
  // 面向 official-website 单层直属 iframe 嵌入协议（不支持多层嵌套时由 top 跨层下发）。
  embedMessageListener = (event: MessageEvent) => {
    const expectedSource = window.parent !== window ? window.parent : window
    if (event.source !== expectedSource) return
    const data = event.data as Record<string, unknown> | null
    if (!data || typeof data !== 'object' || data.type !== 'interweave-demo:settings') return
    const patch: SettingsPatchInput = {}
    const appearance = parseAppearance(data.appearance) ?? parseAppearance(data.theme)
    if (appearance) patch.appearance = appearance
    const locale = parseLocale(data.locale) ?? parseLocale(data.lang)
    if (locale) patch.locale = locale
    if (Object.keys(patch).length > 0) {
      void getDemoSettingsRuntime().update(patch)
    }
  }
  window.addEventListener('message', embedMessageListener)
}

export function disposeDemoEmbedListener(): void {
  if (embedMessageListener && typeof window !== 'undefined') {
    window.removeEventListener('message', embedMessageListener)
  }
  embedMessageListener = null
}

export function resetDemoSettingsState(): void {
  disposeDemoEmbedListener()
  demoSettingsRuntime = null
}

import.meta.hot?.dispose(disposeDemoEmbedListener)

export function getDemoSettingsSnapshotSync(): Snapshot {
  return getDemoSettingsRuntime().getSnapshotSync()
}

export function createSettingsRuntime(): SettingsRuntime {
  ensureEmbedListener()
  return getDemoSettingsRuntime()
}
