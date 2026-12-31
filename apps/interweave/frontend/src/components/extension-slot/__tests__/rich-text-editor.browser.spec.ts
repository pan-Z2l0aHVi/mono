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

function deepQueryAll<T extends Element>(root: ParentNode, selector: string): T[] {
  const found: T[] = []
  const visit = (node: ParentNode) => {
    for (const el of node.querySelectorAll<T>(selector)) found.push(el)
    for (const el of node.querySelectorAll('*')) {
      if (el.shadowRoot) visit(el.shadowRoot)
    }
  }
  visit(root)
  return found
}

async function mountEditor(content: string, appearance: 'light' | 'dark' = 'light') {
  container = document.createElement('div')
  document.body.appendChild(container)
  const host = makeHost('md-feature', '/tmp/feature.md', content, appearance)
  const app = createApp({
    render: () =>
      h(
        'web-ui-theme',
        {
          appearance,
          style: 'display:block;height:680px;width:900px;'
        },
        [
          h('div', { style: 'height:680px;width:900px;display:flex;flex-direction:column;' }, [
            h(RichTextEditorPreview, { host })
          ])
        ]
      )
  })
  app.mount(container)
  await nextTick()
  await vi.waitFor(() => {
    const surface = container!.querySelector<HTMLElement>('[data-testid="rich-text-editor-surface"]')
    expect(surface?.textContent?.length ?? 0).toBeGreaterThan(0)
  })
  const surface = container.querySelector<HTMLElement>('[data-testid="rich-text-editor-surface"]')!
  return { app, host, surface }
}

