import { MAX_TEXT_FILE_BYTES, type ExtensionHost } from '@greypan/interweave-extension-sdk'
import { $createParagraphNode, $createTextNode, $getRoot, type LexicalEditor } from 'lexical'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, reactive, ref } from 'vue'

import RichTextEditorPreview from '../preview.vue'

interface HostMockControls {
  host: ExtensionHost
  readText: ReturnType<typeof vi.fn<ExtensionHost['fs']['readText']>>
  writeText: ReturnType<typeof vi.fn<ExtensionHost['fs']['writeText']>>
  toast: ReturnType<typeof vi.fn<ExtensionHost['ui']['toast']>>
  confirm: ReturnType<typeof vi.fn<ExtensionHost['ui']['confirm']>>
  setDirty: ReturnType<typeof vi.fn<ExtensionHost['setDirty']>>
  onSaved: ReturnType<typeof vi.fn<NonNullable<ExtensionHost['onSaved']>>>
}

function createMockHost(overrides: Partial<ExtensionHost> = {}): HostMockControls {
  const controller = new AbortController()
  const readText = vi.fn<ExtensionHost['fs']['readText']>(async () => ({
    content: '# 标题\n\n初始正文',
    revision: 'rev-1',
    lineEnding: '\n',
    hasBOM: false
  }))
  const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async () => ({
    revision: 'rev-2',
    sizeBytes: 32
  }))
  const toast = vi.fn<ExtensionHost['ui']['toast']>()
  const confirm = vi.fn<ExtensionHost['ui']['confirm']>(async () => true)
  const setDirty = vi.fn<ExtensionHost['setDirty']>()
  const onSaved = vi.fn<NonNullable<ExtensionHost['onSaved']>>()

  const host = reactive({
    context: {
      slot: 'preview' as const,
      locale: 'zh-CN',
      resource: {
        id: 'doc-1',
        sourceId: 'src-1',
        title: 'notes.md',
        path: '/tmp/notes.md',
        mediaUrl: '/media/notes.md',
        available: true
      }
    },
    fs: {
      readText,
      writeText
    },
    ui: {
      toast,
      confirm,
      theme: {
        appearance: 'light' as const,
        accent: '#3b82f6',
        onAccent: '#ffffff',
        reducedMotion: false,
        tokens: {
          surface: '#ffffff',
          surfaceElevated: '#ffffff',
          surfaceSubtle: '#f5f5f5',
          border: '#e5e7eb',
          text: '#111827',
          textSecondary: '#6b7280',
          accent: '#3b82f6',
          onAccent: '#ffffff'
        }
      }
    },
    invoke: vi.fn<ExtensionHost['invoke']>(),
    setDirty,
    onSaved,
    signal: controller.signal,
    ...overrides
  }) as unknown as ExtensionHost

  return { host, readText, writeText, toast, confirm, setDirty, onSaved }
}

