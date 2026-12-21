import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { waitForFrame } from '@/shared/test-utils'

import { defineOverlay } from '../overlay'

afterEach(() => {
  document.body.replaceChildren()
})

function createEl(cssText: string): HTMLElement {
  const el = document.createElement('div')
  el.style.cssText = cssText
  document.body.appendChild(el)
  return el
}

describe('defineOverlay visualViewport & available-height', () => {
  it('writes --wui-internal-overlay-available-height in px on open and clears it on close and dispose', async () => {
    const anchor = createEl('position:fixed;left:100px;top:100px;width:120px;height:40px;')
    const overlay = createEl('position:fixed;width:150px;height:200px;')
    const ctx = defineOverlay().make({ anchor, overlay })

    ctx.open()
    await waitForFrame()
    await waitForFrame()

    const val = overlay.style.getPropertyValue('--wui-internal-overlay-available-height').trim()
    expect(val).toMatch(/^\d+(\.\d+)?px$/)

    ctx.close()
    await waitForFrame()
    expect(overlay.style.getPropertyValue('--wui-internal-overlay-available-height')).toBe('')

    ctx.open()
    await waitForFrame()
    await waitForFrame()
    expect(overlay.style.getPropertyValue('--wui-internal-overlay-available-height').trim()).toMatch(/^\d+(\.\d+)?px$/)

    ctx.dispose()
    expect(overlay.style.getPropertyValue('--wui-internal-overlay-available-height')).toBe('')
  })

  it('attaches and removes window.visualViewport resize/scroll listeners across open/close', async () => {
    const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>()
    const mockVv = {
      addEventListener: vi.fn<(type: string, fn: EventListenerOrEventListenerObject) => void>((type, fn) => {
        if (!listeners.has(type)) listeners.set(type, new Set())
        listeners.get(type)!.add(fn)
      }),
      removeEventListener: vi.fn<(type: string, fn: EventListenerOrEventListenerObject) => void>((type, fn) => {
        listeners.get(type)?.delete(fn)
      })
    }

    const origDesc = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: mockVv })

    try {
      const anchor = createEl('position:fixed;left:100px;top:100px;width:120px;height:40px;')
      const overlay = createEl('position:fixed;width:150px;height:200px;')
      const ctx = defineOverlay().make({ anchor, overlay })

      ctx.open()
      await waitForFrame()

      const initialResizeCount = listeners.get('resize')?.size ?? 0
      const initialScrollCount = listeners.get('scroll')?.size ?? 0
      expect(initialResizeCount).toBe(1)
      expect(initialScrollCount).toBe(1)

      // Repeated updatePosition() calls must not leak additional visualViewport listeners
      ctx.update({})
      ctx.update({})
      ctx.update({})
      await waitForFrame()
      expect(listeners.get('resize')?.size).toBe(initialResizeCount)
      expect(listeners.get('scroll')?.size).toBe(initialScrollCount)

      ctx.close()
      await waitForFrame()

      expect(listeners.get('resize')?.size ?? 0).toBe(0)
      expect(listeners.get('scroll')?.size ?? 0).toBe(0)

      ctx.dispose()
    } finally {
      if (origDesc) Object.defineProperty(window, 'visualViewport', origDesc)
      else Reflect.deleteProperty(window, 'visualViewport')
    }
  })
})
