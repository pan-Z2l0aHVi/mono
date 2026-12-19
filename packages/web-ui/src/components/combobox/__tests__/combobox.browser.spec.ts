import '..'
import '../../theme'
import '@/components/option'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import type { WebUiPopover } from '@/components/popover'
import { getPortalPanel, pollUntil, query, queryA11y } from '@/shared/test-utils'

afterEach(() => document.body.replaceChildren())

describe('WebUiCombobox 组件（浏览器）', () => {
  it('保持 36px 单行高度、预留输入框最小宽度并自动折叠超出 Token 为 +N', async () => {
    const el = document.createElement('web-ui-combobox')
    el.style.setProperty('--wui-input-width', '260px')
    el.clearable = true
    el.innerHTML = `
      <web-ui-option value="juan" label="Juan Chavez"></web-ui-option>
      <web-ui-option value="design" label="Design Systems"></web-ui-option>
      <web-ui-option value="eng" label="Frontend Engineering"></web-ui-option>
      <web-ui-option value="pm" label="Product Strategy"></web-ui-option>
    `
    el.value = ['juan', 'design', 'eng', 'pm']
    document.body.append(el)
    await el.updateComplete

    await pollUntil(() => Boolean(queryA11y(el, '.token-overflow')), '+N 折叠胶囊未出现')

    const control = query<HTMLElement>(el.shadowRoot, '.combobox-control')
    expect(control.offsetHeight).toBe(36)

    const input = query<HTMLInputElement>(el.shadowRoot, '.combobox-input')
    expect(input.getBoundingClientRect().width).toBeGreaterThanOrEqual(48)

    const popover = query<WebUiPopover>(el.shadowRoot, '.token-overflow-popover')
    expect(popover.disabled).toBe(false)

    // 打开面板后 popover 同步禁用
    el.show({ instant: true })
    await el.updateComplete
    expect(popover.disabled).toBe(true)
  })

  it('readonly 下点击 +N 仍可打开只读预览弹窗查看全部已选且不渲染删除按钮', async () => {
    const el = document.createElement('web-ui-combobox')
    el.style.setProperty('--wui-input-width', '220px')
    el.maxTags = 1
    el.readonly = true
    el.innerHTML = `
      <web-ui-option value="juan" label="Juan Chavez"></web-ui-option>
      <web-ui-option value="design" label="Design Systems"></web-ui-option>
      <web-ui-option value="eng" label="Frontend Engineering"></web-ui-option>
    `
    el.value = ['juan', 'design', 'eng']
    document.body.append(el)
    await el.updateComplete

    await pollUntil(() => Boolean(queryA11y(el, '.token-overflow')), '+N 折叠胶囊未出现')

    const overflowBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
    overflowBtn.click()

    const popover = query<WebUiPopover>(el.shadowRoot, '.token-overflow-popover')
    await pollUntil(() => popover.isOpen && getPortalPanel('dialog') !== null, '只读 +N 弹窗未打开')

    const panel = getPortalPanel('dialog')!
    const labels = Array.from(panel.querySelectorAll('.token-label')).map(n => n.textContent?.trim())
    expect(labels).toEqual(['Juan Chavez', 'Design Systems', 'Frontend Engineering'])
    expect(panel.querySelectorAll('.token-remove').length).toBe(0)
  })

  it('内联 <svg slot="prefix"> 在 +N 折叠时行内胶囊与溢出弹窗各自持有独立 DOM 节点', async () => {
    const el = document.createElement('web-ui-combobox')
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
    const inlineSvgAfter = query<SVGElement>(el.shadowRoot, '.token-list .token-pill .token-prefix-custom svg')
    expect(inlineSvgAfter.getAttribute('data-test-svg')).toBe('alpha')
    expect(inlineSvgAfter).not.toBe(portalSvgs[0])
  })
})
