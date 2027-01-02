import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, defineComponent, h, nextTick, ref, shallowRef } from 'vue'

import ExtensionSlot from '@/components/extension-slot/index.vue'
import {
  EXTENSION_THEME_TOKENS,
  type ExtensionHost,
  type ExtensionsRuntime,
  type ExtensionState
} from '@/services/extensions'
import { useExtensionsStore } from '@/stores/extensions'

function makeExtensionState(id = 'third.test'): ExtensionState {
  return {
    manifest: {
      schemaVersion: 1,
      id,
      version: '0.2.0',
      locales: {
        'zh-CN': {
          name: '测试扩展',
          description: '用于 ExtensionSlot 单测的占位扩展'
        }
      },
      connectivity: 'offline',
      frontend: {
        preview: {
          entry: 'dist/index.mjs',
          fileExtensions: ['.txt', '.text', '.log', '.csv', '.tsv', '.tex', '.srt', '.vtt', '.sub', '.nfo', '.asc']
        }
      }
    },
    source: 'builtin',
    installed: true,
    enabled: true
  }
}

function makeHost(overrides: Partial<ExtensionHost> = {}): ExtensionHost {
  const controller = new AbortController()
  return {
    context: {
      slot: 'preview',
      locale: 'zh-CN',
      resource: {
        id: 'res-1',
        sourceId: 'src-1',
        title: 'notes.txt',
        path: '/tmp/notes.txt',
        mediaUrl: '/media/notes.txt',
        available: true
      }
    },
    fs: {
      readText: vi.fn<(...args: any[]) => any>(async () => ({
        content: 'Initial line\n',
        revision: 'rev-1',
        lineEnding: '\n',
        hasBOM: false
      })),
      writeText: vi.fn<(...args: any[]) => any>(async () => ({
        revision: 'rev-2',
        sizeBytes: 12
      }))
    },
    ui: {
      toast: vi.fn<(...args: any[]) => any>(),
      confirm: vi.fn<(...args: any[]) => any>(async () => true),
      theme: {
        appearance: 'system',
        accent: '',
        onAccent: '',
        reducedMotion: false,
        tokens: EXTENSION_THEME_TOKENS
      }
    },
    invoke: vi.fn<(...args: any[]) => any>(),
    setDirty: vi.fn<(...args: any[]) => any>(),
    onSaved: vi.fn<(...args: any[]) => any>(),
    signal: controller.signal,
    ...overrides
  }
}

function makeRuntime(loader: ExtensionsRuntime['loadModule']): ExtensionsRuntime {
  return {
    isAvailable: true,
    list: vi.fn<(...args: any[]) => any>(async () => []),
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
    loadModule: loader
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
  vi.useRealTimers()
  container?.remove()
  container = null
})

