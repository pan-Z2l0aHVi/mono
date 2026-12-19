import '..'
import '../../theme'
import '@/components/option'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import type { WebUiPopover } from '@/components/popover'
import { getPortalPanel, pollUntil, query, waitForFrame } from '@/shared/test-utils'

afterEach(() => document.body.replaceChildren())

describe('WebUiMultiSelect 组件（浏览器）', () => {
  it('保持 36px 严格单行并在宽度不足时自动折叠为 +N，打开下拉时禁用 popover', async () => {
    const el = document.createElement('web-ui-multi-select')
    el.style.setProperty('--wui-input-width', '220px')
    el.innerHTML = `
      <web-ui-option value="a" label="Alpha Engineering"></web-ui-option>
      <web-ui-option value="b" label="Beta Design"></web-ui-option>
      <web-ui-option value="c" label="Gamma Product"></web-ui-option>
      <web-ui-option value="d" label="Delta Research"></web-ui-option>
    `
    el.value = ['a', 'b', 'c', 'd']
    document.body.append(el)
    await el.updateComplete
    await waitForFrame()
    await waitForFrame()

    const control = query<HTMLElement>(el.shadowRoot, '.multi-select-control')
    expect(control.offsetHeight).toBe(36)

    await pollUntil(() => Boolean(el.shadowRoot?.querySelector('.token-overflow')), '+N 折叠胶囊未出现')
    const overflow = query<HTMLElement>(el.shadowRoot, '.token-overflow')
    expect(overflow.textContent?.trim()).toMatch(/^\+\d+$/)

    const visiblePills = el.shadowRoot!.querySelectorAll('.token-list .token-pill')
    expect(visiblePills.length).toBeGreaterThanOrEqual(1)
    expect(visiblePills.length).toBeLessThan(4)

    // 打开下拉时禁用 +N popover，关闭后恢复
    const popover = query<WebUiPopover>(el.shadowRoot, '.token-overflow-popover')
    expect(popover.disabled).toBe(false)

    el.show({ instant: true })
    await el.updateComplete
    expect(el.isOpen).toBe(true)
    expect(popover.disabled).toBe(true)

    el.hide({ instant: true })
    await el.updateComplete
    expect(popover.disabled).toBe(false)
  })

  it('max-tags 硬上限生效，且极窄容器下仍保留至少 1 个截断 Token', async () => {
    const el = document.createElement('web-ui-multi-select')
    el.style.setProperty('--wui-input-width', '130px')
    el.maxTags = 1
    el.innerHTML = `
      <web-ui-option value="long" label="Extremely Long Label Name"></web-ui-option>
      <web-ui-option value="b" label="Second"></web-ui-option>
    `
    el.value = ['long', 'b']
    document.body.append(el)
    await el.updateComplete
    await waitForFrame()
    await waitForFrame()

    const pills = el.shadowRoot!.querySelectorAll('.token-list .token-pill')
    expect(pills.length).toBe(1)
    expect(query<HTMLElement>(el.shadowRoot, '.token-overflow').textContent?.trim()).toBe('+1')
  })

  it('纯键盘闭环：+N 按钮 ArrowDown 进入 Portal 胶囊弹窗、方向键漫游、删除并恢复焦点', async () => {
    const el = document.createElement('web-ui-multi-select')
    el.style.setProperty('--wui-input-width', '220px')
    el.maxTags = 1
    el.innerHTML = `
      <web-ui-option value="a" label="Alpha"></web-ui-option>
      <web-ui-option value="b" label="Beta"></web-ui-option>
      <web-ui-option value="c" label="Gamma"></web-ui-option>
    `
    el.value = ['a', 'b', 'c']
    document.body.append(el)
    await el.updateComplete
    await waitForFrame()
    await waitForFrame()

    const overflowBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
    expect(overflowBtn.getAttribute('aria-label')).toBe('2 more selected')
    overflowBtn.focus()
    overflowBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }))

    const popover = query<WebUiPopover>(el.shadowRoot, '.token-overflow-popover')
    await pollUntil(() => popover.isOpen && getPortalPanel('dialog') !== null, 'portal popover 未挂载')

    const panel = getPortalPanel('dialog')!
    const portalRoot = panel.getRootNode() as ShadowRoot
    const list = query<HTMLElement>(panel, '.token-overflow-list')
    const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>('.token-remove'))
    expect(buttons.length).toBe(3)
    await pollUntil(() => portalRoot.activeElement === buttons[0], '首项删除按钮未获得焦点')

    // ArrowRight 漫游到第 2 个删除按钮
    buttons[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }))
    expect(portalRoot.activeElement).toBe(buttons[1])

    // 键盘触发删除第 2 项（Beta），剩余 2 项仍折叠（+1），焦点保持在弹窗下一项（Gamma）
    buttons[1].dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 0 }))
    await el.updateComplete
    await waitForFrame()
    expect(el.value).toEqual(['a', 'c'])
    const remainingButtons = Array.from(list.querySelectorAll<HTMLButtonElement>('.token-remove'))
    expect(remainingButtons.length).toBe(2)
    expect(portalRoot.activeElement).toBe(remainingButtons[1])

    // 再删 1 项（Gamma），剩余 1 项不再溢出（+N 卸载），焦点安全回到主触发区
    remainingButtons[1].dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 0 }))
    await el.updateComplete
    await waitForFrame()
    expect(el.value).toEqual(['a'])
    expect(el.shadowRoot!.querySelector('.token-overflow')).toBeNull()
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector('.multi-select-trigger'))
  })
})
