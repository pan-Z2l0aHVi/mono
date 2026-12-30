import {
  EXTENSION_THEME_TOKENS,
  type ExtensionConnectivity,
  type ExtensionEvent,
  type ExtensionHost,
  type ExtensionManifest,
  type ExtensionManifestLocale,
  type ExtensionModule,
  type ExtensionMountFn,
  type ExtensionMountHandle,
  type ExtensionResourceContext,
  type ExtensionSource,
  type ExtensionState,
  type ExtensionTheme,
  type ExtensionThemeTokens,
  type FrontendSlotConfig,
  type ResolvedExtensionManifestText,
  type ResourceTextDocument,
  type WriteResourceTextInput,
  type WriteResourceTextResult,
  resolveExtensionManifestText
} from '@greypan/interweave-extension-sdk'
import { Dialogs, Events } from '@wailsio/runtime'

import { ExtensionsEvent } from '../../../bindings/events'
import * as ExtensionsHostService from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions/hostservice'
import type {
  ExtensionEvent as ExtensionEventDTO,
  ExtensionState as ExtensionStateDTO,
  ImportPackageResult as ImportPackageResultDTO,
  Manifest as ManifestDTO
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions/models'
import * as ExtensionsService from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions/service'
import { hasWailsRuntime } from '../runtime'

export {
  EXTENSION_THEME_TOKENS,
  type ExtensionConnectivity,
  type ExtensionEvent,
  type ExtensionHost,
  type ExtensionManifest,
  type ExtensionManifestLocale,
  type ExtensionModule,
  type ExtensionMountFn,
  type ExtensionMountHandle,
  type ExtensionResourceContext,
  type ExtensionSource,
  type ExtensionState,
  type ExtensionTheme,
  type ExtensionThemeTokens,
  type FrontendSlotConfig,
  type ResolvedExtensionManifestText,
  type ResourceTextDocument,
  type WriteResourceTextInput,
  type WriteResourceTextResult,
  resolveExtensionManifestText
}

export interface ExtensionInstallProgressPayload {
  id: string
  downloaded: number
  total: number
  percent: number
  phase?: 'install' | 'update'
}

export interface ExtensionUpdateInfo {
  id: string
  currentVersion: string
  latestVersion: string
  hasUpdate: boolean
  sizeBytes?: number
  releaseUrl?: string
  source?: string
}

export interface UpdateExtensionResult {
  extension: ExtensionState
  updated: boolean
  previousVersion: string
}

export interface ExtensionUninstalledPayload {
  id: string
  source: ExtensionSource
}

export type ImportExtensionResult =
  | {
      status: 'imported'
      extension: ExtensionState
      overwritten: boolean
    }
  | {
      status: 'conflict'
      existing: ExtensionState
      incoming: ExtensionManifest
    }

export interface ExtensionsRuntime {
  readonly isAvailable: boolean
  list(): Promise<ExtensionState[]>
  setEnabled(id: string, enabled: boolean): Promise<void>
  installBuiltin(id: string): Promise<ExtensionState>
  checkUpdates(): Promise<ExtensionUpdateInfo[]>
  updateBuiltin(id: string): Promise<UpdateExtensionResult>
  uninstall(id: string): Promise<void>
  chooseExtensionPackages(): Promise<string[]>
  importPackage(zipPath: string, overwrite?: boolean, expectedId?: string): Promise<ImportExtensionResult>
  invoke<T = unknown>(extensionId: string, action: string, payload?: unknown): Promise<T>
  readResourceText(resourceId: string, sourceId?: string): Promise<ResourceTextDocument>
  writeResourceText(input: WriteResourceTextInput): Promise<WriteResourceTextResult>
  onEvent(listener: (event: ExtensionEvent) => void): () => void
  loadModule(extensionId: string, entry: string, version?: string): Promise<ExtensionModule>
}

function normalizeManifestLocales(
  raw?: Record<string, { name?: string; summary?: string; description?: string } | undefined>
): Record<string, ExtensionManifestLocale> | undefined {
  if (!raw) return undefined
  const entries = Object.entries(raw).filter(
    (entry): entry is [string, { name?: string; summary?: string; description?: string }] => Boolean(entry[1])
  )
  if (entries.length === 0) return undefined
  return Object.fromEntries(
    entries.map(([locale, value]) => [
      locale,
      {
        name: value.name || undefined,
        summary: value.summary || undefined,
        description: value.description || undefined
      }
    ])
  )
}

function normalizeManifest(dto: ManifestDTO): ExtensionManifest {
  const connectivity: ExtensionConnectivity = dto.connectivity === 'online' ? 'online' : 'offline'
  return {
    schemaVersion: dto.schemaVersion,
    id: dto.id,
    name: dto.name,
    version: dto.version,
    summary: dto.summary || undefined,
    description: dto.description,
    locales: normalizeManifestLocales(dto.locales),
    logo: dto.logo || undefined,
    connectivity,
    frontend: dto.frontend
      ? Object.fromEntries(
          Object.entries(dto.frontend).filter((entry): entry is [string, FrontendSlotConfig] => Boolean(entry[1]))
        )
      : undefined,
    backend: dto.backend ?? null
  }
}

function normalizeState(dto: ExtensionStateDTO): ExtensionState {
  const source: ExtensionSource = dto.source === 'third-party' ? 'third-party' : 'builtin'
  const installed = Boolean(dto.installed)
  const rawSize = Number((dto as ExtensionStateDTO & { sizeBytes?: number }).sizeBytes ?? 0)
  return {
    manifest: normalizeManifest(dto.manifest),
    source,
    installed,
    enabled: installed && Boolean(dto.enabled),
    sizeBytes: Number.isFinite(rawSize) && rawSize > 0 ? rawSize : undefined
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
 * 仅对相对路径附带 version 查询参数，避免破坏 data:/http(s): 绝对地址。
 */
export function resolveExtensionLogoUrl(extensionId: string, logo?: string, version?: string): string | null {
  const trimmed = logo?.trim()
  if (!trimmed) return null
  if (/^(?:https?:|data:)/i.test(trimmed)) return trimmed
  if (trimmed.startsWith('/')) return null
  const normalized = trimmed.replace(/^\.\/+/, '')
  if (!normalized || normalized.startsWith('..') || normalized.includes('/../')) return null
  return buildExtensionAssetUrl(extensionId, normalized, version)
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

  async installBuiltin(id: string): Promise<ExtensionState> {
    if (!this.isAvailable) {
      throw new Error('Extensions runtime is unavailable')
    }
    const dto = await ExtensionsService.InstallBuiltin(id)
    return normalizeState(dto)
  }

  async checkUpdates(): Promise<ExtensionUpdateInfo[]> {
    if (!this.isAvailable) return []
    const items = (await ExtensionsService.CheckUpdates()) ?? []
    return items.map(item => ({
      id: item.id,
      currentVersion: item.currentVersion,
      latestVersion: item.latestVersion,
      hasUpdate: Boolean(item.hasUpdate),
      sizeBytes: item.sizeBytes || undefined,
      releaseUrl: item.releaseUrl || undefined,
      source: item.source || undefined
    }))
  }

  async updateBuiltin(id: string): Promise<UpdateExtensionResult> {
    if (!this.isAvailable) {
      throw new Error('Extensions runtime is unavailable')
    }
    const dto = await ExtensionsService.UpdateBuiltin(id)
    return {
      extension: normalizeState(dto.extension),
      updated: Boolean(dto.updated),
      previousVersion: dto.previousVersion
    }
  }

  async uninstall(id: string): Promise<void> {
    if (!this.isAvailable) {
      throw new Error('Extensions runtime is unavailable')
    }
    await ExtensionsService.Uninstall(id)
  }

  async chooseExtensionPackages(): Promise<string[]> {
    if (!this.isAvailable) {
      throw new Error('Extensions runtime is unavailable')
    }
    const selected = await Dialogs.OpenFile({
      Title: '选择扩展包 (.zip)',
      CanChooseFiles: true,
      CanChooseDirectories: false,
      AllowsMultipleSelection: true,
      Filters: [{ DisplayName: '扩展包 (*.zip)', Pattern: '*.zip' }]
    })
    if (Array.isArray(selected)) {
      return selected.map(item => item?.trim() ?? '').filter(Boolean)
    }
    return []
  }

  async importPackage(zipPath: string, overwrite = false, expectedId = ''): Promise<ImportExtensionResult> {
    if (!this.isAvailable) {
      throw new Error('Extensions runtime is unavailable')
    }
    const dto: ImportPackageResultDTO = await ExtensionsService.ImportPackage(zipPath, overwrite, expectedId)
    if (dto.status === 'conflict') {
      if (!dto.existing || !dto.incoming) {
        throw new Error('Invalid conflict response from ImportPackage')
      }
      return {
        status: 'conflict',
        existing: normalizeState(dto.existing),
        incoming: normalizeManifest(dto.incoming)
      }
    }
    if (!dto.extension) {
      throw new Error('Invalid imported response from ImportPackage')
    }
    return {
      status: 'imported',
      extension: normalizeState(dto.extension),
      overwritten: Boolean(dto.overwritten)
    }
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
    const doc = await ExtensionsHostService.ReadResourceText(resourceId, sourceId)
    return {
      content: doc.content,
      revision: doc.revision,
      lineEnding: doc.lineEnding,
      hasBOM: Boolean(doc.hasBOM),
      readOnly: Boolean(doc.readOnly)
    }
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
