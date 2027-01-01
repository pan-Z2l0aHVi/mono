import '@/classes/style.css'
import '@/components/button'
import '@/components/context-menu'
import '@/components/dialog'
import '@/components/drawer'
import '@/components/dropdown'
import '@/components/dropdown-item'
import '@/components/popover'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import type { WebUiButton } from '@/components/button'
import type { WebUiContextMenu } from '@/components/context-menu'
import type { WebUiDialog } from '@/components/dialog'
import type { WebUiDrawer } from '@/components/drawer'
import type { WebUiDropdown } from '@/components/dropdown'
import type { WebUiPopover } from '@/components/popover'
import { resetPointerFocusState } from '@/shared/focus/pointer-focus'
import { getMenuPanels, pollUntil, query } from '@/shared/test-utils'

afterEach(() => {
  vi.restoreAllMocks()
  resetPointerFocusState()
  document.body.replaceChildren()
})

type ModalTag = 'web-ui-dialog' | 'web-ui-drawer'
type ModalElement = WebUiDialog | WebUiDrawer

function hasVisibleOutline(el: HTMLElement): boolean {
  const style = getComputedStyle(el)
  return (
    style.outlineStyle !== 'none' && style.outlineColor !== 'rgba(0, 0, 0, 0)' && style.outlineColor !== 'transparent'
  )
}

/** 推进 Date.now() 超过 1000ms 时间窗，验证浮层停留超窗后的关闭模态记忆（无需真实等待 1 秒）。 */
function advanceClockPastPointerWindow(offsetMs = 2500): void {
  const realNow = Date.now.bind(Date)
  vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offsetMs)
}

async function mountFooterModal(
  tag: ModalTag,
  options: { inShadowRoot?: boolean; secondButton?: boolean } = {}
): Promise<{
  trigger: WebUiButton
  modal: ModalElement
  cancel: WebUiButton
  confirm?: WebUiButton
}> {
  const trigger = document.createElement('web-ui-button') as WebUiButton
  trigger.textContent = `Open ${tag}`

  const modal = document.createElement(tag) as ModalElement
  modal.heading = 'Confirm'

  const cancel = document.createElement('web-ui-button') as WebUiButton
  cancel.setAttribute('slot', 'footer')
  cancel.textContent = 'Cancel'
  modal.append(cancel)

  let confirm: WebUiButton | undefined
  if (options.secondButton) {
    confirm = document.createElement('web-ui-button') as WebUiButton
    confirm.setAttribute('slot', 'footer')
    confirm.variant = 'danger'
    confirm.textContent = 'Delete'
    modal.append(confirm)
  }

  trigger.addEventListener('click', () => {
    modal.open = true
  })

  if (options.inShadowRoot) {
    const wrapper = document.createElement('div')
    const shadow = wrapper.attachShadow({ mode: 'open' })
    shadow.append(trigger, modal)
    document.body.append(wrapper)
  } else {
    document.body.append(trigger, modal)
  }

  await Promise.all([trigger.updateComplete, modal.updateComplete, cancel.updateComplete, confirm?.updateComplete])

  return { trigger, modal, cancel, confirm }
}

async function mountClosableModal(
  tag: ModalTag,
  closeSelector: string
): Promise<{
  trigger: WebUiButton
  modal: ModalElement
  getCloseButton: () => WebUiButton
}> {
  const trigger = document.createElement('web-ui-button') as WebUiButton
  trigger.textContent = `Open closable ${tag}`

  const modal = document.createElement(tag) as ModalElement
  modal.heading = 'Closable'
  modal.closable = true

  trigger.addEventListener('click', () => {
    modal.open = true
  })

  document.body.append(trigger, modal)
  await Promise.all([trigger.updateComplete, modal.updateComplete])

  return {
    trigger,
    modal,
    getCloseButton: () => query<WebUiButton>(modal.shadowRoot, closeSelector)
  }
}

