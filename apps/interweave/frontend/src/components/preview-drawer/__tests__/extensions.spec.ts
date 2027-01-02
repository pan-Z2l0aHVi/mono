import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import PreviewDrawer from '@/components/preview-drawer/index.vue'
import {
  EXTENSION_THEME_TOKENS,
  type ExtensionEvent,
  type ExtensionHost,
  type ExtensionsRuntime,
  type ExtensionState
} from '@/services/extensions'
import { PLACEHOLDER_SNAPSHOT } from '@/services/settings'
import { useExtensionsStore } from '@/stores/extensions'
import type { ResourceView } from '@/stores/library'
import { useSettingsStore } from '@/stores/settings'

function makeMarkdownResource(): ResourceView {
  return fromPartial<ResourceView>({
    id: 'res-md-1',
    title: 'readme.txt',
    kind: 'document' as ResourceView['kind'],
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
        type: 'file',
        location: '/tmp/readme.txt',
        available: true,
        isPreferred: true,
        orderIndex: 0,
        mediaUrl: '/media/readme.txt',
        thumbnailUrl: '',
        width: 0,
        height: 0,
        durationMs: 0
      }
    ]
  })
}

function makeBuiltinDocEditor(enabled: boolean, installed = enabled): ExtensionState {
  return {
    manifest: {
      schemaVersion: 1,
      id: 'builtin.text-editor',
      version: '0.1.0',
      locales: {
        'zh-CN': {
          name: '文档编辑',
          description: '在预览中直接编辑纯文本与 Markdown 文档'
        }
      },
      connectivity: 'offline',
      frontend: {
        preview: {
          entry: 'dist/index.mjs',
          fileExtensions: ['.txt', '.log', '.csv']
        }
      }
    },
    source: 'builtin',
    installed,
    enabled
  }
}

