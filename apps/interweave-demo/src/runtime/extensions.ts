import { defineLocal } from '@greypan/browser-kit'
import { MAX_TEXT_FILE_BYTES } from '@greypan/interweave-extension-sdk'

import {
  buildExtensionAssetUrl,
  resolveExtensionManifestText,
  type ExtensionEvent,
  type ExtensionManifest,
  type ExtensionManifestLocale,
  type ExtensionModule,
  type ExtensionState,
  type ExtensionsRuntime,
  type ExtensionUpdateInfo,
  type FrontendSlots,
  type ImportExtensionResult,
  type ResourceTextDocument,
  type SettingsSlotSection,
  type UpdateExtensionResult,
  type WriteResourceTextInput,
  type WriteResourceTextResult
} from '../../../interweave/frontend/src/services/extensions'

import { createLibraryRuntime } from './library'

export {
  EXTENSION_THEME_TOKENS,
  EXTENSIONS_CUSTOM_EVENT,
  resolveExtensionLogoUrl,
  resolveExtensionManifestText,
  type ExtensionConnectivity,
  type ExtensionCustomEvent,
  type ExtensionEvent,
  type ExtensionHost,
  type ExtensionInstallProgressPayload,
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
  type ExtensionUpdateInfo,
  type ExtensionUninstalledPayload,
  type ExtensionsRuntime,
  type FrontendSlots,
  type ImportExtensionResult,
  type PreviewSlotConfig,
  type ResolvedExtensionManifestText,
  type ResourceTextDocument,
  type SettingsSlotConfig,
  type SettingsSlotSection,
  type UpdateExtensionResult,
  type WriteResourceTextInput,
  type WriteResourceTextResult
} from '../../../interweave/frontend/src/services/extensions'

export { buildExtensionAssetUrl }

const EXTENSIONS_STORAGE_NAMESPACE = 'interweave-demo'
const EXTENSIONS_STORAGE_FIELD = 'extensions-state'
export const DEMO_EXTENSIONS_STORAGE_KEY = `${EXTENSIONS_STORAGE_NAMESPACE}:${EXTENSIONS_STORAGE_FIELD}`
const extensionsStorage = defineLocal(EXTENSIONS_STORAGE_NAMESPACE)

const IMPORT_PACKAGES_UNSUPPORTED_MESSAGE = '演示环境不支持导入第三方扩展包，请使用桌面版'
const EXTENSION_INVOKE_UNSUPPORTED_MESSAGE = '演示环境不支持调用扩展后端能力，请使用桌面版'

interface PersistedExtensionState {
  installed: boolean
  enabled: boolean
}