describe('Dialog / Drawer 指针打开时的焦点环抑制（浏览器）', () => {
  it.each<ModalTag>(['web-ui-dialog', 'web-ui-drawer'])(
    '鼠标点击打开 %s 时，slotted 按钮不应显示焦点环，按 Tab 切到下一按钮后恢复可见',
    async tag => {
      const { trigger, cancel, confirm } = await mountFooterModal(tag, { secondButton: true })

      await userEvent.click(trigger)
      const cancelInner = query<HTMLButtonElement>(cancel.shadowRoot, 'button')
      await pollUntil(() => cancelInner.matches(':focus'), `${tag} cancel button was not focused after showModal`)

      expect(cancel.hasAttribute('data-wui-pointer-focus'), 'slotted 按钮宿主应带指针聚焦标记').toBe(true)
      expect(hasVisibleOutline(cancelInner), '鼠标打开后 slotted 按钮不应显示可见焦点环').toBe(false)

      await userEvent.keyboard('{Tab}')
      const confirmInner = query<HTMLButtonElement>(confirm!.shadowRoot, 'button')
      await pollUntil(() => confirmInner.matches(':focus'), `${tag} confirm button was not focused after Tab`)

      expect(cancel.hasAttribute('data-wui-pointer-focus'), 'Tab 后原按钮指针聚焦标记应已清除').toBe(false)
      expect(confirm!.hasAttribute('data-wui-pointer-focus'), 'Tab 聚焦的新按钮不应带指针聚焦标记').toBe(false)
      expect(hasVisibleOutline(confirmInner), 'Tab 切换后新按钮应显示可见焦点环').toBe(true)
    }
  )

  it.each<{ tag: ModalTag; closeSelector: string }>([
    { tag: 'web-ui-dialog', closeSelector: '.wui-dialog-close' },
    { tag: 'web-ui-drawer', closeSelector: '.wui-drawer-close' }
  ])(
    '鼠标点击打开无 footer 按钮的 closable $tag 时，内置关闭按钮不应显示焦点环，键盘导航后恢复',
    async ({ tag, closeSelector }) => {
      const { trigger, getCloseButton } = await mountClosableModal(tag, closeSelector)

      await userEvent.click(trigger)
      const closeBtn = getCloseButton()
      await closeBtn.updateComplete
      const closeInner = query<HTMLButtonElement>(closeBtn.shadowRoot, 'button')
      await pollUntil(() => closeInner.matches(':focus'), `${tag} close button was not focused after showModal`)

      expect(closeBtn.hasAttribute('data-wui-pointer-focus'), '内置关闭按钮宿主应带指针聚焦标记').toBe(true)
      expect(hasVisibleOutline(closeInner), '鼠标打开后内置关闭按钮不应显示可见焦点环').toBe(false)

      await userEvent.keyboard('{ArrowDown}')
      await closeBtn.updateComplete
      expect(closeBtn.hasAttribute('data-wui-pointer-focus'), '键盘导航后应清除指针聚焦标记').toBe(false)
      expect(hasVisibleOutline(closeInner), '键盘导航后焦点环应恢复可见').toBe(true)
    }
  )

  it.each<ModalTag>(['web-ui-dialog', 'web-ui-drawer'])(
    'Shadow DOM 宿主内鼠标点击打开 %s 时，slotted 按钮不应显示焦点环，键盘导航后恢复',
    async tag => {
      const { trigger, cancel } = await mountFooterModal(tag, { inShadowRoot: true })

      await userEvent.click(trigger)
      const cancelInner = query<HTMLButtonElement>(cancel.shadowRoot, 'button')
      await pollUntil(() => cancelInner.matches(':focus'), `shadow ${tag} cancel button was not focused`)

      expect(cancel.hasAttribute('data-wui-pointer-focus'), 'Shadow DOM 内 slotted 按钮宿主应带指针聚焦标记').toBe(true)
      expect(hasVisibleOutline(cancelInner), 'Shadow DOM 内鼠标打开后按钮不应显示可见焦点环').toBe(false)

      await userEvent.keyboard('{ArrowDown}')
      await cancel.updateComplete
      expect(cancel.hasAttribute('data-wui-pointer-focus'), '键盘导航后应清除 Shadow DOM 内按钮标记').toBe(false)
      expect(hasVisibleOutline(cancelInner), '键盘导航后焦点环应恢复可见').toBe(true)
    }
  )

  it.each<{ tag: ModalTag; key: string }>([
    { tag: 'web-ui-dialog', key: '{Enter}' },
    { tag: 'web-ui-drawer', key: ' ' }
  ])('键盘 $key 打开 $tag 时，内部按钮应显示焦点环', async ({ tag, key }) => {
    const { trigger, cancel } = await mountFooterModal(tag)

    const triggerInner = query<HTMLButtonElement>(trigger.shadowRoot, 'button')
    triggerInner.focus()
    await userEvent.keyboard(key)

    const cancelInner = query<HTMLButtonElement>(cancel.shadowRoot, 'button')
    await pollUntil(() => cancelInner.matches(':focus'), `${tag} cancel button was not focused after keyboard open`)

    expect(cancel.hasAttribute('data-wui-pointer-focus'), '键盘打开不应带指针聚焦标记').toBe(false)
    expect(cancelInner.matches(':focus-visible'), '键盘打开后按钮应命中 :focus-visible').toBe(true)
    expect(hasVisibleOutline(cancelInner), '键盘打开后按钮应显示可见焦点环').toBe(true)
  })
})

