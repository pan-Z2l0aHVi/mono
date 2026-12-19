import '..'
import '../../theme'
import '@/components/option'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import type { WebUiPopover } from '@/components/popover'
import { getPortalPanel, pollUntil, query, queryA11y } from '@/shared/test-utils'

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

    await pollUntil(() => Boolean(queryA11y(el, '.token-overflow')), '+N 折叠胶囊未出现')

    const control = query<HTMLElement>(el.shadowRoot, '.multi-select-control')
    expect(control.offsetHeight).toBe(36)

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

    await pollUntil(() => queryA11y(el, '.token-overflow')?.textContent?.trim() === '+1', '+1 折叠胶囊未稳定')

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

    await pollUntil(() => Boolean(queryA11y(el, '.token-overflow')), '+N 溢出按钮未出现')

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
    await pollUntil(() => list.querySelectorAll('.token-remove').length === 2, '弹窗列表未更新为 2 项')
    expect(el.value).toEqual(['a', 'c'])
    const remainingButtons = Array.from(list.querySelectorAll<HTMLButtonElement>('.token-remove'))
    expect(portalRoot.activeElement).toBe(remainingButtons[1])

    // 再删 1 项（Gamma），剩余 1 项不再溢出（+N 卸载），焦点安全回到主触发区
    remainingButtons[1].dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 0 }))
    await pollUntil(() => queryA11y(el, '.token-overflow') === null, '+N 折叠胶囊未卸载')
    expect(el.value).toEqual(['a'])
    expect(queryA11y(el, '.token-overflow')).toBeNull()
    expect(el.shadowRoot!.activeElement).toBe(query(el.shadowRoot, '.multi-select-trigger'))
  })

  it('原生 form 集成：支持 required 校验、FormData 同名多条提交与 form.reset()', async () => {
    const form = document.createElement('form')
    const el = document.createElement('web-ui-multi-select')
    el.setAttribute('name', 'fruits')
    el.setAttribute('required', '')
    el.innerHTML = `
      <web-ui-option value="apple" label="Apple"></web-ui-option>
      <web-ui-option value="banana" label="Banana"></web-ui-option>
    `
    form.append(el)
    document.body.append(form)
    await el.updateComplete

    expect(form.checkValidity()).toBe(false)

    el.value = ['apple', 'banana']
    await el.updateComplete
    expect(form.checkValidity()).toBe(true)
    expect(new FormData(form).getAll('fruits')).toEqual(['apple', 'banana'])

    form.reset()
    await el.updateComplete
    expect(el.value).toEqual([])
    expect(form.checkValidity()).toBe(false)
  })

  it('内联 <svg slot="prefix"> 在 +N 折叠时行内胶囊与溢出弹窗各自持有独立 DOM 节点', async () => {
    const el = document.createElement('web-ui-multi-select')
    el.style.setProperty('--wui-input-width', '220px')
    el.maxTags = 1
    el.innerHTML = `
      <web-ui-option value="a" label="Alpha">
        <svg slot="prefix" data-test-svg="alpha" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"></circle></svg>
      </web-ui-option>
      <web-ui-option value="b" label="Beta">
        <svg slot="prefix" data-test-svg="beta" viewBox="0 0 16 16"><rect width="12" height="12"></rect></svg>
      </web-ui-option>
    `
    el.value = ['a', 'b']
    document.body.append(el)
    await el.updateComplete

    await pollUntil(() => Boolean(queryA11y(el, '.token-overflow')), '+N 折叠胶囊未出现')

    const inlineSvg = query<SVGElement>(el.shadowRoot, '.token-list .token-pill .token-prefix-custom svg')
    expect(inlineSvg.getAttribute('data-test-svg')).toBe('alpha')

    const overflowBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
    overflowBtn.click()
    const popover = query<WebUiPopover>(el.shadowRoot, '.token-overflow-popover')
    await pollUntil(() => popover.isOpen && getPortalPanel('dialog') !== null, '+N 弹窗未打开')

    const panel = getPortalPanel('dialog')!
    const portalSvgs = Array.from(panel.querySelectorAll<SVGElement>('.token-prefix-custom svg'))
    expect(portalSvgs.map(svg => svg.getAttribute('data-test-svg'))).toEqual(['alpha', 'beta'])
    // 行内胶囊的前缀 SVG 未被 Lit 搬走，且与弹窗内节点为独立实例
    const inlineSvgAfter = query<SVGElement>(el.shadowRoot, '.token-list .token-pill .token-prefix-custom svg')
    expect(inlineSvgAfter.getAttribute('data-test-svg')).toBe('alpha')
    expect(inlineSvgAfter).not.toBe(portalSvgs[0])
  })
})