function makeRuntime(overrides: Partial<ExtensionsRuntime> = {}): ExtensionsRuntime {
  return {
    isAvailable: true,
    list: vi.fn<(...args: any[]) => any>(async () => [makeBuiltinDocEditor(true)]),
    setEnabled: vi.fn<(...args: any[]) => any>(async () => {}),
    installBuiltin: vi.fn<(...args: any[]) => any>(),
    checkUpdates: vi.fn<(...args: any[]) => any>(async () => []),
    updateBuiltin: vi.fn<(...args: any[]) => any>(),
    uninstall: vi.fn<(...args: any[]) => any>(async () => {}),
    chooseExtensionPackages: vi.fn<(...args: any[]) => any>(async () => []),
    importPackage: vi.fn<(...args: any[]) => any>(),
    invoke: vi.fn<(...args: any[]) => any>(),
    readResourceText: vi.fn<(...args: any[]) => any>(),
    writeResourceText: vi.fn<(...args: any[]) => any>(),
    onEvent: () => () => {},
    loadModule: vi.fn<(...args: any[]) => any>(),
    ...overrides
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
    const runtime = makeRuntime({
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
    })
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

    const runtime = makeRuntime({
      loadModule: vi.fn<(...args: any[]) => any>(async () => {
        throw new Error('module load failed')
      })
    })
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

  it('keeps unsaved edits in read-only salvage mode without remounting when extension is uninstalled', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()

    let backendList: ExtensionState[] = [makeBuiltinDocEditor(true, true)]
    const listenerBox: { current: ((event: ExtensionEvent) => void) | null } = { current: null }
    let mountCount = 0
    const editorHandle: { edit: ((nextText: string) => void) | null } = { edit: null }

    const runtime = makeRuntime({
      list: vi.fn<(...args: any[]) => any>(async () => backendList.map(i => ({ ...i }))),
      uninstall: vi.fn<(...args: any[]) => any>(async () => {
        backendList = [makeBuiltinDocEditor(false, false)]
      }),
      onEvent: listener => {
        listenerBox.current = listener
        return () => {
          listenerBox.current = null
        }
      },
      loadModule: vi.fn<(...args: any[]) => any>(async () => ({
        mount(el: HTMLElement, host: { setDirty: (dirty: boolean) => void }) {
          mountCount += 1
          const div = document.createElement('div')
          div.dataset.draft = 'initial'
          el.appendChild(div)
          editorHandle.edit = text => {
            div.dataset.draft = text
            host.setDirty(true)
          }
          return () => {
            editorHandle.edit = null
            div.remove()
          }
        }
      }))
    })

    store.setRuntimeForTest(runtime)
    const unbind = store.bindEvents()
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

    expect(mountCount).toBe(1)
    editorHandle.edit?.('unsaved draft before uninstall')
    await flush()
    expect(store.isExtensionDirty('builtin.text-editor')).toBe(true)

    // 卸载扩展并触发后端 uninstalled 事件：编辑器不得重新挂载，草稿保留
    await store.uninstall('builtin.text-editor')
    listenerBox.current?.({
      action: 'uninstalled',
      revision: 3,
      payload: { id: 'builtin.text-editor', source: 'builtin' }
    })
    await flush()

    expect(mountCount).toBe(1)
    expect(container.querySelector('[data-draft]')?.getAttribute('data-draft')).toBe('unsaved draft before uninstall')
    expect(store.isExtensionDirty('builtin.text-editor')).toBe(true)

    unbind()
    app.unmount()
  })

  it('guards dirty edits on resource switch and parent-driven close with real v-model round-trip', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()

    let mountCount = 0
    const editorHandle: { edit: ((nextText: string) => void) | null } = { edit: null }
    const runtime = makeRuntime({
      loadModule: vi.fn<(...args: any[]) => any>(async () => ({
        mount(el: HTMLElement, host: { context: { resource?: { id: string } }; setDirty: (dirty: boolean) => void }) {
          mountCount += 1
          let activeId = host.context.resource?.id ?? ''
          // 模拟真实编辑器：每次 mount 或切换到新资源都会按磁盘内容覆盖本地草稿
          let localDraft = `disk:${activeId}`
          const box = document.createElement('div')
          box.setAttribute('data-active-res', activeId)
          box.setAttribute('data-draft', localDraft)
          el.appendChild(box)
          editorHandle.edit = nextText => {
            localDraft = nextText
            box.setAttribute('data-draft', localDraft)
            host.setDirty(true)
          }
          return {
            update(nextHost: { context: { resource?: { id: string } } }) {
              const nextId = nextHost.context.resource?.id ?? ''
              if (nextId !== activeId) {
                activeId = nextId
                localDraft = `disk:${activeId}`
                box.setAttribute('data-active-res', activeId)
                box.setAttribute('data-draft', localDraft)
              }
            },
            unmount() {
              editorHandle.edit = null
              box.remove()
            }
          }
        }
      }))
    })
    store.setRuntimeForTest(runtime)
    await store.ensureLoaded()

    const resA = makeMarkdownResource()
    const resB: ResourceView = {
      ...makeMarkdownResource(),
      id: 'res-md-2',
      title: 'other.txt',
      sources: [{ ...makeMarkdownResource().sources[0]!, id: 'src-md-2', location: '/tmp/other.txt' }]
    }
    const currentResource = ref<ResourceView | null>(resA)
    const isOpen = ref(true)
    const onUpdateOpen = vi.fn<(v: boolean) => void>(v => {
      isOpen.value = v
    })
    const onUpdateResource = vi.fn<(r: ResourceView | null) => void>(r => {
      currentResource.value = r
    })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: isOpen.value,
          resource: currentResource.value,
          mobile: false,
          openExternal: async () => {},
          extensionsRuntime: runtime,
          'onUpdate:open': onUpdateOpen,
          'onUpdate:resource': onUpdateResource
        })
    })
    app.use(pinia)
    app.mount(container)
    await flush()

    expect(mountCount).toBe(1)
    expect(container.querySelector('[data-active-res="res-md-1"]')?.getAttribute('data-draft')).toBe('disk:res-md-1')

    // 模拟用户在编辑器内产生未保存草稿
    editorHandle.edit?.('unsaved user draft')
    await flush()
    expect(store.isExtensionDirty('builtin.text-editor')).toBe(true)
    expect(container.querySelector('[data-active-res="res-md-1"]')?.getAttribute('data-draft')).toBe(
      'unsaved user draft'
    )

    // 1. 取消切换资源：保留原资源草稿且不重新挂载，并通知父级回退资源
    currentResource.value = resB
    await flush()
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(onUpdateResource).toHaveBeenCalledWith(resA)
    expect((currentResource.value as ResourceView | null)?.id).toBe('res-md-1')
    expect(mountCount).toBe(1)
    expect(container.querySelector('[data-active-res="res-md-1"]')?.getAttribute('data-draft')).toBe(
      'unsaved user draft'
    )

    // 2. 取消父级直接关闭抽屉（真实 v-model 回写 open=true）：抽屉不卸载、草稿与脏状态均保留
    isOpen.value = false
    await flush()
    expect(confirmSpy).toHaveBeenCalledTimes(2)
    expect(onUpdateOpen).toHaveBeenCalledWith(true)
    expect(isOpen.value).toBe(true)
    expect(mountCount).toBe(1)
    expect(store.isExtensionDirty('builtin.text-editor')).toBe(true)
    expect(container.querySelector('[data-active-res="res-md-1"]')?.getAttribute('data-draft')).toBe(
      'unsaved user draft'
    )

    // 3. 父级同 tick 同时置 open=false 且清空 resource：仅弹一次确认框，取消后两者同时回退且草稿完好
    isOpen.value = false
    currentResource.value = null
    await flush()
    expect(confirmSpy).toHaveBeenCalledTimes(3)
    expect(isOpen.value).toBe(true)
    expect((currentResource.value as ResourceView | null)?.id).toBe('res-md-1')
    expect(mountCount).toBe(1)
    expect(container.querySelector('[data-active-res="res-md-1"]')?.getAttribute('data-draft')).toBe(
      'unsaved user draft'
    )

    // 4. 确认切换资源：放行并切换到新资源，草稿被新资源磁盘内容覆盖
    confirmSpy.mockReturnValue(true)
    currentResource.value = resB
    await flush()
    expect(container.querySelector('[data-active-res="res-md-2"]')?.getAttribute('data-draft')).toBe('disk:res-md-2')
    expect(store.isExtensionDirty('builtin.text-editor')).toBe(false)

    app.unmount()
  })

  it('does not take over Markdown files and flushes pending auto-save cleanly before closing without confirm', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()

    const flushSpy = vi.fn<() => Promise<void>>(async () => {})
    const runtime = makeRuntime({
      loadModule: vi.fn<(...args: any[]) => any>(async () => ({
        default: {
          props: { host: { type: Object, required: true } },
          setup(props: { host: { setDirty: (d: boolean) => void } }, { expose }: { expose: (v: unknown) => void }) {
            props.host.setDirty(true)
            expose({
              async flush() {
                await flushSpy()
                props.host.setDirty(false)
              }
            })
            return () => h('div', { 'data-flushable-editor': 'true' }, 'flushable')
          }
        }
      }))
    })
    store.setRuntimeForTest(runtime)
    await store.ensureLoaded()

    // 1. Markdown 文件不被纯文本编辑扩展接管
    const mdResource: ResourceView = {
      ...makeMarkdownResource(),
      id: 'res-real-md',
      title: 'guide.md',
      sources: [{ ...makeMarkdownResource().sources[0]!, id: 'src-real-md', location: '/tmp/guide.md' }]
    }
    const currentRes = ref<ResourceView | null>(mdResource)
    const isOpen = ref(true)
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: isOpen.value,
          resource: currentRes.value,
          mobile: false,
          openExternal: async () => {},
          extensionsRuntime: runtime,
          'onUpdate:open': (v: boolean) => {
            isOpen.value = v
          },
          'onUpdate:resource': (r: ResourceView | null) => {
            currentRes.value = r
          }
        })
    })
    app.use(pinia)
    app.mount(container)
    await flush()
    expect(container.querySelector('[data-extension-id="builtin.text-editor"]')).toBeNull()

    // 2. 切到 .txt 文件后扩展接管；关闭抽屉前自动 flush 成功后无确认弹窗
    currentRes.value = makeMarkdownResource()
    await flush()
    expect(container.querySelector('[data-flushable-editor="true"]')).not.toBeNull()
    expect(store.isExtensionDirty('builtin.text-editor')).toBe(true)

    isOpen.value = false
    await flush()
    expect(flushSpy).toHaveBeenCalledTimes(1)
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(isOpen.value).toBe(false)
    app.unmount()
  })

  it('exposes host.ui.theme reactively (default and custom accent) and calls update(nextHost) without remounting', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()
    const settingsStore = useSettingsStore()

    const capturedHosts: ExtensionHost[] = []
    let mountCount = 0
    const draftValue = 'unsaved-local-draft'

    const runtime = makeRuntime({
      loadModule: vi.fn<(...args: any[]) => any>(async () => ({
        mount(el: HTMLElement, host: ExtensionHost) {
          mountCount += 1
          capturedHosts.push(host)
          const div = document.createElement('div')
          div.dataset.draft = draftValue
          el.appendChild(div)
          return {
            update(nextHost: ExtensionHost) {
              capturedHosts.push(nextHost)
            },
            unmount() {
              div.remove()
            }
          }
        }
      }))
    })
    store.setRuntimeForTest(runtime)
    await store.ensureLoaded()

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: true,
          mobile: false,
          resource: makeMarkdownResource(),
          extensionsRuntime: runtime,
          openExternal: async () => {}
        })
    })
    app.use(pinia)
    app.mount(container)
    await flush()

    expect(mountCount).toBe(1)
    expect(capturedHosts.length).toBeGreaterThanOrEqual(1)
    const initialTheme = capturedHosts[0]!.ui.theme
    expect(initialTheme.appearance).toBe('system')
    expect(initialTheme.accent).toBe('')
    expect(initialTheme.onAccent).toBe('')
    expect(initialTheme.reducedMotion).toBe(false)
    expect(initialTheme.tokens).toEqual(EXTENSION_THEME_TOKENS)

    // 切换为深色外观 + 自定义强调色，应通过 update(nextHost) 透传且不重挂载
    settingsStore.applySnapshot({
      ...PLACEHOLDER_SNAPSHOT,
      appearance: 'dark',
      accent: '#ff3b30',
      reducedMotion: true,
      presets: [{ label: 'Red', value: '#ff3b30', onAccent: '#ffffff' }]
    })
    await flush()

    expect(mountCount).toBe(1)
    const updatedTheme = capturedHosts[capturedHosts.length - 1]!.ui.theme
    expect(updatedTheme.appearance).toBe('dark')
    expect(updatedTheme.accent).toBe('#ff3b30')
    expect(updatedTheme.onAccent).toBe('#ffffff')
    expect(updatedTheme.reducedMotion).toBe(true)
    expect(updatedTheme.tokens.accent).toBe('var(--wui-color-accent)')
    expect(container.querySelector('[data-draft]')?.getAttribute('data-draft')).toBe(draftValue)

    app.unmount()
  })

  it('propagates readOnly from readResourceText, converges on runtime EXTENSION_READ_ONLY_FILE, and ignores stale readText responses', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()

    let resolveSlowRead: ((doc: any) => void) | null = null
    let readCount = 0
    const writeResourceText = vi.fn<ExtensionsRuntime['writeResourceText']>(async () => {
      throw new Error('EXTENSION_READ_ONLY_FILE: file is read-only')
    })
    const latestHost: { current: ExtensionHost | null } = { current: null }

    const runtime = makeRuntime({
      readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(async resourceId => {
        readCount += 1
        if (resourceId === 'res-ro') {
          return { content: 'locked', revision: 'r1', lineEnding: '\n', hasBOM: false, readOnly: true }
        }
        if (resourceId === 'res-slow-ro') {
          return new Promise(resolve => {
            resolveSlowRead = resolve
          })
        }
        return { content: 'writable', revision: 'r2', lineEnding: '\n', hasBOM: false, readOnly: false }
      }),
      writeResourceText,
      loadModule: vi.fn<(...args: any[]) => any>(async () => ({
        mount(el: HTMLElement, host: ExtensionHost) {
          latestHost.current = host
          const marker = document.createElement('div')
          marker.dataset.readonly = String(Boolean(host.readonly))
          el.appendChild(marker)
          return {
            update(nextHost: ExtensionHost) {
              latestHost.current = nextHost
              marker.dataset.readonly = String(Boolean(nextHost.readonly))
            },
            unmount() {
              marker.remove()
            }
          }
        }
      }))
    })
    store.setRuntimeForTest(runtime)
    await store.ensureLoaded()

    const currentRes = ref<ResourceView>({ ...makeMarkdownResource(), id: 'res-ro' })
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: true,
          mobile: false,
          resource: currentRes.value,
          extensionsRuntime: runtime,
          openExternal: async () => {}
        })
    })
    app.use(pinia)
    app.mount(container)
    await flush()

    // 1. readResourceText returns readOnly=true -> host.readonly flips true & writeText is blocked locally
    const doc = await latestHost.current!.fs.readText('res-ro')
    await flush()
    expect(doc.readOnly).toBe(true)
    expect(latestHost.current!.readonly).toBe(true)
    await expect(latestHost.current!.fs.writeText('res-ro', 'x', 'r1')).rejects.toThrow('EXTENSION_READ_ONLY_FILE')
    expect(writeResourceText).not.toHaveBeenCalled()

    // 2. Switch to writable resource -> readonly resets to false; runtime write rejection flips readonly back to true
    currentRes.value = { ...makeMarkdownResource(), id: 'res-rw' }
    await flush()
    expect(latestHost.current!.readonly).toBe(false)
    await expect(latestHost.current!.fs.writeText('res-rw', 'x', 'r2')).rejects.toThrow('EXTENSION_READ_ONLY_FILE')
    await flush()
    expect(writeResourceText).toHaveBeenCalledTimes(1)
    expect(latestHost.current!.readonly).toBe(true)

    // 3. Stale readText resolving after resource switch must NOT pollute new resource's readonly state
    currentRes.value = { ...makeMarkdownResource(), id: 'res-slow-ro' }
    await flush()
    const slowReadPromise = latestHost.current!.fs.readText('res-slow-ro')
    expect(readCount).toBeGreaterThanOrEqual(2)
    currentRes.value = { ...makeMarkdownResource(), id: 'res-fresh-rw' }
    await flush()
    resolveSlowRead!({ content: 'stale', revision: 'r-stale', lineEnding: '\n', hasBOM: false, readOnly: true })
    await slowReadPromise
    await flush()
    expect(latestHost.current!.readonly).toBe(false)

    app.unmount()
  })

  it('falls back to readResourceText on HTTP 403, renders 0-byte empty state and inactive extension banner, and never masks 512KB / UTF-8 errors', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('Forbidden', { status: 403 }))
    vi.stubGlobal('fetch', fetchMock)

    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()

    const disabledExt: ExtensionState = {
      manifest: {
        schemaVersion: 1,
        id: 'builtin.document-editor',
        version: '0.1.0',
        locales: { en: { name: 'Text Editor', description: 'Plain text' } },
        connectivity: 'offline',
        frontend: { preview: { entry: './dist/preview.js', fileExtensions: ['.txt'] } }
      },
      source: 'builtin',
      installed: true,
      enabled: false
    }

    const readResourceText = vi.fn<ExtensionsRuntime['readResourceText']>(async resourceId => {
      if (resourceId === 'res-empty') {
        return { content: '', revision: 'r0', lineEnding: '\n', hasBOM: false }
      }
      if (resourceId === 'res-large') {
        throw new Error('file size exceeds 512KB limit')
      }
      if (resourceId === 'res-utf8') {
        throw new Error('file is not valid UTF-8 text')
      }
      return { content: 'fallback ok', revision: 'r1', lineEnding: '\n', hasBOM: false }
    })

    const runtime = makeRuntime({
      isAvailable: true,
      list: vi.fn<ExtensionsRuntime['list']>(async () => [disabledExt]),
      readResourceText
    })
    store.setRuntimeForTest(runtime)
    await store.ensureLoaded()

    const openExtensionsSpy = vi.fn<() => void>()
    const currentRes = ref<ResourceView>({ ...makeMarkdownResource(), id: 'res-empty' })
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: true,
          mobile: false,
          resource: currentRes.value,
          extensionsRuntime: runtime,
          openExternal: async () => {},
          onOpenExtensions: openExtensionsSpy
        })
    })
    app.use(pinia)
    app.mount(container)
    await flush()

    // 1. 0-byte empty file via fallback shows banner + soft empty document state
    expect(container.querySelector('[data-inactive-extension-banner]')?.textContent).toContain('对应的预览扩展未启用')
    expect(container.querySelector('[data-empty-document-state]')?.textContent?.trim()).toBe('空文件')
    const openExtBtn = container.querySelector<HTMLElement>('[data-action="open-extensions"]')
    expect(openExtBtn).not.toBeNull()
    openExtBtn!.click()
    expect(openExtensionsSpy).toHaveBeenCalledTimes(1)

    // 2. Fallback error "exceeds 512KB" -> accurate too-large error, NOT extension disabled
    currentRes.value = { ...makeMarkdownResource(), id: 'res-large' }
    await flush()
    expect(container.querySelector('web-ui-empty')?.getAttribute('title')).toBe('文件过大，无法预览')

    // 3. Fallback error "not valid UTF-8" -> accurate encoding error, NOT extension disabled
    currentRes.value = { ...makeMarkdownResource(), id: 'res-utf8' }
    await flush()
    expect(container.querySelector('web-ui-empty')?.getAttribute('title')).toBe('无法解析文本编码')

    app.unmount()
    vi.unstubAllGlobals()
    errorSpy.mockRestore()
  })

  it('does not write back after a failed flush when the user confirms discarding on close', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()

    const readResourceText = vi.fn<ExtensionsRuntime['readResourceText']>(async () => ({
      content: 'original content',
      revision: 'rev-1',
      lineEnding: '\n',
      hasBOM: false
    }))
    const writeResourceText = vi
      .fn<ExtensionsRuntime['writeResourceText']>()
      .mockRejectedValue(new Error('disk temporarily busy'))
    const runtime = makeRuntime({
      list: vi.fn<ExtensionsRuntime['list']>(async () => []),
      readResourceText,
      writeResourceText
    })
    store.setRuntimeForTest(runtime)
    await store.ensureLoaded()

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: true,
          mobile: false,
          resource: makeMarkdownResource(),
          extensionsRuntime: runtime,
          openExternal: async () => {}
        })
    })
    app.use(pinia)
    app.mount(container)
    await flush()
    await vi.waitFor(() => {
      expect(container!.querySelector<HTMLTextAreaElement>('[data-preview-raw-editor] textarea')).not.toBeNull()
    })

    const textarea = container.querySelector<HTMLTextAreaElement>('[data-preview-raw-editor] textarea')!
    textarea.value = 'discarded draft'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()

    const drawer = container.querySelector('web-ui-drawer')!
    drawer.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
    await flush()
    await flush()

    expect(confirmSpy).toHaveBeenCalled()
    expect(writeResourceText).toHaveBeenCalledTimes(1)
    app.unmount()
    confirmSpy.mockRestore()
  })
})