describe('跨弹出层关闭归还焦点的模态抑制（停留 >1s + Light DOM）', () => {
  it.each<ModalTag>(['web-ui-dialog', 'web-ui-drawer'])(
    '鼠标点击 Light DOM 按钮打开 %s，停留 >1s 后按 Escape 关闭归还焦点不显示焦点环；键盘打开关闭则显示',
    async tag => {
      const trigger = document.createElement('button')
      trigger.textContent = `Open ${tag}`
      const nextBtn = document.createElement('button')
      nextBtn.textContent = 'Next'

      const modal = document.createElement(tag) as ModalElement
      modal.heading = 'Modal'
      modal.closable = true
      trigger.addEventListener('click', () => {
        modal.open = true
      })

      document.body.append(trigger, nextBtn, modal)
      await modal.updateComplete

      // 1. 指针打开 → 停留超 1s → Escape 关闭
      await userEvent.click(trigger)
      await pollUntil(
        () => modal.open && Boolean(modal.shadowRoot?.querySelector('dialog[open]')),
        `${tag} did not open`
      )
      advanceClockPastPointerWindow()

      await userEvent.keyboard('{Escape}')
      await pollUntil(() => !modal.shadowRoot?.querySelector('dialog[open]'), `${tag} did not close after Escape`)
      await pollUntil(() => document.activeElement === trigger, `focus did not return to trigger after ${tag} close`)

      expect(trigger.dataset.wuiPointerFocus).toBe('true')
      expect(hasVisibleOutline(trigger), `指针打开 ${tag} 停留 >1s 后 Escape 关闭不应显示焦点环`).toBe(false)

      // 2. 按 Tab 恢复键盘焦点环
      await userEvent.keyboard('{Tab}')
      await pollUntil(() => document.activeElement === nextBtn, 'Tab did not advance to next button')
      expect(trigger.hasAttribute('data-wui-pointer-focus')).toBe(false)
      expect(nextBtn.hasAttribute('data-wui-pointer-focus')).toBe(false)
      expect(hasVisibleOutline(nextBtn), 'Tab 切换后焦点环应恢复可见').toBe(true)

      // 3. 键盘打开 → Escape 关闭 → 触发器应显示焦点环
      vi.restoreAllMocks()
      resetPointerFocusState()
      trigger.focus()
      await userEvent.keyboard('{Enter}')
      await pollUntil(
        () => modal.open && Boolean(modal.shadowRoot?.querySelector('dialog[open]')),
        `${tag} did not open via Enter`
      )

      await userEvent.keyboard('{Escape}')
      await pollUntil(
        () => !modal.shadowRoot?.querySelector('dialog[open]'),
        `${tag} did not close after keyboard Escape`
      )
      await pollUntil(
        () => document.activeElement === trigger,
        `focus did not return to trigger after keyboard ${tag} close`
      )

      expect(trigger.hasAttribute('data-wui-pointer-focus')).toBe(false)
      expect(trigger.matches(':focus-visible')).toBe(true)
      expect(hasVisibleOutline(trigger), `键盘打开 ${tag} 后 Escape 关闭应显示可见焦点环`).toBe(true)
    }
  )

  it('context-menu 右键打开停留 >1s 后按 Escape 关闭不显示焦点环；ContextMenu 键打开关闭则显示', async () => {
    const card = document.createElement('button')
    card.textContent = 'Extension Card'
    const menu = document.createElement('web-ui-context-menu') as WebUiContextMenu
    const item = document.createElement('web-ui-dropdown-item')
    item.setAttribute('slot', 'menu')
    item.textContent = 'Export'
    menu.append(item)

    card.addEventListener('contextmenu', e => {
      e.preventDefault()
      e.stopPropagation()
      menu.openAt(e.clientX, e.clientY)
    })
    document.body.append(card, menu)
    await menu.updateComplete

    // 1. 鼠标右键触发 openAt → 停留 >1s → Escape 关闭
    await userEvent.click(card, { button: 'right' })
    await pollUntil(
      () => menu.isOpen && Boolean(document.querySelector('dialog[data-wui-menu-scrim][open]')),
      'context-menu did not open'
    )
    advanceClockPastPointerWindow()

    await userEvent.keyboard('{Escape}')
    await pollUntil(
      () => !menu.isOpen && !document.querySelector('dialog[data-wui-menu-scrim]'),
      'context-menu did not close'
    )
    await pollUntil(() => document.activeElement === card, 'focus did not return to card')

    expect(card.dataset.wuiPointerFocus).toBe('true')
    expect(hasVisibleOutline(card), '右键打开 context-menu 停留 >1s 后 Escape 关闭不应显示焦点环').toBe(false)

    // 2. 键盘 ContextMenu 键打开 → Escape 关闭 → 应显示焦点环
    vi.restoreAllMocks()
    resetPointerFocusState()
    const triggerHost = document.createElement('web-ui-context-menu') as WebUiContextMenu
    const innerCard = document.createElement('button')
    innerCard.textContent = 'Wrapped Card'
    const innerItem = document.createElement('web-ui-dropdown-item')
    innerItem.setAttribute('slot', 'menu')
    innerItem.textContent = 'Action'
    triggerHost.append(innerCard, innerItem)
    document.body.append(triggerHost)
    await triggerHost.updateComplete

    innerCard.focus()
    innerCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, composed: true }))
    await pollUntil(
      () => triggerHost.isOpen && Boolean(document.querySelector('dialog[data-wui-menu-scrim][open]')),
      'keyboard context-menu did not open'
    )

    await userEvent.keyboard('{Escape}')
    await pollUntil(
      () => !triggerHost.isOpen && !document.querySelector('dialog[data-wui-menu-scrim]'),
      'keyboard context-menu did not close'
    )
    await pollUntil(() => document.activeElement === innerCard, 'focus did not return to innerCard')

    expect(innerCard.hasAttribute('data-wui-pointer-focus')).toBe(false)
    expect(innerCard.matches(':focus-visible')).toBe(true)
    expect(hasVisibleOutline(innerCard), '键盘打开 context-menu 后 Escape 关闭应显示焦点环').toBe(true)

    // 3. 键盘 Shift+F10 触发原生 contextmenu 事件（含非 PointerEvent 的 MouseEvent）→ Escape 关闭 → 应显示焦点环
    innerCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, composed: true }))
    innerCard.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, composed: true, button: 0, clientX: 80, clientY: 80 })
    )
    await pollUntil(
      () => triggerHost.isOpen && Boolean(document.querySelector('dialog[data-wui-menu-scrim][open]')),
      'Shift+F10 context-menu did not open'
    )
    await userEvent.keyboard('{Escape}')
    await pollUntil(
      () => !triggerHost.isOpen && !document.querySelector('dialog[data-wui-menu-scrim]'),
      'Shift+F10 context-menu did not close'
    )
    await pollUntil(() => document.activeElement === innerCard, 'focus did not return to innerCard after Shift+F10')

    expect(innerCard.hasAttribute('data-wui-pointer-focus')).toBe(false)
    expect(innerCard.matches(':focus-visible')).toBe(true)
    expect(hasVisibleOutline(innerCard), 'Shift+F10 打开 context-menu 后 Escape 关闭应显示焦点环').toBe(true)
  })

  it('dropdown 鼠标点击打开停留 >1s 后按 Escape 关闭不显示焦点环；键盘打开关闭显示焦点环；Tab 关闭下一焦点显示焦点环', async () => {
    const dropdown = document.createElement('web-ui-dropdown') as WebUiDropdown
    const trigger = document.createElement('button')
    trigger.setAttribute('slot', 'trigger')
    trigger.textContent = 'Actions'
    const item = document.createElement('web-ui-dropdown-item')
    item.textContent = 'Edit'
    dropdown.append(trigger, item)

    const nextBtn = document.createElement('button')
    nextBtn.textContent = 'After Dropdown'

    document.body.append(dropdown, nextBtn)
    await dropdown.updateComplete

    // 1. 鼠标点击打开 → 停留 >1s → Escape 关闭
    await userEvent.click(trigger)
    await pollUntil(() => dropdown.isOpen && getMenuPanels().length > 0, 'dropdown did not open')
    advanceClockPastPointerWindow()

    await userEvent.keyboard('{Escape}')
    await pollUntil(() => !dropdown.isOpen && getMenuPanels().length === 0, 'dropdown did not close')
    await pollUntil(() => document.activeElement === trigger, 'focus did not return to dropdown trigger')

    expect(trigger.dataset.wuiPointerFocus).toBe('true')
    expect(hasVisibleOutline(trigger), '鼠标打开 dropdown 停留 >1s 后 Escape 关闭不应显示焦点环').toBe(false)

    // 2. 键盘打开 → Escape 关闭 → 显示焦点环
    vi.restoreAllMocks()
    resetPointerFocusState()
    trigger.focus()
    await userEvent.keyboard('{Enter}')
    await pollUntil(() => dropdown.isOpen && getMenuPanels().length > 0, 'dropdown did not open via Enter')

    await userEvent.keyboard('{Escape}')
    await pollUntil(() => !dropdown.isOpen && getMenuPanels().length === 0, 'keyboard dropdown did not close')
    await pollUntil(
      () => document.activeElement === trigger,
      'focus did not return to dropdown trigger after keyboard Escape'
    )

    expect(trigger.hasAttribute('data-wui-pointer-focus')).toBe(false)
    expect(trigger.matches(':focus-visible')).toBe(true)
    expect(hasVisibleOutline(trigger), '键盘打开 dropdown 后 Escape 关闭应显示焦点环').toBe(true)

    // 3. 鼠标点击打开 → Tab 关闭 → 下一元素正常显示焦点环
    await userEvent.click(trigger)
    await pollUntil(() => dropdown.isOpen && getMenuPanels().length > 0, 'dropdown did not reopen')
    await userEvent.keyboard('{Tab}')
    await pollUntil(() => !dropdown.isOpen, 'dropdown did not close on Tab')
    await pollUntil(() => document.activeElement === nextBtn, 'Tab did not move focus to nextBtn')
    expect(nextBtn.hasAttribute('data-wui-pointer-focus')).toBe(false)
    expect(hasVisibleOutline(nextBtn), 'Tab 关闭 dropdown 后下一按钮应显示可见焦点环').toBe(true)
  })

  it('popover 鼠标点击打开停留 >1s 后按 Escape 关闭不显示焦点环；键盘打开关闭则显示', async () => {
    const popover = document.createElement('web-ui-popover') as WebUiPopover
    popover.trigger = 'click'
    popover.portal = true
    const trigger = document.createElement('button')
    trigger.setAttribute('slot', 'trigger')
    trigger.textContent = 'Info'
    const innerInput = document.createElement('button')
    innerInput.setAttribute('autofocus', '')
    innerInput.textContent = 'Inside'
    popover.append(trigger, innerInput)

    document.body.append(popover)
    await popover.updateComplete

    // 1. 鼠标点击打开 → 焦点落入面板 → 停留 >1s → Escape 关闭
    await userEvent.click(trigger)
    await pollUntil(() => popover.isOpen, 'popover did not open')
    innerInput.focus()
    await pollUntil(() => innerInput.matches(':focus'), 'popover innerInput did not receive focus')
    advanceClockPastPointerWindow()

    await userEvent.keyboard('{Escape}')
    await pollUntil(
      () => !popover.isOpen && document.activeElement === trigger,
      'popover did not close and return focus'
    )

    expect(trigger.dataset.wuiPointerFocus).toBe('true')
    expect(hasVisibleOutline(trigger), '鼠标打开 popover 停留 >1s 后 Escape 关闭不应显示焦点环').toBe(false)

    // 2. 键盘打开 → Escape 关闭 → 显示焦点环
    vi.restoreAllMocks()
    resetPointerFocusState()
    trigger.focus()
    await userEvent.keyboard('{Enter}')
    await pollUntil(() => popover.isOpen, 'popover did not open via Enter')
    innerInput.focus()
    await pollUntil(() => innerInput.matches(':focus'), 'popover innerInput did not receive focus via Enter')

    await userEvent.keyboard('{Escape}')
    await pollUntil(() => !popover.isOpen && document.activeElement === trigger, 'keyboard popover did not close')

    expect(trigger.hasAttribute('data-wui-pointer-focus')).toBe(false)
    expect(trigger.matches(':focus-visible')).toBe(true)
    expect(hasVisibleOutline(trigger), '键盘打开 popover 后 Escape 关闭应显示焦点环').toBe(true)
  })

  it('鼠标打开 dialog 后改用键盘 Tab/Enter 激活内部关闭按钮，归还焦点到触发器时保留可见焦点环', async () => {
    const trigger = document.createElement('button')
    trigger.textContent = 'Open Dialog'
    const dialog = document.createElement('web-ui-dialog') as WebUiDialog
    dialog.heading = 'Mixed Modality'
    const closeBtn = document.createElement('button')
    closeBtn.textContent = 'Confirm Close'
    closeBtn.addEventListener('click', () => {
      dialog.open = false
    })
    dialog.append(closeBtn)
    trigger.addEventListener('click', () => {
      dialog.open = true
    })
    document.body.append(trigger, dialog)
    await dialog.updateComplete

    // 1. 鼠标点击打开 dialog
    await userEvent.click(trigger)
    await pollUntil(() => Boolean(dialog.shadowRoot?.querySelector('dialog')?.open), 'dialog did not open')

    // 2. 在浮层内改用键盘 Tab 导航到内部按钮并按 Enter 关闭
    let focusedCloseBtn = false
    for (let i = 0; i < 6; i++) {
      await userEvent.keyboard('{Tab}')
      if (document.activeElement === closeBtn) {
        focusedCloseBtn = true
        break
      }
    }
    expect(focusedCloseBtn, 'Tab 未能将焦点移至 dialog 内部关闭按钮').toBe(true)

    await userEvent.keyboard('{Enter}')
    await pollUntil(() => !dialog.shadowRoot?.querySelector('dialog')?.open, 'dialog did not close via Enter')
    await pollUntil(() => document.activeElement === trigger, 'focus did not return to trigger')

    expect(trigger.hasAttribute('data-wui-pointer-focus')).toBe(false)
    expect(trigger.matches(':focus-visible')).toBe(true)
    expect(hasVisibleOutline(trigger), '指针打开后改用 Tab/Enter 关闭时触发器应保留可见焦点环').toBe(true)
  })
})
