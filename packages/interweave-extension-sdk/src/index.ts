export type ExtensionSource = 'builtin' | 'third-party'
export type ExtensionConnectivity = 'offline' | 'online'

export interface FrontendSlotConfig {
  entry: string
  arg1?: unknown
  arg2?: unknown
  arg3?: unknown
}

export interface ExtensionBackendConfig {
  /** 跨平台二进制基名（不含 `.exe`），运行时按 `bin/<os>-<arch>/<entry>[.exe]` 解析 */
  entry: string
}

export interface ExtensionManifest {
  schemaVersion: number
  id: string
  name: string
  version: string
  description: string
  logo?: string
  connectivity: ExtensionConnectivity
  frontend?: Record<string, FrontendSlotConfig>
  backend?: ExtensionBackendConfig | null
}

export interface ExtensionState {
  manifest: ExtensionManifest
  source: ExtensionSource
  enabled: boolean
}

export interface ExtensionEvent {
  action: string
  revision: number
  payload: unknown
}

export interface ResourceTextDocument {
  content: string
  revision: string
  lineEnding: string
  hasBOM: boolean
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
    specifier: '@greypan/icons',
    runtimePath: 'runtime/icons.js',
    peerRange: '>=0.1.0'
  }),
  Object.freeze({
    specifier: '@greypan/interweave-extension-sdk',
    runtimePath: 'runtime/extension-sdk.js',
    peerRange: '^0.1.0'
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
    arg1?: unknown
    arg2?: unknown
    arg3?: unknown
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
