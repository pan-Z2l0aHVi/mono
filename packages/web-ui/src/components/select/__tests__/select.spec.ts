import '..'
import '@/components/option'

import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import type { WebUiOption } from '@/components/option'
import {
  query,
  cleanupElement,
  flushSlotChange,
  getPortalPanels,
  queryA11y,
  spyEvents,
  waitForFrame,
  waitForUpdate
} from '@/shared/test-utils'

import type { WebUiSelect } from '..'

afterEach(() => document.body.replaceChildren())

/** 具名 slot 实际投影到的节点数——slot 投影是公开契约（ADR-0003 §5）。 */
function projectedCount(el: WebUiSelect, slotName: string): number {
  const slot = queryA11y<HTMLSlotElement>(el, `slot[name="${slotName}"]`)
  return slot?.assignedNodes().length ?? 0
}

describe('WebUiSelect 组件', () => {
  function createSelect(optionsHtml = '', attrs?: Record<string, string>): WebUiSelect {
    const el = document.createElement('web-ui-select')
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, v)
      }
    }
    el.innerHTML = optionsHtml
    document.body.append(el)
    return el
  }

  const OPTIONS_HTML = `
    <web-ui-option value="apple" label="Apple"></web-ui-option>
    <web-ui-option value="banana" label="Banana"></web-ui-option>
    <web-ui-option value="cherry" label="Cherry"></web-ui-option>
  `

  describe('宿主属性', () => {
    it('value 默认为空字符串', async () => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)

      expect(el.value).toBe('')

      cleanupElement(el)
    })

    it('icon 默认为 false 且布尔反射', async () => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)
      expect(el.icon).toBe(false)
      expect(el.hasAttribute('icon')).toBe(false)

      el.icon = true
      await waitForUpdate(el)
      expect(el.hasAttribute('icon')).toBe(true)

      el.icon = false
      await waitForUpdate(el)
      expect(el.hasAttribute('icon')).toBe(false)

      cleanupElement(el)
    })

    it('align 默认为 left，合法值切换，非法 attribute 回退并修正宿主属性', async () => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)
      expect(el.align).toBe('left')

      el.align = 'center'
      await waitForUpdate(el)
      expect(el.getAttribute('align')).toBe('center')

      el.align = 'right'
      await waitForUpdate(el)
      expect(el.getAttribute('align')).toBe('right')

      el.setAttribute('align', 'justify')
      await waitForUpdate(el)
      expect(el.align).toBe('left')
      expect(el.getAttribute('align')).toBe('left')

      cleanupElement(el)

      const initInvalid = createSelect(OPTIONS_HTML, { align: 'middle' })
      await waitForUpdate(initInvalid)
      expect(initInvalid.align).toBe('left')
      expect(initInvalid.getAttribute('align')).toBe('left')
      cleanupElement(initInvalid)
    })

    it('variant 默认为 glass，合法值切换，非法 attribute 回退并修正宿主属性', async () => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)
      expect(el.variant).toBe('glass')

      el.variant = 'secondary'
      await waitForUpdate(el)
      expect(el.getAttribute('variant')).toBe('secondary')

      el.variant = 'ghost'
      await waitForUpdate(el)
      expect(el.getAttribute('variant')).toBe('ghost')

      el.setAttribute('variant', 'popover')
      await waitForUpdate(el)
      expect(el.variant).toBe('glass')
      expect(el.getAttribute('variant')).toBe('glass')

      cleanupElement(el)

      const initInvalid = createSelect(OPTIONS_HTML, { variant: 'icon' })
      await waitForUpdate(initInvalid)
      expect(initInvalid.variant).toBe('glass')
      expect(initInvalid.getAttribute('variant')).toBe('glass')
      cleanupElement(initInvalid)
    })

    it('trigger 默认为 click，集合规范化，未知 token 丢弃', async () => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)
      expect(el.trigger).toBe('click')

      el.trigger = 'hover focus'
      expect(el.trigger).toBe('hover,focus')

      el.trigger = 'manual hover'
      expect(el.trigger).toBe('hover')

      el.trigger = 'none hover'
      expect(el.trigger).toBe('none')

      el.trigger = fromAny<string, unknown>(['hover'])
      await waitForUpdate(el)
      expect(el.trigger).toBe('click')

      cleanupElement(el)
    })

    it('none 下点击不打开，show() 仍可用', async () => {
      const el = createSelect(OPTIONS_HTML, { trigger: 'none' })
      await waitForUpdate(el)
      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')

      trigger.click()
      await waitForUpdate(el)
      expect(el.isOpen).toBe(false)

      el.show()
      await waitForUpdate(el)
      expect(el.isOpen).toBe(true)

      cleanupElement(el)
    })

    it('placement 默认 bottom-start，切换后反射为 attribute，非法值回退', async () => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)
      expect(el.placement).toBe('bottom-start')

      el.placement = 'top-start'
      await waitForUpdate(el)
      expect(el.getAttribute('placement')).toBe('top-start')

      el.placement = fromAny<WebUiSelect['placement'], unknown>('sideways')
      await waitForUpdate(el)
      expect(el.placement).toBe('bottom-start')

      cleanupElement(el)
    })

    it('设置 value 后通过 combobox 文本反映选中 label', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.value = 'banana'
      await waitForUpdate(el)

      const trigger = queryA11y(el, '[role="combobox"]')
      expect(trigger?.textContent?.includes('Banana')).toBe(true)

      cleanupElement(el)
    })

    it('未设置 option label 时使用默认 slot 文本作为选中 label', async () => {
      const el = createSelect('<web-ui-option value="apple">Apple</web-ui-option>', { value: 'apple' })
      await waitForUpdate(el)

      const trigger = queryA11y(el, '[role="combobox"]')
      expect(trigger?.textContent?.includes('Apple')).toBe(true)

      cleanupElement(el)
    })

    it('已选 option 的 label 更新后同步 trigger 文本', async () => {
      const el = createSelect(OPTIONS_HTML, { value: 'apple' })
      await waitForUpdate(el)

      const option = el.querySelector<WebUiOption>('web-ui-option')!
      option.label = 'Updated Apple'
      await option.updateComplete
      await waitForUpdate(el)

      const trigger = queryA11y(el, '[role="combobox"]')
      expect(trigger?.textContent?.includes('Updated Apple')).toBe(true)

      cleanupElement(el)
    })

    it('option 在连接后插入时同步 label', async () => {
      const el = createSelect('', { value: 'banana' })
      await waitForUpdate(el)

      const option = document.createElement('web-ui-option')
      option.setAttribute('value', 'banana')
      option.label = 'Banana'
      el.append(option)
      await waitForUpdate(el)

      const trigger = queryA11y(el, '[role="combobox"]')
      expect(trigger?.textContent?.includes('Banana')).toBe(true)

      cleanupElement(el)
    })

    it('无选中值时显示 placeholder', async () => {
      const el = createSelect(OPTIONS_HTML, { placeholder: '请选择' })
      await waitForUpdate(el)

      const trigger = queryA11y(el, '[role="combobox"]')
      expect(trigger?.textContent?.trim()).toBe('请选择')

      cleanupElement(el)
    })

    it('disabled 反射到宿主', async () => {
      const el = createSelect(OPTIONS_HTML)
      expect(el.hasAttribute('disabled')).toBe(false)
      el.disabled = true
      await waitForUpdate(el)
      expect(el.hasAttribute('disabled')).toBe(true)

      cleanupElement(el)
    })

    it('portal 反射到宿主', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.portal = true
      await waitForUpdate(el)

      expect(el.hasAttribute('portal')).toBe(true)

      cleanupElement(el)
    })

    it('name 反射到宿主', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.name = 'fruit'
      await waitForUpdate(el)

      expect(el.getAttribute('name')).toBe('fruit')

      cleanupElement(el)
    })

    it('open 与 isOpen 初始均反映未打开状态', async () => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)

      expect(el.open).toBe(false)
      expect(el.isOpen, 'isOpen 是 open 的公开别名').toBe(false)

      cleanupElement(el)
    })
  })

  describe('可访问名称', () => {
    it('将 aria-label 转发到 combobox，并响应更新和移除', async () => {
      const el = createSelect(OPTIONS_HTML, { 'aria-label': '全局主题' })
      await waitForUpdate(el)

      expect(queryA11y(el, '[role="combobox"]')?.getAttribute('aria-label')).toBe('全局主题')

      el.setAttribute('aria-label', '主题偏好')
      await waitForUpdate(el)
      expect(queryA11y(el, '[role="combobox"]')?.getAttribute('aria-label')).toBe('主题偏好')

      el.removeAttribute('aria-label')
      await waitForUpdate(el)
      expect(queryA11y(el, '[role="combobox"]')?.hasAttribute('aria-label')).toBe(false)

      cleanupElement(el)
    })

    it('未提供命名属性时不添加空的 ARIA 名称', async () => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)
      const trigger = queryA11y(el, '[role="combobox"]')

      expect(trigger?.hasAttribute('aria-label')).toBe(false)

      cleanupElement(el)
    })
  })

  describe('打开/关闭', () => {
    it('点击 trigger 打开 overlay', async () => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      expect(el.open).toBe(true)
      expect(trigger.getAttribute('aria-expanded')).toBe('true')

      cleanupElement(el)
    })

    it('点击 option 后关闭 overlay 并更新 value', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.value = 'apple'
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      const options = el.querySelectorAll<WebUiOption>('web-ui-option')
      options[1].click()
      await waitForUpdate(el)

      expect(el.value).toBe('banana')
      expect(el.open).toBe(false)

      cleanupElement(el)
    })

    it('点击 option 的 prefix 装饰仍选择所属 option', async () => {
      const el = createSelect('<web-ui-option value="apple" label="Apple"><span slot="prefix">P</span></web-ui-option>')
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      el.querySelector<HTMLElement>('[slot="prefix"]')!.click()
      await waitForUpdate(el)

      expect(el.value).toBe('apple')
      expect(el.open).toBe(false)

      cleanupElement(el)
    })

    it('点击禁用 option 的 suffix 装饰不改变选中值', async () => {
      const el = createSelect(
        '<web-ui-option value="apple" label="Apple"></web-ui-option><web-ui-option value="banana" label="Banana" disabled><span slot="suffix">S</span></web-ui-option>'
      )
      el.value = 'apple'
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      el.querySelector<HTMLElement>('[slot="suffix"]')!.click()
      await waitForUpdate(el)

      expect(el.value).toBe('apple')
      expect(el.open).toBe(true)

      cleanupElement(el)
    })

    it('点击外部关闭 overlay', async () => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)
      expect(el.open).toBe(true)

      document.body.click()
      await waitForUpdate(el)
      expect(el.open).toBe(false)

      cleanupElement(el)
    })

    it('启用 focus 时焦点移出组件后关闭 overlay', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.trigger = 'click focus'
      const external = document.createElement('button')
      document.body.append(external)
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.focus()
      trigger.click()
      await waitForUpdate(el)

      external.focus()
      await waitForFrame()

      expect(el.open).toBe(false)

      cleanupElement(el)
      external.remove()
    })
  })

  describe('内容门控', () => {
    it('没有 option 时点击不打开', async () => {
      const el = createSelect('')
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      expect(el.isOpen).toBe(false)

      cleanupElement(el)
    })

    it('show() 可以空开；内容从有到无才收起', async () => {
      const el = createSelect('')
      await waitForUpdate(el)

      el.show()
      await waitForUpdate(el)
      expect(el.isOpen).toBe(true)

      const option = document.createElement('web-ui-option')
      option.value = 'apple'
      option.label = 'Apple'
      el.append(option)
      await flushSlotChange(el)
      expect(el.isOpen).toBe(true)

      option.remove()
      await flushSlotChange(el)
      expect(el.isOpen).toBe(false)

      cleanupElement(el)
    })

    it('关闭态新增 option 不自动打开', async () => {
      const el = createSelect('')
      await waitForUpdate(el)
      expect(el.isOpen).toBe(false)

      const option = document.createElement('web-ui-option')
      option.value = 'apple'
      option.label = 'Apple'
      el.append(option)
      await flushSlotChange(el)

      expect(el.isOpen).toBe(false)

      cleanupElement(el)
    })
  })

  describe('属性：no-scroll-lock', () => {
    it('打开时锁定页面滚动，关闭时恢复', async () => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      expect(document.documentElement.style.overflow).toBe('hidden')

      document.body.click()
      await waitForUpdate(el)

      expect(document.documentElement.style.overflow).toBe('')

      cleanupElement(el)
    })

    it('no-scroll-lock 为 true 时打开不锁定页面滚动', async () => {
      const el = createSelect(OPTIONS_HTML, { 'no-scroll-lock': '' })
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      expect(document.documentElement.style.overflow).toBe('')

      cleanupElement(el)
    })

    it('打开期间启用 no-scroll-lock 立即恢复页面滚动', async () => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)
      el.setAttribute('no-scroll-lock', '')
      await waitForUpdate(el)

      expect(document.documentElement.style.overflow).toBe('')

      cleanupElement(el)
    })
  })

  describe('事件', () => {
    it('选择时触发 input 和 change', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.value = 'apple'
      const [inputEvents] = spyEvents(el, 'input')
      const [changeEvents] = spyEvents(el, 'change')
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      const options = el.querySelectorAll<WebUiOption>('web-ui-option')
      options[1].click()
      await waitForUpdate(el)

      expect(inputEvents).toHaveLength(1)
      expect(changeEvents).toHaveLength(1)

      cleanupElement(el)
    })

    it('开闭时触发 open-change', async () => {
      const el = createSelect(OPTIONS_HTML)
      const [events] = spyEvents<CustomEvent<{ open: boolean }>>(el, 'open-change')
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      expect(events).toHaveLength(1)
      expect(events[0].detail.open).toBe(true)

      document.body.click()
      await waitForUpdate(el)

      expect(events).toHaveLength(2)
      expect(events[1].detail.open).toBe(false)

      cleanupElement(el)
    })
  })

  describe('无障碍语义', () => {
    it('空字符串 value 不将 option 标记为已选中', async () => {
      const el = createSelect('<web-ui-option value="" label="No selection"></web-ui-option>')
      await waitForUpdate(el)

      const option = el.querySelector<WebUiOption>('web-ui-option')!
      expect(option.selected).toBe(false)
      expect(option.getAttribute('aria-selected')).toBe('false')

      cleanupElement(el)
    })

    it('option 角色与 aria-selected 反映当前 value', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.value = 'banana'
      el.querySelectorAll<WebUiOption>('web-ui-option')[2]!.disabled = true
      await waitForUpdate(el)

      const options = [...el.querySelectorAll<WebUiOption>('web-ui-option')]
      expect(options.map(option => option.getAttribute('role'))).toEqual(['option', 'option', 'option'])
      expect(options.map(option => option.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false'])
      expect(options.map(option => option.getAttribute('aria-disabled'))).toEqual(['false', 'false', 'true'])

      cleanupElement(el)
    })
  })

  describe('键盘导航', () => {
    it.each([
      { name: 'Space', key: ' ' },
      { name: 'Enter', key: 'Enter' }
    ])('$name 在关闭态打开 overlay', async ({ key }) => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)

      el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      await waitForUpdate(el)

      expect(el.open).toBe(true)
      expect(queryA11y(el, '[role="combobox"]')?.getAttribute('aria-expanded')).toBe('true')

      cleanupElement(el)
    })

    /*
     * 游标 / typeahead / 锚点语义断言已迁往 shared/combobox-session 的
     * navigation.spec（迁移不复制）；这里只留键位路由 smoke 与 ARIA 输出断言。
     */

    it('ArrowDown 打开 overlay 并把 aria-activedescendant 指向首个 option', async () => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)

      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
      await waitForUpdate(el)

      expect(el.open).toBe(true)
      const activeId = queryA11y(el, '[role="combobox"]')?.getAttribute('aria-activedescendant')
      const active = activeId ? el.querySelector(`#${activeId}`) : null
      expect(active?.tagName.toLowerCase()).toBe('web-ui-option')
      expect(active?.getAttribute('role')).toBe('option')
      expect(active?.getAttribute('value')).toBe('apple')

      cleanupElement(el)
    })

    it('Escape 关闭 overlay', async () => {
      const el = createSelect(OPTIONS_HTML)
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await waitForUpdate(el)
      expect(el.open).toBe(false)

      cleanupElement(el)
    })

    it('Enter 选中高亮项并关闭', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.value = 'apple'
      await waitForUpdate(el)

      // 第一次 ArrowDown 打开 overlay 并定位到已 option
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
      await waitForUpdate(el)
      // 第二次 ArrowDown 移动到下一项
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
      await waitForUpdate(el)
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await waitForUpdate(el)

      expect(el.value).toBe('banana')
      expect(el.open).toBe(false)

      cleanupElement(el)
    })

    it('Enter 触发 input 事件', async () => {
      const el = createSelect(OPTIONS_HTML)
      const [events] = spyEvents(el, 'input')
      await waitForUpdate(el)

      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await waitForUpdate(el)

      expect(events).toHaveLength(1)

      cleanupElement(el)
    })
  })

  describe('禁用状态', () => {
    it('disabled 时不可打开', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.disabled = true
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      expect(el.open).toBe(false)

      cleanupElement(el)
    })
  })

  describe('portal 模式', () => {
    it('未打开时 trigger 显示已选值', async () => {
      const el = createSelect(OPTIONS_HTML, { portal: '' })
      el.value = 'banana'
      await waitForUpdate(el)

      const trigger = queryA11y(el, '[role="combobox"]')
      expect(trigger?.textContent?.includes('Banana')).toBe(true)

      cleanupElement(el)
    })

    it('portal 为 true 时仍可正常交互', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.portal = true
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      expect(el.open).toBe(true)

      cleanupElement(el)
    })

    it('portal 打开时不迁移 trigger slot 内容，关闭后仍是宿主第一个子元素', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.portal = true
      el.innerHTML = `
        <span slot="trigger">Custom Trigger</span>
        ${OPTIONS_HTML}
      `
      await waitForUpdate(el)

      const triggerEl = el.querySelector<HTMLElement>('[slot="trigger"]')!
      const combobox = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      combobox.click()
      await waitForUpdate(el)
      await waitForFrame()
      await waitForUpdate(el)

      expect(el.open).toBe(true)
      expect(triggerEl.parentElement).toBe(el)
      expect(el.firstElementChild).toBe(triggerEl)

      document.body.click()
      await waitForUpdate(el)
      await waitForFrame()
      await waitForUpdate(el)

      expect(el.open).toBe(false)
      expect(triggerEl.parentElement).toBe(el)
      expect(el.firstElementChild).toBe(triggerEl)

      cleanupElement(el)
    })
  })

  describe('条件渲染边界', () => {
    it('注释锚点替换为包含 option 的 wrapper 后同步选中 label', async () => {
      const el = createSelect('<!--options-->', { value: 'banana' })
      await waitForUpdate(el)

      const comment = el.firstChild as Comment
      const wrapper = document.createElement('div')
      wrapper.innerHTML = '<web-ui-option value="banana" label="Banana"></web-ui-option>'
      el.replaceChild(wrapper, comment)
      await waitForUpdate(el)

      const trigger = queryA11y(el, '[role="combobox"]')
      expect(trigger?.textContent?.includes('Banana')).toBe(true)

      cleanupElement(el)
    })

    it('portal 打开时删除整个 wrapper 不再激活已删除 option', async () => {
      const el = createSelect(`
        <div>
          <web-ui-option value="banana" label="Banana"></web-ui-option>
        </div>
      `)
      el.portal = true
      el.value = ''
      await waitForUpdate(el)

      const wrapper = query(el, 'div')
      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)
      await waitForFrame()
      await waitForUpdate(el)

      wrapper.remove()
      await waitForFrame()
      await waitForUpdate(el)

      const [events] = spyEvents(el, 'input')
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await waitForUpdate(el)

      expect(events).toHaveLength(0)
      expect(el.value).toBe('')

      cleanupElement(el)
    })
  })

  describe('trigger 插槽', () => {
    it('提供 trigger slot 时按 name 投影该 slot', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.innerHTML = `
        <span slot="trigger">Custom Trigger</span>
        ${OPTIONS_HTML}
      `
      await waitForUpdate(el)

      expect(projectedCount(el, 'trigger')).toBe(1)

      cleanupElement(el)
    })

    it('提供 trigger slot 时隐藏默认 label', async () => {
      const el = createSelect(OPTIONS_HTML, { placeholder: '请选择' })
      el.innerHTML = `
        <span slot="trigger">Custom Trigger</span>
        ${OPTIONS_HTML}
      `
      await waitForUpdate(el)

      // 自定义 trigger slot 替代默认 label：combobox 不应再渲染 placeholder 文本
      const trigger = queryA11y(el, '[role="combobox"]')
      expect(trigger?.textContent?.includes('请选择')).toBe(false)

      cleanupElement(el)
    })

    it('点击 trigger slot 内容打开 overlay', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.innerHTML = `
        <span slot="trigger">Click me</span>
        ${OPTIONS_HTML}
      `
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      expect(el.open).toBe(true)
      expect(trigger.getAttribute('aria-expanded')).toBe('true')

      cleanupElement(el)
    })

    it('trigger slot 模式下选择 option 仍更新 value', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.innerHTML = `
        <span slot="trigger">Pick one</span>
        ${OPTIONS_HTML}
      `
      await waitForUpdate(el)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      const options = el.querySelectorAll<WebUiOption>('web-ui-option')
      options[0].click()
      await waitForUpdate(el)

      expect(el.value).toBe('apple')
      expect(el.open).toBe(false)

      cleanupElement(el)
    })

    it('trigger slot 模式下 open 属性正确反映状态', async () => {
      const el = createSelect(OPTIONS_HTML)
      el.innerHTML = `
        <span slot="trigger">Trigger</span>
        ${OPTIONS_HTML}
      `
      await waitForUpdate(el)

      expect(el.hasAttribute('open')).toBe(false)

      const trigger = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      trigger.click()
      await waitForUpdate(el)

      expect(el.hasAttribute('open')).toBe(true)

      document.body.click()
      await waitForUpdate(el)

      expect(el.hasAttribute('open')).toBe(false)

      cleanupElement(el)
    })
  })

  it('打开中设置 disabled 自动关闭面板、派发 open-change 并清理 ARIA 状态', async () => {
    const el = createSelect(OPTIONS_HTML)
    await waitForUpdate(el)

    const events: boolean[] = []
    el.addEventListener('open-change', e => {
      events.push((e as CustomEvent<{ open: boolean }>).detail.open)
    })

    const combobox = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
    combobox.click()
    await waitForUpdate(el)
    expect(el.open).toBe(true)
    expect(combobox.getAttribute('aria-expanded')).toBe('true')

    el.disabled = true
    await waitForUpdate(el)

    expect(el.open).toBe(false)
    expect(el.hasAttribute('open')).toBe(false)
    expect(combobox.getAttribute('aria-expanded')).toBe('false')
    expect(combobox.getAttribute('aria-activedescendant')).toBeFalsy()
    expect(events).toEqual([true, false])

    cleanupElement(el)
  })

  it('打开中 formDisabledCallback(true) 自动关闭面板', async () => {
    const el = createSelect(OPTIONS_HTML)
    await waitForUpdate(el)

    query<HTMLElement>(el.shadowRoot, '[role="combobox"]').click()
    await waitForUpdate(el)
    expect(el.open).toBe(true)

    el.formDisabledCallback(true)
    await waitForUpdate(el)

    expect(el.open).toBe(false)
    expect(el.hasAttribute('open')).toBe(false)

    cleanupElement(el)
  })

  it('禁用态下切换 portal 或变更 trigger slot 触发 reconfigure 不得重新打开面板', async () => {
    const el = createSelect(OPTIONS_HTML)
    await waitForUpdate(el)

    const combobox = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
    expect(combobox.getAttribute('aria-controls')).toBe('web-ui-select-listbox')
    expect(combobox.hasAttribute('data-custom-trigger')).toBe(false)

    const events: boolean[] = []
    el.addEventListener('open-change', e => {
      events.push((e as CustomEvent<{ open: boolean }>).detail.open)
    })

    combobox.click()
    await waitForUpdate(el)
    expect(el.open).toBe(true)

    el.disabled = true
    await waitForUpdate(el)
    expect(el.open).toBe(false)
    expect(events).toEqual([true, false])

    el.portal = true
    await waitForUpdate(el)
    await waitForFrame()
    await waitForUpdate(el)
    // 正向对照：portal 模式已生效（不再输出同根 aria-controls）
    expect(combobox.hasAttribute('aria-controls')).toBe(false)
    expect(el.open).toBe(false)
    expect(el.hasAttribute('open')).toBe(false)
    expect(events).toEqual([true, false])

    const customTrigger = document.createElement('span')
    customTrigger.slot = 'trigger'
    customTrigger.textContent = 'Custom'
    el.prepend(customTrigger)
    await flushSlotChange(el)
    await waitForUpdate(el)
    await waitForFrame()
    await waitForUpdate(el)
    // 正向对照：trigger slot 已被重新解析并触发 reconfigure
    expect(projectedCount(el, 'trigger')).toBe(1)
    expect(combobox.hasAttribute('data-custom-trigger')).toBe(true)
    expect(el.open).toBe(false)
    expect(el.hasAttribute('open')).toBe(false)
    expect(events).toEqual([true, false])

    // 恢复可用后打开，验证 reconfigure 后的 portal 面板正常承载选项
    el.disabled = false
    await waitForUpdate(el)
    combobox.click()
    await waitForUpdate(el)
    await waitForFrame()
    await waitForUpdate(el)
    expect(el.open).toBe(true)
    expect(events).toEqual([true, false, true])
    expect(el.querySelector('web-ui-option')).toBeNull()
    const portalPanels = getPortalPanels('listbox')
    expect(portalPanels.length).toBeGreaterThan(0)
    expect(portalPanels.some(panel => panel.querySelector('web-ui-option') !== null)).toBe(true)

    cleanupElement(el)
  })
})
