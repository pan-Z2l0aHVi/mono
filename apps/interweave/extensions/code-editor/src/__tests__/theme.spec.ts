import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { EXTENSION_THEME_TOKENS, type ExtensionTheme } from '@greypan/interweave-extension-sdk'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createEditorThemeExtension, resolveIsDark, watchSystemColorScheme } from '../theme'

function makeTheme(overrides: Partial<ExtensionTheme> = {}): ExtensionTheme {
  return {
    appearance: 'light',
    accent: '',
    onAccent: '',
    reducedMotion: false,
    tokens: EXTENSION_THEME_TOKENS,
    ...overrides
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('code-editor theme adaptation', () => {
  it('resolves dark mode strictly from host appearance and system preference', () => {
    expect(resolveIsDark(makeTheme({ appearance: 'dark' }), false)).toBe(true)
    expect(resolveIsDark(makeTheme({ appearance: 'light' }), true)).toBe(false)
    expect(resolveIsDark(makeTheme({ appearance: 'system' }), true)).toBe(true)
    expect(resolveIsDark(makeTheme({ appearance: 'system' }), false)).toBe(false)
  })

  it('subscribes and cleans up prefers-color-scheme change listener', () => {
    const listeners = new Set<(event: MediaQueryListEvent) => void>()
    const mql = {
      matches: false,
      addEventListener: vi.fn<(type: string, fn: (event: MediaQueryListEvent) => void) => void>((_type, fn) => {
        listeners.add(fn)
      }),
      removeEventListener: vi.fn<(type: string, fn: (event: MediaQueryListEvent) => void) => void>((_type, fn) => {
        listeners.delete(fn)
      })
    }
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => mql)
    )

    const onChange = vi.fn<(prefersDark: boolean) => void>()
    const dispose = watchSystemColorScheme(onChange)
    expect(listeners.size).toBe(1)

    for (const fn of listeners) fn({ matches: true } as MediaQueryListEvent)
    expect(onChange).toHaveBeenCalledWith(true)

    dispose()
    expect(listeners.size).toBe(0)
    expect(mql.removeEventListener).toHaveBeenCalledTimes(1)
  })

  it('applies dark and light CM6 theme classes and consumes host theme tokens without private selectors', () => {
    const hostAccent = 'rgb(12, 34, 56)'
    const host = document.createElement('div')
    document.body.appendChild(host)

    const lightView = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: 'const x = 1',
        extensions: [
          createEditorThemeExtension(
            makeTheme({
              appearance: 'light',
              tokens: { ...EXTENSION_THEME_TOKENS, accent: hostAccent }
            }),
            false
          )
        ]
      })
    })
    expect(lightView.dom.classList.contains('cm-editor')).toBe(true)
    expect(lightView.state.facet(EditorView.darkTheme)).toBe(false)
    lightView.destroy()

    const darkView = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: 'const x = 1',
        extensions: [
          createEditorThemeExtension(
            makeTheme({
              appearance: 'dark',
              tokens: { ...EXTENSION_THEME_TOKENS, accent: hostAccent }
            }),
            true
          )
        ]
      })
    })
    expect(darkView.state.facet(EditorView.darkTheme)).toBe(true)
    darkView.destroy()
    host.remove()

    const styles = Array.from(document.head.querySelectorAll('style'))
      .map(el => el.textContent ?? '')
      .join('\n')
    expect(styles).toContain(hostAccent)
    expect(styles).not.toContain('web-ui-theme')
  })
})
