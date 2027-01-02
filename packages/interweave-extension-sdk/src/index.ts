export type ExtensionSource = 'builtin' | 'third-party'
export type ExtensionConnectivity = 'offline' | 'online'

export interface PreviewSlotConfig {
  entry: string
  fileExtensions: string[]
}

export type SettingsSlotSection = 'library'

export interface SettingsSlotConfig {
  entry: string
  section: SettingsSlotSection
}

export interface FrontendSlots {
  preview?: PreviewSlotConfig
  settings?: SettingsSlotConfig
}

export interface ExtensionBackendConfig {
  /** 跨平台二进制基名（不含 `.exe`），运行时按 `bin/<os>-<arch>/<entry>[.exe]` 解析 */
  entry: string
}

/** 单个语种下的扩展清单本地化文案，由扩展作者自行在 `manifest.json` 中提供。 */
export interface ExtensionManifestLocale {
  name: string
  /** 一句话简短描述（用于紧凑卡片与详情页副标题）；缺省时回退到 `description`。 */
  summary?: string
  description: string
}

export interface ExtensionManifest {
  schemaVersion: number
  id: string
  version: string
  /** 扩展自行提供的多语言文案表，键为 BCP-47 语种标签（如 `zh-CN`、`en`）。 */
  locales: Record<string, ExtensionManifestLocale>
  logo?: string
  connectivity: ExtensionConnectivity
  frontend?: FrontendSlots
  backend?: ExtensionBackendConfig
}

export interface ResolvedExtensionManifestText {
  name: string
  summary: string
  description: string
}

function normalizeLocaleTag(tag: string): string {
  return tag.trim().replace(/_/g, '-').toLowerCase()
}

function firstNonEmpty(values: Array<string | undefined>): string {
  for (const value of values) {
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (trimmed) return trimmed
    }
  }
  return ''
}

/**
 * 按当前宿主语种解析扩展清单文案：
 * 1. 精确匹配规范化后的 BCP-47 标签（如 `zh-CN`）
 * 2. 逐级回退语言前缀（如 `zh-Hans-CN` -> `zh-Hans` -> `zh`）
 * 3. 若主语言标签无精确匹配，匹配字典序首个同主语言区域条目（`primary-*`）
 * 4. 回退至 `en`
 * 5. 回退至字典序首个语种
 * `summary` 缺省时回退至解析后的 `description`；若 `locales` 为空对象则各字段返回 `''`。
 */
export function resolveExtensionManifestText(
  manifest: Pick<ExtensionManifest, 'locales'>,
  locale?: string
): ResolvedExtensionManifestText {
  const rawLocales = manifest.locales
  if (!rawLocales || typeof rawLocales !== 'object' || Array.isArray(rawLocales)) {
    return { name: '', summary: '', description: '' }
  }

  const normalizedEntries = new Map<string, ExtensionManifestLocale>()
  for (const [key, value] of Object.entries(rawLocales)) {
    const normalizedKey = normalizeLocaleTag(key)
    if (!normalizedKey || !value || typeof value !== 'object' || Array.isArray(value)) continue
    if (!normalizedEntries.has(normalizedKey)) {
      normalizedEntries.set(normalizedKey, value)
    }
  }

  const sortedKeys = Array.from(normalizedEntries.keys()).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  if (sortedKeys.length === 0) {
    return { name: '', summary: '', description: '' }
  }

  const candidates: ExtensionManifestLocale[] = []
  const addedKeys = new Set<string>()
  const pushKey = (key: string) => {
    if (addedKeys.has(key)) return
    const hit = normalizedEntries.get(key)
    if (!hit) return
    addedKeys.add(key)
    candidates.push(hit)
  }

  if (typeof locale === 'string' && locale.trim()) {
    const requested = normalizeLocaleTag(locale)
    const parts = requested.split('-').filter(Boolean)

    for (let len = parts.length; len >= 1; len -= 1) {
      pushKey(parts.slice(0, len).join('-'))
    }

    const primary = parts[0]
    if (primary && candidates.length === 0) {
      for (const key of sortedKeys) {
        if (key.startsWith(`${primary}-`)) {
          pushKey(key)
          break
        }
      }
    }
  }

  pushKey('en')
  pushKey(sortedKeys[0]!)

  const primaryCandidate = candidates[0]
  const name = firstNonEmpty(candidates.map(item => item.name))
  const description = firstNonEmpty(candidates.map(item => item.description))
  const summary = firstNonEmpty([primaryCandidate?.summary, description])

  return { name, summary, description }
}

export interface ExtensionState {
  manifest: ExtensionManifest
  source: ExtensionSource
  installed: boolean
  enabled: boolean
  sizeBytes?: number
}

export interface ExtensionEvent {
  action: string
  revision: number
  payload: unknown
}

export interface ExtensionCustomEvent {
  extensionId: string
  event: string
  payload: unknown
}

export interface ResourceTextDocument {
  content: string
  revision: string
  lineEnding: string
  hasBOM: boolean
  readOnly?: boolean
}

