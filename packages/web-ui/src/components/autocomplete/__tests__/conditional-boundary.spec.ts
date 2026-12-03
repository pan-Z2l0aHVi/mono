import '..'
import '@/components/option'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import { cleanupElement, flush, query, spyEvents, waitForUpdate } from '@/shared/test-utils'

import type { WebUiAutocomplete } from '..'

afterEach(() => document.body.replaceChildren())

// combobox ARIA 承载在 trigger 包装 div 上（跟随 select 的 wrapper div 模式）
function comboboxTrigger(el: WebUiAutocomplete): HTMLElement {
  return query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
}

describe('WebUiAutocomplete 条件渲染边界', () => {
  it('注释锚点替换为包含 option 的 wrapper 后可选中候选', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.innerHTML = '<!--options-->'
    document.body.append(el)
    await waitForUpdate(el)

    const comment = el.firstChild as Comment
    const wrapper = document.createElement('div')
    wrapper.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    el.replaceChild(wrapper, comment)
    await waitForUpdate(el)

    comboboxTrigger(el).focus()
    await waitForUpdate(el)

    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await waitForUpdate(el)

    // 激活项经公开的 aria-activedescendant（同根 ARIA 镜像的 id）可解析
    const activeId = comboboxTrigger(el).getAttribute('aria-activedescendant')
    expect(el.shadowRoot?.querySelector(`#${activeId}`)?.textContent).toContain('Apple')

    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await waitForUpdate(el)

    expect(el.value).toBe('Apple')
    expect(el.selectedValue).toBe('apple')

    cleanupElement(el)
  })

  it('portal 打开时删除整个 wrapper 不再选中已删除候选', async () => {
    const el = document.createElement('web-ui-autocomplete')
    el.portal = true
    el.innerHTML = `
      <div>
        <web-ui-option value="apple" label="Apple"></web-ui-option>
      </div>
    `
    document.body.append(el)
    await waitForUpdate(el)

    const wrapper = query(el, 'div')
    const combobox = comboboxTrigger(el)
    combobox.focus()
    await waitForUpdate(el)
    await new Promise(resolve => requestAnimationFrame(resolve))
    await waitForUpdate(el)

    wrapper.remove()
    await flush()
    await waitForUpdate(el)

    const [events] = spyEvents(el, 'change')
    combobox.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    combobox.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await waitForUpdate(el)

    expect(events).toHaveLength(0)
    expect(el.value).toBe('')
    expect(el.selectedValue).toBe('')

    cleanupElement(el)
  })
})
