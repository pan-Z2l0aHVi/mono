import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import PreviewDrawer from '@/components/preview-drawer/index.vue'
import type { ExtensionsRuntime, ExtensionState } from '@/services/extensions'
import { useExtensionsStore } from '@/stores/extensions'
import type { ResourceView } from '@/stores/library'

function makeMarkdownResource(): ResourceView {
  return {
    id: 'res-md-1',
    title: 'readme.md',
    kind: 'document',
    note: '',
    available: true,
    manual: true,
    sizeBytes: 120,
    createdAt: 1,
    updatedAt: 1,
    tags: [],
    sources: [
      {
        id: 'src-md-1',
        resourceId: 'res-md-1',
        type: 'file',
        location: '/tmp/readme.md',
        available: true,
        isPreferred: true,
        orderIndex: 0,
        mediaUrl: '/media/readme.md',
        thumbnailUrl: '',
        width: 0,
        height: 0,
        durationMs: 0,
        createdAt: 1,
        updatedAt: 1
      }
    ]
  } as unknown as ResourceView
}

function makeBuiltinDocEditor(enabled: boolean): ExtensionState {
  return {
    manifest: {
      schemaVersion: 1,
      id: 'builtin.document-editor',
      name: '文档编辑',
      version: '0.1.0',
      description: '在预览中直接编辑纯文本与 Markdown 文档',
      connectivity: 'offline',
      frontend: {
        preview: {
          entry: './frontend/dist/preview.js',
          arg1: ['.md', '.txt']
        }
      }
    },
    source: 'builtin',
    enabled
  }
}

async function flush() {
  await Promise.resolve()
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await nextTick()
}

let container: HTMLElement | null = null

afterEach(() => {
  container?.remove()
  container = null
  vi.restoreAllMocks()
})

describe('PreviewDrawer extension preview slot', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('takes over preview when enabled extension matches and guards dirty close', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()

    const dirtySetterBox: { current: ((dirty: boolean) => void) | null } = { current: null }
    const runtime: ExtensionsRuntime = {
      isAvailable: true,
      list: vi.fn<(...args: any[]) => any>(async () => [makeBuiltinDocEditor(true)]),
      setEnabled: vi.fn<(...args: any[]) => any>(async () => {}),
      invoke: vi.fn<(...args: any[]) => any>(),
      readResourceText: vi.fn<(...args: any[]) => any>(),
      writeResourceText: vi.fn<(...args: any[]) => any>(),
      onEvent: () => () => {},
      loadModule: vi.fn<(...args: any[]) => any>(async () => ({
        mount(el: HTMLElement, host: { setDirty: (dirty: boolean) => void }) {
          dirtySetterBox.current = host.setDirty
          const div = document.createElement('div')
          div.dataset.testEditor = 'active'
          div.textContent = 'Extension Editor Active'
          el.appendChild(div)
          return () => div.remove()
        }
      }))
    }
    store.setRuntimeForTest(runtime)
    await store.ensureLoaded()

    const onUpdateOpen = vi.fn<(...args: any[]) => any>()
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: true,
          resource: makeMarkdownResource(),
          mobile: false,
          openExternal: async () => {},
          extensionsRuntime: runtime,
          'onUpdate:open': onUpdateOpen
        })
    })
    app.use(pinia)
    app.mount(container)
    await flush()

    expect(container.querySelector('[data-preview-extension-host]')).not.toBeNull()
    expect(container.querySelector('[data-test-editor="active"]')?.textContent).toBe('Extension Editor Active')

    // 标记脏状态后尝试关闭抽屉：用户取消确认时保持打开
    dirtySetterBox.current?.(true)
    await flush()

    const drawer = container.querySelector('web-ui-drawer')!
    drawer.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
    await flush()
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(onUpdateOpen).not.toHaveBeenCalled()

    // 用户确认关闭时放行
    confirmSpy.mockReturnValue(true)
    drawer.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
    await flush()
    expect(onUpdateOpen).toHaveBeenCalledWith(false)

    app.unmount()
  })

  it('falls back to core preview when extension load fails', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()

    const runtime: ExtensionsRuntime = {
      isAvailable: true,
      list: vi.fn<(...args: any[]) => any>(async () => [makeBuiltinDocEditor(true)]),
      setEnabled: vi.fn<(...args: any[]) => any>(async () => {}),
      invoke: vi.fn<(...args: any[]) => any>(),
      readResourceText: vi.fn<(...args: any[]) => any>(),
      writeResourceText: vi.fn<(...args: any[]) => any>(),
      onEvent: () => () => {},
      loadModule: vi.fn<(...args: any[]) => any>(async () => {
        throw new Error('module load failed')
      })
    }
    store.setRuntimeForTest(runtime)
    await store.ensureLoaded()

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: true,
          resource: makeMarkdownResource(),
          mobile: false,
          openExternal: async () => {},
          extensionsRuntime: runtime
        })
    })
    app.use(pinia)
    app.mount(container)
    await flush()

    expect(container.querySelector('[data-preview-extension-host]')).toBeNull()
    app.unmount()
  })
})
