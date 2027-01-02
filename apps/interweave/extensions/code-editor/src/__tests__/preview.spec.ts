import '@greypan/web-ui'

import { redo, undo } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import type * as AppScrollbars from '@greypan/app-scrollbars'
import { EXTENSION_THEME_TOKENS, MAX_TEXT_FILE_BYTES, type ExtensionHost } from '@greypan/interweave-extension-sdk'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import CodeEditor from '../preview.vue'

const { overlayScrollbarOptions } = vi.hoisted(() => ({
  overlayScrollbarOptions: [] as Array<{ overflow?: { x?: string; y?: string } }>
}))

vi.mock('@greypan/app-scrollbars', async importOriginal => {
  const actual = await importOriginal<typeof AppScrollbars>()
  return {
    ...actual,
    OverlayScrollbars: (target: Parameters<typeof actual.OverlayScrollbars>[0], options: any) => {
      overlayScrollbarOptions.push(options)
      return actual.OverlayScrollbars(target, options)
    }
  }
})

function makeHost(overrides: Partial<ExtensionHost> = {}): ExtensionHost {
  const controller = new AbortController()
  return {
    context: {
      slot: 'preview',
      locale: 'zh-CN',
      resource: {
        id: 'res-code-1',
        sourceId: 'src-code-1',
        title: 'app.ts',
        path: '/tmp/app.ts',
        mediaUrl: '/media/app.ts',
        available: true
      }
    },
    fs: {
      readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
        content: 'const greet = "hello"\n',
        revision: 'rev-1',
        lineEnding: '\n',
        hasBOM: false
      })),
      writeText: vi.fn<ExtensionHost['fs']['writeText']>(async () => ({
        revision: 'rev-2',
        sizeBytes: 22
      }))
    },
    ui: {
      toast: vi.fn<ExtensionHost['ui']['toast']>(),
      confirm: vi.fn<ExtensionHost['ui']['confirm']>(async () => true),
      theme: {
        appearance: 'light',
        accent: '',
        onAccent: '',
        reducedMotion: false,
        tokens: EXTENSION_THEME_TOKENS
      }
    },
    invoke: vi.fn<(...args: any[]) => any>(),
    setDirty: vi.fn<ExtensionHost['setDirty']>(),
    onSaved: vi.fn<NonNullable<ExtensionHost['onSaved']>>(),
    signal: controller.signal,
    ...overrides
  }
}

async function flushMicrotasks() {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

function getEditorView(root: HTMLElement): EditorView {
  const cmEl = root.querySelector<HTMLElement>('.cm-editor')
  if (!cmEl) throw new Error('Expected .cm-editor to be mounted')
  const view = EditorView.findFromDOM(cmEl)
  if (!view) throw new Error('Expected EditorView instance for .cm-editor')
  return view
}

function replaceDoc(view: EditorView, nextText: string) {
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: nextText },
    userEvent: 'input.type'
  })
}

let container: HTMLElement | null = null

afterEach(() => {
  vi.useRealTimers()
  overlayScrollbarOptions.length = 0
  container?.remove()
  container = null
})