describe('ExtensionSlot', () => {
  it('mounts framework-agnostic mount() function, updates, and unmounts cleanly', async () => {
    const updateSpy = vi.fn<(...args: any[]) => any>()
    const unmountSpy = vi.fn<(...args: any[]) => any>()
    const runtime = makeRuntime(async () => ({
      mount(el) {
        const p = document.createElement('p')
        p.textContent = 'mounted-native'
        el.appendChild(p)
        return { update: updateSpy, unmount: unmountSpy }
      }
    }))

    const hostRef = shallowRef(makeHost())
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(ExtensionSlot, {
          extension: makeExtensionState(),
          slotName: 'preview',
          host: hostRef.value,
          runtime
        })
    })
    app.mount(container)
    await flush()
    expect(container.textContent).toContain('mounted-native')

    const host2 = makeHost()
    hostRef.value = host2
    await flush()
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        context: host2.context,
        ui: expect.objectContaining({ reportError: expect.any(Function) })
      })
    )

    app.unmount()
    expect(unmountSpy).toHaveBeenCalledTimes(1)
  })

  it('forwards host.onEvent unchanged to both imperative mount() and Vue component extensions', async () => {
    const onEventSpy = vi.fn<NonNullable<ExtensionHost['onEvent']>>(() => () => {})
    const makeSettingsExtState = (id: string): ExtensionState => ({
      ...makeExtensionState(id),
      manifest: {
        ...makeExtensionState(id).manifest,
        frontend: {
          settings: {
            entry: 'dist/settings.mjs',
            section: 'library'
          }
        }
      }
    })
    let capturedImperativeOnEvent: ExtensionHost['onEvent']
    const imperativeRuntime = makeRuntime(async () => ({
      mount(_el, host) {
        capturedImperativeOnEvent = host.onEvent
        return () => {}
      }
    }))

    container = document.createElement('div')
    document.body.appendChild(container)
    const app1 = createApp({
      render: () =>
        h(ExtensionSlot, {
          extension: makeSettingsExtState('third.imperative-evt'),
          slotName: 'settings',
          host: makeHost({ onEvent: onEventSpy }),
          runtime: imperativeRuntime
        })
    })
    app1.mount(container)
    await flush()
    expect(capturedImperativeOnEvent).toBe(onEventSpy)
    app1.unmount()

    let capturedVueOnEvent: ExtensionHost['onEvent']
    const VueExt = defineComponent({
      props: { host: { type: Object, required: true } },
      setup(props) {
        capturedVueOnEvent = (props.host as ExtensionHost).onEvent
        return () => h('div', 'vue-evt')
      }
    })
    const vueRuntime = makeRuntime(async () => ({ default: VueExt }))
    const app2 = createApp({
      render: () =>
        h(ExtensionSlot, {
          extension: makeSettingsExtState('third.vue-evt'),
          slotName: 'settings',
          host: makeHost({ onEvent: onEventSpy }),
          runtime: vueRuntime
        })
    })
    app2.mount(container)
    await flush()
    expect(capturedVueOnEvent).toBe(onEventSpy)
    app2.unmount()
  })
  it('calls mountHandle.flush() and guards host.ui.reportError() by active mount session', async () => {
    const flushSpy = vi.fn<() => Promise<void>>(async () => {})
    let capturedReportError: ((err: unknown) => void) | undefined
    const runtime = makeRuntime(async () => ({
      mount(_el, host) {
        capturedReportError = host.ui.reportError
        return {
          unmount() {},
          flush: flushSpy
        }
      }
    }))

    const errorSpy = vi.fn<(err: unknown) => void>()
    const slotRef = ref<{ flush?: () => Promise<void> } | null>(null)
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(ExtensionSlot, {
          ref: slotRef,
          extension: makeExtensionState('third.imperative'),
          slotName: 'preview',
          host: makeHost(),
          runtime,
          onError: errorSpy
        })
    })
    app.mount(container)
    await flush()

    await slotRef.value?.flush?.()
    expect(flushSpy).toHaveBeenCalledTimes(1)

    expect(typeof capturedReportError).toBe('function')
    capturedReportError?.(new Error('async boom'))
    expect(errorSpy).toHaveBeenCalledTimes(1)

    // After unmount, stale reportError calls must be ignored
    app.unmount()
    capturedReportError?.(new Error('stale boom'))
    expect(errorSpy).toHaveBeenCalledTimes(1)
  })

  it('supports Vue component default exports and captures runtime render errors', async () => {
    const VueExt = defineComponent({
      props: { host: { type: Object, required: true } },
      setup(props) {
        return () => h('div', { 'data-vue-ext': 'true' }, `slot:${(props.host as ExtensionHost).context.slot}`)
      }
    })
    const runtime = makeRuntime(async () => ({ default: VueExt }))

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(ExtensionSlot, {
          extension: makeExtensionState('third.vue'),
          slotName: 'preview',
          host: makeHost(),
          runtime
        })
    })
    app.mount(container)
    await flush()
    expect(container.querySelector('[data-vue-ext="true"]')?.textContent).toBe('slot:preview')
    app.unmount()

    const BrokenExt = defineComponent({
      props: { host: { type: Object, required: true } },
      setup() {
        throw new Error('boom in setup')
      }
    })
    const onError = vi.fn<(...args: any[]) => any>()
    const brokenRuntime = makeRuntime(async () => ({ default: BrokenExt }))
    container = document.createElement('div')
    document.body.appendChild(container)
    const app2 = createApp({
      render: () =>
        h(ExtensionSlot, {
          extension: makeExtensionState('third.broken'),
          slotName: 'preview',
          host: makeHost(),
          runtime: brokenRuntime,
          onError
        })
    })
    app2.mount(container)
    await flush()
    expect(onError).toHaveBeenCalledTimes(1)
    app2.unmount()
  })

  it('loads builtin.code-editor via dynamic ESM runtime.loadModule and exposes flush()', async () => {
    const flushSpy = vi.fn<() => Promise<void>>(async () => {})
    const host = makeHost({
      context: {
        slot: 'preview',
        locale: 'zh-CN',
        resource: {
          id: 'res-code-1',
          sourceId: 'src-code-1',
          title: 'index.ts',
          path: '/tmp/index.ts',
          mediaUrl: '/media/index.ts',
          available: true
        }
      }
    })
    const loadModule = vi.fn<ExtensionsRuntime['loadModule']>(async () => ({
      default: defineComponent({
        props: { host: { type: Object, required: true } },
        setup(props, { expose }) {
          void (props.host as ExtensionHost).fs.readText('res-code-1', 'src-code-1')
          expose({ flush: flushSpy })
          return () => h('div', { class: 'cm-editor' }, 'code-editor-esm')
        }
      })
    }))
    const runtime = makeRuntime(loadModule)
    const slotRef = ref<InstanceType<typeof ExtensionSlot> | null>(null)
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(ExtensionSlot, {
          ref: slotRef,
          extension: makeExtensionState('builtin.code-editor'),
          slotName: 'preview',
          host,
          runtime
        })
    })
    app.mount(container)
    await flush()
    await vi.waitFor(() => {
      expect(container!.querySelector('[data-extension-id="builtin.code-editor"] .cm-editor')).not.toBeNull()
    })
    expect(loadModule).toHaveBeenCalledWith('builtin.code-editor', 'dist/index.mjs', '0.2.0')
    await (slotRef.value as { flush?: () => Promise<void> } | null)?.flush?.()
    expect(flushSpy).toHaveBeenCalledTimes(1)
    expect(host.fs.readText).toHaveBeenCalledWith('res-code-1', 'src-code-1')
    app.unmount()
  })

  it('emits error when module fails to load', async () => {
    const onError = vi.fn<(...args: any[]) => any>()
    const runtime = makeRuntime(async () => {
      throw new Error('network failed')
    })

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(ExtensionSlot, {
          extension: makeExtensionState(),
          slotName: 'preview',
          host: makeHost(),
          runtime,
          onError
        })
    })
    app.mount(container)
    await flush()
    expect(onError).toHaveBeenCalledTimes(1)
    app.unmount()
  })

  it('reloads module with cache-busted version when store bumps assetVersionMap after overwrite', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useExtensionsStore()

    const loadModule = vi.fn<ExtensionsRuntime['loadModule']>(async (_id, _entry, version) => ({
      mount(el) {
        const div = document.createElement('div')
        div.dataset.loadedVersion = version ?? ''
        el.appendChild(div)
        return () => div.remove()
      }
    }))
    const ext = makeExtensionState('third.reloadable')
    const runtime = makeRuntime(loadModule)
    runtime.importPackage = vi.fn<ExtensionsRuntime['importPackage']>(async () => ({
      status: 'imported',
      extension: ext,
      overwritten: true
    }))
    store.setRuntimeForTest(runtime)

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(ExtensionSlot, {
          extension: ext,
          slotName: 'preview',
          host: makeHost(),
          runtime
        })
    })
    app.use(pinia)
    app.mount(container)
    await flush()

    expect(loadModule).toHaveBeenCalledTimes(1)
    expect(loadModule).toHaveBeenLastCalledWith('third.reloadable', 'dist/index.mjs', '0.2.0')

    await store.importPackage('/tmp/reloadable.zip', true, 'third.reloadable')
    await flush()

    expect(loadModule).toHaveBeenCalledTimes(2)
    expect(loadModule.mock.calls[1]?.[2]).toMatch(/^0\.2\.0-r\d+$/)
    app.unmount()
  })
})

