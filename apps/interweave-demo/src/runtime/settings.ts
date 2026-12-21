import type {
  AccentPreset as AccentPresetDTO,
  MCPStatus as MCPStatusDTO,
  Snapshot as SnapshotDTO,
  ZoomPreset as ZoomPresetDTO
} from '../stubs/bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/settings'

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
  mcpEnabled?: boolean
  mcpPort?: number
}

export interface SettingsRuntime {
  readonly isAvailable: boolean
  get(): Promise<Snapshot>
  update(patch: SettingsPatchInput): Promise<Snapshot>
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
  mcpEnabled: false,
  mcpPort: 38416,
  warnings: [],
  presets: [
    { value: '#0088fe', label: '蓝', onAccent: '#ffffff' },
    { value: '#a54ca4', label: '紫', onAccent: '#ffffff' },
    { value: '#f54096', label: '粉', onAccent: '#ffffff' },
    { value: '#ff4b53', label: '红', onAccent: '#ffffff' },
    { value: '#ff8616', label: '橙', onAccent: '#ffffff' },
    { value: '#ffbe00', label: '黄', onAccent: '#000000' },
    { value: '#61bf45', label: '绿', onAccent: '#000000' },
    { value: '#8c8c8c', label: '灰', onAccent: '#ffffff' }
  ],
  appearances: ['light', 'dark', 'system'],
  zoomPresets: [
    { value: 90, label: '高效' },
    { value: 100, label: '标准' },
    { value: 110, label: '舒适' },
    { value: 120, label: '关怀' }
  ]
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
    this.snapshot = {
      ...PLACEHOLDER_SNAPSHOT,
      locale: initialLocale,
      resolvedLocale: resolveBrowserLocale(initialLocale),
      appearance: query.appearance ?? PLACEHOLDER_SNAPSHOT.appearance
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('message', event => {
        const data = event.data
        if (!data || typeof data !== 'object' || data.type !== 'interweave-demo:settings') return
        const patch: SettingsPatchInput = {}
        const appearance = parseAppearance(data.appearance) ?? parseAppearance(data.theme)
        if (appearance) patch.appearance = appearance
        const locale = parseLocale(data.locale) ?? parseLocale(data.lang)
        if (locale) patch.locale = locale
        if (Object.keys(patch).length > 0) {
          void this.update(patch)
        }
      })
    }
  }

  async get(): Promise<Snapshot> {
    return this.snapshot
  }

  async update(patch: SettingsPatchInput): Promise<Snapshot> {
    const nextLocale = patch.locale ?? this.snapshot.locale
    this.snapshot = {
      ...this.snapshot,
      ...(patch.locale === undefined ? {} : { locale: nextLocale, resolvedLocale: resolveBrowserLocale(nextLocale) }),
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
      ...(patch.mcpEnabled === undefined ? {} : { mcpEnabled: patch.mcpEnabled }),
      ...(patch.mcpPort === undefined ? {} : { mcpPort: patch.mcpPort })
    }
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

const demoSettingsRuntime = new DemoSettingsRuntime()

export function createSettingsRuntime(): SettingsRuntime {
  return demoSettingsRuntime
}
