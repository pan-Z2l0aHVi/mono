// 预热 CodeMirror 预览扩展的动态导入模块图，避免并发负载下冷态编译耗时触及 vi.waitFor 默认等待。
import '@greypan/interweave-ext-code-editor/preview'

import PlainTextEditor from '@greypan/interweave-ext-text-editor/preview'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, defineComponent, h, nextTick, ref, shallowRef } from 'vue'

import ExtensionSlot from '@/components/extension-slot/index.vue'
import {
  EXTENSION_THEME_TOKENS,
  type ExtensionHost,
  type ExtensionsRuntime,
  type ExtensionState
} from '@/services/extensions'
import { useExtensionsStore } from '@/stores/extensions'

function makeExtensionState(id = 'builtin.document-editor'): ExtensionState {
  return {
    manifest: {
      schemaVersion: 1,
      id,
      name: '纯文本编辑',
      version: '0.2.0',
      description: '在预览中直接编辑纯文本文件，自动保存并支持撤销重做',
      connectivity: 'offline',
      frontend: {
        preview: {
          entry: 'builtin:preview',
          arg1: ['.txt', '.text', '.log', '.csv', '.tsv', '.tex', '.srt', '.vtt', '.sub', '.nfo', '.asc']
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
    chooseExtensionPackage: vi.fn<(...args: any[]) => any>(async () => null),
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

function isDisabled(el: Element | null): boolean {
  if (!el) return false
  return Boolean((el as HTMLButtonElement).disabled || el.hasAttribute('disabled'))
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

  it('loads builtin.document-editor via defineAsyncComponent without runtime override and exposes flush()', async () => {
    const host = makeHost()
    const slotRef = ref<InstanceType<typeof ExtensionSlot> | null>(null)
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(ExtensionSlot, {
          ref: slotRef,
          extension: makeExtensionState('builtin.document-editor'),
          slotName: 'preview',
          host
        })
    })
    app.mount(container)
    await flush()
    // 条件等待异步组件解析挂载完成
    await vi.waitFor(() => {
      expect(container!.querySelector('textarea')).not.toBeNull()
    })

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea).not.toBeNull()
    expect(textarea.value).toBe('Initial line\n')

    textarea.value = 'Flushed before close\n'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(host.fs.writeText).not.toHaveBeenCalled()

    await (slotRef.value as { flush?: () => Promise<void> } | null)?.flush?.()
    expect(host.fs.writeText).toHaveBeenCalledTimes(1)
    expect(host.fs.writeText).toHaveBeenCalledWith('res-1', 'Flushed before close\n', 'rev-1', {
      sourceId: 'src-1',
      lineEnding: '\n',
      hasBOM: false
    })
    app.unmount()
  })

  it('loads builtin.code-editor via defineAsyncComponent without runtime override and exposes flush()', async () => {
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
    const slotRef = ref<InstanceType<typeof ExtensionSlot> | null>(null)
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(ExtensionSlot, {
          ref: slotRef,
          extension: makeExtensionState('builtin.code-editor'),
          slotName: 'preview',
          host
        })
    })
    app.mount(container)
    await flush()
    await vi.waitFor(() => {
      expect(container!.querySelector('[data-extension-id="builtin.code-editor"] .cm-editor')).not.toBeNull()
    })
    await (slotRef.value as { flush?: () => Promise<void> } | null)?.flush?.()
    expect(host.fs.readText).toHaveBeenCalledWith('res-code-1', 'src-code-1')
    app.unmount()
  })

  it('does not write old content into new resource when host switches after discard', async () => {
    const readText = vi.fn<ExtensionHost['fs']['readText']>(async (resourceId: string) => ({
      content: resourceId === 'res-1' ? 'Old disk\n' : 'New disk\n',
      revision: resourceId === 'res-1' ? 'rev-1' : 'rev-2',
      lineEnding: '\n',
      hasBOM: false
    }))
    const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async () => ({ revision: 'rev-next', sizeBytes: 10 }))
    const makeResourceHost = (id: string, sourceId: string): ExtensionHost => ({
      ...makeHost(),
      context: {
        ...makeHost().context,
        resource: {
          ...makeHost().context.resource!,
          id,
          sourceId,
          title: `${id}.txt`,
          path: `/tmp/${id}.txt`,
          available: true
        }
      },
      fs: {
        readText,
        writeText
      }
    })
    const activeHost = ref<ExtensionHost>(makeResourceHost('res-1', 'src-1'))
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () =>
        h(ExtensionSlot, {
          extension: makeExtensionState('builtin.document-editor'),
          slotName: 'preview',
          host: activeHost.value
        })
    })
    app.mount(container)
    await vi.waitFor(() => {
      expect(container!.querySelector('textarea')).not.toBeNull()
    })

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    textarea.value = 'Discarded draft for res-1\n'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    // 模拟 preview-drawer 在用户确认放弃后替换为一个未 abort 的新 host 并切换资源
    activeHost.value = makeResourceHost('res-2', 'src-2')
    await vi.waitFor(() => {
      expect((container!.querySelector('textarea') as HTMLTextAreaElement | null)?.value).toBe('New disk\n')
    })

    expect(writeText).not.toHaveBeenCalled()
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
    expect(loadModule).toHaveBeenLastCalledWith('third.reloadable', 'builtin:preview', '0.2.0')

    await store.importPackage('/tmp/reloadable.zip', true, 'third.reloadable')
    await flush()

    expect(loadModule).toHaveBeenCalledTimes(2)
    expect(loadModule.mock.calls[1]?.[2]).toMatch(/^0\.2\.0-r\d+$/)
    app.unmount()
  })
})