describe('builtin.rich-text-editor dynamic ESM integration', () => {
  it('mounts builtin.rich-text-editor for .md resources via dynamic ESM runtime.loadModule and exposes flush()', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const flushSpy = vi.fn<() => Promise<void>>(async () => {})
    const host = makeHost({
      context: {
        slot: 'preview',
        locale: 'zh-CN',
        resource: {
          id: 'md-1',
          sourceId: 'src-1',
          title: 'doc.md',
          path: '/tmp/doc.md',
          mediaUrl: '/media/doc.md',
          available: true
        }
      },
      fs: {
        readText: vi.fn<(...args: any[]) => any>(async () => ({
          content: '# 富文本测试\n\n正文内容',
          revision: 'rev-md-1',
          lineEnding: '\n',
          hasBOM: false
        })),
        writeText: vi.fn<(...args: any[]) => any>(async () => ({
          revision: 'rev-md-2',
          sizeBytes: 24
        }))
      }
    })
    const extState: ExtensionState = {
      manifest: {
        schemaVersion: 1,
        id: 'builtin.rich-text-editor',
        version: '0.1.0',
        locales: {
          'zh-CN': {
            name: '富文本编辑',
            description: '基于 Lexical Core 的无顶栏 Markdown 富文本编辑器'
          }
        },
        connectivity: 'offline',
        frontend: {
          preview: {
            entry: 'dist/index.mjs',
            fileExtensions: ['.md']
          }
        }
      },
      source: 'builtin',
      installed: true,
      enabled: true
    }
    const loadModule = vi.fn<ExtensionsRuntime['loadModule']>(async () => ({
      default: defineComponent({
        props: { host: { type: Object, required: true } },
        setup(_props, { expose }) {
          expose({ flush: flushSpy })
          return () => h('div', { 'data-testid': 'rich-text-editor-surface' }, '富文本测试')
        }
      })
    }))
    const runtime = makeRuntime(loadModule)

    container = document.createElement('div')
    document.body.appendChild(container)
    const slotRef = ref<{ flush?: () => Promise<void> } | null>(null)
    const app = createApp({
      render: () =>
        h(ExtensionSlot, {
          ref: slotRef,
          extension: extState,
          slotName: 'preview',
          host,
          runtime,
          onError: (err: Error) => {
            throw err
          }
        })
    })
    app.use(pinia)
    app.mount(container)
    await vi.waitFor(() => {
      const surface = container?.querySelector('[data-testid="rich-text-editor-surface"]')
      expect(surface?.textContent).toContain('富文本测试')
    })
    expect(loadModule).toHaveBeenCalledWith('builtin.rich-text-editor', 'dist/index.mjs', '0.1.0')
    expect(typeof slotRef.value?.flush).toBe('function')
    await slotRef.value?.flush?.()
    expect(flushSpy).toHaveBeenCalledTimes(1)
    app.unmount()
  })
})