async function flushMicrotasks() {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

let container: HTMLElement | null = null
let activeApp: ReturnType<typeof createApp> | null = null

afterEach(() => {
  vi.useRealTimers()
  activeApp?.unmount()
  activeApp = null
  container?.remove()
  container = null
})

function mountPreview(host: ExtensionHost) {
  container = document.createElement('div')
  document.body.appendChild(container)
  const exposedRef = ref<{ flush: () => Promise<void> } | null>(null)
  const app = createApp(RichTextEditorPreview, {
    host,
    ref: exposedRef
  })
  const vm = app.mount(container) as unknown as { flush: () => Promise<void> }
  activeApp = app
  return { container, vm }
}

describe('RichTextEditorPreview lifecycle & protection', () => {
  it('loads markdown document, preserves CRLF + BOM metadata, and renders without top toolbar', async () => {
    const mock = createMockHost()
    mock.readText.mockResolvedValueOnce({
      content: '\uFEFF# 文档标题\r\n\r\n段落内容',
      revision: 'rev-1',
      lineEnding: '\r\n',
      hasBOM: true
    })

    const { container: el, vm } = mountPreview(mock.host)
    await flushMicrotasks()

    const surface = el.querySelector('[data-testid="rich-text-editor-surface"]')
    expect(surface).not.toBeNull()
    expect(surface?.querySelector('h1')?.textContent).toBe('文档标题')
    expect(surface?.textContent).not.toContain('\uFEFF')
    expect(surface?.textContent).toContain('段落内容')
    // Zero top bar: no permanent status pill when idle
    expect(el.querySelector('[data-testid="status-saving"]')).toBeNull()
    expect(el.querySelector('[data-testid="status-protected"]')).toBeNull()

    // Edit and flush: CRLF + BOM metadata must be passed through to writeText
    editMountedEditorText(el, '# 文档标题\n\n已修改段落')
    await flushMicrotasks()
    await vm.flush()
    expect(mock.writeText).toHaveBeenCalledWith(
      'doc-1',
      expect.any(String),
      'rev-1',
      expect.objectContaining({
        sourceId: 'src-1',
        lineEnding: '\r\n',
        hasBOM: true
      })
    )
  })

  it('rejects files exceeding MAX_TEXT_FILE_BYTES using UTF-8 byte length (multibyte Chinese)', async () => {
    const mock = createMockHost()
    // Each Chinese char is 3 bytes in UTF-8 -> 200,000 chars = 600KB > 512KB (even though .length < 512*1024)
    const oversizedChinese = '中'.repeat(Math.ceil(MAX_TEXT_FILE_BYTES / 3) + 10)
    mock.readText.mockResolvedValueOnce({
      content: oversizedChinese,
      revision: 'rev-big',
      lineEnding: '\n',
      hasBOM: false
    })

    const { container: el } = mountPreview(mock.host)
    await flushMicrotasks()

    const errView = el.querySelector('[data-testid="state-error"]')
    expect(errView).not.toBeNull()
    expect(errView?.textContent).toContain('512KB')
  })

  it('enters protected readonly mode on lossy Markdown and unlocks only after user confirmation', async () => {
    const mock = createMockHost()
    mock.readText.mockResolvedValueOnce({
      content: '---\ntitle: Test\n---\n\n正文含 ![img](./a.png) 内嵌图片',
      revision: 'rev-lossy',
      lineEnding: '\n',
      hasBOM: false
    })

    const { container: el } = mountPreview(mock.host)
    await flushMicrotasks()

    const pill = el.querySelector('[data-testid="status-protected"]')
    expect(pill).not.toBeNull()
    expect(pill?.textContent?.replace(/\s+/g, ' ')).toContain('检测到 2 类扩展 Markdown 语法')
    const surface = el.querySelector('[data-testid="rich-text-editor-surface"]')
    expect(surface?.getAttribute('aria-readonly')).toBe('true')

    // Reject unlock first
    mock.confirm.mockResolvedValueOnce(false)
    const unlockBtn = el.querySelector<HTMLButtonElement>('[data-testid="btn-unlock-protected"]')
    expect(unlockBtn).not.toBeNull()
    unlockBtn!.click()
    await flushMicrotasks()
    expect(mock.confirm).toHaveBeenCalledTimes(1)
    const confirmArg = mock.confirm.mock.calls[0]?.[0] as { message?: string }
    expect(confirmArg.message).toContain('Frontmatter')
    expect(confirmArg.message).toContain('图片语法')
    expect(surface?.getAttribute('aria-readonly')).toBe('true')

    // Confirm unlock
    mock.confirm.mockResolvedValueOnce(true)
    unlockBtn!.click()
    await flushMicrotasks()
    expect(surface?.getAttribute('aria-readonly')).toBe('false')
    expect(el.querySelector('[data-testid="status-protected"]')).toBeNull()
  })

  function editMountedEditorText(rootContainer: HTMLElement, nextText: string) {
    const surface = rootContainer.querySelector('[data-testid="rich-text-editor-surface"]') as
      | (HTMLElement & { __lexicalEditor?: LexicalEditor })
      | null
    const editor = surface?.__lexicalEditor
    expect(editor).toBeDefined()
    editor!.update(
      () => {
        const root = $getRoot()
        root.clear()
        const p = $createParagraphNode()
        p.append($createTextNode(nextText))
        root.append(p)
      },
      { discrete: true }
    )
  }

  it('handles resource switch r1 -> r2 -> r1 by waiting for in-flight write and surfacing background errors', async () => {
    const mock = createMockHost()
    mock.readText
      .mockResolvedValueOnce({
        content: 'R1 初始内容',
        revision: 'r1-rev-1',
        lineEnding: '\n',
        hasBOM: false
      })
      .mockResolvedValueOnce({
        content: 'R2 独立内容',
        revision: 'r2-rev-1',
        lineEnding: '\n',
        hasBOM: false
      })
      .mockResolvedValueOnce({
        content: 'R1 最新落盘内容',
        revision: 'r1-rev-2',
        lineEnding: '\n',
        hasBOM: false
      })

    let rejectInFlightWrite: ((err: Error) => void) | null = null
    mock.writeText.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectInFlightWrite = reject
        })
    )

    const { container: el } = mountPreview(mock.host)
    await flushMicrotasks()
    expect(el.querySelector('[data-testid="rich-text-editor-surface"]')?.textContent).toContain('R1 初始内容')

    // Mutate R1 so it has genuine dirty changes before switching
    editMountedEditorText(el, 'R1 已修改但仍在途写入')
    await flushMicrotasks()

    // Switch to r2: synchronously enqueues delayed background write for r1
    mock.host.context.resource = {
      id: 'doc-2',
      sourceId: 'src-1',
      title: 'second.md',
      path: '/tmp/second.md',
      mediaUrl: '/media/second.md',
      available: true
    }
    await flushMicrotasks()
    expect(mock.writeText).toHaveBeenCalledTimes(1)
    expect(mock.writeText).toHaveBeenCalledWith('doc-1', 'R1 已修改但仍在途写入', 'r1-rev-1', {
      sourceId: 'src-1',
      lineEnding: '\n',
      hasBOM: false
    })
    expect(el.querySelector('[data-testid="rich-text-editor-surface"]')?.textContent).toContain('R2 独立内容')

    // Switch back to r1 while r1 write is still in-flight: readText(r1) MUST wait
    mock.host.context.resource = {
      id: 'doc-1',
      sourceId: 'src-1',
      title: 'notes.md',
      path: '/tmp/notes.md',
      mediaUrl: '/media/notes.md',
      available: true
    }
    await flushMicrotasks()
    expect(mock.readText).toHaveBeenCalledTimes(2)

    // Reject the in-flight r1 write: background error must be surfaced via toast, then r1 reload proceeds
    expect(rejectInFlightWrite).not.toBeNull()
    rejectInFlightWrite!(new Error('disk full'))
    await flushMicrotasks()
    await flushMicrotasks()

    expect(mock.toast).toHaveBeenCalledWith(expect.stringContaining('disk full'), 'error')
    expect(mock.readText).toHaveBeenCalledTimes(3)
    expect(el.querySelector('[data-testid="rich-text-editor-surface"]')?.textContent).toContain('R1 最新落盘内容')
  })

  it('writes dirty r1 snapshot using r1 host (not r2 host) when host prop instance is replaced on switch', async () => {
    const r1 = createMockHost()
    r1.readText.mockResolvedValueOnce({
      content: 'R1 原文',
      revision: 'r1-rev-1',
      lineEnding: '\n',
      hasBOM: false
    })
    const r2 = createMockHost()
    r2.host.context.resource = {
      id: 'doc-2',
      sourceId: 'src-2',
      title: 'second.md',
      path: '/tmp/second.md',
      mediaUrl: '/media/second.md',
      available: true
    }
    r2.readText.mockResolvedValueOnce({
      content: 'R2 原文',
      revision: 'r2-rev-1',
      lineEnding: '\n',
      hasBOM: false
    })

    const activeHost = ref<ExtensionHost>(r1.host)
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({
      render: () => h(RichTextEditorPreview, { host: activeHost.value })
    })
    app.mount(container)
    activeApp = app
    await flushMicrotasks()

    // Mutate R1 so switching to r2 host must flush dirty R1 snapshot through r1.host.fs.writeText
    editMountedEditorText(container, 'R1 脏数据快照')
    await flushMicrotasks()

    // Switch to r2 host instance
    activeHost.value = r2.host
    await flushMicrotasks()
    await flushMicrotasks()

    expect(r1.writeText).toHaveBeenCalledTimes(1)
    expect(r1.writeText).toHaveBeenCalledWith('doc-1', 'R1 脏数据快照', 'r1-rev-1', {
      sourceId: 'src-1',
      lineEnding: '\n',
      hasBOM: false
    })
    expect(r2.writeText).not.toHaveBeenCalled()
    expect(container.querySelector('[data-testid="rich-text-editor-surface"]')?.textContent).toContain('R2 原文')
  })

  it('switches UI copy reactively when host.context.locale is en and changes back to zh-CN', async () => {
    const mock = createMockHost()
    mock.host.context.locale = 'en'
    mock.readText.mockResolvedValueOnce({
      content: '---\ntitle: Test\n---\n\nBody with ![img](./a.png)',
      revision: 'rev-i18n',
      lineEnding: '\n',
      hasBOM: false
    })

    const { container: el } = mountPreview(mock.host)
    await flushMicrotasks()

    const surface = el.querySelector('[data-testid="rich-text-editor-surface"]')
    expect(surface?.getAttribute('aria-label')).toBe('Rich Text Editor')
    const pill = el.querySelector('[data-testid="status-protected"]')
    expect(pill?.textContent?.replace(/\s+/g, ' ')).toContain('Detected 2 extended Markdown syntax type(s)')
    expect(el.querySelector('[data-testid="btn-unlock-protected"]')?.textContent?.trim()).toBe('Continue editing')

    mock.host.context.locale = 'zh-CN'
    await flushMicrotasks()

    expect(surface?.getAttribute('aria-label')).toBe('富文本编辑器')
    expect(el.querySelector('[data-testid="status-protected"]')?.textContent?.replace(/\s+/g, ' ')).toContain(
      '检测到 2 类扩展 Markdown 语法'
    )
    expect(el.querySelector('[data-testid="btn-unlock-protected"]')?.textContent?.trim()).toBe('继续编辑')
  })

  it('updates rendered ImageNode toolbar copy reactively when host.context.locale changes', async () => {
    const mock = createMockHost()
    mock.host.context.locale = 'zh-CN'
    mock.readText.mockResolvedValueOnce({
      content: '![Cover](https://example.com/cover.png)',
      revision: 'rev-img-locale',
      lineEnding: '\n',
      hasBOM: false
    })

    const { container: el } = mountPreview(mock.host)
    await flushMicrotasks()

    const toolbar = el.querySelector('.iw-rte-img-toolbar')
    expect(toolbar?.getAttribute('aria-label')).toBe('图片排版工具栏')
    expect(toolbar?.textContent).toContain('左')

    mock.host.context.locale = 'en'
    await flushMicrotasks()

    const updatedToolbar = el.querySelector('.iw-rte-img-toolbar')
    expect(updatedToolbar?.getAttribute('aria-label')).toBe('Image layout toolbar')
    expect(updatedToolbar?.textContent).toContain('L')
  })
})
