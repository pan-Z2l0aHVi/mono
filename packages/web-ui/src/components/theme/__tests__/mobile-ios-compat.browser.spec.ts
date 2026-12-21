import '@/components/back-top'
import '@/components/button'
import '@/components/context-menu'
import '@/components/drawer'
import '@/components/dropdown'
import '@/components/dropdown-item'
import '@/components/editable-text'
import '@/components/popover'
import '@/components/theme'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { imagePreview } from '@/components/image-preview'
import { pollUntil, waitForFrame } from '@/shared/test-utils'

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

    const dialog = drawer.shadowRoot?.querySelector<HTMLElement>('dialog')
    expect(dialog).toBeTruthy()
    const bottomWithSafeArea = Number.parseFloat(getComputedStyle(dialog!).bottom)
    expect(bottomWithSafeArea).toBeGreaterThanOrEqual(42)

    // Escape hatch: 0px disables safe-area inset
    drawer.style.setProperty('--wui-safe-area-bottom', '0px')
    await waitForFrame()
    const bottomDisabled = Number.parseFloat(getComputedStyle(dialog!).bottom)
    expect(bottomDisabled).toBe(8)

    // Non-headless closed motion transform includes both inset (8px) and safe-area-bottom (34px)
    drawer.style.removeProperty('--wui-safe-area-bottom')
    drawer.setAttribute('draggable', '')
    drawer.setAttribute('fullable', '')
    await drawer.updateComplete
    await waitForFrame()
    dialog!.classList.add('is-full')
    await waitForFrame()
    const fullHeight = dialog!.getBoundingClientRect().height
    expect(fullHeight).toBeLessThanOrEqual(window.innerHeight - 16 - 34 + 1)
    dialog!.classList.remove('is-full')

    const motion = drawer.shadowRoot?.querySelector<HTMLElement>('.wui-drawer-motion')
    expect(motion).toBeTruthy()
    motion!.style.transition = 'none'
    dialog!.classList.remove('is-visible')
    await waitForFrame()
    const closedMatrix = new DOMMatrixReadOnly(getComputedStyle(motion!).transform)
    expect(closedMatrix.m42).toBeGreaterThanOrEqual(dialog!.offsetHeight + 42 - 1)
    motion!.style.removeProperty('transition')
    dialog!.classList.add('is-visible')

    // Headless drawer does not force safe-area inset even when ancestor sets 34px
    drawer.setAttribute('headless', '')
    await drawer.updateComplete
    await waitForFrame()
    expect(Number.parseFloat(getComputedStyle(dialog!).bottom)).toBe(0)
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

    const inner = backTop.shadowRoot?.querySelector<HTMLElement>('.back-top-inner')
    expect(inner).toBeTruthy()
    expect(Number.parseFloat(getComputedStyle(inner!).bottom)).toBe(50)

    backTop.style.setProperty('--wui-safe-area-bottom', '0px')
    await waitForFrame()
    expect(Number.parseFloat(getComputedStyle(inner!).bottom)).toBe(20)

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
    expect(Number.parseFloat(getComputedStyle(backTop).bottom)).toBe(20)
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

    const probe = menu.shadowRoot?.querySelector<HTMLElement>('.context-menu-safe-area-probe')
    expect(probe).toBeTruthy()
    expect(Number.parseFloat(getComputedStyle(probe!).paddingBottom)).toBe(28)

    // Explicit --wui-context-menu-safe-area-bottom overrides --wui-safe-area-bottom
    menu.style.setProperty('--wui-context-menu-safe-area-bottom', '12px')
    expect(Number.parseFloat(getComputedStyle(probe!).paddingBottom)).toBe(12)

    // Scroll during long-press cancels opening
    const target = menu.querySelector('div')!
    target.dispatchEvent(touchPointer('pointerdown', { pointerId: 10, clientX: 50, clientY: 50 }))
    window.dispatchEvent(new Event('scroll'))
    await new Promise(resolve => setTimeout(resolve, 180))
    expect(menu.isOpen).toBe(false)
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

    outside.dispatchEvent(touchPointer('pointerdown', { pointerId: 41, clientX: 300, clientY: 300 }))
    outside.dispatchEvent(touchPointer('pointerup', { pointerId: 41, clientX: 302, clientY: 301 }))
    await pollUntil(() => !popover.open, 'popover did not close on touch tap')

    // Trailing synthetic click within 400ms: if outside reopens popover synchronously, document click dedupe must NOT close it
    outside.addEventListener(
      'click',
      () => {
        popover.show()
      },
      { once: true }
    )
    outside.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }))
    await waitForFrame()
    expect(popover.open).toBe(true)

    // After the 400ms dedupe window expires, a normal outside click closes the popover again
    await new Promise(resolve => setTimeout(resolve, 420))
    outside.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }))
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
      const preview = theme.querySelector<HTMLElement>('web-ui-image-preview')
      expect(preview).toBeTruthy()
      await (preview as unknown as { updateComplete: Promise<boolean> }).updateComplete
      await waitForFrame()

      const toolbar = preview!.shadowRoot?.querySelector<HTMLElement>('.wui-image-preview-toolbar')
      expect(toolbar).toBeTruthy()
      const bottomWithSafeArea = Number.parseFloat(getComputedStyle(toolbar!).bottom)
      expect(bottomWithSafeArea).toBeGreaterThanOrEqual(54)

      preview!.style.setProperty('--wui-safe-area-bottom', '0px')
      await waitForFrame()
      const bottomDisabled = Number.parseFloat(getComputedStyle(toolbar!).bottom)
      expect(bottomDisabled).toBe(20)
    } finally {
      handle.close()
    }
  })
})
