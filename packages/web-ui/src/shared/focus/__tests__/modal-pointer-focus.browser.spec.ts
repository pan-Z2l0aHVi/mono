import '@/components/button'
import '@/components/dialog'
import '@/components/drawer'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import type { WebUiButton } from '@/components/button'
import type { WebUiDialog } from '@/components/dialog'
import type { WebUiDrawer } from '@/components/drawer'
import { resetPointerFocusState } from '@/shared/focus/pointer-focus'
import { pollUntil, query } from '@/shared/test-utils'

afterEach(() => {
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
