// @vitest-environment jsdom

import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import PreviewRawEditor from '@/components/preview-drawer/components/preview-raw-editor/index.vue'
import type { ExtensionsRuntime } from '@/services/extensions'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

const toastErrorMock = vi.fn<(...args: any[]) => any>()
vi.mock('@greypan/web-ui/components/toast', () => ({
  toast: {
    error: (...args: any[]) => toastErrorMock(...args)
  }
}))

function makeResource(id = 'res-1'): ResourceView {
  return fromPartial<ResourceView>({
    id,
    title: `${id}.txt`,
    available: true,
    sources: [makeSource(id)]
  })
}

function makeSource(id = 'res-1'): ResourceSourceView {
  return fromPartial<ResourceSourceView>({
    id: `src-${id}`,
    type: 'file',
    location: `/tmp/${id}.txt`,
    available: true,
    mediaUrl: `/resource-media/src-${id}`
  })
}

function makeRuntime(overrides: Partial<ExtensionsRuntime> = {}): ExtensionsRuntime {
  return fromPartial<ExtensionsRuntime>({
    readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(async () => ({
      content: 'Initial line\n',
      revision: 'rev-1',
      lineEnding: '\n',
      hasBOM: false
    })),
    writeResourceText: vi.fn<ExtensionsRuntime['writeResourceText']>(async () => ({
      revision: 'rev-2',
      sizeBytes: 12
    })),
    ...overrides
  })
}

async function settle(ticks = 6) {
  for (let i = 0; i < ticks; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

let container: HTMLElement | null = null

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  container?.remove()
  container = null
})

function mountEditor(options: {
  runtime: ExtensionsRuntime
  resource?: ResourceView
  source?: ResourceSourceView
  noWrap?: boolean
}) {
  const resource = ref(options.resource ?? makeResource())
  const source = ref(options.source ?? makeSource())
  const dirtyEvents: boolean[] = []
  const loadStates: unknown[] = []
  const savedSpy = vi.fn<() => void>()
  const editorRef = ref<{ flush: () => Promise<void>; discardPendingSave: () => void } | null>(null)
  container = document.createElement('div')
  document.body.appendChild(container)
  const app = createApp({
    render: () =>
      h(PreviewRawEditor, {
        ref: editorRef,
        resource: resource.value,
        source: source.value,
        runtime: options.runtime,
        noWrap: options.noWrap,
        'onDirty-change': (dirty: boolean) => dirtyEvents.push(dirty),
        onSaved: () => savedSpy(),
        'onLoad-state': (state: unknown) => loadStates.push(state)
      })
  })
  app.mount(container)
  return { app, resource, source, dirtyEvents, loadStates, savedSpy, editorRef }
}

