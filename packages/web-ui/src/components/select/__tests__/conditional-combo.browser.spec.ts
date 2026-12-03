import '..'
import '@/components/option'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createApp, nextTick, ref } from 'vue/dist/vue.esm-bundler.js'

import type { WebUiOption } from '@/components/option'
import { flush, getPortalPanel, pollUntil, query, waitForFrame } from '@/shared/test-utils'

import type { WebUiSelect } from '..'

afterEach(() => document.body.replaceChildren())

/**
 * 这些用例只用程序化 click / focus / keydown 驱动，没有真实指针输入。
 * 无头浏览器的静止光标固定在视口左上角，而 select 直接挂在 body 上会落在光标下：
 * panel 开合时 Chrome 可能在该点重算 hover，给 option 派发 pointerover 并改写
 * `aria-activedescendant`。挂载点关掉真实指针命中，保留全部程序化交互。
 */
function appendIsolated(node: HTMLElement): void {
  const mountPoint = document.createElement('div')
  mountPoint.style.pointerEvents = 'none'
  mountPoint.append(node)
  document.body.append(mountPoint)
}

const OPTIONS_HTML_THREE = `
  <web-ui-option value="apple" label="Apple"></web-ui-option>
  <web-ui-option value="banana" label="Banana"></web-ui-option>
  <web-ui-option value="cherry" label="Cherry"></web-ui-option>
`

function createSelect(optionsHtml: string, attrs?: Record<string, string>): WebUiSelect {
  const select = document.createElement('web-ui-select')
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      select.setAttribute(k, v)
    }
  }
  select.innerHTML = optionsHtml
  appendIsolated(select)
  return select
}

