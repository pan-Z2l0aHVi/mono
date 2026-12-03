import '..'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import { flush, pollUntil, query, queryA11y } from '@/shared/test-utils'
import { scrollWindowTo, setViewport } from '@/shared/test-utils/viewport'

import type { WebUiDialog } from '..'

afterEach(() => document.body.replaceChildren())

function createDialog(): WebUiDialog {
  const dialog = document.createElement('web-ui-dialog')
  dialog.textContent = 'Dialog content'
  document.body.append(dialog)
  return dialog
}

describe('WebUiDialog 组件（浏览器）', () => {
  it('footer-orientation=horizontal 让操作按钮同行，vertical 恢复纵向排列', async () => {
    const component = createDialog()
    const buttons = ['Cancel', 'Save'].map(text => {
      const button = document.createElement('web-ui-button')
      button.slot = 'footer'
      button.setAttribute('full', '')
      button.textContent = text
      component.append(button)
      return button
    })

    component.footerOrientation = 'horizontal'
    component.open = true
    await component.updateComplete
    await new Promise(resolve => requestAnimationFrame(resolve))

    const [firstButton, secondButton] = buttons
    expect(component.getAttribute('footer-orientation')).toBe('horizontal')
    expect(Math.abs(secondButton!.getBoundingClientRect().top - firstButton!.getBoundingClientRect().top)).toBeLessThan(
      1
    )

    component.footerOrientation = 'vertical'
    await component.updateComplete
    await new Promise(resolve => requestAnimationFrame(resolve))

    expect(component.getAttribute('footer-orientation')).toBe('vertical')
    expect(secondButton!.getBoundingClientRect().top).toBeGreaterThan(firstButton!.getBoundingClientRect().top)
  })

  it('关闭态不进入 Tab 顺序，也不拦截视口中央命中', async () => {
    const centerTarget = document.createElement('button')
    centerTarget.textContent = '中央页面按钮'
    centerTarget.tabIndex = -1
    centerTarget.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%)'
    document.body.append(centerTarget)

    const before = document.createElement('button')
    before.textContent = '之前'
    document.body.append(before)

    const component = createDialog()
    const footerButton = document.createElement('button')
    footerButton.slot = 'footer'
    footerButton.textContent = 'Save'
    component.append(footerButton)

    const after = document.createElement('button')
    after.textContent = '之后'
    document.body.append(after)

    await component.updateComplete
    await new Promise(resolve => requestAnimationFrame(resolve))

    const dialog = query<HTMLDialogElement>(component.shadowRoot, 'dialog')
    expect(dialog.open).toBe(false)

    before.focus()
    await userEvent.keyboard('{Tab}')
    expect(document.activeElement).toBe(after)
    expect(document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)).toBe(centerTarget)
  })

  it('panel 自身不夺焦，打开时焦点交给内部的 button', async () => {
    const component = createDialog()
    const button = document.createElement('button')
    button.textContent = '打开'
    component.append(button)

    /*
     * 「panel 自身不夺焦」要判的是开启那一刻焦点去了哪，所以焦点必须从一个宿主之外的起点开始：
     * 先 focus 一个宿主之外的 button，再打开 dialog，断言 activeElement 是打开那一刻真正被聚焦的节点。
     */
    const outside = document.createElement('button')
    outside.textContent = '外部'
    document.body.append(outside)
    outside.focus()
    expect(document.activeElement).toBe(outside)

    component.open = true
    await component.updateComplete
    await new Promise(resolve => requestAnimationFrame(resolve))

    // 焦点没有停在 shadow 里那层 <dialog> 上：面板自己不接焦点。（`:modal` 由下面
    // 「modal 固定在视口内」那条拥有，这里不重复判。）
    expect(component.shadowRoot?.activeElement).toBeNull()
    // 而是交给内容里第一个可聚焦元素——用户 Tab 进来的那一个。
    expect(document.activeElement).toBe(button)
  })

  it('退出过渡完成前保持原生 dialog 位于 top layer', async () => {
    const component = createDialog()
    component.open = true
    await component.updateComplete
    await new Promise(resolve => requestAnimationFrame(resolve))

    const dialog = queryA11y<HTMLDialogElement>(component, 'dialog')
    expect(dialog?.open).toBe(true)

    component.close()
    await component.updateComplete
    expect(dialog?.open).toBe(true)

    dialog
      ?.querySelector('.wui-dialog-body')
      ?.dispatchEvent(new TransitionEvent('transitionend', { propertyName: 'transform', bubbles: true }))
    await flush()
    expect(dialog?.open).toBe(false)
  })

  it('no-escape-close 存在时 Escape/cancel 不关闭 dialog', async () => {
    const component = createDialog()
    component.noEscapeClose = true
    component.open = true
    await component.updateComplete
    await new Promise(resolve => requestAnimationFrame(resolve))

    const dialog = queryA11y<HTMLDialogElement>(component, 'dialog')
    dialog?.focus()
    await userEvent.keyboard('{Escape}')
    await component.updateComplete
    expect(component.open).toBe(true)

    const event = new Event('cancel', { cancelable: true })
    expect(dialog?.dispatchEvent(event)).toBe(false)
    await component.updateComplete
    expect(component.open).toBe(true)
  })

  it('子控件冒泡的 cancel 不关闭 dialog，例如取消文件选择器', async () => {
    const component = createDialog()
    const input = document.createElement('input')
    input.type = 'file'
    component.append(input)
    component.open = true
    await component.updateComplete
    await new Promise(resolve => requestAnimationFrame(resolve))

    input.dispatchEvent(new Event('cancel', { bubbles: true, composed: true }))
    await component.updateComplete
    expect(component.open).toBe(true)

    const dialog = queryA11y<HTMLDialogElement>(component, 'dialog')
    dialog?.focus()
    await userEvent.keyboard('{Escape}')
    await component.updateComplete
    expect(component.open).toBe(false)
  })

  it('no-backdrop-close 只阻止 backdrop click，不阻止 Escape 触发的 cancel', async () => {
    const component = createDialog()
    component.noBackdropClose = true
    component.open = true
    await component.updateComplete
    await new Promise(resolve => requestAnimationFrame(resolve))

    const dialog = queryA11y<HTMLDialogElement>(component, 'dialog')
    expect(dialog?.open).toBe(true)

    dialog?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await component.updateComplete
    expect(component.open).toBe(true)

    dialog?.focus()
    await userEvent.keyboard('{Escape}')
    await component.updateComplete
    expect(component.open).toBe(false)
  })

  it('controlled 下 Escape 与 backdrop 只派发 open-change(false) 请求，回写 open=false 后才真正关闭', async () => {
    const component = createDialog()
    component.controlled = true
    component.open = true
    await component.updateComplete
    await new Promise(resolve => requestAnimationFrame(resolve))

    const dialog = queryA11y<HTMLDialogElement>(component, 'dialog')
    expect(dialog?.open).toBe(true)

    const events: CustomEvent<{ open: boolean }>[] = []
    component.addEventListener('open-change', e => events.push(e as CustomEvent<{ open: boolean }>))

    dialog?.focus()
    await userEvent.keyboard('{Escape}')
    await component.updateComplete
    expect(component.open).toBe(true)
    expect(dialog?.open).toBe(true)
    expect(events).toHaveLength(1)
    expect(events[0]?.detail).toEqual({ open: false })

    dialog?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await component.updateComplete
    expect(component.open).toBe(true)
    expect(events).toHaveLength(2)

    // Consumer 回写 open=false 后才执行关闭；直接赋值不 mark，不补发通知事件（总事件数仍为 2）
    component.open = false
    await component.updateComplete
    dialog
      ?.querySelector('.wui-dialog-body')
      ?.dispatchEvent(new TransitionEvent('transitionend', { propertyName: 'transform', bubbles: true }))
    await flush()
    expect(component.open).toBe(false)
    expect(dialog?.open).toBe(false)
    expect(events).toHaveLength(2)
  })

  it('controlled 下原生 close（表单 method=dialog）恢复受控状态并派发请求', async () => {
    const component = createDialog()
    component.controlled = true
    component.open = true
    await component.updateComplete
    await new Promise(resolve => requestAnimationFrame(resolve))

    const dialog = queryA11y<HTMLDialogElement>(component, 'dialog')
    const events: CustomEvent<{ open: boolean }>[] = []
    component.addEventListener('open-change', e => events.push(e as CustomEvent<{ open: boolean }>))

    dialog?.dispatchEvent(new Event('close'))
    await component.updateComplete

    expect(component.open).toBe(true)
    expect(dialog?.open).toBe(true)
    expect(events).toHaveLength(1)
    expect(events[0]?.detail).toEqual({ open: false })
  })

  it('controlled 下程序化 showModal()/close() 依然直通，不派发请求', async () => {
    const component = createDialog()
    component.controlled = true
    const events: CustomEvent<{ open: boolean }>[] = []
    component.addEventListener('open-change', e => events.push(e as CustomEvent<{ open: boolean }>))

    component.showModal()
    await component.updateComplete
    expect(component.open).toBe(true)

    component.close()
    await component.updateComplete
    expect(component.open).toBe(false)
    expect(events).toHaveLength(0)
  })
  it('modal 固定在视口内：页面滚动后仍完整可见，且处于 :modal 层', async () => {
    // dialog 必须是 fixed：top layer 里的 modal 一旦覆盖成 `position: relative`，就会
    // 回到文档流——出现在页面顶部且跟随页面滚动，用户看到「残影」与「没有固定居中」。
    //
    // 判据只取行为约束「滚动后不离开视口」与平台语义 `:modal`，不锁任何像素或计算样式。
    await setViewport(800, 600)
    const spacer = document.createElement('div')
    spacer.style.height = '2000px'
    document.body.append(spacer)
    try {
      const component = createDialog()
      // 本用例验证的是视口固定语义，必须关掉 scroll-lock：dialog 打开时默认锁滚动
      // （html overflow hidden + body fixed），页面根本滚不动，视口语义无从验证。
      component.noScrollLock = true
      component.open = true
      await component.updateComplete
      const dialog = query<HTMLDialogElement>(component.shadowRoot, 'dialog')
      // 等进场 scale 过渡收敛再采样，避免缩放中的 rect 抖动
      await pollUntil(() => dialog.getAnimations().length === 0, 'dialog enter transition did not settle')

      expect(dialog.matches(':modal')).toBe(true)

      // `scrollWindowTo` 已经等 `window.scrollY` 落定并让出一个完整渲染步进，
      // 滚动事件必然在那之前就派发过了，所以不必再等事件、也不必再补一帧。
      await scrollWindowTo(500)
      expect(window.scrollY).toBeGreaterThan(0)

      const after = dialog.getBoundingClientRect()
      expect(after.top).toBeGreaterThanOrEqual(0)
      expect(after.bottom).toBeLessThanOrEqual(window.innerHeight)
    } finally {
      document.body.replaceChildren()
      await scrollWindowTo(0)
      await setViewport(1280, 720)
    }
  })

  it('closed 在退场动画结束后派发，此刻原生 dialog 已离开 top layer', async () => {
    const component = createDialog()
    const events: Event[] = []
    component.addEventListener('closed', event => events.push(event))
    component.open = true
    await component.updateComplete
    await new Promise(resolve => requestAnimationFrame(resolve))

    const dialog = query<HTMLDialogElement>(component.shadowRoot, 'dialog')
    expect(dialog.matches(':modal')).toBe(true)

    component.close()
    await component.updateComplete
    // 退场动画仍在播放：closed 不能先于 top layer 退出到达。
    expect(events).toHaveLength(0)

    await pollUntil(() => events.length === 1, '等待 closed 事件')
    expect(dialog.open).toBe(false)
    expect(dialog.matches(':modal')).toBe(false)

    component.open = true
    await component.updateComplete
    await new Promise(resolve => requestAnimationFrame(resolve))
    expect(dialog.matches(':modal')).toBe(true)

    component.close()
    await pollUntil(() => events.length === 2, '重开后再次关闭也应派发 closed')
    expect(dialog.matches(':modal')).toBe(false)
  })
})
