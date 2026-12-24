import {
  EXTENSION_THEME_TOKENS,
  type ExtensionConnectivity,
  type ExtensionEvent,
  type ExtensionHost,
  type ExtensionManifest,
  type ExtensionModule,
  type ExtensionMountFn,
  type ExtensionMountHandle,
  type ExtensionResourceContext,
  type ExtensionSource,
  type ExtensionState,
  type ExtensionTheme,
  type ExtensionThemeTokens,
  type FrontendSlotConfig,
  type ResourceTextDocument,
  type WriteResourceTextInput,
  type WriteResourceTextResult
} from '@greypan/interweave-extension-sdk'
import { Events } from '@wailsio/runtime'

import { ExtensionsEvent } from '../../../bindings/events'
import * as ExtensionsHostService from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions/hostservice'
import type {
  ExtensionEvent as ExtensionEventDTO,
  ExtensionState as ExtensionStateDTO
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions/models'
import * as ExtensionsService from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions/service'
import { hasWailsRuntime } from '../runtime'

export {
  EXTENSION_THEME_TOKENS,
  type ExtensionConnectivity,
  type ExtensionEvent,
  type ExtensionHost,
  type ExtensionManifest,
  type ExtensionModule,
  type ExtensionMountFn,
  type ExtensionMountHandle,
  type ExtensionResourceContext,
  type ExtensionSource,
  type ExtensionState,
  type ExtensionTheme,
  type ExtensionThemeTokens,
  type FrontendSlotConfig,
  type ResourceTextDocument,
  type WriteResourceTextInput,
  type WriteResourceTextResult
}

export interface ExtensionsRuntime {
  readonly isAvailable: boolean
  list(): Promise<ExtensionState[]>
  setEnabled(id: string, enabled: boolean): Promise<void>
  invoke<T = unknown>(extensionId: string, action: string, payload?: unknown): Promise<T>
  readResourceText(resourceId: string, sourceId?: string): Promise<ResourceTextDocument>
  writeResourceText(input: WriteResourceTextInput): Promise<WriteResourceTextResult>
  onEvent(listener: (event: ExtensionEvent) => void): () => void
  loadModule(extensionId: string, entry: string, version?: string): Promise<ExtensionModule>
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
      logo: dto.manifest.logo || undefined,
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

export function buildExtensionAssetUrl(extensionId: string, entry: string, version?: string): string {
  const cleanEntry = entry.replace(/^\.\//, '').replace(/^\/+/, '')
  const rawBase = import.meta.env.BASE_URL || '/'
  const basePrefix = rawBase === './' ? './' : rawBase.endsWith('/') ? rawBase : `${rawBase}/`
  const baseUrl = `${basePrefix}extensions-assets/${encodeURIComponent(extensionId)}/${cleanEntry}`
  if (version && version.trim()) {
    return `${baseUrl}?v=${encodeURIComponent(version.trim())}`
  }
  return baseUrl
}

/**
 * 解析扩展 manifest.logo：支持 http(s)/data 绝对 URL 或扩展目录内相对路径。
 */
export function resolveExtensionLogoUrl(extensionId: string, logo?: string): string | null {
  const trimmed = logo?.trim()
  if (!trimmed) return null
  if (/^(?:https?:|data:)/i.test(trimmed)) return trimmed
  if (trimmed.startsWith('/')) return null
  const normalized = trimmed.replace(/^\.\/+/, '')
  if (!normalized || normalized.startsWith('..') || normalized.includes('/../')) return null
  return buildExtensionAssetUrl(extensionId, normalized)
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

  async loadModule(extensionId: string, entry: string, version?: string): Promise<ExtensionModule> {
    const url = buildExtensionAssetUrl(extensionId, entry, version)
    return (await import(/* @vite-ignore */ url)) as ExtensionModule
  }
}

const runtime = new WailsExtensionsRuntime()

export function createExtensionsRuntime(): ExtensionsRuntime {
  return runtime
}
