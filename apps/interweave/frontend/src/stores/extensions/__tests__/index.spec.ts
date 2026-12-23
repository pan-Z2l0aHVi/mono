import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import type { ExtensionEvent, ExtensionsRuntime, ExtensionState } from '@/services/extensions'
import { extractNormalizedExtension, resolvePreviewExtension, useExtensionsStore } from '@/stores/extensions'

function makeExt(overrides: Partial<ExtensionState> & { id: string }): ExtensionState {
  return {
    manifest: {
      schemaVersion: 1,
      id: overrides.id,
      name: overrides.manifest?.name ?? overrides.id,
      version: '0.1.0',
      description: 'desc',
      connectivity: overrides.manifest?.connectivity ?? 'offline',
      frontend: overrides.manifest?.frontend ?? {
        preview: { entry: './frontend/dist/preview.js', arg1: ['.txt', '.log', '.srt'] }
      }
    },
    source: overrides.source ?? 'builtin',
    enabled: overrides.enabled ?? true
  }
}

describe('extractNormalizedExtension & resolvePreviewExtension', () => {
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
})

describe('useExtensionsStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('loads extensions, toggles enabled state, and applies monotonic events', async () => {
    const listenerBox: { current: ((event: ExtensionEvent) => void) | null } = { current: null }
    const items = [makeExt({ id: 'builtin.document-editor', enabled: false })]
    const setEnabledMock = vi.fn<(...args: any[]) => any>(async () => {})
    const rt: ExtensionsRuntime = {
      isAvailable: true,
      list: vi.fn<(...args: any[]) => any>(async () => items.map(i => ({ ...i }))),
      setEnabled: setEnabledMock,
      invoke: vi.fn<(...args: any[]) => any>(),
      readResourceText: vi.fn<(...args: any[]) => any>(),
      writeResourceText: vi.fn<(...args: any[]) => any>(),
      onEvent: listener => {
        listenerBox.current = listener
        return () => {
          listenerBox.current = null
        }
      },
      loadModule: vi.fn<(...args: any[]) => any>()
    }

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
})