describe('PreviewRawEditor', () => {
  it('loads local text, saves after debounce with original line ending/BOM, and flushes pending edits', async () => {
    vi.useFakeTimers()
    const runtime = makeRuntime()
    const { app, dirtyEvents, savedSpy, editorRef } = mountEditor({ runtime })
    await settle()

    const textarea = container!.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea).not.toBeNull()
    expect(textarea.value).toBe('Initial line\n')

    textarea.value = 'Changed line\n'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(runtime.writeResourceText).not.toHaveBeenCalled()
    expect(dirtyEvents.at(-1)).toBe(true)

    await vi.advanceTimersByTimeAsync(300)
    await settle()
    expect(runtime.writeResourceText).toHaveBeenCalledTimes(1)
    expect(runtime.writeResourceText).toHaveBeenLastCalledWith({
      resourceId: 'res-1',
      sourceId: 'src-res-1',
      content: 'Changed line\n',
      revision: 'rev-1',
      lineEnding: '\n',
      hasBOM: false
    })
    expect(savedSpy).toHaveBeenCalledTimes(1)
    expect(dirtyEvents.at(-1)).toBe(false)

    // 未到防抖时间时 flush() 必须立即写入
    textarea.value = 'Flushed before close\n'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    await editorRef.value?.flush()
    expect(runtime.writeResourceText).toHaveBeenCalledTimes(2)
    expect((runtime.writeResourceText as any).mock.calls[1][0].content).toBe('Flushed before close\n')
    app.unmount()
  })

  it('defers autosave during IME composition and commits on compositionend', async () => {
    vi.useFakeTimers()
    const runtime = makeRuntime()
    const { app, dirtyEvents } = mountEditor({ runtime })
    await settle()

    const textarea = container!.querySelector('textarea') as HTMLTextAreaElement
    textarea.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    textarea.value = 'ni'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    await vi.advanceTimersByTimeAsync(400)
    expect(runtime.writeResourceText).not.toHaveBeenCalled()

    textarea.value = '你好'
    textarea.dispatchEvent(new Event('compositionend', { bubbles: true }))
    await nextTick()
    expect(dirtyEvents.at(-1)).toBe(true)
    await vi.advanceTimersByTimeAsync(300)
    await settle()
    expect(runtime.writeResourceText).toHaveBeenCalledTimes(1)
    expect((runtime.writeResourceText as any).mock.calls[0][0].content).toBe('你好')
    app.unmount()
  })

  it('does not write old draft into the new resource when switching files', async () => {
    vi.useFakeTimers()
    const readResourceText = vi.fn<ExtensionsRuntime['readResourceText']>(async (resourceId: string) => ({
      content: resourceId === 'res-1' ? 'Old disk\n' : 'New disk\n',
      revision: resourceId === 'res-1' ? 'rev-1' : 'rev-2',
      lineEnding: '\n',
      hasBOM: false
    }))
    const runtime = makeRuntime({ readResourceText })
    const { app, resource, source } = mountEditor({ runtime })
    await settle()

    const textarea = container!.querySelector('textarea') as HTMLTextAreaElement
    textarea.value = 'Discarded draft for res-1\n'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    resource.value = makeResource('res-2')
    source.value = makeSource('res-2')
    await settle()

    expect((container!.querySelector('textarea') as HTMLTextAreaElement).value).toBe('New disk\n')
    expect(runtime.writeResourceText).not.toHaveBeenCalled()
    app.unmount()
  })

  it('pauses autosave on revision conflict and reloads latest disk content', async () => {
    vi.useFakeTimers()
    const readResourceText = vi
      .fn<ExtensionsRuntime['readResourceText']>()
      .mockResolvedValueOnce({ content: 'Initial', revision: 'rev-1', lineEnding: '\n', hasBOM: false })
      .mockResolvedValueOnce({ content: 'Latest From Disk', revision: 'rev-2', lineEnding: '\n', hasBOM: false })
    const runtime = makeRuntime({
      readResourceText,
      writeResourceText: vi.fn<ExtensionsRuntime['writeResourceText']>(async () => {
        throw new Error('EXTENSION_REVISION_CONFLICT: file revision conflict')
      })
    })
    const { app } = mountEditor({ runtime })
    await settle()

    const textarea = container!.querySelector('textarea') as HTMLTextAreaElement
    textarea.value = 'Local Edit'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(300)
    await settle()

    expect(container!.querySelector('[data-conflict-banner="true"]')).not.toBeNull()
    ;(container!.querySelector('[data-action="reload"]') as HTMLElement).click()
    await settle()
    expect((container!.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Latest From Disk')
    expect(container!.querySelector('[data-conflict-banner="true"]')).toBeNull()
    app.unmount()
  })

  it('blocks writes over 512KB encoded bytes and offers retry after transient failure', async () => {
    vi.useFakeTimers()
    const writeResourceText = vi
      .fn<ExtensionsRuntime['writeResourceText']>()
      .mockRejectedValueOnce(new Error('disk temporarily busy'))
      .mockResolvedValueOnce({ revision: 'rev-2', sizeBytes: 10 })
    const runtime = makeRuntime({
      readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(async () => ({
        content: 'a\nb',
        revision: 'rev-1',
        lineEnding: '\r\n',
        hasBOM: true
      })),
      writeResourceText
    })
    const { app } = mountEditor({ runtime })
    await settle()

    const textarea = container!.querySelector('textarea') as HTMLTextAreaElement
    textarea.value = '\n'.repeat(262144)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(300)
    await settle()
    expect(writeResourceText).not.toHaveBeenCalled()
    expect(toastErrorMock).toHaveBeenCalledWith('文件内容超过 512KB 上限，无法自动保存')

    textarea.value = 'small edit'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(300)
    await settle()
    expect(writeResourceText).toHaveBeenCalledTimes(1)
    const retryBtn = container!.querySelector('[data-action="retry-save"]') as HTMLElement
    expect(retryBtn).not.toBeNull()
    retryBtn.click()
    await settle()
    expect(writeResourceText).toHaveBeenCalledTimes(2)
    expect(container!.querySelector('[data-action="retry-save"]')).toBeNull()
    app.unmount()
  })

  it('falls back to read-only media snapshot when runtime loading fails', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('read-only snapshot', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const runtime = makeRuntime({
      readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(async () => {
        throw new Error('read failed')
      })
    })
    const { app, loadStates } = mountEditor({ runtime })
    await settle()

    expect(fetchMock).toHaveBeenCalledWith('/resource-media/src-res-1', expect.anything())
    const textarea = container!.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.value).toBe('read-only snapshot')
    expect(textarea.readOnly).toBe(true)
    expect(loadStates.at(-1)).toEqual({ status: 'ready', empty: false, notice: '' })
    textarea.value = 'tampered'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(textarea.value).toBe('read-only snapshot')
    await vi.advanceTimersByTimeAsync(400)
    expect(runtime.writeResourceText).not.toHaveBeenCalled()
    app.unmount()
  })

  it('reports a truncated read-only notice when the editable read exceeds 512KB', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response('a'.repeat(512 * 1024 + 32), { status: 200 }))
    )
    const runtime = makeRuntime({
      readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(async () => {
        throw new Error('file size exceeds 512KB limit')
      })
    })
    const { app, loadStates } = mountEditor({ runtime })
    await settle()

    const textarea = container!.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.value).toHaveLength(512 * 1024)
    expect(textarea.readOnly).toBe(true)
    expect(loadStates.at(-1)).toEqual({ status: 'ready', empty: false, notice: '文件过大，仅显示开头部分。' })
    app.unmount()
  })

  it('reports invalid UTF-8 load failures without fetching the media URL', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchMock)
    const runtime = makeRuntime({
      readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(async () => {
        throw new Error('file is not valid UTF-8 text')
      })
    })
    const { app, loadStates } = mountEditor({ runtime })
    await settle()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(loadStates.at(-1)).toEqual({
      status: 'failed',
      failureKind: 'invalid-utf8',
      error: '文件不是有效的 UTF-8 文本，无法在应用内预览。'
    })
    app.unmount()
  })

  it('stays read-only and blocks input when the file is read-only', async () => {
    vi.useFakeTimers()
    const writeResourceText = vi.fn<ExtensionsRuntime['writeResourceText']>()
    const runtime = makeRuntime({
      readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(async () => ({
        content: 'locked content',
        revision: 'rev-1',
        lineEnding: '\n',
        hasBOM: false,
        readOnly: true
      })),
      writeResourceText
    })
    const { app } = mountEditor({ runtime })
    await settle()
    const textarea = container!.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.value).toBe('locked content')
    expect(textarea.readOnly).toBe(true)
    expect(container!.querySelector('[data-testid="status-readonly"]')?.textContent?.trim()).toBe('只读')

    textarea.value = 'mutated'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(textarea.value).toBe('locked content')
    await vi.advanceTimersByTimeAsync(400)
    expect(writeResourceText).not.toHaveBeenCalled()
    app.unmount()
  })

  it('skips the unmount save after discardPendingSave is called', async () => {
    vi.useFakeTimers()
    const runtime = makeRuntime()
    const { app, editorRef } = mountEditor({ runtime })
    await settle()
    const textarea = container!.querySelector('textarea') as HTMLTextAreaElement
    textarea.value = 'discarded draft'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    editorRef.value?.discardPendingSave()
    app.unmount()
    await settle()
    await vi.advanceTimersByTimeAsync(400)
    expect(runtime.writeResourceText).not.toHaveBeenCalled()
  })

  it('shows a box-variant loading spinner while reading the local file', async () => {
    const runtime = makeRuntime({
      readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(() => new Promise(() => {}))
    })
    const { app } = mountEditor({ runtime })
    await nextTick()
    const spinner = container!.querySelector('web-ui-spinner')
    expect(spinner?.getAttribute('variant')).toBe('box')
    expect(container!.querySelector('[role="status"]')).not.toBeNull()
    app.unmount()
  })

  it('disables soft wrap when noWrap is enabled', async () => {
    vi.useFakeTimers()
    const runtime = makeRuntime()
    const { app } = mountEditor({ runtime, noWrap: true })
    await settle()
    expect((container!.querySelector('textarea') as HTMLTextAreaElement).getAttribute('wrap')).toBe('off')
    app.unmount()
  })
})
