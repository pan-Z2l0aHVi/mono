import '..'
import '@/components/badge'
import '@/components/button'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import { getPortalPanel, getPortalPanels, pollUntil, query, waitForFrame } from '@/shared/test-utils'

import type { WebUiPopover } from '..'

afterEach(() => document.body.replaceChildren())

function createPopover(innerHtml = '<button slot="trigger">Trigger</button><div>Content</div>'): WebUiPopover {
  const popover = document.createElement('web-ui-popover')
  popover.innerHTML = innerHtml
  document.body.append(popover)
  return popover
}

describe('WebUiPopover 组件（浏览器）', () => {
  it('portal 面板打开时读取宿主配置的 padding', async () => {
    const popover = createPopover()
    popover.portal = true
    popover.style.setProperty('--wui-popover-padding', '0px')
    await popover.updateComplete
    popover.show()
    await pollUntil(() => getPortalPanel('dialog') !== null, 'portal panel 未挂载')
    expect(getComputedStyle(getPortalPanel('dialog')!).padding).toBe('0px')
  })

  it('默认面板内边距在本地与 portal 模式下均为 12px 16px', async () => {
    const local = createPopover()
    await local.updateComplete
    local.show()
    await local.updateComplete
    await waitForFrame()

    const localPanel = query<HTMLElement>(local.shadowRoot, '[role="dialog"]')
    expect(getComputedStyle(localPanel).padding).toBe('12px 16px')

    const portal = createPopover()
    portal.portal = true
    await portal.updateComplete
    portal.show()
    await pollUntil(() => getPortalPanel('dialog') !== null, 'portal panel 未挂载')
    expect(getComputedStyle(getPortalPanel('dialog')!).padding).toBe('12px 16px')
  })
  it('show() 以即时状态打开 panel', async () => {
    const popover = createPopover()
    await popover.updateComplete

    popover.show()
    await popover.updateComplete
    await waitForFrame()

    // 「即时」指 show() 不经过入场过渡；可观察后果是 panel 已就位且可见。
    const panel = popover.shadowRoot?.querySelector<HTMLElement>('[role="dialog"]')
    expect(popover.open).toBe(true)
    expect(panel?.getAttribute('role')).toBe('dialog')
    expect(panel?.hasAttribute('hidden')).toBe(false)
  })

  it('退出过渡中重新打开时保持 Portal panel 可见', async () => {
    const popover = createPopover()
    popover.portal = true
    await popover.updateComplete

    popover.open = true
    await popover.updateComplete
    popover.open = false
    await popover.updateComplete
    popover.open = true
    await popover.updateComplete
    await pollUntil(() => {
      const panel = getPortalPanel('dialog')
      return panel !== null && !panel.hasAttribute('hidden')
    }, '退出过渡中重新打开后 portal panel 未恢复可见')

    const panel = getPortalPanel('dialog')
    expect(panel).not.toBeNull()
    expect(panel?.hasAttribute('hidden')).toBe(false)
  })

  it('键盘语义 click 触发时立即打开', async () => {
    const popover = createPopover()
    await popover.updateComplete

    // detail=0 的 click 是键盘激活（Enter/Space）的语义等价物。
    query<HTMLButtonElement>(popover, 'button').click()
    await popover.updateComplete
    await pollUntil(() => {
      const panel = popover.shadowRoot?.querySelector<HTMLElement>('[role="dialog"]')
      return panel !== null && panel !== undefined && !panel.hasAttribute('hidden')
    }, '键盘激活后本地 panel 未打开')

    const panel = popover.shadowRoot?.querySelector<HTMLElement>('[role="dialog"]')
    expect(popover.open).toBe(true)
    expect(panel?.hasAttribute('hidden')).toBe(false)
  })

  it('受控 open 在帧回调前翻回 false 后不遗留空 portal panel', async () => {
    const popover = createPopover()
    popover.portal = true
    await popover.updateComplete

    // 受控状态在同一帧内开合：open 分支已登记 rAF，false 分支必须先执行关闭清理。
    popover.open = true
    await popover.updateComplete
    popover.open = false
    await popover.updateComplete
    await waitForFrame()
    await waitForFrame()

    expect(getPortalPanel('dialog')).toBeNull()
    expect(popover.querySelector('div')?.textContent).toBe('Content')
  })

  it('初始 open 在帧回调前翻回 false 后不遗留空 portal panel', async () => {
    const popover = createPopover()
    popover.portal = true
    popover.open = true
    await popover.updateComplete

    // firstUpdated 已登记打开帧回调；关闭分支必须在回调消费前完成清理。
    popover.open = false
    await popover.updateComplete
    await waitForFrame()
    await waitForFrame()

    expect(getPortalPanel('dialog')).toBeNull()
    expect(popover.querySelector('div')?.textContent).toBe('Content')
  })

  it('打开帧回调前卸载 popover 不重建 portal panel', async () => {
    const popover = createPopover()
    popover.portal = true
    popover.open = true
    await popover.updateComplete

    popover.remove()
    await waitForFrame()
    await waitForFrame()

    expect(getPortalPanel('dialog')).toBeNull()
    expect(popover.querySelector('div')?.textContent).toBe('Content')
  })

  it('temporary disconnect 后 reconnect 仍可打开', async () => {
    const popover = createPopover()
    await popover.updateComplete

    popover.remove()
    document.body.append(popover)
    await popover.updateComplete
    popover.show()
    await popover.updateComplete
    await pollUntil(() => {
      const panel = popover.shadowRoot?.querySelector<HTMLElement>('[role="dialog"]')
      return panel !== null && panel !== undefined && !panel.hasAttribute('hidden')
    }, 'reconnect 后 show() 未打开本地 panel')

    expect(popover.open).toBe(true)
    const panel = popover.shadowRoot?.querySelector<HTMLElement>('[role="dialog"]')
    expect(panel?.hasAttribute('hidden')).toBe(false)
  })

  it('同帧 open + portal reconfigure 只保留一个 portal panel', async () => {
    const popover = createPopover()
    await popover.updateComplete

    // Lit 会把同一轮属性修改合并进一次 updated：reconfigure 必须先 invalidate，
    // 避免和 open 事务叠成两个 frame 回调。
    popover.portal = true
    popover.open = true
    await popover.updateComplete
    await pollUntil(() => getPortalPanel('dialog')?.textContent === 'Content', 'portal panel 未挂载内容')

    const panel = getPortalPanel('dialog')
    expect(panel?.textContent).toBe('Content')
    expect(popover.querySelector('div')).toBeNull()
  })

  it('focusout 帧回调前卸载不派发 open-change', async () => {
    const popover = createPopover()
    await popover.updateComplete

    const changes: CustomEvent[] = []
    popover.addEventListener('open-change', event => changes.push(event as CustomEvent))
    popover.open = true
    await popover.updateComplete
    await waitForFrame()
    popover.dispatchEvent(new FocusEvent('focusout'))
    popover.remove()
    await waitForFrame()
    await waitForFrame()

    expect(changes).toHaveLength(0)
  })

  it('嵌套 portal 子 popover 打开时父 panel 不误判 outside', async () => {
    const parent = createPopover(`
      <button slot="trigger">Parent</button>
      <web-ui-popover portal>
        <button slot="trigger">Child</button>
        <div>Child content</div>
      </web-ui-popover>
    `)
    parent.portal = true
    await parent.updateComplete
    const diagnostics: string[] = []
    parent.addEventListener('focusout', () => diagnostics.push('focusout'))
    parent.addEventListener('open-change', event =>
      diagnostics.push(`open-change:${(event as CustomEvent).detail.open}`)
    )

    parent.open = true
    await parent.updateComplete
    await pollUntil(
      () => getPortalPanels('dialog').some(panel => panel.querySelector('web-ui-popover') !== null),
      '父 portal panel 中未出现嵌套 popover'
    )

    const child = getPortalPanels('dialog')
      .map(panel => panel.querySelector<WebUiPopover>('web-ui-popover'))
      .find((element): element is WebUiPopover => element?.localName === 'web-ui-popover')
    expect(child).toBeTruthy()
    if (!child) throw new Error('Expected nested popover')
    child.open = true
    await child.updateComplete
    await waitForFrame()

    const childPanel = getPortalPanels('dialog').find(panel => panel.textContent?.includes('Child content'))
    expect(childPanel).toBeTruthy()
    expect(diagnostics, 'diagnostics before interaction').toEqual([])
    expect(parent.open, 'before child panel interaction').toBe(true)
    expect(childPanel).toBeTruthy()
    childPanel!.click()
    await parent.updateComplete
    await child.updateComplete

    expect(parent.open).toBe(true)
    expect(child.open).toBe(true)

    document.body.click()
    await parent.updateComplete
    await child.updateComplete

    expect(parent.open).toBe(false)
    expect(child.open).toBe(false)
  })

  it('focusout 落入嵌套子 portal panel 时不关闭父 popover', async () => {
    const parent = createPopover(`
      <button slot="trigger">Parent</button>
      <web-ui-popover portal>
        <button slot="trigger">Child</button>
        <div>Child content</div>
      </web-ui-popover>
    `)
    parent.portal = true
    await parent.updateComplete

    parent.open = true
    await parent.updateComplete
    await pollUntil(
      () => getPortalPanels('dialog').some(panel => panel.querySelector('web-ui-popover') !== null),
      '父 portal panel 中未出现嵌套 popover'
    )

    const child = getPortalPanels('dialog')
      .map(panel => panel.querySelector<WebUiPopover>('web-ui-popover'))
      .find((element): element is WebUiPopover => element?.localName === 'web-ui-popover')
    expect(child).toBeTruthy()
    if (!child) throw new Error('Expected nested popover')
    child.open = true
    await child.updateComplete
    await waitForFrame()

    const childPanel = getPortalPanels('dialog').find(panel => panel.textContent?.includes('Child content'))
    expect(childPanel).toBeTruthy()
    childPanel!.focus()
    parent.dispatchEvent(new FocusEvent('focusout'))
    await new Promise(resolve => requestAnimationFrame(resolve))
    await parent.updateComplete

    expect(parent.open).toBe(true)
  })

  // focus 集合的开启判据是 `:focus-visible`，只有真实焦点链能给出，因此这组留在浏览器侧。
  describe('触发方式：focus', () => {
    function createFocusPopover(contentHtml = '<div>Content</div>'): WebUiPopover {
      const popover = createPopover(`<web-ui-button slot="trigger">Trigger</web-ui-button>${contentHtml}`)
      popover.trigger = 'focus'
      return popover
    }

    it('Tab 聚焦 trigger 打开，焦点离开后关闭', async () => {
      const popover = createFocusPopover()
      await popover.updateComplete

      await userEvent.keyboard('{Tab}')
      await pollUntil(() => popover.open, 'Tab 聚焦 trigger 后未打开')

      await userEvent.keyboard('{Tab}')
      await popover.updateComplete
      await waitForFrame()
      await popover.updateComplete

      expect(popover.open).toBe(false)
    })

    it('焦点在 panel 内按 Escape 关闭后保持关闭', async () => {
      const popover = createFocusPopover('<button>Inside</button>')
      await popover.updateComplete

      await userEvent.keyboard('{Tab}')
      await pollUntil(() => popover.open, 'Tab 聚焦 trigger 后未打开')
      await userEvent.keyboard('{Tab}')
      await popover.updateComplete
      expect(popover.open, '焦点移到 panel 内不应收起').toBe(true)

      await userEvent.keyboard('{Escape}')
      await pollUntil(() => !popover.open, 'Escape 未关闭 focus 集合的 popover')
      await waitForFrame()
      await popover.updateComplete
      await waitForFrame()
      await popover.updateComplete

      expect(popover.open).toBe(false)
    })
  })

  it('内容清空时立即隐藏 panel，不播空盒退场过渡', async () => {
    const popover = createPopover('<button slot="trigger">Trigger</button><div>Content</div>')
    await popover.updateComplete

    popover.show({ instant: true })
    await popover.updateComplete
    await waitForFrame()

    const panel = query<HTMLElement>(popover.shadowRoot, '[role="dialog"]')
    expect(panel.hidden).toBe(false)

    popover.querySelector('div')!.remove()
    // 一帧远短于退场过渡：此刻仍可见就说明走了动画，而不是内容已空就落隐藏态。
    await waitForFrame()

    expect(popover.open).toBe(false)
    expect(panel.hidden).toBe(true)
    expect(panel.getBoundingClientRect().height).toBe(0)
  })

  it('resolves nested web-ui-button inside web-ui-badge trigger for aria-expanded and Escape focus return', async () => {
    const popover = document.createElement('web-ui-popover')
    popover.setAttribute('aria-label', 'Preferences')

    const badge = document.createElement('web-ui-badge')
    badge.setAttribute('slot', 'trigger')
    badge.dot = true

    const button = document.createElement('web-ui-button')
    button.setAttribute('aria-label', 'Open preferences')
    button.textContent = 'Preferences'
    badge.append(button)

    const innerButton = document.createElement('button')
    innerButton.type = 'button'
    innerButton.textContent = 'Action'

    popover.append(badge, innerButton)
    document.body.append(popover)
    await popover.updateComplete
    await button.updateComplete

    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(badge.hasAttribute('aria-expanded')).toBe(false)

    await userEvent.click(button)
    await popover.updateComplete
    expect(popover.open).toBe(true)
    expect(button.getAttribute('aria-expanded')).toBe('true')

    innerButton.focus()
    expect(document.activeElement).toBe(innerButton)

    await userEvent.keyboard('{Escape}')
    await popover.updateComplete
    expect(popover.open).toBe(false)
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button)
    expect(button.shadowRoot?.activeElement?.tagName).toBe('BUTTON')
  })
})