interface DemoResourceTextEntry {
  content: string
  revision: string
  lineEnding: string
  hasBOM: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeLocales(raw: unknown): Record<string, ExtensionManifestLocale> {
  if (!isRecord(raw)) return {}
  const result: Record<string, ExtensionManifestLocale> = {}
  for (const [locale, value] of Object.entries(raw)) {
    if (!isRecord(value)) continue
    result[locale] = {
      name: typeof value.name === 'string' ? value.name : '',
      summary: typeof value.summary === 'string' && value.summary ? value.summary : undefined,
      description: typeof value.description === 'string' ? value.description : ''
    }
  }
  return result
}

function normalizeFrontend(raw: unknown): FrontendSlots | undefined {
  if (!isRecord(raw)) return undefined
  const slots: FrontendSlots = {}
  if (isRecord(raw.preview) && typeof raw.preview.entry === 'string' && raw.preview.entry.trim()) {
    const fileExtensions = Array.isArray(raw.preview.fileExtensions)
      ? raw.preview.fileExtensions.filter((ext): ext is string => typeof ext === 'string' && ext.trim().length > 0)
      : []
    slots.preview = {
      entry: raw.preview.entry.trim(),
      fileExtensions
    }
  }
  if (isRecord(raw.settings) && typeof raw.settings.entry === 'string' && raw.settings.entry.trim()) {
    slots.settings = {
      entry: raw.settings.entry.trim(),
      section: (typeof raw.settings.section === 'string' ? raw.settings.section : 'library') as SettingsSlotSection
    }
  }
  return slots.preview || slots.settings ? slots : undefined
}

function normalizeCatalogManifest(raw: unknown): ExtensionManifest | null {
  if (!isRecord(raw)) return null
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  const version = typeof raw.version === 'string' ? raw.version.trim() : ''
  if (!id || !version) return null

  const locales = normalizeLocales(raw.locales)
  const resolved = resolveExtensionManifestText({ locales }, 'en')
  if (!resolved.name) return null

  const rawBackend = raw.backend
  const backend =
    isRecord(rawBackend) && typeof rawBackend.entry === 'string' && rawBackend.entry.trim()
      ? { entry: rawBackend.entry.trim() }
      : undefined

  return {
    schemaVersion: typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1,
    id,
    version,
    locales,
    logo: typeof raw.logo === 'string' && raw.logo ? raw.logo : undefined,
    connectivity: raw.connectivity === 'online' ? 'online' : 'offline',
    frontend: normalizeFrontend(raw.frontend),
    backend
  }
}

// Vite 在开发/构建/测试期都会把 apps/interweave/extensions/*/manifest.json 静态内联，
// 避免在 demo 里手工复制扩展清单导致与真实内置扩展版本、文案漂移。
const manifestModules = import.meta.glob<unknown>('../../../interweave/extensions/*/manifest.json', {
  eager: true,
  import: 'default'
})

const BUILTIN_CATALOG: readonly ExtensionManifest[] = Object.values(manifestModules)
  .map(normalizeCatalogManifest)
  .filter((manifest): manifest is ExtensionManifest => manifest !== null && !manifest.backend?.entry)
  .sort((a, b) => a.id.localeCompare(b.id))

function cloneManifest(manifest: ExtensionManifest): ExtensionManifest {
  return structuredClone(manifest)
}

let sessionState: Record<string, PersistedExtensionState> | null = null

function normalizePersistedState(stored: unknown): Record<string, PersistedExtensionState> {
  if (!isRecord(stored)) return {}
  const knownIds = new Set(BUILTIN_CATALOG.map(manifest => manifest.id))
  const result: Record<string, PersistedExtensionState> = {}
  for (const [id, value] of Object.entries(stored)) {
    if (!knownIds.has(id) || !isRecord(value)) continue
    const installed = value.installed === true
    result[id] = {
      installed,
      enabled: installed && value.enabled === true
    }
  }
  return result
}

function readPersistedState(): Record<string, PersistedExtensionState> {
  if (sessionState === null) {
    sessionState = normalizePersistedState(extensionsStorage.get<unknown>(EXTENSIONS_STORAGE_FIELD))
  }
  return sessionState
}

function writePersistedState(state: Record<string, PersistedExtensionState>): void {
  const next = normalizePersistedState(state)
  // 始终先更新会话内存态：storage 写入被隐私模式/配额拒绝时，
  // list()/setEnabled() 仍在本次会话内保持一致，而不是安装后立刻回退为未安装。
  sessionState = next
  extensionsStorage.set(EXTENSIONS_STORAGE_FIELD, next)
}

function findManifest(id: string): ExtensionManifest | undefined {
  return BUILTIN_CATALOG.find(manifest => manifest.id === id)
}

function toExtensionState(
  manifest: ExtensionManifest,
  persisted: Record<string, PersistedExtensionState>
): ExtensionState {
  const stored = persisted[manifest.id]
  const installed = Boolean(stored?.installed)
  return {
    manifest: cloneManifest(manifest),
    source: 'builtin',
    installed,
    enabled: Boolean(installed && stored?.enabled)
  }
}

// --- Demo in-memory resource text store (backed by sample files fetched over HTTP) ---

const resourceTextStore = new Map<string, DemoResourceTextEntry>()
let resourceTextRevisionSeq = 0

function resourceTextKey(resourceId: string, sourceId: string): string {
  return `${resourceId}|${sourceId}`
}

function nextResourceTextRevision(): string {
  resourceTextRevisionSeq += 1
  return `demo-rev-${resourceTextRevisionSeq}`
}

function resetResourceTextStore(): void {
  resourceTextStore.clear()
  resourceTextRevisionSeq = 0
}

function detectLineEnding(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n'
}

interface DemoResourceTextSource {
  sourceId: string
  mediaUrl: string
}

async function resolveResourceTextSource(resourceId: string, sourceId: string): Promise<DemoResourceTextSource> {
  const library = createLibraryRuntime()
  let resource
  try {
    resource = await library.resources.get(resourceId)
  } catch {
    throw new Error(`演示环境无法读取文本：资源 ${resourceId} 不存在`)
  }
  const source = sourceId
    ? resource.sources.find(candidate => candidate.id === sourceId)
    : (resource.sources.find(candidate => candidate.is_preferred) ?? resource.sources[0])
  if (!source) {
    throw new Error(`演示环境无法读取文本：资源 ${resourceId} 没有可用的来源`)
  }
  if (!source.available) {
    throw new Error('资源来源当前不可用，无法读取文本')
  }
  const mediaUrl = source.media_url?.trim()
  if (!mediaUrl) {
    throw new Error('演示环境仅支持读取内置示例文本资源，该来源未附带可读取的文本地址')
  }
  return { sourceId: source.id, mediaUrl }
}

class DemoExtensionsRuntime implements ExtensionsRuntime {
  readonly isAvailable = true