describe('builtin.rich-text-editor inside <web-ui-theme> ShadowRoot (browser)', () => {
  it('protects lossy Markdown and shows the syntax count in the protected status pill', async () => {
    const lossyMd = '---\ntitle: Test\n---\n\n正文含 ![img](./a.png) 内嵌图片'
    const { app } = await mountEditor(lossyMd)
    try {
      await vi.waitFor(() => {
        expect(container!.querySelector('[data-testid="status-protected"]')).not.toBeNull()
      })
      const pill = container!.querySelector<HTMLElement>('[data-testid="status-protected"]')!
      expect(pill.textContent?.replace(/\s+/g, ' ')).toContain('检测到 2 类扩展 Markdown 语法')
      const rteContainer = deepQueryAll<HTMLElement>(container!, '.iw-rte-container')[0]
      expect(getComputedStyle(rteContainer!).fontFamily).toContain('Interweave Digits')
    } finally {
      app.unmount()
    }
  })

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

describe('builtin.rich-text-editor interactions (browser)', () => {
  it('opens block conversion menu as a web-ui-dropdown and converts a block', async () => {
    const { app, surface } = await mountEditor(SAMPLE_MD)
    try {
      const rteContainer = deepQueryAll<HTMLElement>(container!, '.iw-rte-container')[0]
      expect(rteContainer).toBeTruthy()
      expect(getComputedStyle(rteContainer!).fontFamily).toContain('Interweave Digits')

      const heading = surface.querySelector('h1')!
      const rect = heading.getBoundingClientRect()
      heading.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: rect.left + 8, clientY: rect.top + rect.height / 2 })
      )
      await vi.waitFor(() => {
        expect(container!.querySelector('[data-testid="block-gutter"]')).not.toBeNull()
      })

      const handle = container!.querySelector<HTMLElement>('[data-testid="gutter-handle-btn"]')!
      await userEvent.click(handle)
      await vi.waitFor(() => {
        const headers = deepQueryAll<HTMLElement>(document, 'web-ui-dropdown-header')
        expect(headers.some(header => header.textContent?.includes('转换为'))).toBe(true)
      })
      const items = deepQueryAll<HTMLElement>(document, 'web-ui-dropdown-item')
      const labels = items.map(item => item.textContent?.trim() ?? '')
      expect(labels).toEqual(expect.arrayContaining(['正文', '标题 1', '待办清单', '删除当前块']))
      expect(container!.querySelector('.iw-rte-block-menu')).toBeNull()

      const h2Item = items.find(item => item.textContent?.includes('标题 2'))!
      await userEvent.click(h2Item)
      await vi.waitFor(() => {
        expect(container!.querySelector('[data-testid="rich-text-editor-surface"] h2')?.textContent).toContain(
          'Interweave 富文本编辑器'
        )
      })
    } finally {
      app.unmount()
    }
  })

  it('anchors table row/column handles to the table edge with outer-only radius and ellipsis icons', async () => {
    const { app, surface } = await mountEditor(SAMPLE_MD)
    try {
      const cell = surface.querySelector('td')!
      const cellRect = cell.getBoundingClientRect()
      cell.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          clientX: cellRect.left + 8,
          clientY: cellRect.top + 8
        })
      )
      await vi.waitFor(() => {
        expect(container!.querySelector('[data-testid="table-row-handle"]')).not.toBeNull()
        expect(container!.querySelector('[data-testid="table-col-handle"]')).not.toBeNull()
      })
      const table = surface.querySelector('table')!
      const tableRect = table.getBoundingClientRect()
      const rowHandle = container!.querySelector<HTMLElement>('[data-testid="table-row-handle"]')!
      const colHandle = container!.querySelector<HTMLElement>('[data-testid="table-col-handle"]')!

      const rowRect = rowHandle.getBoundingClientRect()
      expect(Math.abs(rowRect.right - tableRect.left)).toBeLessThanOrEqual(1)
      const rowStyle = getComputedStyle(rowHandle)
      expect(rowStyle.borderTopWidth).toBe('0px')
      expect(parseFloat(rowStyle.borderTopLeftRadius)).toBeGreaterThan(0)
      expect(parseFloat(rowStyle.borderBottomLeftRadius)).toBeGreaterThan(0)
      expect(parseFloat(rowStyle.borderTopRightRadius)).toBe(0)
      expect(parseFloat(rowStyle.borderBottomRightRadius)).toBe(0)
      expect(rowHandle.querySelector('web-ui-icon')).not.toBeNull()

      const colRect = colHandle.getBoundingClientRect()
      expect(Math.abs(colRect.bottom - tableRect.top)).toBeLessThanOrEqual(1)
      const colStyle = getComputedStyle(colHandle)
      expect(parseFloat(colStyle.borderTopLeftRadius)).toBeGreaterThan(0)
      expect(parseFloat(colStyle.borderTopRightRadius)).toBeGreaterThan(0)
      expect(parseFloat(colStyle.borderBottomLeftRadius)).toBe(0)
      expect(parseFloat(colStyle.borderBottomRightRadius)).toBe(0)
      expect(colHandle.querySelector('web-ui-icon')).not.toBeNull()
    } finally {
      app.unmount()
    }
  })

  it('renders checklist markers with web-ui-checkbox and toggles the list item', async () => {
    const { app, surface } = await mountEditor(SAMPLE_MD)
    try {
      await vi.waitFor(() => {
        expect(container!.querySelectorAll('web-ui-checkbox').length).toBeGreaterThanOrEqual(2)
      })
      const boxes = [...container!.querySelectorAll<HTMLElement & { checked: boolean }>('web-ui-checkbox')]
      expect(boxes[0]!.checked).toBe(true)
      expect(boxes[1]!.checked).toBe(false)

      await userEvent.click(boxes[1]!)
      await vi.waitFor(() => {
        const items = [...surface.querySelectorAll('li[role="checkbox"]')]
        expect(items[1]?.getAttribute('aria-checked')).toBe('true')
        expect(container!.querySelectorAll<HTMLElement & { checked: boolean }>('web-ui-checkbox')[1]!.checked).toBe(
          true
        )
      })
    } finally {
      app.unmount()
    }
  })

  it('uses web-ui-button-group for image toolbar and clears image selection when clicking outside the editor', async () => {
    const imageMd =
      '![示例图](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==)'
    const { app, surface } = await mountEditor(imageMd)
    try {
      await vi.waitFor(() => {
        expect(surface.querySelector('[data-lexical-image-node]')).not.toBeNull()
      })
      const img = surface.querySelector<HTMLImageElement>('img.iw-rte-img-el')!
      await userEvent.click(img)
      await vi.waitFor(() => {
        expect(surface.querySelector('.iw-rte-img-frame')?.hasAttribute('data-selected')).toBe(true)
      })
      const toolbar = surface.querySelector<HTMLElement>('web-ui-button-group.iw-rte-img-toolbar')!
      expect(toolbar).not.toBeNull()
      expect(toolbar.querySelectorAll('web-ui-button').length).toBe(7)
      const activeBtn = toolbar.querySelector<HTMLElement>('web-ui-button[data-active="true"]')
      expect(activeBtn).not.toBeNull()
      const activeInner = activeBtn?.shadowRoot?.querySelector('button')
      expect(activeInner).not.toBeNull()
      expect(getComputedStyle(activeInner!).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
      await vi.waitFor(() => {
        expect(Number(getComputedStyle(toolbar).opacity)).toBeGreaterThan(0.9)
      })

      const centerBtn = toolbar.querySelector<HTMLElement>('web-ui-button[aria-label="居中"]')!
      centerBtn.click()
      await vi.waitFor(() => {
        expect(surface.querySelector('.iw-rte-img-frame')?.hasAttribute('data-selected')).toBe(true)
        expect(toolbar.querySelector('web-ui-button[aria-label="居中"]')?.hasAttribute('data-active')).toBe(true)
      })

      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      await vi.waitFor(() => {
        expect(surface.querySelector('.iw-rte-img-frame')?.hasAttribute('data-selected')).toBe(false)
      })
    } finally {
      app.unmount()
    }
  })
})