export interface WriteResourceTextInput {
  resourceId: string
  sourceId?: string
  content: string
  revision: string
  lineEnding?: string
  hasBOM?: boolean
}

export interface WriteResourceTextResult {
  revision: string
  sizeBytes: number
}

export interface ExtensionResourceContext {
  id: string
  sourceId?: string
  title: string
  path: string
  mediaUrl: string
  available: boolean
}

export interface ExtensionThemeTokens {
  readonly accent: string
  readonly onAccent: string
  readonly surface: string
  readonly text: string
  readonly textSecondary: string
  readonly border: string
  readonly divider: string
  readonly danger: string
}

export const EXTENSION_THEME_TOKENS: ExtensionThemeTokens = Object.freeze({
  accent: 'var(--wui-color-accent)',
  onAccent: 'var(--wui-color-on-accent)',
  surface: 'var(--wui-color-surface)',
  text: 'var(--wui-color-text)',
  textSecondary: 'var(--wui-color-text-secondary)',
  border: 'var(--wui-color-border)',
  divider: 'var(--interweave-divider)',
  danger: 'var(--wui-color-danger)'
})

/** 单次文本文件读写字节上限（与 Go 侧 `MaxTextFileBytes` 一致，512 KiB）。 */
export const MAX_TEXT_FILE_BYTES = 512 * 1024

export interface HostSharedRuntimeModule {
  readonly specifier: string
  readonly runtimePath: string
  readonly peerRange: string
}

/**
 * 宿主通过 `<script type="importmap">` 向独立预编译 ESM 扩展暴露的共享运行时白名单。
 * 扩展可直接通过 `peerDependencies` 复用这些模块而无需重复打包；白名单之外的依赖由扩展自行打包。
 */
export const HOST_SHARED_RUNTIME_MODULES: readonly HostSharedRuntimeModule[] = Object.freeze([
  Object.freeze({
    specifier: 'vue',
    runtimePath: 'runtime/vue.js',
    peerRange: '^3.5.0'
  }),
  Object.freeze({
    specifier: '@greypan/web-ui',
    runtimePath: 'runtime/web-ui.js',
    peerRange: '>=0.1.0'
  }),
  Object.freeze({
    specifier: '@greypan/interweave-extension-sdk',
    runtimePath: 'runtime/extension-sdk.js',
    peerRange: '>=0.1.0 <1.0.0'
  })
])

export interface ExtensionTheme {
  /** 用户外观偏好：跟随系统 / 浅色 / 深色 */
  readonly appearance: 'system' | 'light' | 'dark'
  /**
   * 用户显式覆盖的强调色值（如十六进制色值）；
   * 未覆盖（跟随宿主默认浅/深色分档）时为空字符串 `''`，DOM 样式一律优先消费 `tokens.accent`。
   */
  readonly accent: string
  /**
   * 与 `accent` 配套的前景色；未覆盖强调色时为空字符串 `''`，DOM 样式一律优先消费 `tokens.onAccent`。
   */
  readonly onAccent: string
  /** 是否启用减弱动效 */
  readonly reducedMotion: boolean
  /** 宿主统一暴露的 CSS 变量表达式（始终非空），为内置与第三方扩展的首选样式消费入口 */
  readonly tokens: ExtensionThemeTokens
}

export interface ExtensionHost {
  context: {
    slot: string
    locale?: string
    resource?: ExtensionResourceContext
  }
  fs: {
    readText(resourceId: string, sourceId?: string): Promise<ResourceTextDocument>
    writeText(
      resourceId: string,
      content: string,
      revision: string,
      meta?: { sourceId?: string; lineEnding?: string; hasBOM?: boolean }
    ): Promise<WriteResourceTextResult>
  }
  ui: {
    toast(message: string, type?: 'info' | 'success' | 'error'): void
    confirm(options: { title: string; message: string }): Promise<boolean>
    theme: ExtensionTheme
    /** 上报扩展内异步/非 Vue 子树的致命错误，由宿主隔离并渲染降级态 */
    reportError?(error: unknown): void
  }
  invoke<T = unknown>(action: string, payload?: unknown): Promise<T>
  onEvent?(handler: (event: ExtensionCustomEvent) => void): () => void
  setDirty(dirty: boolean): void
  onSaved?(info: { resourceId: string; revision: string; sizeBytes: number }): void
  readonly?: boolean
  signal: AbortSignal
}

export interface ExtensionMountHandle {
  unmount(): void
  /**
   * 宿主状态更新回调（必须幂等）：除资源切换外，主题、语种或只读态变更也会触发本回调，
   * 扩展应仅在 `nextHost.context.resource` 标识变化时重载文档，不得因主题切换冲掉草稿。
   */
  update?(nextHost: ExtensionHost): void
  /** 宿主关闭或切换资源前调用，等待扩展落盘未保存变更 */
  flush?(): Promise<void>
}

export type ExtensionMountFn = (
  container: HTMLElement,
  host: ExtensionHost
) => void | (() => void) | ExtensionMountHandle

export interface ExtensionModule {
  mount?: ExtensionMountFn
  default?: unknown
}
