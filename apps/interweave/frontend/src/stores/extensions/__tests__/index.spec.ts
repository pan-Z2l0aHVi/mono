import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  resolveExtensionLogoUrl,
  type ExtensionEvent,
  type ExtensionsRuntime,
  type ExtensionState
} from '@/services/extensions'
import { extractNormalizedExtension, resolvePreviewExtension, useExtensionsStore } from '@/stores/extensions'

function makeExt(overrides: Partial<ExtensionState> & { id: string }): ExtensionState {
  return {
    manifest: {
      schemaVersion: 1,
      id: overrides.id,
      name: overrides.manifest?.name ?? overrides.id,
      version: overrides.manifest?.version ?? '0.1.0',
      description: overrides.manifest?.description ?? 'desc',
      logo: overrides.manifest?.logo,
      connectivity: overrides.manifest?.connectivity ?? 'offline',
      frontend: overrides.manifest?.frontend ?? {
        preview: { entry: './frontend/dist/preview.js', arg1: ['.txt', '.log', '.srt'] }
      }
    },
    source: overrides.source ?? 'builtin',
    enabled: overrides.enabled ?? true
  }
}

function makeRuntime(overrides: Partial<ExtensionsRuntime> = {}): ExtensionsRuntime {
  return {
    isAvailable: true,
    list: vi.fn<(...args: any[]) => any>(async () => []),
    setEnabled: vi.fn<(...args: any[]) => any>(async () => {}),
    chooseExtensionPackage: vi.fn<(...args: any[]) => any>(async () => null),
    importPackage: vi.fn<(...args: any[]) => any>(),
    invoke: vi.fn<(...args: any[]) => any>(),
    readResourceText: vi.fn<(...args: any[]) => any>(),
    writeResourceText: vi.fn<(...args: any[]) => any>(),
    onEvent: () => () => {},
    loadModule: vi.fn<(...args: any[]) => any>(),
    ...overrides
  }
}

describe('extractNormalizedExtension & resolvePreviewExtension & resolveExtensionLogoUrl', () => {
  it('normalizes file extensions to lowercase with leading dot', () => {
    expect(extractNormalizedExtension('/tmp/README.MD')).toBe('.md')
    expect(extractNormalizedExtension('C:\\docs\\Notes.TXT')).toBe('.txt')
    expect(extractNormalizedExtension('no-extension')).toBe('')
    expect(extractNormalizedExtension('.hidden')).toBe('')
  })

  it('ignores disabled extensions and non-matching file types', () => {
    const list = [makeExt({ id: 'builtin.document-editor', enabled: false })]
    expect(resolvePreviewExtension(list, '/a/note.txt')).toBeNull()

    const enabledList = [makeExt({ id: 'builtin.document-editor', enabled: true })]
    expect(resolvePreviewExtension(enabledList, '/a/app.ts')).toBeNull()
    expect(resolvePreviewExtension(enabledList, '/a/readme.md')).toBeNull()
    expect(resolvePreviewExtension(enabledList, '/a/note.TXT')?.extension.manifest.id).toBe('builtin.document-editor')
    expect(resolvePreviewExtension(enabledList, '/a/app.log')?.extension.manifest.id).toBe('builtin.document-editor')
  })

  it('prefers third-party over builtin, then lexicographical id', () => {
    const list = [
      makeExt({ id: 'builtin.a', source: 'builtin', enabled: true }),
      makeExt({ id: 'third.b', source: 'third-party', enabled: true }),
      makeExt({ id: 'third.a', source: 'third-party', enabled: true })
    ]
    expect(resolvePreviewExtension(list, 'doc.txt')?.extension.manifest.id).toBe('third.a')
  })

  it('appends version query only to relative logo paths and leaves http/data URLs untouched', () => {
    expect(resolveExtensionLogoUrl('third.demo', './logo.svg', 'r1')).toBe(
      '/extensions-assets/third.demo/logo.svg?v=r1'
    )
    expect(resolveExtensionLogoUrl('third.demo', 'https://example.com/logo.png', 'r1')).toBe(
      'https://example.com/logo.png'
    )
    expect(resolveExtensionLogoUrl('third.demo', 'data:image/svg+xml;base64,PHN2Zz4=', 'r1')).toBe(
      'data:image/svg+xml;base64,PHN2Zz4='
    )
    expect(resolveExtensionLogoUrl('third.demo', '../escape.svg', 'r1')).toBeNull()
  })
})

