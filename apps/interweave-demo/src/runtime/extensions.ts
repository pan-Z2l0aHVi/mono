import documentEditorManifest from '../../../interweave/extensions/builtin.document-editor/manifest.json'

export type ExtensionSource = 'builtin' | 'third-party'
export type ExtensionConnectivity = 'offline' | 'online'

export interface FrontendSlotConfig {
  entry: string
  arg1?: unknown
  arg2?: unknown
  arg3?: unknown
}

export interface ExtensionManifest {
  schemaVersion: number
  id: string
  name: string
  version: string
  description: string
  connectivity: ExtensionConnectivity
  frontend?: Record<string, FrontendSlotConfig>
  backend?: { entry: string } | null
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
  resourceId: string
  sourceId: string
  content: string
  revision: string
  lineEnding: string
  hasBOM: boolean
  sizeBytes: number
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
  readonly danger: string
}

export const EXTENSION_THEME_TOKENS: ExtensionThemeTokens = Object.freeze({
  accent: 'var(--wui-color-accent)',
  onAccent: 'var(--wui-color-on-accent)',
  surface: 'var(--wui-color-surface)',
  text: 'var(--wui-color-text)',
  textSecondary: 'var(--wui-color-text-secondary)',
  border: 'var(--wui-color-border)',
  danger: 'var(--wui-color-danger)'
})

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
    readText(
      resourceId: string,
      sourceId?: string
    ): Promise<{ content: string; revision: string; lineEnding: string; hasBOM: boolean }>
    writeText(
      resourceId: string,
      content: string,
      revision: string,
      meta?: { sourceId?: string; lineEnding?: string; hasBOM?: boolean }
    ): Promise<{ revision: string; sizeBytes: number }>
  }
  ui: {
    toast(message: string, type?: 'info' | 'success' | 'error'): void
    confirm(options: { title: string; message: string }): Promise<boolean>
    theme: ExtensionTheme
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
}

export type ExtensionMountFn = (
  container: HTMLElement,
  host: ExtensionHost
) => void | (() => void) | ExtensionMountHandle

export interface ExtensionModule {
  mount?: ExtensionMountFn
  default?: unknown
}

export interface ExtensionsRuntime {
  readonly isAvailable: boolean
  list(): Promise<ExtensionState[]>
  setEnabled(id: string, enabled: boolean): Promise<void>
  invoke<T = unknown>(extensionId: string, action: string, payload?: unknown): Promise<T>
  readResourceText(resourceId: string, sourceId?: string): Promise<ResourceTextDocument>
  writeResourceText(input: WriteResourceTextInput): Promise<WriteResourceTextResult>
  onEvent(listener: (event: ExtensionEvent) => void): () => void
  loadModule(extensionId: string, entry: string): Promise<ExtensionModule>
}

export function buildExtensionAssetUrl(extensionId: string, entry: string): string {
  const cleanEntry = entry.replace(/^\.\//, '').replace(/^\/+/, '')
  return `/extensions-assets/${encodeURIComponent(extensionId)}/${cleanEntry}`
}

const listeners = new Set<(event: ExtensionEvent) => void>()
const demoTexts = new Map<string, { content: string; revision: string }>()
let eventRevision = 0

const stateList: ExtensionState[] = [
  {
    manifest: {
      schemaVersion: documentEditorManifest.schemaVersion,
      id: documentEditorManifest.id,
      name: documentEditorManifest.name,
      version: documentEditorManifest.version,
      description: documentEditorManifest.description,
      connectivity: documentEditorManifest.connectivity === 'online' ? 'online' : 'offline',
      frontend: documentEditorManifest.frontend,
      backend: null
    },
    source: 'builtin',
    enabled: false
  }
]

const demoExtensionsRuntime: ExtensionsRuntime = {
  isAvailable: true,
  async list() {
    return stateList.map(item => ({ ...item }))
  },
  async setEnabled(id: string, enabled: boolean) {
    const target = stateList.find(item => item.manifest.id === id)
    if (!target) throw new Error(`Extension not found: ${id}`)
    target.enabled = enabled
    eventRevision += 1
    const event: ExtensionEvent = {
      action: 'enabled',
      revision: eventRevision,
      payload: { id, enabled }
    }
    for (const listener of listeners) listener(event)
  },
  async invoke() {
    throw new Error('Extension backend is not available in browser demo')
  },
  async readResourceText(resourceId: string, sourceId = '') {
    const existing = demoTexts.get(resourceId) ?? {
      content: `Demo plain text document\n\nResource ID: ${resourceId}\n`,
      revision: 'demo-rev-1'
    }
    demoTexts.set(resourceId, existing)
    return {
      resourceId,
      sourceId,
      content: existing.content,
      revision: existing.revision,
      lineEnding: '\n',
      hasBOM: false,
      sizeBytes: existing.content.length
    }
  },
  async writeResourceText(input: WriteResourceTextInput) {
    if (!input.revision?.trim()) {
      throw new Error('EXTENSION_REVISION_CONFLICT: revision is required')
    }
    const current = demoTexts.get(input.resourceId)
    if (current && current.revision !== input.revision) {
      throw new Error('EXTENSION_REVISION_CONFLICT: file revision conflict')
    }
    const nextRev = `demo-rev-${Date.now()}`
    demoTexts.set(input.resourceId, { content: input.content, revision: nextRev })
    return { revision: nextRev, sizeBytes: input.content.length }
  },
  onEvent(listener) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  async loadModule(extensionId: string, _entry: string): Promise<ExtensionModule> {
    if (extensionId === 'builtin.document-editor') {
      return (await import('../../../interweave/frontend/src/extensions/builtin.document-editor/preview.vue')) as ExtensionModule
    }
    throw new Error(`Unknown demo extension: ${extensionId}`)
  }
}

export function createExtensionsRuntime(): ExtensionsRuntime {
  return demoExtensionsRuntime
}
