import '..'
import '@/components/theme'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { cleanupElement, query, waitForUpdate } from '@/shared/test-utils'

afterEach(() => document.body.replaceChildren())

describe('WebUiTextarea variant（浏览器）', () => {
  it('glass 保留毛玻璃底色，secondary 浅灰填充，ghost 全透明', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    const el = document.createElement('web-ui-textarea')
    theme.append(el)
    document.body.append(theme)

    try {
      await waitForUpdate(el)
      const inner = query<HTMLElement>(el.shadowRoot, '.wui-textarea-inner')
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

  it('圆角跟随 --wui-control-size 的一半（18px），不受 --wui-radius-menu 影响', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    theme.style.setProperty('--wui-radius-menu', '28px')
    const el = document.createElement('web-ui-textarea')
    theme.append(el)
    document.body.append(theme)

    try {
      await waitForUpdate(el)
      const inner = query<HTMLElement>(el.shadowRoot, '.wui-textarea-inner')
      const probe = document.createElement('div')
      probe.style.height = 'var(--wui-control-size)'
      theme.append(probe)
      const baseControlSize = probe.offsetHeight
      probe.remove()
      const baseRadius = Number.parseFloat(getComputedStyle(inner).borderRadius)
      expect(baseRadius).toBeCloseTo(baseControlSize / 2, 1)

      const nextControlSize = baseControlSize + 4
      el.style.setProperty('--wui-control-size', `${nextControlSize}px`)
      await waitForUpdate(el)
      expect(Number.parseFloat(getComputedStyle(inner).borderRadius)).toBeCloseTo(nextControlSize / 2, 1)
    } finally {
      cleanupElement(el)
      theme.remove()
    }
  })
})