describe('useExtensionsStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('loads extensions, toggles enabled state, and applies monotonic events', async () => {
    const listenerBox: { current: ((event: ExtensionEvent) => void) | null } = { current: null }
    const items = [makeExt({ id: 'builtin.document-editor', enabled: false })]
    const setEnabledMock = vi.fn<(...args: any[]) => any>(async () => {})
    const rt = makeRuntime({
      list: vi.fn<(...args: any[]) => any>(async () => items.map(i => ({ ...i }))),
      setEnabled: setEnabledMock,
      onEvent: listener => {
        listenerBox.current = listener
        return () => {
          listenerBox.current = null
        }
      }
    })

    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)
    const unbind = store.bindEvents()

    await store.ensureLoaded()
    expect(store.items).toHaveLength(1)
    expect(store.items[0]?.enabled).toBe(false)

    await store.setEnabled('builtin.document-editor', true)
    expect(setEnabledMock).toHaveBeenCalledWith('builtin.document-editor', true)
    expect(store.items[0]?.enabled).toBe(true)

    // 较新 revision 生效，较旧 revision 被忽略
    listenerBox.current?.({
      action: 'enabled',
      revision: 5,
      payload: { id: 'builtin.document-editor', enabled: false }
    })
    expect(store.items[0]?.enabled).toBe(false)

    listenerBox.current?.({ action: 'enabled', revision: 3, payload: { id: 'builtin.document-editor', enabled: true } })
    expect(store.items[0]?.enabled).toBe(false)

    unbind()
  })

  it('imports packages, clears dirty state, bumps asset version once across local return + event, and leaves conflict untouched', async () => {
    const listenerBox: { current: ((event: ExtensionEvent) => void) | null } = { current: null }
    const existingThird = makeExt({
      id: 'third.demo',
      source: 'third-party',
      enabled: false,
      manifest: {
        schemaVersion: 1,
        id: 'third.demo',
        name: 'Demo',
        version: '1.0.0',
        description: 'v1',
        connectivity: 'offline'
      }
    })
    const overwrittenThird = makeExt({
      id: 'third.demo',
      source: 'third-party',
      enabled: true,
      manifest: {
        schemaVersion: 1,
        id: 'third.demo',
        name: 'Demo',
        version: '1.0.0',
        description: 'v1-patched',
        connectivity: 'offline'
      }
    })
    let backendList: ExtensionState[] = [existingThird]

    const importPackageMock = vi
      .fn<ExtensionsRuntime['importPackage']>()
      .mockResolvedValueOnce({
        status: 'conflict',
        existing: existingThird,
        incoming: overwrittenThird.manifest
      })
      .mockImplementationOnce(async () => {
        backendList = [overwrittenThird]
        return {
          status: 'imported',
          extension: overwrittenThird,
          overwritten: true
        }
      })

    const rt = makeRuntime({
      list: vi.fn<(...args: any[]) => any>(async () => backendList.map(i => ({ ...i }))),
      importPackage: importPackageMock,
      onEvent: listener => {
        listenerBox.current = listener
        return () => {
          listenerBox.current = null
        }
      }
    })

    const store = useExtensionsStore()
    store.setRuntimeForTest(rt)
    const unbind = store.bindEvents()
    await store.ensureLoaded()

    store.markExtensionDirty('third.demo', true)

    // 1. 冲突返回不改本地列表、不清脏、不递增资产版本
    const conflict = await store.importPackage('/tmp/demo.zip', false)
    expect(conflict.status).toBe('conflict')
    expect(store.items[0]?.enabled).toBe(false)
    expect(store.isExtensionDirty('third.demo')).toBe(true)
    expect(store.assetVersionMap['third.demo']).toBeUndefined()

    // 2. 确认覆盖后更新列表为启用、清脏、递增资产版本
    const imported = await store.importPackage('/tmp/demo.zip', true, 'third.demo')
    expect(imported.status).toBe('imported')
    expect(store.items[0]?.enabled).toBe(true)
    expect(store.items[0]?.manifest.description).toBe('v1-patched')
    expect(store.isExtensionDirty('third.demo')).toBe(false)
    const versionAfterLocal = store.assetVersionMap['third.demo']
    expect(versionAfterLocal).toBeTruthy()
    expect(store.getAssetVersion('third.demo', '1.0.0')).toBe(`1.0.0-${versionAfterLocal}`)

    // 3. 紧随其后的同一次 imported 事件不得二次递增资产版本（避免双重载）
    listenerBox.current?.({
      action: 'imported',
      revision: 10,
      payload: { id: 'third.demo', overwritten: true, enabled: true }
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(store.assetVersionMap['third.demo']).toBe(versionAfterLocal)

    // 4. 外部窗口触发的 imported 事件：等待 refresh 完成后再递增资产版本
    listenerBox.current?.({
      action: 'imported',
      revision: 11,
      payload: { id: 'third.demo', overwritten: true, enabled: true }
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(store.assetVersionMap['third.demo']).not.toBe(versionAfterLocal)

    unbind()
  })

  it('expires stale local import dedupe token so later external imported events still bump asset version', async () => {
    vi.useFakeTimers()
    try {
      const listenerBox: { current: ((event: ExtensionEvent) => void) | null } = { current: null }
      const ext = makeExt({
        id: 'third.stale',
        source: 'third-party',
        enabled: true,
        manifest: {
          schemaVersion: 1,
          id: 'third.stale',
          name: 'Stale',
          version: '1.0.0',
          description: 'v1',
          connectivity: 'offline'
        }
      })

      const rt = makeRuntime({
        list: vi.fn<(...args: any[]) => any>(async () => [{ ...ext }]),
        importPackage: vi.fn<ExtensionsRuntime['importPackage']>(async () => ({
          status: 'imported',
          extension: ext,
          overwritten: false
        })),
        onEvent: listener => {
          listenerBox.current = listener
          return () => {
            listenerBox.current = null
          }
        }
      })

      const store = useExtensionsStore()
      store.setRuntimeForTest(rt)
      const unbind = store.bindEvents()
      await store.ensureLoaded()

      await store.importPackage('/tmp/stale.zip', false)
      const versionAfterLocal = store.assetVersionMap['third.stale']
      expect(versionAfterLocal).toBeTruthy()

      // Simulate dropped local imported event: advance past dedupe TTL
      vi.advanceTimersByTime(11_000)

      // Later external imported event must not be suppressed
      listenerBox.current?.({
        action: 'imported',
        revision: 20,
        payload: { id: 'third.stale', overwritten: true, enabled: true }
      })
      await Promise.resolve()
      await Promise.resolve()
      expect(store.assetVersionMap['third.stale']).not.toBe(versionAfterLocal)

      unbind()
    } finally {
      vi.useRealTimers()
    }
  })
})