  async list(): Promise<ExtensionState[]> {
    const persisted = readPersistedState()
    return BUILTIN_CATALOG.map(manifest => toExtensionState(manifest, persisted))
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    const manifest = findManifest(id)
    if (!manifest) {
      throw new Error(`未知扩展：${id}`)
    }
    const persisted = readPersistedState()
    if (!persisted[id]?.installed) {
      const displayName = resolveExtensionManifestText(manifest, 'zh-CN').name || id
      throw new Error(`扩展「${displayName}」尚未安装，无法${enabled ? '启用' : '禁用'}`)
    }
    persisted[id] = { installed: true, enabled }
    writePersistedState(persisted)
  }

  async installBuiltin(id: string): Promise<ExtensionState> {
    const manifest = findManifest(id)
    if (!manifest) {
      throw new Error(`未知扩展：${id}`)
    }
    const persisted = readPersistedState()
    persisted[id] = { installed: true, enabled: true }
    writePersistedState(persisted)
    return toExtensionState(manifest, persisted)
  }

  async checkUpdates(): Promise<ExtensionUpdateInfo[]> {
    return []
  }

  async updateBuiltin(id: string): Promise<UpdateExtensionResult> {
    const manifest = findManifest(id)
    if (!manifest) {
      throw new Error(`未知扩展：${id}`)
    }
    return {
      extension: toExtensionState(manifest, readPersistedState()),
      updated: false,
      previousVersion: manifest.version
    }
  }

  async uninstall(id: string): Promise<void> {
    const manifest = findManifest(id)
    if (!manifest) {
      throw new Error(`未知扩展：${id}`)
    }
    const persisted = readPersistedState()
    persisted[id] = { installed: false, enabled: false }
    writePersistedState(persisted)
  }

  async chooseExtensionPackages(): Promise<string[]> {
    throw new Error(IMPORT_PACKAGES_UNSUPPORTED_MESSAGE)
  }

  async importPackage(_zipPath: string, _overwrite = false, _expectedId = ''): Promise<ImportExtensionResult> {
    throw new Error(IMPORT_PACKAGES_UNSUPPORTED_MESSAGE)
  }

  async invoke<T = unknown>(_extensionId: string, _action: string, _payload?: unknown): Promise<T> {
    throw new Error(EXTENSION_INVOKE_UNSUPPORTED_MESSAGE)
  }

