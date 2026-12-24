import { Events } from '@wailsio/runtime'

import { ExtensionsEvent } from '../../../bindings/events'
import * as ExtensionsHostService from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions/hostservice'
import type {
  ExtensionEvent as ExtensionEventDTO,
  ExtensionState as ExtensionStateDTO,
  FrontendSlotConfig as FrontendSlotConfigDTO,
  ResourceTextDocument as ResourceTextDocumentDTO,
  WriteResourceTextInput as WriteResourceTextInputDTO,
  WriteResourceTextResult as WriteResourceTextResultDTO
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions/models'
import * as ExtensionsService from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions/service'
import { hasWailsRuntime } from '../runtime'

export type ExtensionSource = 'builtin' | 'third-party'
export type ExtensionConnectivity = 'offline' | 'online'

export type FrontendSlotConfig = FrontendSlotConfigDTO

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

export type ResourceTextDocument = ResourceTextDocumentDTO
export type WriteResourceTextInput = WriteResourceTextInputDTO
export type WriteResourceTextResult = WriteResourceTextResultDTO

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

function normalizeState(dto: ExtensionStateDTO): ExtensionState {
  const connectivity: ExtensionConnectivity = dto.manifest.connectivity === 'online' ? 'online' : 'offline'
  const source: ExtensionSource = dto.source === 'third-party' ? 'third-party' : 'builtin'
  return {
    manifest: {
      schemaVersion: dto.manifest.schemaVersion,
      id: dto.manifest.id,
      name: dto.manifest.name,
      version: dto.manifest.version,
      description: dto.manifest.description,
      connectivity,
      frontend: dto.manifest.frontend
        ? Object.fromEntries(
            Object.entries(dto.manifest.frontend).filter((entry): entry is [string, FrontendSlotConfig] =>
              Boolean(entry[1])
            )
          )
        : undefined,
      backend: dto.manifest.backend ?? null
    },
    source,
    enabled: Boolean(dto.enabled)
  }
}

export function buildExtensionAssetUrl(extensionId: string, entry: string): string {
  const cleanEntry = entry.replace(/^\.\//, '').replace(/^\/+/, '')
  return `/extensions-assets/${encodeURIComponent(extensionId)}/${cleanEntry}`
}

class WailsExtensionsRuntime implements ExtensionsRuntime {
  get isAvailable(): boolean {
    return hasWailsRuntime()
  }

  async list(): Promise<ExtensionState[]> {
    if (!this.isAvailable) return []
    const items = await ExtensionsService.List()
    return items.map(normalizeState)
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    if (!this.isAvailable) return
    await ExtensionsService.SetEnabled(id, enabled)
  }

  async invoke<T = unknown>(extensionId: string, action: string, payload?: unknown): Promise<T> {
    if (!this.isAvailable) {
      throw new Error('Extensions runtime is unavailable')
    }
    const raw = payload === undefined ? '{}' : JSON.stringify(payload)
    const result = await ExtensionsService.Invoke(extensionId, action, raw)
    return (typeof result === 'string' && result ? JSON.parse(result) : result) as T
  }

  async readResourceText(resourceId: string, sourceId = ''): Promise<ResourceTextDocument> {
    if (!this.isAvailable) {
      throw new Error('Extensions host service is unavailable')
    }
    return ExtensionsHostService.ReadResourceText(resourceId, sourceId)
  }

  async writeResourceText(input: WriteResourceTextInput): Promise<WriteResourceTextResult> {
    if (!this.isAvailable) {
      throw new Error('Extensions host service is unavailable')
    }
    return ExtensionsHostService.WriteResourceText({
      resourceId: input.resourceId,
      sourceId: input.sourceId ?? '',
      content: input.content,
      revision: input.revision,
      lineEnding: input.lineEnding ?? '',
      hasBOM: Boolean(input.hasBOM)
    })
  }

  onEvent(listener: (event: ExtensionEvent) => void): () => void {
    if (!this.isAvailable) return () => {}
    return Events.On(ExtensionsEvent, event => {
      const data = event.data as ExtensionEventDTO | undefined
      if (!data || typeof data.action !== 'string') return
      listener({
        action: data.action,
        revision: Number(data.revision ?? 0),
        payload: data.payload
      })
    })
  }

  async loadModule(extensionId: string, entry: string): Promise<ExtensionModule> {
    const url = buildExtensionAssetUrl(extensionId, entry)
    return (await import(/* @vite-ignore */ url)) as ExtensionModule
  }
}

const runtime = new WailsExtensionsRuntime()

export function createExtensionsRuntime(): ExtensionsRuntime {
  return runtime
}
