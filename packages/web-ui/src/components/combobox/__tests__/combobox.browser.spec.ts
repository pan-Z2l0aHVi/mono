import '..'
import '../../theme'
import '@/components/option'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import type { WebUiPopover } from '@/components/popover'
import { pollUntil, query, waitForFrame } from '@/shared/test-utils'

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
    await waitForFrame()
    await waitForFrame()

    const control = query<HTMLElement>(el.shadowRoot, '.combobox-control')
    expect(control.offsetHeight).toBe(36)

    const input = query<HTMLInputElement>(el.shadowRoot, '.combobox-input')
    expect(input.getBoundingClientRect().width).toBeGreaterThanOrEqual(48)

    await pollUntil(() => Boolean(el.shadowRoot?.querySelector('.token-overflow')), '+N 折叠胶囊未出现')
    const popover = query<WebUiPopover>(el.shadowRoot, '.token-overflow-popover')
    expect(popover.disabled).toBe(false)

    // 打开面板后 popover 同步禁用
    el.show({ instant: true })
    await el.updateComplete
    expect(popover.disabled).toBe(true)
  })
})