  async readResourceText(resourceId: string, sourceId = ''): Promise<ResourceTextDocument> {
    const resolved = await resolveResourceTextSource(resourceId, sourceId)
    const key = resourceTextKey(resourceId, resolved.sourceId)
    const cached = resourceTextStore.get(key)
    if (cached) {
      return { ...cached, readOnly: false }
    }

    let response: Response
    try {
      response = await fetch(resolved.mediaUrl)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`演示环境读取文本失败：${message}`)
    }
    if (!response.ok) {
      throw new Error(`演示环境读取文本失败（HTTP ${response.status}）`)
    }
    const raw = await response.text()
    const hasBOM = raw.startsWith('\uFEFF')
    const body = hasBOM ? raw.slice(1) : raw
    const lineEnding = detectLineEnding(body)
    const entry: DemoResourceTextEntry = {
      content: body.replaceAll('\r\n', '\n'),
      revision: nextResourceTextRevision(),
      lineEnding,
      hasBOM
    }
    resourceTextStore.set(key, entry)
    return { ...entry, readOnly: false }
  }

  async writeResourceText(input: WriteResourceTextInput): Promise<WriteResourceTextResult> {
    const sourceId = input.sourceId ?? ''
    let key = resourceTextKey(input.resourceId, sourceId)
    let entry = resourceTextStore.get(key)
    if (!entry && !sourceId) {
      const prefix = `${input.resourceId}|`
      const fallbackKey = Array.from(resourceTextStore.keys()).find(candidate => candidate.startsWith(prefix))
      if (fallbackKey) {
        key = fallbackKey
        entry = resourceTextStore.get(key)
      }
    }
    if (!entry) {
      throw new Error(`EXTENSION_REVISION_CONFLICT: 演示环境尚未加载资源 ${input.resourceId} 的文本内容`)
    }
    if (!input.revision || input.revision !== entry.revision) {
      throw new Error('EXTENSION_REVISION_CONFLICT: 文件已被外部修改')
    }

    const normalized = input.content.replaceAll('\r\n', '\n')
    const lineEnding = input.lineEnding === '\r\n' ? '\r\n' : '\n'
    const hasBOM = Boolean(input.hasBOM)
    const encodedText = lineEnding === '\r\n' ? normalized.replaceAll('\n', '\r\n') : normalized
    const sizeBytes = new TextEncoder().encode(`${hasBOM ? '\uFEFF' : ''}${encodedText}`).byteLength
    if (sizeBytes > MAX_TEXT_FILE_BYTES) {
      throw new Error('EXTENSION_FILE_TOO_LARGE: 文件内容超过 512KB 上限')
    }

    const revision = nextResourceTextRevision()
    resourceTextStore.set(key, { content: normalized, revision, lineEnding, hasBOM })
    return { revision, sizeBytes }
  }

  onEvent(_listener: (event: ExtensionEvent) => void): () => void {
    return () => {}
  }

  async loadModule(extensionId: string, entry: string, version?: string): Promise<ExtensionModule> {
    const url = buildExtensionAssetUrl(extensionId, entry, version)
    return (await import(/* @vite-ignore */ resolveExtensionModuleUrl(url))) as ExtensionModule
  }
}

export function resolveExtensionModuleUrl(url: string): string {
  return typeof document !== 'undefined' ? new URL(url, document.baseURI).href : url
}

let demoExtensionsRuntime: DemoExtensionsRuntime | null = null

export function createExtensionsRuntime(): ExtensionsRuntime {
  if (!demoExtensionsRuntime) {
    demoExtensionsRuntime = new DemoExtensionsRuntime()
  }
  return demoExtensionsRuntime
}

/** 重置 demo 扩展运行时内存态（资源文本缓存与单例），供测试与 HMR 使用。 */
export function resetDemoExtensionsState(): void {
  resetResourceTextStore()
  sessionState = null
  demoExtensionsRuntime = null
}

import.meta.hot?.dispose(resetDemoExtensionsState)
