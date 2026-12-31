import '@/assets/global.css'
import '@greypan/web-ui'

import CodeEditorPreview from '@greypan/interweave-ext-code-editor/preview'
import { EXTENSION_THEME_TOKENS, type ExtensionHost } from '@greypan/interweave-extension-sdk'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref } from 'vue'

function makeHost(id: string, filePath: string, content: string, appearance: 'light' | 'dark' = 'dark'): ExtensionHost {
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
        revision: 'rev-1',
        lineEnding: '\n',
        hasBOM: false
      })),
      writeText: vi.fn<ExtensionHost['fs']['writeText']>(async () => ({
        revision: 'rev-2',
        sizeBytes: content.length
      }))
    },
    ui: {
      toast: vi.fn<ExtensionHost['ui']['toast']>(),
      confirm: vi.fn<ExtensionHost['ui']['confirm']>(async () => true),
      theme: {
        appearance,
        accent: '',
        onAccent: '',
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

const LONG_CODE = [
  'function demo() {',
  '  if (cond) {',
  `    const nestedLongLine = "${'abcdefghijklmnopqrstuvwxyz0123456789_'.repeat(5)}";`,
  '    return nestedLongLine;',
  '  }',
  '}',
  'function second() {',
  '  if (other) {',
  '    return 3;',
  '  }',
  '}',
  ...Array.from({ length: 120 }, (_, i) => {
    const n = i + 1
    return n % 5 === 0
      ? `export const longLine${n} = "${'abcdefghijklmnopqrstuvwxyz0123456789_'.repeat(6)}";`
      : `const value${n}: number = ${n};`
  })
].join('\n')

let container: HTMLElement | null = null

afterEach(() => {
  vi.useRealTimers()
  container?.remove()
  container = null
})

describe('builtin.code-editor inside <web-ui-theme> ShadowRoot (browser)', () => {
  it('mounts CM6 with root=document after ShadowRoot upgrade, highlights syntax, wraps long lines without horizontal scrolling, and switches resources without stale writes', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)

    const mounted = ref(false)
    const activeHost = ref<ExtensionHost>(makeHost('res-1', '/tmp/scroll.ts', LONG_CODE, 'dark'))
    const app = createApp({
      render: () =>
        h(
          'web-ui-theme',
          {
            appearance: activeHost.value.ui.theme.appearance,
            style: 'display:block;height:600px;width:800px;'
          },
          [
            mounted.value
              ? h('div', { style: 'height:600px;width:800px;display:flex;flex-direction:column;' }, [
                  h(CodeEditorPreview, { host: activeHost.value })
                ])
              : null
          ]
        )
    })
    app.mount(container)
    await nextTick()
    // Ensure <web-ui-theme> has finished upgrading its ShadowRoot before mounting CM6.
    await vi.waitFor(() => {
      const themeEl = container!.querySelector('web-ui-theme')
      expect(themeEl?.shadowRoot).not.toBeNull()
    })

    mounted.value = true
    await vi.waitFor(() => {
      expect(container!.querySelector('.cm-editor')).not.toBeNull()
    })

    const themeEl = container.querySelector('web-ui-theme')
    const cmContent = container.querySelector<HTMLElement>('.cm-content')
    if (!cmContent) throw new Error('Expected .cm-content to be mounted')

    // Regression guard: without explicit `root: document`, CM6 injects adoptedStyleSheets into <web-ui-theme> ShadowRoot.
    const shadowStyles = (themeEl?.shadowRoot?.adoptedStyleSheets ?? [])
      .map(sheet => [...sheet.cssRules].map(rule => rule.cssText).join('\n'))
      .join('\n')
    expect(shadowStyles).not.toContain('.cm-editor')

    const scroller = container.querySelector<HTMLElement>('.cm-scroller')
    if (!scroller) throw new Error('Expected .cm-scroller to be mounted')
    expect(getComputedStyle(scroller).display).toBe('flex')
    await vi.waitFor(() => {
      expect(getComputedStyle(scroller).overflowX).toBe('hidden')
      expect(getComputedStyle(scroller).overflowY).toBe('scroll')
      expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight)
    })
    expect(cmContent.classList.contains('cm-lineWrapping')).toBe(true)
    expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth)
    scroller.scrollLeft = 200
    expect(scroller.scrollLeft).toBe(0)

    const lines = [...container.querySelectorAll<HTMLElement>('.cm-line')]
    const longLine = lines.find(line => line.textContent?.includes('longLine5'))
    const shortLine = lines.find(line => line.textContent?.includes('value1:'))
    if (!longLine || !shortLine) throw new Error('Expected both long and short code lines to be rendered')
    expect(longLine.getBoundingClientRect().height).toBeGreaterThan(shortLine.getBoundingClientRect().height * 1.5)

    const indentMarkedLines = [...container.querySelectorAll<HTMLElement>('.cm-line.cm-indent-markers')]
    expect(indentMarkedLines.length).toBeGreaterThan(0)
    expect(indentMarkedLines[0]!.getAttribute('style')).toContain('--indent-markers')
    expect(indentMarkedLines[0]!.getAttribute('style')).toContain('repeating-linear-gradient')
    expect(getComputedStyle(indentMarkedLines[0]!, '::before').backgroundImage).not.toBe('none')
    const nestedLongLine = lines.find(line => line.textContent?.includes('nestedLongLine'))
    if (!nestedLongLine) throw new Error('Expected the indented wrapped long line to be rendered')
    expect(nestedLongLine.classList.contains('cm-indent-markers')).toBe(true)
    expect(nestedLongLine.getBoundingClientRect().height).toBeGreaterThan(
      shortLine.getBoundingClientRect().height * 1.5
    )

    const guideLineWith = (text: string): HTMLElement => {
      const line = [...container!.querySelectorAll<HTMLElement>('.cm-line.cm-indent-markers')].find(el =>
        el.textContent?.includes(text)
      )
      if (!line) throw new Error(`Expected indentation-guide line containing ${text}`)
      return line
    }
    const activeGuideLine = guideLineWith('if (cond)')
    const inactiveGuideLine = guideLineWith('if (other)')
    expect(activeGuideLine.getAttribute('style')).toContain('var(--indent-marker-active-bg-color)')
    expect(activeGuideLine.getAttribute('style')).not.toContain('var(--indent-marker-bg-color)')
    expect(inactiveGuideLine.getAttribute('style')).toContain('var(--indent-marker-bg-color)')
    expect(inactiveGuideLine.getAttribute('style')).not.toContain('--indent-marker-active-bg-color')
    const lineComputed = getComputedStyle(inactiveGuideLine)
    const beforeComputed = getComputedStyle(inactiveGuideLine, '::before')
    expect(beforeComputed.left).not.toBe('2px')
    expect(Number.parseFloat(beforeComputed.left) + Number.parseFloat(beforeComputed.backgroundPositionX)).toBeCloseTo(
      Number.parseFloat(lineComputed.paddingLeft),
      0
    )

    const darkGuideColor = getComputedStyle(inactiveGuideLine).getPropertyValue('--indent-marker-bg-color')
    const darkActiveColor = getComputedStyle(activeGuideLine).getPropertyValue('--indent-marker-active-bg-color')
    const darkTokenColor = getComputedStyle(inactiveGuideLine).getPropertyValue('--wui-color-text-secondary').trim()
    const darkAccentColor = getComputedStyle(activeGuideLine).getPropertyValue('--wui-color-accent').trim()
    expect(darkTokenColor).not.toBe('')
    expect(darkAccentColor).not.toBe('')
    expect(darkGuideColor).toContain('color-mix')
    expect(darkGuideColor).toContain('28%')
    expect(darkGuideColor).toContain(darkTokenColor)
    expect(darkActiveColor).toContain('color-mix')
    expect(darkActiveColor).toContain('55%')
    expect(darkActiveColor).toContain(darkAccentColor)
    const darkBackground = getComputedStyle(inactiveGuideLine, '::before').backgroundImage

    activeHost.value = {
      ...activeHost.value,
      ui: { ...activeHost.value.ui, theme: { ...activeHost.value.ui.theme, appearance: 'light' } }
    }
    await vi.waitFor(() => {
      const lightLine = guideLineWith('if (other)')
      const lightGuideColor = getComputedStyle(lightLine).getPropertyValue('--indent-marker-bg-color')
      const lightTokenColor = getComputedStyle(lightLine).getPropertyValue('--wui-color-text-secondary').trim()
      expect(lightTokenColor).not.toBe('')
      expect(lightTokenColor).not.toBe(darkTokenColor)
      expect(lightGuideColor).toContain('color-mix')
      expect(lightGuideColor).toContain('22%')
      expect(lightGuideColor).toContain(lightTokenColor)
      expect(
        getComputedStyle(guideLineWith('if (cond)')).getPropertyValue('--indent-marker-active-bg-color')
      ).toContain('45%')
      expect(getComputedStyle(lightLine, '::before').backgroundImage).not.toBe(darkBackground)
    })
    activeHost.value = {
      ...activeHost.value,
      ui: { ...activeHost.value.ui, theme: { ...activeHost.value.ui.theme, appearance: 'dark' } }
    }
    await vi.waitFor(() => {
      expect(getComputedStyle(guideLineWith('if (other)')).getPropertyValue('--indent-marker-bg-color')).toBe(
        darkGuideColor
      )
    })

    await vi.waitFor(() => {
      const spans = [...container!.querySelectorAll('.cm-content .cm-line span')]
      const distinctColors = new Set(spans.map(s => getComputedStyle(s).color))
      expect(distinctColors.size).toBeGreaterThan(1)
    })

    // Focus outline exemption guard: host global.css must not draw a double offset outline on .cm-content.
    cmContent.focus()
    expect(getComputedStyle(cmContent).outlineStyle).toBe('none')

    // Make a real dirty edit before switching so the non-write assertion exercises the discard path.
    // Focus BEFORE installing fake timers and use userEvent.keyboard() instead of userEvent.type():
    // @vitest/browser wraps locator actions (`click`, `type`) in advanceFakeTimersWhilePending(), which
    // ticks vi.advanceTimersByTime(50) every 50ms of real time and causes slow CI typing (>300ms) to
    // fire preview.vue's 300ms autosave debounce mid-typing. `userEvent.keyboard()` is NOT wrapped,
    // keeping fake timers completely frozen until we explicitly advance past 300ms after switching.
    const firstHost = activeHost.value
    const firstWrite = firstHost.fs.writeText
    const nextHost = makeHost('res-2', '/tmp/next.ts', 'export const switched = 42;\n', 'dark')
    await userEvent.click(cmContent)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await userEvent.keyboard('/*DIRTY*/')
      await vi.advanceTimersByTimeAsync(50)
      await nextTick()
      expect(cmContent.textContent).toContain('/*DIRTY*/')
      expect(firstHost.setDirty).toHaveBeenCalledWith(true)
      expect(firstWrite).not.toHaveBeenCalled()

      // Non-keyed in-place resource switch must cancel the pending 300ms autosave and never write stale edits.
      activeHost.value = nextHost
      await nextTick()
      await vi.advanceTimersByTimeAsync(500)
    } finally {
      vi.useRealTimers()
    }

    await vi.waitFor(() => {
      expect(container!.querySelector('.cm-content')?.textContent).toContain('switched = 42')
    })
    expect(firstWrite).not.toHaveBeenCalled()
    expect(nextHost.fs.writeText).not.toHaveBeenCalled()

    app.unmount()
  })
})