describe('builtin.code-editor preview UI & lifecycle', () => {
  it('mounts chromeless CodeMirror 6 with line numbers and keyboard undo/redo, without top toolbar', async () => {
    const host = makeHost()
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { host }) })
    app.mount(container)
    await flushMicrotasks()

    const root = container.querySelector<HTMLElement>('[data-extension-id="builtin.code-editor"]')!
    expect(root).not.toBeNull()
    expect(root.className).not.toContain('bg-(--wui-color-surface)')
    expect(root.querySelector('[data-language-badge]')).toBeNull()
    expect(root.querySelector('[data-action]')).toBeNull()
    expect(root.querySelector('[data-save-status-slot]')).toBeNull()
    expect(root.querySelector('.cm-lineNumbers')).not.toBeNull()

    const view = getEditorView(root)
    expect(view.root).toBe(document)
    expect(view.state.doc.toString()).toBe('const greet = "hello"\n')

    replaceDoc(view, 'const greet = "world"\n')
    await flushMicrotasks()
    undo(view)
    await flushMicrotasks()
    expect(view.state.doc.toString()).toBe('const greet = "hello"\n')
    redo(view)
    await flushMicrotasks()
    expect(view.state.doc.toString()).toBe('const greet = "world"\n')

    app.unmount()
  })

  it('enables soft line wrapping and disables horizontal scrollbars', async () => {
    const host = makeHost()
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { host }) })
    app.mount(container)
    await flushMicrotasks()

    const view = getEditorView(container)
    expect(view.contentDOM.classList.contains('cm-lineWrapping')).toBe(true)
    expect(view.contentDOM.getAttribute('aria-label')).toBe('代码编辑器')
    expect(view.contentDOM.getAttribute('data-code-editor-content')).toBe('')
    expect(view.contentDOM.getAttribute('spellcheck')).toBe('false')
    expect(overlayScrollbarOptions).toHaveLength(1)
    expect(overlayScrollbarOptions[0]).toMatchObject({ overflow: { x: 'hidden', y: 'scroll' } })

    app.unmount()
  })

  it('renders indentation guides and switches the active block highlight with the cursor', async () => {
    const indentedDoc = [
      'function outer() {',
      '  if (cond) {',
      '    const a = 1',
      '    const b = 2',
      '    return a + b',
      '  }',
      '  return 2',
      '}',
      'function second() {',
      '  if (other) {',
      '    const c = 3',
      '    return c',
      '  }',
      '}'
    ].join('\n')
    const activeHost = ref(
      makeHost({
        fs: {
          readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
            content: indentedDoc,
            revision: 'rev-1',
            lineEnding: '\n',
            hasBOM: false
          })),
          writeText: vi.fn<ExtensionHost['fs']['writeText']>(async () => ({
            revision: 'rev-2',
            sizeBytes: indentedDoc.length
          }))
        }
      })
    )
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { host: activeHost.value }) })
    app.mount(container)
    await flushMicrotasks()

    const view = getEditorView(container)
    const lineWith = (text: string): HTMLElement => {
      const line = [...view.contentDOM.querySelectorAll<HTMLElement>('.cm-line')].find(el =>
        el.textContent?.includes(text)
      )
      if (!line) throw new Error(`Expected line containing ${text}`)
      return line
    }

    const outerIf = lineWith('if (cond)')
    expect(outerIf.classList.contains('cm-indent-markers')).toBe(true)
    expect(outerIf.getAttribute('style')).toContain('--indent-markers')
    expect(outerIf.getAttribute('style')).toContain('repeating-linear-gradient')

    const editorStyles = [...document.head.querySelectorAll('style')].map(style => style.textContent ?? '').join('\n')
    const markerDeclarations = [...editorStyles.matchAll(/--indent-marker-(?:active-)?bg-color\s*:\s*([^;}]+)/g)].map(
      match => match[1]!.trim()
    )
    expect(markerDeclarations).toEqual(
      expect.arrayContaining([
        'color-mix(in srgb, var(--wui-color-text-secondary) 22%, transparent)',
        'color-mix(in srgb, var(--wui-color-text-secondary) 28%, transparent)',
        'color-mix(in srgb, var(--wui-color-accent) 45%, transparent)',
        'color-mix(in srgb, var(--wui-color-accent) 55%, transparent)'
      ])
    )

    const firstBlockTexts = ['const a = 1', 'const b = 2', 'return a + b']
    const secondBlockTexts = ['const c = 3', 'return c']
    for (const text of secondBlockTexts) {
      expect(lineWith(text).getAttribute('style')).not.toContain('--indent-marker-active-bg-color')
    }

    view.dispatch({ selection: { anchor: indentedDoc.indexOf('const a = 1') } })
    await flushMicrotasks()
    for (const text of firstBlockTexts) {
      expect(lineWith(text).getAttribute('style')).toContain('--indent-marker-active-bg-color')
    }
    for (const text of secondBlockTexts) {
      expect(lineWith(text).getAttribute('style')).not.toContain('--indent-marker-active-bg-color')
    }

    view.dispatch({ selection: { anchor: indentedDoc.indexOf('const c = 3') } })
    await flushMicrotasks()
    for (const text of firstBlockTexts) {
      expect(lineWith(text).getAttribute('style')).not.toContain('--indent-marker-active-bg-color')
    }
    for (const text of secondBlockTexts) {
      expect(lineWith(text).getAttribute('style')).toContain('--indent-marker-active-bg-color')
    }

    const markerDeclarationCount = () => {
      const styles = [...document.head.querySelectorAll('style')].map(style => style.textContent ?? '').join('\n')
      return styles.match(/--indent-marker-(?:active-)?bg-color\s*:/g)?.length ?? 0
    }
    const countBeforeSwitch = markerDeclarationCount()
    activeHost.value = makeHost({
      context: {
        slot: 'preview',
        locale: 'zh-CN',
        resource: {
          id: 'res-code-2',
          sourceId: 'src-code-2',
          title: 'next.ts',
          path: '/tmp/next.ts',
          mediaUrl: '/media/next.ts',
          available: true
        }
      },
      fs: {
        readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
          content: 'const next = 1',
          revision: 'rev-2',
          lineEnding: '\n',
          hasBOM: false
        })),
        writeText: vi.fn<ExtensionHost['fs']['writeText']>(async () => ({ revision: 'rev-3', sizeBytes: 15 }))
      }
    })
    await vi.waitFor(() => {
      expect(getEditorView(container!).state.doc.toString()).toBe('const next = 1')
    })
    expect(markerDeclarationCount()).toBe(countBeforeSwitch)

    app.unmount()
  })

  it('auto-saves after debounce without any toolbar and reports dirty state through host.setDirty', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async () => ({ revision: 'rev-2', sizeBytes: 15 }))
    const host = makeHost({
      fs: {
        readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
          content: 'const n = 1',
          revision: 'rev-1',
          lineEnding: '\n',
          hasBOM: false
        })),
        writeText
      }
    })

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { host }) })
    app.mount(container)
    await flushMicrotasks()

    const view = getEditorView(container)
    replaceDoc(view, 'const n = 2')
    await flushMicrotasks()
    expect(host.setDirty).toHaveBeenLastCalledWith(true)
    expect(writeText).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(300)
    await flushMicrotasks()
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(host.setDirty).toHaveBeenLastCalledWith(false)

    app.unmount()
  })

  it('handles conflict banner reload, read-only salvage mode, and retry on write error', async () => {
    vi.useFakeTimers()

    let mode: 'conflict' | 'error' | 'ok' = 'conflict'
    const readText = vi.fn<ExtensionHost['fs']['readText']>(async () => ({
      content: mode === 'conflict' ? 'v1' : 'v2-from-disk',
      revision: mode === 'conflict' ? 'rev-1' : 'rev-2',
      lineEnding: '\n',
      hasBOM: false
    }))
    const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async () => {
      if (mode === 'conflict') throw new Error('EXTENSION_REVISION_CONFLICT: changed externally')
      if (mode === 'error') throw new Error('disk full')
      return { revision: 'rev-3', sizeBytes: 10 }
    })

    const activeHost = ref<ExtensionHost>(makeHost({ fs: { readText, writeText } }))
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { host: activeHost.value }) })
    app.mount(container)
    await flushMicrotasks()

    const view = getEditorView(container)

    // Read-only salvage state cancels autosave
    replaceDoc(view, 'unsaved edit')
    await flushMicrotasks()
    activeHost.value = { ...activeHost.value, readonly: true }
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(500)
    expect(writeText).not.toHaveBeenCalled()

    // Restore writable and trigger conflict
    activeHost.value = { ...activeHost.value, readonly: false }
    await flushMicrotasks()
    replaceDoc(view, 'conflict edit')
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(300)
    await flushMicrotasks()
    expect(container.querySelector('[data-conflict-banner="true"]')).not.toBeNull()

    // Reload clears conflict and loads fresh content
    mode = 'error'
    container.querySelector<HTMLElement>('[data-action="reload"]')!.click()
    await flushMicrotasks()
    expect(container.querySelector('[data-conflict-banner="true"]')).toBeNull()
    expect(view.state.doc.toString()).toBe('v2-from-disk')

    // Trigger write failure -> retry button succeeds
    replaceDoc(view, 'retry edit')
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(300)
    await flushMicrotasks()
    const retryBtn = container.querySelector<HTMLElement>('[data-action="retry-save"]')
    expect(retryBtn).not.toBeNull()

    mode = 'ok'
    retryBtn!.click()
    await flushMicrotasks()
    expect(container.querySelector('[data-conflict-banner="true"]')).toBeNull()
    expect(container.querySelector('[data-action="retry-save"]')).toBeNull()

    app.unmount()
  })

  it('defers auto-save during IME composition and flushes cleanly when requested', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async () => ({ revision: 'rev-2', sizeBytes: 12 }))
    const host = makeHost({
      fs: {
        readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
          content: 'const msg = ""',
          revision: 'rev-1',
          lineEnding: '\n',
          hasBOM: false
        })),
        writeText
      }
    })
    const editorRef = ref<{ flush: () => Promise<void> } | null>(null)
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { ref: editorRef, host }) })
    app.mount(container)
    await flushMicrotasks()

    const view = getEditorView(container)
    view.contentDOM.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    replaceDoc(view, 'const msg = "ni"')
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(500)
    expect(writeText).not.toHaveBeenCalled()

    view.contentDOM.dispatchEvent(new Event('compositionend', { bubbles: true }))
    await flushMicrotasks()
    await editorRef.value!.flush()
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith('res-code-1', 'const msg = "ni"', 'rev-1', {
      sourceId: 'src-code-1',
      lineEnding: '\n',
      hasBOM: false
    })

    app.unmount()
  })

  it('switches dark/light theme reactively without destroying editor state or draft', async () => {
    const baseHost = makeHost()
    const activeHost = ref<ExtensionHost>(baseHost)
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { host: activeHost.value }) })
    app.mount(container)
    await flushMicrotasks()

    const view = getEditorView(container)
    expect(view.state.facet(EditorView.darkTheme)).toBe(false)
    replaceDoc(view, 'const draft = true')
    await flushMicrotasks()

    activeHost.value = {
      ...baseHost,
      ui: {
        ...baseHost.ui,
        theme: { ...baseHost.ui.theme, appearance: 'dark' }
      }
    }
    await flushMicrotasks()

    expect(getEditorView(container)).toBe(view)
    expect(view.state.facet(EditorView.darkTheme)).toBe(true)
    expect(view.state.doc.toString()).toBe('const draft = true')

    app.unmount()
  })

  it('refuses to auto-save files exceeding the 512KB limit (including CRLF + BOM expansion)', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async () => ({ revision: 'rev-2', sizeBytes: 1 }))
    const host = makeHost({
      fs: {
        readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
          content: 'a',
          revision: 'rev-1',
          lineEnding: '\r\n',
          hasBOM: true
        })),
        writeText
      }
    })
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { host }) })
    app.mount(container)
    await flushMicrotasks()

    const view = getEditorView(container)
    // Raw LF text is strictly under 512KB, but BOM (+3B) + CRLF (+1B per newline) pushes encoded bytes over 512KB.
    const rawUnderLimit = Array.from({ length: 10 }, () => 'x'.repeat(52_427)).join('\n')
    expect(rawUnderLimit.length).toBeLessThan(MAX_TEXT_FILE_BYTES)
    replaceDoc(view, rawUnderLimit)
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(300)
    await flushMicrotasks()

    expect(writeText).not.toHaveBeenCalled()
    expect(host.ui.toast).toHaveBeenCalledWith('文件内容超过 512KB 上限，无法自动保存', 'error')

    app.unmount()
  })

  it('handles 3000-line file smoothly and flushes edits without dropping content', async () => {
    const bigDoc = Array.from({ length: 3000 }, (_, i) => `export const line_${i} = ${i};`).join('\n')
    const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async (_id, text) => ({
      revision: 'rev-2',
      sizeBytes: text.length
    }))
    const host = makeHost({
      fs: {
        readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
          content: bigDoc,
          revision: 'rev-1',
          lineEnding: '\n',
          hasBOM: false
        })),
        writeText
      }
    })
    const editorRef = ref<{ flush: () => Promise<void> } | null>(null)
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { ref: editorRef, host }) })
    app.mount(container)
    await flushMicrotasks()

    const view = getEditorView(container)
    expect(view.state.doc.lines).toBe(3000)

    view.dispatch({ changes: { from: 0, to: 0, insert: '// header\n' } })
    await flushMicrotasks()
    await editorRef.value!.flush()

    expect(writeText).toHaveBeenCalledTimes(1)
    const written = writeText.mock.calls[0]![1]
    expect(written.startsWith('// header\nexport const line_0 = 0;')).toBe(true)
    expect(written.endsWith('export const line_2999 = 2999;')).toBe(true)

    app.unmount()
  })

  it('does not write old content into new resource when host switches after discard', async () => {
    const readText = vi.fn<ExtensionHost['fs']['readText']>(async (resourceId: string) => ({
      content: resourceId === 'res-1' ? 'const a = 1\n' : 'const b = 2\n',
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
          title: `${id}.ts`,
          path: `/tmp/${id}.ts`,
          available: true
        }
      },
      fs: { readText, writeText }
    })

    const activeHost = ref<ExtensionHost>(makeResourceHost('res-1', 'src-1'))
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { host: activeHost.value }) })
    app.mount(container)
    await flushMicrotasks()

    const view = getEditorView(container)
    replaceDoc(view, 'const a = 999\n')
    await flushMicrotasks()

    activeHost.value = makeResourceHost('res-2', 'src-2')
    await vi.waitFor(() => {
      expect(getEditorView(container!).state.doc.toString()).toBe('const b = 2\n')
    })
    expect(writeText).not.toHaveBeenCalled()

    app.unmount()
  })

  it('skips unmount write when host.signal is already aborted', async () => {
    const controller = new AbortController()
    const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async () => ({ revision: 'rev-2', sizeBytes: 12 }))
    const host = makeHost({
      signal: controller.signal,
      fs: {
        readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
          content: 'const a = 1\n',
          revision: 'rev-1',
          lineEnding: '\n',
          hasBOM: false
        })),
        writeText
      }
    })
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { host }) })
    app.mount(container)
    await flushMicrotasks()

    const view = getEditorView(container)
    replaceDoc(view, 'const a = 2\n')
    await flushMicrotasks()
    controller.abort()
    app.unmount()
    await flushMicrotasks()

    expect(writeText).not.toHaveBeenCalled()
  })

  it('resolves flush() immediately instead of spinning when host.signal is aborted while dirty', async () => {
    const controller = new AbortController()
    const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async () => ({ revision: 'rev-2', sizeBytes: 12 }))
    const host = makeHost({
      signal: controller.signal,
      fs: {
        readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
          content: 'const a = 1\n',
          revision: 'rev-1',
          lineEnding: '\n',
          hasBOM: false
        })),
        writeText
      }
    })
    const editorRef = ref<{ flush: () => Promise<void> } | null>(null)
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { ref: editorRef, host }) })
    app.mount(container)
    await flushMicrotasks()

    replaceDoc(getEditorView(container), 'const a = 2\n')
    await flushMicrotasks()
    controller.abort()

    await editorRef.value!.flush()
    expect(writeText).not.toHaveBeenCalled()

    app.unmount()
  })

  it('resets saving and composing flags when switching resources mid-flight', async () => {
    vi.useFakeTimers()
    let resolveFirstWrite: ((result: { revision: string; sizeBytes: number }) => void) | null = null
    let readCall = 0
    const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async () => {
      return new Promise(resolve => {
        resolveFirstWrite = resolve
      })
    })
    const makeResourceHost = (id: string, sourceId: string): ExtensionHost => ({
      ...makeHost(),
      context: {
        ...makeHost().context,
        resource: {
          ...makeHost().context.resource!,
          id,
          sourceId,
          title: `${id}.ts`,
          path: `/tmp/${id}.ts`,
          available: true
        }
      },
      fs: {
        readText: vi.fn<ExtensionHost['fs']['readText']>(async () => {
          readCall += 1
          return {
            content: readCall === 1 ? 'const a = 1\n' : 'const b = 2\n',
            revision: `rev-${readCall}`,
            lineEnding: '\n',
            hasBOM: false
          }
        }),
        writeText
      }
    })

    const activeHost = ref<ExtensionHost>(makeResourceHost('res-1', 'src-1'))
    const editorRef = ref<{ flush: () => Promise<void> } | null>(null)
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { ref: editorRef, host: activeHost.value }) })
    app.mount(container)
    await flushMicrotasks()

    const view = getEditorView(container)
    replaceDoc(view, 'const a = 2\n')
    await flushMicrotasks()
    const inFlightFlush = editorRef.value!.flush()
    await vi.advanceTimersByTimeAsync(350)
    await flushMicrotasks()

    // Enter IME composition and immediately switch resource while writeText is still in flight.
    view.contentDOM.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    activeHost.value = makeResourceHost('res-2', 'src-2')
    await vi.waitFor(() => {
      expect(getEditorView(container!).state.doc.toString()).toBe('const b = 2\n')
    })

    resolveFirstWrite!({ revision: 'rev-1b', sizeBytes: 12 })
    await inFlightFlush
    await flushMicrotasks()

    // Subsequent edits on the new resource must NOT stay trapped by stale isComposing=true.
    replaceDoc(getEditorView(container), 'const b = 3\n')
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(300)
    await flushMicrotasks()
    expect(writeText).toHaveBeenCalledTimes(2)

    app.unmount()
  })

  it('shows persistent readonly badge and keeps CM6 non-editable when host.readonly is true', async () => {
    const writeText = vi.fn<ExtensionHost['fs']['writeText']>(async () => ({ revision: 'rev-2', sizeBytes: 1 }))
    const host = makeHost({
      readonly: true,
      fs: {
        readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
          content: 'const locked = true\n',
          revision: 'rev-1',
          lineEnding: '\n',
          hasBOM: false,
          readOnly: true
        })),
        writeText
      }
    })

    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { host }) })
    app.mount(container)
    await flushMicrotasks()

    const badge = container.querySelector('[data-testid="status-readonly"]')
    expect(badge?.textContent?.trim()).toBe('只读')
    const view = getEditorView(container)
    expect(view.state.readOnly).toBe(true)
    expect(writeText).not.toHaveBeenCalled()

    app.unmount()
  })

  it('switches UI copy reactively when host.context.locale changes to en', async () => {
    const baseHost = makeHost({
      readonly: true,
      context: {
        ...makeHost().context,
        locale: 'en'
      }
    })
    const activeHost = ref<ExtensionHost>(baseHost)
    container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp({ render: () => h(CodeEditor, { host: activeHost.value }) })
    app.mount(container)
    await flushMicrotasks()

    expect(container.querySelector('[data-testid="status-readonly"]')?.textContent?.trim()).toBe('Read-only')
    expect(getEditorView(container).contentDOM.getAttribute('aria-label')).toBe('Code editor')

    activeHost.value = {
      ...baseHost,
      context: { ...baseHost.context, locale: 'zh-CN' }
    }
    await flushMicrotasks()

    expect(container.querySelector('[data-testid="status-readonly"]')?.textContent?.trim()).toBe('只读')
    expect(getEditorView(container).contentDOM.getAttribute('aria-label')).toBe('代码编辑器')

    app.unmount()
  })
})
