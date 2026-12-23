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
  }
  invoke<T = unknown>(action: string, payload?: unknown): Promise<T>
  setDirty(dirty: boolean): void
  onSaved?(info: { resourceId: string; revision: string; sizeBytes: number }): void
  readonly?: boolean
  signal: AbortSignal
}

export interface ExtensionMountHandle {
  unmount(): void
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