describe('PlainTextEditor (builtin.document-editor)', () => {
  it('opens directly editable with no read/edit toggle or save button, supports undo/redo, revert, IME, and debounced auto-save', async () => {
    vi.useFakeTimers()
    let revCounter = 1
    const host = makeHost({
      fs: {
        readText: vi.fn<(...args: any[]) => any>(async () => ({
          content: 'Hello',
          revision: 'rev-1',
          lineEnding: '\n',
          hasBOM: false
        })),
        writeText: vi.fn<(...args: any[]) => any>(async (_id: string, text: string) => {
          revCounter += 1
          return { revision: `rev-${revCounter}`, sizeBytes: text.length }
        })
      }
    })
    const runtime = makeRuntime(async () => ({ default: PlainTextEditor }))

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
    for (let i = 0; i < 6; i++) {
      await Promise.resolve()
      await nextTick()
    }

    // 1. 直接可编辑，没有阅读/编辑切换或保存按钮
    expect(container.querySelector('pre')).toBeNull()
    expect(container.textContent).not.toContain('阅读')
    expect(container.textContent).not.toContain('保存按钮')
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea).not.toBeNull()
    expect(textarea.value).toBe('Hello')

    // 初始加载不产生历史栈记录
    const undoBtn = container.querySelector('[data-action="undo"]') as HTMLElement
    const redoBtn = container.querySelector('[data-action="redo"]') as HTMLElement
    const revertBtn = container.querySelector('[data-action="revert"]') as HTMLElement
    expect(isDisabled(undoBtn)).toBe(true)
    expect(isDisabled(redoBtn)).toBe(true)
    expect(isDisabled(revertBtn)).toBe(true)

    // 2. IME 组合输入期间不推进历史栈也不触发自动保存
    textarea.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    textarea.value = 'Hello ni'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(isDisabled(undoBtn)).toBe(true)
    await vi.advanceTimersByTimeAsync(400)
    expect(host.fs.writeText).not.toHaveBeenCalled()

    // IME 上屏后同步提交并触发 300ms 自动保存
    textarea.value = 'Hello 你好'
    textarea.dispatchEvent(new Event('compositionend', { bubbles: true }))
    await nextTick()
    expect(isDisabled(undoBtn)).toBe(false)
    expect(isDisabled(revertBtn)).toBe(false)
    expect(host.setDirty).toHaveBeenLastCalledWith(true)

    await vi.advanceTimersByTimeAsync(300)
    await Promise.resolve()
    await nextTick()
    expect(host.fs.writeText).toHaveBeenCalledTimes(1)
    expect(host.fs.writeText).toHaveBeenLastCalledWith('res-1', 'Hello 你好', 'rev-1', {
      sourceId: 'src-1',
      lineEnding: '\n',
      hasBOM: false
    })
    expect(host.setDirty).toHaveBeenLastCalledWith(false)
    expect(host.onSaved).toHaveBeenCalledTimes(1)

    // 3. 第二次编辑 -> Undo -> Redo
    textarea.value = 'Hello 你好 世界'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    await vi.advanceTimersByTimeAsync(300)
    await Promise.resolve()
    await nextTick()
    expect(host.fs.writeText).toHaveBeenCalledTimes(2)

    undoBtn.click()
    await nextTick()
    expect(textarea.value).toBe('Hello 你好')
    expect(isDisabled(redoBtn)).toBe(false)
    await vi.advanceTimersByTimeAsync(300)
    await Promise.resolve()
    await nextTick()
    expect(host.fs.writeText).toHaveBeenCalledTimes(3)
    expect(host.fs.writeText).toHaveBeenLastCalledWith('res-1', 'Hello 你好', 'rev-3', {
      sourceId: 'src-1',
      lineEnding: '\n',
      hasBOM: false
    })

    redoBtn.click()
    await nextTick()
    expect(textarea.value).toBe('Hello 你好 世界')
    await vi.advanceTimersByTimeAsync(300)
    await Promise.resolve()
    await nextTick()
    expect(host.fs.writeText).toHaveBeenCalledTimes(4)

    // 4. 撤销改动：恢复到初始打开时的内容并自动保存
    revertBtn.click()
    await nextTick()
    expect(textarea.value).toBe('Hello')
    expect(isDisabled(revertBtn)).toBe(true)
    await vi.advanceTimersByTimeAsync(300)
    await Promise.resolve()
    await nextTick()
    expect(host.fs.writeText).toHaveBeenCalledTimes(5)
    expect(host.fs.writeText).toHaveBeenLastCalledWith('res-1', 'Hello', 'rev-5', {
      sourceId: 'src-1',
      lineEnding: '\n',
      hasBOM: false
    })

    // 撤销改动本身也可被 Undo 反悔
    undoBtn.click()
    await nextTick()
    expect(textarea.value).toBe('Hello 你好 世界')

    // 300ms 窗口内再按 Redo 回到 savedContent('Hello') 时应立即取消定时器并清脏，不触发额外写入
    redoBtn.click()
    await nextTick()
    expect(textarea.value).toBe('Hello')
    expect(host.setDirty).toHaveBeenLastCalledWith(false)
    await vi.advanceTimersByTimeAsync(500)
    expect(host.fs.writeText).toHaveBeenCalledTimes(5)

    app.unmount()
  })

  it('handles EXTENSION_REVISION_CONFLICT by pausing auto-save and resetting initialContent on reload', async () => {
    vi.useFakeTimers()
    const readTextMock = vi
      .fn<(...args: any[]) => any>()
      .mockResolvedValueOnce({ content: 'Initial', revision: 'rev-1', lineEnding: '\n', hasBOM: false })
      .mockResolvedValueOnce({ content: 'Latest From Disk', revision: 'rev-2', lineEnding: '\n', hasBOM: false })
    const host = makeHost({
      fs: {
        readText: readTextMock,
        writeText: vi.fn<(...args: any[]) => any>(async () => {
          throw new Error('EXTENSION_REVISION_CONFLICT: file revision conflict')
        })
      }
    })
    const runtime = makeRuntime(async () => ({ default: PlainTextEditor }))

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
    for (let i = 0; i < 6; i++) {
      await Promise.resolve()
      await nextTick()
    }

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    textarea.value = 'Local Edit'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(300)
    await Promise.resolve()
    await nextTick()

    expect(container.querySelector('[data-conflict-banner="true"]')).not.toBeNull()
    const reloadBtn = container.querySelector('[data-action="reload"]') as HTMLElement
    expect(reloadBtn).not.toBeNull()
    reloadBtn.click()
    for (let i = 0; i < 6; i++) {
      await Promise.resolve()
      await nextTick()
    }

    const reloadedTextarea = container.querySelector('textarea') as HTMLTextAreaElement
    expect(reloadedTextarea.value).toBe('Latest From Disk')
    expect(container.querySelector('[data-conflict-banner="true"]')).toBeNull()
    expect(isDisabled(container.querySelector('[data-action="revert"]'))).toBe(true)
    app.unmount()
  })

  it('blocks auto-save when encoded CRLF + BOM size exceeds 512KB and exposes retry on transient failure', async () => {
    vi.useFakeTimers()
    const writeText = vi
      .fn<(...args: any[]) => any>()
      .mockRejectedValueOnce(new Error('disk temporarily busy'))
      .mockResolvedValueOnce({ revision: 'rev-2', sizeBytes: 10 })
    const host = makeHost({
      fs: {
        readText: vi.fn<(...args: any[]) => any>(async () => ({
          content: 'a\nb',
          revision: 'rev-1',
          lineEnding: '\r\n',
          hasBOM: true
        })),
        writeText
      }
    })
    const runtime = makeRuntime(async () => ({ default: PlainTextEditor }))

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
    for (let i = 0; i < 6; i++) {
      await Promise.resolve()
      await nextTick()
    }

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement
    // 512KB - 2 bytes of '\n' becomes > 512KB once expanded to '\r\n' + 3-byte BOM
    textarea.value = '\n'.repeat(262144)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(300)
    await Promise.resolve()
    await nextTick()

    expect(writeText).not.toHaveBeenCalled()
    expect(host.ui.toast).toHaveBeenCalledWith('文件内容超过 512KB 上限，无法自动保存', 'error')

    // 缩小为合法内容 -> 首次写入失败 -> 出现重试按钮 -> 点击重试成功
    textarea.value = 'small edit'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(300)
    await Promise.resolve()
    await nextTick()

    expect(writeText).toHaveBeenCalledTimes(1)
    const retryBtn = container.querySelector('[data-action="retry-save"]') as HTMLElement
    expect(retryBtn).not.toBeNull()
    retryBtn.click()
    await Promise.resolve()
    await nextTick()
    expect(writeText).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[data-action="retry-save"]')).toBeNull()
    app.unmount()
  })

  describe('builtin.rich-text-editor integration', () => {
    beforeAll(async () => {
      // 预热模块图，避免并行测试负载下首次动态加载 Lexical Core 占用单测执行时间预算
      await import('@greypan/interweave-ext-rich-text-editor/preview')
    })

    it('mounts builtin.rich-text-editor for .md resources via ExtensionSlot and exposes flush()', async () => {
      const pinia = createPinia()
      setActivePinia(pinia)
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
          name: '富文本编辑',
          version: '0.1.0',
          description: '基于 Lexical Core 的无顶栏 Markdown 富文本编辑器',
          connectivity: 'offline',
          frontend: {
            preview: {
              entry: 'builtin:preview',
              arg1: ['.md']
            }
          }
        },
        source: 'builtin',
        installed: true,
        enabled: true
      }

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
      expect(typeof slotRef.value?.flush).toBe('function')
      await slotRef.value?.flush?.()
      app.unmount()
    })
  })
})
