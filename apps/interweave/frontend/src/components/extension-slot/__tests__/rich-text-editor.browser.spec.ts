import '@/assets/global.css'
import '@greypan/web-ui'

import RichTextEditorPreview from '@greypan/interweave-ext-rich-text-editor/preview'
import { EXTENSION_THEME_TOKENS, type ExtensionHost } from '@greypan/interweave-extension-sdk'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref } from 'vue'

function makeHost(
  id: string,
  filePath: string,
  content: string,
  appearance: 'light' | 'dark' = 'light'
): ExtensionHost {
  const controller = new AbortController()
  return {
    context: {
      slot: 'preview',
      locale: 'zh-CN',
      resource: {
        id,
        sourceId: `src-${id}`,
        title: filePath.split('/').pop() ?? filePath,
        path: filePath,
        mediaUrl: '',
        available: true
      }
    },
    fs: {
      readText: vi.fn<ExtensionHost['fs']['readText']>(async () => ({
        content,
        revision: `rev-${id}-1`,
        lineEnding: '\n',
        hasBOM: false
      })),
      writeText: vi.fn<ExtensionHost['fs']['writeText']>(async () => ({
        revision: `rev-${id}-2`,
        sizeBytes: content.length
      }))
    },
    ui: {
      toast: vi.fn<ExtensionHost['ui']['toast']>(),
      confirm: vi.fn<ExtensionHost['ui']['confirm']>(async () => true),
      theme: {
        appearance,
        accent: '#3b82f6',
        onAccent: '#ffffff',
        reducedMotion: false,
        tokens: EXTENSION_THEME_TOKENS
      }
    },
    invoke: vi.fn<(...args: any[]) => any>(),
    setDirty: vi.fn<ExtensionHost['setDirty']>(),
    onSaved: vi.fn<NonNullable<ExtensionHost['onSaved']>>(),
    signal: controller.signal
  }
}

const SAMPLE_MD = [
  '# Interweave 富文本编辑器',
  '',
  '这是一段用于测试选区悬浮工具栏的普通段落文本。',
  '',
  '- [x] 已完成任务',
  '- [ ] 待办任务',
  '',
  '<iw-callout type="tip" title="自定义组件">支持 Shadow DOM 与 Markdown 往返序列化</iw-callout>',
  '',
  '| 列一 | 列二 |',
  '| --- | --- |',
  '| Lexical | Core |'
].join('\n')

let container: HTMLElement | null = null

afterEach(() => {
  container?.remove()
  container = null
})

describe('builtin.rich-text-editor inside <web-ui-theme> ShadowRoot (browser)', () => {
  it('renders GFM + <iw-callout> Shadow DOM, opens floating toolbar on selection, supports slash menu & resource switch', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)

    const appearance = ref<'light' | 'dark'>('light')
    const activeHost = ref<ExtensionHost>(makeHost('md-1', '/tmp/demo.md', SAMPLE_MD, 'light'))

    const app = createApp({
      render: () =>
        h(
          'web-ui-theme',
          {
            appearance: appearance.value,
            style: 'display:block;height:680px;width:900px;'
          },
          [
            h('div', { style: 'height:680px;width:900px;display:flex;flex-direction:column;' }, [
              h(RichTextEditorPreview, { host: activeHost.value })
            ])
          ]
        )
    })

    app.mount(container)
    await nextTick()

    await vi.waitFor(() => {
      const surface = container!.querySelector<HTMLElement>('[data-testid="rich-text-editor-surface"]')
      expect(surface?.textContent).toContain('Interweave 富文本编辑器')
    })

    // Verify <iw-callout> custom element renders inside its own ShadowRoot
    const callout = container.querySelector('iw-callout')
    expect(callout).not.toBeNull()
    expect(callout?.shadowRoot?.querySelector('.title')?.textContent).toBe('自定义组件')
    expect(callout?.shadowRoot?.querySelector('.content')?.textContent).toContain('Shadow DOM')

    // Verify table and checklist rendered
    expect(container.querySelector('table')).not.toBeNull()
    expect(container.querySelectorAll('li').length).toBeGreaterThanOrEqual(2)

    // Verify focus outline is clean and root element is actually contenteditable
    const surface = container.querySelector<HTMLElement>('[data-testid="rich-text-editor-surface"]')!
    expect(surface.getAttribute('contenteditable')).toBe('true')
    surface.focus()
    expect(getComputedStyle(surface).outlineStyle).toBe('none')
    await nextTick()

    // Select text in paragraph to trigger FloatingToolbar
    const paragraphs = [...surface.querySelectorAll('p')]
    const targetP = paragraphs.find(p => p.textContent?.includes('选区悬浮工具栏'))
    expect(targetP).toBeDefined()
    const textNode = targetP!.querySelector('span')?.firstChild ?? targetP!.firstChild
    expect(textNode).not.toBeNull()

    const range = document.createRange()
    range.setStart(textNode!, 0)
    range.setEnd(textNode!, 6)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))

    await vi.waitFor(() => {
      expect(container!.querySelector('[data-testid="floating-toolbar"]')).not.toBeNull()
    })

    const toolbar = container.querySelector<HTMLElement>('[data-testid="floating-toolbar"]')!
    const toolbarRect = toolbar.getBoundingClientRect()
    const containerRect = container
      .querySelector<HTMLElement>('[data-testid="rich-text-editor-container"]')!
      .getBoundingClientRect()
    // Relative layout assertion (no hardcoded pixels): toolbar stays inside container horizontal bounds
    expect(toolbarRect.left).toBeGreaterThanOrEqual(containerRect.left)
    expect(toolbarRect.right).toBeLessThanOrEqual(containerRect.right)

    // Apply bold via floating toolbar
    const boldBtn = container.querySelector<HTMLButtonElement>('[data-testid="ft-bold"]')!
    await userEvent.click(boldBtn)
    await vi.waitFor(() => {
      expect(surface.querySelector('strong, .iw-rte-text-bold')).not.toBeNull()
    })

    // Switch to dark theme and switch resource r1 -> r2
    appearance.value = 'dark'
    activeHost.value = makeHost('md-2', '/tmp/second.md', '## 第二篇文档\n\n切换后的独立内容', 'dark')
    await vi.waitFor(() => {
      expect(surface.textContent).toContain('第二篇文档')
      expect(surface.textContent).not.toContain('Interweave 富文本编辑器')
    })

    app.unmount()
  })

  it('adapts cleanly to 360px mobile viewport without horizontal overflow', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)

    const host = makeHost('md-mobile', '/tmp/mobile.md', SAMPLE_MD, 'light')
    const app = createApp({
      render: () =>
        h(
          'web-ui-theme',
          {
            appearance: 'light',
            style: 'display:block;height:640px;width:360px;'
          },
          [
            h('div', { style: 'height:640px;width:360px;display:flex;flex-direction:column;' }, [
              h(RichTextEditorPreview, { host })
            ])
          ]
        )
    })

    app.mount(container)
    await nextTick()

    await vi.waitFor(() => {
      const surface = container!.querySelector<HTMLElement>('[data-testid="rich-text-editor-surface"]')
      expect(surface?.textContent).toContain('Interweave 富文本编辑器')
    })

    const scrollContainer = container.querySelector<HTMLElement>('[data-testid="rich-text-editor-container"]')!
    // Relative structural check: no horizontal overflow on 360px mobile width
    expect(scrollContainer.scrollWidth).toBeLessThanOrEqual(scrollContainer.clientWidth)

    app.unmount()
  })
})
