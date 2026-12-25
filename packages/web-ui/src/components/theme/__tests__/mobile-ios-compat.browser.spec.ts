import '@/components/back-top'
import '@/components/button'
import '@/components/context-menu'
import '@/components/drawer'
import '@/components/dropdown'
import '@/components/dropdown-item'
import '@/components/editable-text'
import '@/components/popover'
import '@/components/theme'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { imagePreview } from '@/components/image-preview'
import { getDialog, pollUntil, query, type TestableElement, waitForFrame } from '@/shared/test-utils'

afterEach(() => {
  document.body.replaceChildren()
})

function touchPointer(type: string, init: PointerEventInit): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    composed: true,
    pointerType: 'touch',
    ...init
  })
}

describe('mobile & iOS Safari compatibility (browser)', () => {
  it('drawer respects --wui-safe-area-bottom and honors 0px escape hatch; headless opts out', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    theme.style.setProperty('--wui-safe-area-bottom', '34px')
    const drawer = document.createElement('web-ui-drawer')
    drawer.setAttribute('placement', 'bottom')
    drawer.setAttribute('open', '')
    drawer.textContent = 'Drawer body'
    theme.appendChild(drawer)
    document.body.appendChild(theme)
    await drawer.updateComplete
    await waitForFrame()

    const dialog = getDialog(drawer)
    const bottomWithSafeArea = Number.parseFloat(getComputedStyle(dialog).bottom)

    // Escape hatch: 0px disables safe-area inset
    drawer.style.setProperty('--wui-safe-area-bottom', '0px')
    await waitForFrame()
    const baseBottom = Number.parseFloat(getComputedStyle(dialog).bottom)
    expect(baseBottom).toBeGreaterThan(0)
    expect(bottomWithSafeArea).toBeCloseTo(baseBottom + 34, 0)

    // Non-headless full height & closed motion transform include both base inset and safe-area-bottom (34px)
    drawer.setAttribute('draggable', '')
    drawer.setAttribute('fullable', '')
    await drawer.updateComplete
    await waitForFrame()
    dialog.style.transition = 'none'
    dialog.classList.add('is-full')
    await waitForFrame()
    const fullHeightBase = dialog.getBoundingClientRect().height

    drawer.style.removeProperty('--wui-safe-area-bottom')
    await waitForFrame()
    const fullHeightWithSafeArea = dialog.getBoundingClientRect().height
    expect(fullHeightWithSafeArea).toBeCloseTo(fullHeightBase - 34, 0)
    dialog.classList.remove('is-full')
    dialog.style.removeProperty('transition')

    const motion = query<HTMLElement>(drawer.shadowRoot, '.wui-drawer-motion')
    motion.style.transition = 'none'
    dialog.classList.remove('is-visible')
    await waitForFrame()
    const closedMatrix = new DOMMatrixReadOnly(getComputedStyle(motion).transform)
    expect(closedMatrix.m42).toBeGreaterThanOrEqual(dialog.offsetHeight + bottomWithSafeArea - 1)
    motion.style.removeProperty('transition')
    dialog.classList.add('is-visible')

    // Headless drawer does not force safe-area inset even when ancestor sets 34px
    drawer.setAttribute('headless', '')
    await drawer.updateComplete
    await waitForFrame()
    expect(Number.parseFloat(getComputedStyle(dialog).bottom)).toBe(0)
  })

  it('back-top applies --wui-safe-area-bottom in window mode but not in container-mode', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    theme.style.setProperty('--wui-safe-area-bottom', '30px')
    const backTop = document.createElement('web-ui-back-top')
    theme.appendChild(backTop)
    document.body.appendChild(theme)
    await backTop.updateComplete
    await waitForFrame()

    const inner = query<HTMLElement>(backTop.shadowRoot, '.back-top-inner')
    const bottomWithSafeArea = Number.parseFloat(getComputedStyle(inner).bottom)

    backTop.style.setProperty('--wui-safe-area-bottom', '0px')
    await waitForFrame()
    const baseBottom = Number.parseFloat(getComputedStyle(inner).bottom)
    expect(baseBottom).toBeGreaterThan(0)
    expect(bottomWithSafeArea).toBeCloseTo(baseBottom + 30, 0)

    // Container mode switches to sticky on host and does not add safe-area-bottom
    backTop.style.removeProperty('--wui-safe-area-bottom')
    const scroller = document.createElement('div')
    scroller.style.cssText = 'height:200px;overflow:auto;'
    theme.appendChild(scroller)
    scroller.appendChild(backTop)
    backTop.scrollTarget = scroller
    await backTop.updateComplete
    await waitForFrame()
    expect(getComputedStyle(backTop).position).toBe('sticky')
    expect(Number.parseFloat(getComputedStyle(backTop).bottom)).toBeCloseTo(baseBottom, 0)
  })

  it('context-menu resolves --wui-safe-area-bottom via shadow probe and cancels long-press on scroll', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    theme.style.setProperty('--wui-safe-area-bottom', '28px')
    const menu = document.createElement('web-ui-context-menu')
    menu.setAttribute('long-press', '')
    menu.setAttribute('long-press-delay', '120')
    menu.innerHTML =
      '<div style="width:200px;height:200px;">Target</div>' +
      '<web-ui-dropdown-item slot="menu">Action</web-ui-dropdown-item>'
    theme.appendChild(menu)
    document.body.appendChild(theme)
    await menu.updateComplete

    const probe = query<HTMLElement>(menu.shadowRoot, '.context-menu-safe-area-probe')
    expect(Number.parseFloat(getComputedStyle(probe).paddingBottom)).toBe(28)

    // Explicit --wui-context-menu-safe-area-bottom overrides --wui-safe-area-bottom
    menu.style.setProperty('--wui-context-menu-safe-area-bottom', '12px')
    expect(Number.parseFloat(getComputedStyle(probe).paddingBottom)).toBe(12)

    // Scroll during long-press cancels opening
    const target = query<HTMLDivElement>(menu, 'div')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      target.dispatchEvent(touchPointer('pointerdown', { pointerId: 10, clientX: 50, clientY: 50 }))
      window.dispatchEvent(new Event('scroll'))
      await vi.advanceTimersByTimeAsync(180)
      expect(menu.isOpen).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('popover closes on touch outside tap (<10px) and stays open on touch drag (>=10px)', async () => {
    const popover = document.createElement('web-ui-popover')
    popover.setAttribute('trigger', 'click')
    popover.innerHTML =
      '<web-ui-button slot="trigger">Open</web-ui-button><div style="padding:8px;">Popover Content</div>'
    document.body.appendChild(popover)
    await popover.updateComplete

    const outside = document.createElement('div')
    outside.style.cssText = 'position:fixed;right:10px;bottom:10px;width:40px;height:40px;'
    document.body.appendChild(outside)

    popover.show()
    await pollUntil(() => popover.open, 'popover did not open')

    // Drag >= 10px outside should NOT close
    outside.dispatchEvent(touchPointer('pointerdown', { pointerId: 21, clientX: 300, clientY: 300 }))
    outside.dispatchEvent(touchPointer('pointerup', { pointerId: 21, clientX: 320, clientY: 300 }))
    await waitForFrame()
    expect(popover.open).toBe(true)

    // Tap < 10px outside SHOULD close
    outside.dispatchEvent(touchPointer('pointerdown', { pointerId: 22, clientX: 300, clientY: 300 }))
    outside.dispatchEvent(touchPointer('pointerup', { pointerId: 22, clientX: 303, clientY: 302 }))
    await pollUntil(() => !popover.open, 'popover did not close on outside touch tap')
  })

  it('dropdown closes on touch outside tap (<10px) and stays open on touch drag (>=10px)', async () => {
    const dropdown = document.createElement('web-ui-dropdown')
    dropdown.innerHTML =
      '<web-ui-button slot="trigger">Menu</web-ui-button><web-ui-dropdown-item>One</web-ui-dropdown-item>'
    document.body.appendChild(dropdown)
    await dropdown.updateComplete

    const outside = document.createElement('div')
    outside.style.cssText = 'position:fixed;right:10px;bottom:10px;width:40px;height:40px;'
    document.body.appendChild(outside)

    dropdown.show()
    await pollUntil(() => dropdown.open, 'dropdown did not open')

    // Drag >= 10px outside should NOT close
    outside.dispatchEvent(touchPointer('pointerdown', { pointerId: 31, clientX: 300, clientY: 300 }))
    outside.dispatchEvent(touchPointer('pointerup', { pointerId: 31, clientX: 300, clientY: 325 }))
    await waitForFrame()
    expect(dropdown.open).toBe(true)

    // Tap < 10px outside SHOULD close
    outside.dispatchEvent(touchPointer('pointerdown', { pointerId: 32, clientX: 300, clientY: 300 }))
    outside.dispatchEvent(touchPointer('pointerup', { pointerId: 32, clientX: 302, clientY: 301 }))
    await pollUntil(() => !dropdown.open, 'dropdown did not close on outside touch tap')
  })

  it('popover suppresses trailing synthetic click within 400ms after touch outside-tap close', async () => {
    const popover = document.createElement('web-ui-popover')
    popover.setAttribute('trigger', 'click')
    popover.innerHTML =
      '<web-ui-button slot="trigger">Open</web-ui-button><div style="padding:8px;">Popover Content</div>'
    document.body.appendChild(popover)
    await popover.updateComplete

    const outside = document.createElement('div')
    outside.style.cssText = 'position:fixed;right:10px;bottom:10px;width:40px;height:40px;'
    document.body.appendChild(outside)

    popover.show()
    await pollUntil(() => popover.open, 'popover did not open')

    const dispatchAt = (now: number, dispatch: () => void) => {
      const spy = vi.spyOn(performance, 'now').mockReturnValue(now)
      try {
        dispatch()
      } finally {
        spy.mockRestore()
      }
    }

    dispatchAt(1000, () => {
      outside.dispatchEvent(touchPointer('pointerdown', { pointerId: 41, clientX: 300, clientY: 300 }))
      outside.dispatchEvent(touchPointer('pointerup', { pointerId: 41, clientX: 302, clientY: 301 }))
    })
    await pollUntil(() => !popover.open, 'popover did not close on touch tap')

    // Trailing synthetic click within 400ms: if outside reopens popover synchronously, document click dedupe must NOT close it
    outside.addEventListener(
      'click',
      () => {
        popover.show()
      },
      { once: true }
    )
    dispatchAt(1100, () => {
      outside.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }))
    })
    await waitForFrame()
    expect(popover.open).toBe(true)

    // After the 400ms dedupe window expires, a trailing outside click is no longer suppressed and closes the popover
    dispatchAt(2000, () => {
      outside.dispatchEvent(touchPointer('pointerdown', { pointerId: 42, clientX: 300, clientY: 300 }))
      outside.dispatchEvent(touchPointer('pointerup', { pointerId: 42, clientX: 302, clientY: 301 }))
    })
    await pollUntil(() => !popover.open, 'popover did not close on second touch tap')

    outside.addEventListener(
      'click',
      () => {
        popover.show()
      },
      { once: true }
    )
    dispatchAt(2420, () => {
      outside.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }))
    })
    await pollUntil(() => !popover.open, 'popover did not close on outside click after 400ms dedupe window')
  })

  it('image-preview respects --wui-safe-area-bottom and honors 0px escape hatch', async () => {
    const theme = document.createElement('web-ui-theme')
    theme.setAttribute('appearance', 'light')
    theme.style.setProperty('--wui-safe-area-bottom', '34px')
    document.body.appendChild(theme)

    const handle = imagePreview({
      images: [{ src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' }],
      toolbar: true,
      container: theme
    })
    try {
      const preview = query<TestableElement>(theme, 'web-ui-image-preview')
      await preview.updateComplete
      await waitForFrame()

      const toolbar = query<HTMLElement>(preview.shadowRoot, '.wui-image-preview-toolbar')
      const bottomWithSafeArea = Number.parseFloat(getComputedStyle(toolbar).bottom)

      preview.style.setProperty('--wui-safe-area-bottom', '0px')
      await waitForFrame()
      const baseBottom = Number.parseFloat(getComputedStyle(toolbar).bottom)
      expect(baseBottom).toBeGreaterThan(0)
      expect(bottomWithSafeArea).toBeCloseTo(baseBottom + 34, 0)
    } finally {
      handle.close()
    }
  })
})
