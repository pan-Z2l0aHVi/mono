import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, defineComponent, h, nextTick, shallowRef } from 'vue'

import ExtensionSlot from '@/components/extension-slot/index.vue'
import type { ExtensionHost, ExtensionsRuntime, ExtensionState } from '@/services/extensions'

import * as documentEditorModule from '../../../../../extensions/builtin.document-editor/frontend/preview'

function makeExtensionState(id = 'builtin.document-editor'): ExtensionState {
  return {
    manifest: {
      schemaVersion: 1,
      id,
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
        title: 'note.md',
        path: '/tmp/note.md',
        mediaUrl: '/media/note.md',
        available: true
      }
    },
    fs: {
      readText: vi.fn<(...args: any[]) => any>(async () => ({
        content: '# Hello\n',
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
      confirm: vi.fn<(...args: any[]) => any>(async () => true)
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
    expect(updateSpy).toHaveBeenCalledWith(host2)

    app.unmount()
    expect(unmountSpy).toHaveBeenCalledTimes(1)
  })

  it('supports Vue component default exports', async () => {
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

  it('runs builtin.document-editor read -> edit -> save flow end-to-end', async () => {
    const host = makeHost()
    const runtime = makeRuntime(async () => documentEditorModule)

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(ExtensionSlot, {
          extension: makeExtensionState('builtin.document-editor'),
          slotName: 'preview',
          host,
          runtime
        })
    })
    app.mount(container)
    await flush()

    expect(host.fs.readText).toHaveBeenCalledWith('res-1', 'src-1')
    expect(container.querySelector('pre')?.textContent).toBe('# Hello\n')

    const editBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent === '编辑')
    expect(editBtn).toBeDefined()
    editBtn!.click()
    await flush()

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    textarea.value = '# Updated\n'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()
    expect(host.setDirty).toHaveBeenLastCalledWith(true)

    const saveBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent === '保存')
    expect(saveBtn).toBeDefined()
    saveBtn!.click()
    await flush()

    expect(host.fs.writeText).toHaveBeenCalledWith('res-1', '# Updated\n', 'rev-1', {
      sourceId: 'src-1',
      lineEnding: '\n',
      hasBOM: false
    })
    expect(host.setDirty).toHaveBeenLastCalledWith(false)
    expect(host.ui.toast).toHaveBeenCalledWith('文档已保存', 'success')
    app.unmount()
  })

  it('shows conflict banner and disables save on EXTENSION_REVISION_CONFLICT, then recovers on reload', async () => {
    const host = makeHost()
    const readTextMock = vi
      .fn<(...args: any[]) => any>()
      .mockResolvedValueOnce({ content: '# Initial\n', revision: 'rev-1', lineEnding: '\n', hasBOM: false })
      .mockResolvedValueOnce({ content: '# Latest From Disk\n', revision: 'rev-2', lineEnding: '\n', hasBOM: false })
    host.fs.readText = readTextMock
    host.fs.writeText = vi.fn<(...args: any[]) => any>(async () => {
      throw new Error('EXTENSION_REVISION_CONFLICT: file revision conflict')
    })
    const runtime = makeRuntime(async () => documentEditorModule)

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(ExtensionSlot, {
          extension: makeExtensionState('builtin.document-editor'),
          slotName: 'preview',
          host,
          runtime
        })
    })
    app.mount(container)
    await flush()

    const editBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent === '编辑')!
    editBtn.click()
    await flush()

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    textarea.value = '# Local Edit\n'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()

    const saveBtn = Array.from(container.querySelectorAll('button')).find(
      b => b.textContent === '保存'
    ) as HTMLButtonElement
    saveBtn.click()
    await flush()

    const reloadBtn = Array.from(container.querySelectorAll('button')).find(
      b => b.textContent === '重新加载'
    ) as HTMLButtonElement
    expect(reloadBtn).toBeDefined()
    expect(reloadBtn.closest('[hidden]')).toBeNull()
    expect(saveBtn.disabled).toBe(true)

    reloadBtn.click()
    await flush()

    expect(readTextMock).toHaveBeenCalledTimes(2)
    expect(textarea.value).toBe('# Latest From Disk\n')
    expect(reloadBtn.closest('[hidden]')).not.toBeNull()
    app.unmount()
  })
})