describe('WebUiSelect 条件组合边界（浏览器）', () => {
  it('Portal 快速关闭再重新打开后内容完整恢复且可继续选择', async () => {
    const select = createSelect(OPTIONS_HTML_THREE, { portal: '' })
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')

    trigger.click()
    await waitForFrame()
    await select.updateComplete
    expect(select.open).toBe(true)
    expect(getPortalPanel('listbox')?.querySelectorAll('web-ui-option').length).toBe(3)

    document.body.click()
    await select.updateComplete
    // 真实浏览器有退出过渡；轮询 portal 真正 dispose，不依赖过渡时长
    await pollUntil(() => !getPortalPanel('listbox'), 'Expected select portal to dispose after close')
    expect(select.querySelectorAll('web-ui-option').length).toBe(3)

    trigger.click()
    await waitForFrame()
    await select.updateComplete
    expect(select.open).toBe(true)
    expect(getPortalPanel('listbox')?.querySelectorAll('web-ui-option').length).toBe(3)

    // 真实浏览器中 option 点击监听器必须挂在 option 元素上；
    // 宿主泄漏监听器会让这次点击清空 value 并立即关闭
    const banana = query<WebUiOption>(getPortalPanel('listbox'), 'web-ui-option[value="banana"]')
    banana.click()
    await select.updateComplete

    expect(select.value).toBe('banana')
    expect(select.open).toBe(false)
  })

  it('Escape 关闭后再次点击 trigger 可重新打开且不误触发 option 点击', async () => {
    const select = createSelect(OPTIONS_HTML_THREE, { portal: '' })
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')

    trigger.click()
    await waitForFrame()
    await select.updateComplete
    select.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }))
    await select.updateComplete
    await pollUntil(() => !select.open && !getPortalPanel('listbox'), 'Expected Escape to close and dispose select')

    const inputEvents: Event[] = []
    select.addEventListener('input', e => inputEvents.push(e))

    trigger.click()
    await waitForFrame()
    await select.updateComplete
    expect(select.open).toBe(true)
    expect(inputEvents).toHaveLength(0)

    document.body.click()
    await select.updateComplete
    expect(select.value).toBe('')
  })

  it('打开时移除键盘激活项后 Enter 不误选相邻项', async () => {
    const select = createSelect(OPTIONS_HTML_THREE)
    await select.updateComplete

    // 键盘打开并激活第二项（banana）
    select.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }))
    await select.updateComplete
    select.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }))
    await select.updateComplete

    // 非 portal 模式下「当前激活项」的公开通道：combobox 的 aria-activedescendant 指向的 option id
    const trigger = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')
    const resolveActive = (): WebUiOption | null => {
      const id = trigger.getAttribute('aria-activedescendant')
      return id ? select.querySelector<WebUiOption>(`#${id}`) : null
    }
    expect(resolveActive()?.getAttribute('value'), '前置：第二项应为激活项').toBe('banana')

    resolveActive()!.remove()
    await select.updateComplete

    expect(resolveActive(), '激活索引不应偏移到相邻项').toBeNull()

    select.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
    await select.updateComplete

    // 已断连的 banana 不得被选中；激活项失效时 Enter 仅关闭 panel
    expect(select.value).toBe('')
    expect(select.open).toBe(false)
  })

  it('已选 option 被移除后 trigger 回退 placeholder 且 panel 内 selected 清空', async () => {
    const select = createSelect('<div><web-ui-option value="apple" label="Apple"></web-ui-option></div>', {
      portal: '',
      placeholder: 'Pick'
    })
    select.value = 'apple'
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')
    trigger.click()
    await waitForFrame()
    await select.updateComplete
    expect(select.open).toBe(true)

    const apple = query<WebUiOption>(getPortalPanel('listbox'), 'web-ui-option[value="apple"]')
    apple.remove()
    await flush()
    await select.updateComplete

    expect(trigger.textContent?.includes('Apple')).toBe(false)
    expect(trigger.textContent?.includes('Pick')).toBe(true)
    expect(select.querySelectorAll('web-ui-option[selected]').length).toBe(0)
  })

  it('打开期间向 light DOM 插入新 option 后同步进 panel 并可选择', async () => {
    const select = createSelect(OPTIONS_HTML_THREE, { portal: '' })
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')
    trigger.click()
    await waitForFrame()
    await select.updateComplete
    expect(select.open).toBe(true)
    expect(getPortalPanel('listbox')?.querySelectorAll('web-ui-option').length).toBe(3)

    // 模拟框架条件渲染：异步数据到达后插入新 option
    const wrapper = document.createElement('div')
    wrapper.innerHTML = '<web-ui-option value="durian" label="Durian"></web-ui-option>'
    select.appendChild(wrapper)
    await pollUntil(
      () => getPortalPanel('listbox')?.querySelectorAll('web-ui-option').length === 4,
      'Expected asynchronously added option to migrate into the panel'
    )
    await select.updateComplete

    const panel = getPortalPanel('listbox')
    expect(panel).not.toBeNull()
    expect(select.querySelectorAll('web-ui-option').length).toBe(0)

    const durian = query<WebUiOption>(panel, 'web-ui-option[value="durian"]')
    durian.click()
    await select.updateComplete
    expect(select.value).toBe('durian')
    expect(select.open).toBe(false)
  })

  it('自定义 overlayContainer 时 Portal panel 挂载到指定容器且可选择', async () => {
    const container = document.createElement('div')
    container.id = 'overlay-target-browser'
    document.body.append(container)

    const select = createSelect(OPTIONS_HTML_THREE)
    select.overlayContainer = container
    select.portal = true
    await select.updateComplete

    const trigger = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')
    trigger.click()
    await waitForFrame()
    await select.updateComplete
    expect(select.open).toBe(true)
    expect(
      container.querySelector('div')?.shadowRoot?.querySelectorAll('[role="listbox"] web-ui-option').length,
      '指定容器内应挂载全部 option'
    ).toBe(3)

    const banana = query<WebUiOption>(container.querySelector('div')?.shadowRoot, 'web-ui-option[value="banana"]')
    banana.click()
    await select.updateComplete

    expect(select.value).toBe('banana')
    expect(select.open).toBe(false)
  })

  it('打开期 v-if 删除中段 option 后跨关闭重开仍保模板序', async () => {
    const mountPoint = document.createElement('div')
    appendIsolated(mountPoint)
    const show = ref(false)
    const app = createApp({
      setup: () => ({ show }),
      template: `
        <web-ui-select :portal="true">
          <web-ui-option value="apple" label="Apple"></web-ui-option>
          <web-ui-option v-if="show" value="banana" label="Banana"></web-ui-option>
          <web-ui-option value="cherry" label="Cherry"></web-ui-option>
        </web-ui-select>
      `
    })
    app.mount(mountPoint)
    try {
      const select = query<WebUiSelect>(mountPoint, 'web-ui-select')
      await select.updateComplete
      const trigger = query<HTMLElement>(select.shadowRoot, '[role="combobox"]')

      // 打开与 v-if 同 flush：banana 实时迁入 panel（option 内容位于 panel 的嵌套内容容器）
      show.value = true
      trigger.click()
      await nextTick()
      await waitForFrame()
      await select.updateComplete
      expect(select.open).toBe(true)
      expect(getPortalPanel('listbox')?.querySelectorAll('web-ui-option').length).toBe(3)

      // 打开期 v-if 删除中段 option：被删项必须离开 panel。内部占位注释的归属不是公开契约，
      // 由「关闭后重开时 panel 仍按模板序完整恢复」这一可观察后果覆盖。
      show.value = false
      await nextTick()
      await select.updateComplete
      await pollUntil(
        () => getPortalPanel('listbox')?.querySelectorAll('web-ui-option').length === 2,
        'Expected removed option to leave the select panel'
      )

      document.body.click()
      await select.updateComplete
      await pollUntil(() => !getPortalPanel('listbox'), 'Expected select portal to dispose after close')

      show.value = true
      trigger.click()
      await nextTick()
      await waitForFrame()
      await select.updateComplete
      const panel = getPortalPanel('listbox')
      expect(panel).not.toBeNull()
      const options = panel!.querySelectorAll('web-ui-option')
      expect(options.length).toBe(3)
      const values = [...options].map(option => option.getAttribute('value'))
      expect(values).toEqual(['apple', 'banana', 'cherry'])
    } finally {
      app.unmount()
    }
  })
})
