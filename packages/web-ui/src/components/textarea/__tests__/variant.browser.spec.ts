import '..'
import '@/components/theme'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { cleanupElement, waitForUpdate } from '@/shared/test-utils'

import type { WebUiTextarea } from '..'

afterEach(() => document.body.replaceChildren())

describe('WebUiTextarea variant（浏览器）', () => {
  it('glass 保留毛玻璃底色，secondary 浅灰填充，ghost 全透明', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-textarea') as WebUiTextarea
    theme.append(el)
    document.body.append(theme)

    try {
      await waitForUpdate(el)
      const inner = el.shadowRoot!.querySelector<HTMLElement>('.wui-textarea-inner')!
      expect(inner.classList.contains('wui-glass')).toBe(true)
      expect(getComputedStyle(inner).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')

      el.variant = 'secondary'
      await waitForUpdate(el)
      expect(inner.classList.contains('wui-glass')).toBe(false)
      expect(getComputedStyle(inner).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')

      el.variant = 'ghost'
      await waitForUpdate(el)
      expect(inner.classList.contains('wui-glass')).toBe(false)
      expect(getComputedStyle(inner).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    } finally {
      cleanupElement(el)
      theme.remove()
    }
  })
})
