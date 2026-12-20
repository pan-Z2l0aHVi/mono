import '..'
import '@/components/icon'
import '@/components/option'

import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { cleanupElement, flush, query, queryA11y, spyEvents, waitForUpdate } from '@/shared/test-utils'

import type { WebUiCombobox } from '..'

afterEach(() => document.body.replaceChildren())

describe('WebUiCombobox 组件', () => {
  const OPTIONS_HTML = `
    <web-ui-option value="juan" label="Juan Chavez"></web-ui-option>
    <web-ui-option value="design" label="Design"></web-ui-option>
    <web-ui-option value="eng" label="Engineering"></web-ui-option>
  `

  function createCombobox(optionsHtml = OPTIONS_HTML, attrs?: Record<string, string>): WebUiCombobox {
    const el = document.createElement('web-ui-combobox')
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, v)
      }
    }
    el.innerHTML = optionsHtml
    document.body.append(el)
    return el
  }

  function typeText(el: WebUiCombobox, text: string) {
    const input = query<HTMLInputElement>(el.shadowRoot, '.combobox-input')
    input.value = text
    input.selectionStart = text.length
    input.selectionEnd = text.length
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    return input
  }

  describe('事件解耦与过滤', () => {
    it('键入过滤文本仅派发 input-value-change，不泄漏原生 input 到宿主', async () => {
      const el = createCombobox()
      await waitForUpdate(el)

      const [inputEvents] = spyEvents(el, 'input')
      const [changeEvents] = spyEvents(el, 'change')
      const [inputValueEvents] = spyEvents<CustomEvent<{ value: string }>>(el, 'input-value-change')

      typeText(el, 'Des')
      await waitForUpdate(el)

      expect(el.inputValue).toBe('Des')
      expect(el.value).toEqual([])
      expect(inputEvents).toHaveLength(0)
      expect(changeEvents).toHaveLength(0)
      expect(inputValueEvents).toHaveLength(1)
      expect(inputValueEvents[0].detail).toEqual({ value: 'Des' })

      const juan = query(el, 'web-ui-option[value="juan"]')
      const design = query(el, 'web-ui-option[value="design"]')
      expect(juan.hasAttribute('data-filtered')).toBe(true)
      expect(design.hasAttribute('data-filtered')).toBe(false)

      cleanupElement(el)
    })

    it('filter-selected 隐藏已选项，且全选后自动收起面板', async () => {
      const el = createCombobox(`<web-ui-option value="a" label="Alpha"></web-ui-option>`, { 'filter-selected': '' })
      await waitForUpdate(el)

      el.show({ instant: true })
      await waitForUpdate(el)
      expect(el.isOpen).toBe(true)

      query<HTMLElement>(el, 'web-ui-option[value="a"]').click()
      await waitForUpdate(el)

      expect(el.value).toEqual(['a'])
      expect(query(el, 'web-ui-option[value="a"]').hasAttribute('data-filtered')).toBe(true)
      expect(el.isOpen).toBe(false)

      cleanupElement(el)
    })
  })

  describe('allow-custom-value 与 Enter 提交', () => {
    it('Enter 优先忽略大小写匹配已有 option，未命中则创建自定义 Token；已存在时不重复且清空输入', async () => {
      const el = createCombobox(OPTIONS_HTML, { 'allow-custom-value': '' })
      await waitForUpdate(el)
      const [inputEvents] = spyEvents(el, 'input')

      // 忽略大小写命中 Design -> 添加 option.value = 'design'
      typeText(el, 'design')
      await waitForUpdate(el)
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await waitForUpdate(el)

      expect(el.value).toEqual(['design'])
      expect(el.inputValue).toBe('')
      expect(inputEvents).toHaveLength(1)

      // 关闭态再次输入已选值按 Enter -> 不重复添加，仅清空 inputValue
      el.hide({ instant: true })
      typeText(el, 'Design')
      await waitForUpdate(el)
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await waitForUpdate(el)

      expect(el.value).toEqual(['design'])
      expect(el.inputValue).toBe('')
      expect(inputEvents).toHaveLength(1)

      // 自定义值创建
      typeText(el, '  Custom Tag  ')
      await waitForUpdate(el)
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await waitForUpdate(el)

      expect(el.value).toEqual(['design', 'Custom Tag'])
      expect(el.inputValue).toBe('')
      expect(inputEvents).toHaveLength(2)

      cleanupElement(el)
    })

    it('IME 组合态 Enter 不提交自定义值，非组合态 Enter 正常提交', async () => {
      const el = createCombobox(OPTIONS_HTML, { 'allow-custom-value': '' })
      await waitForUpdate(el)
      typeText(el, '中文')
      await waitForUpdate(el)

      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }))
      await waitForUpdate(el)
      expect(el.value).toEqual([])
      expect(el.inputValue).toBe('中文')

      // 同条件下非组合态 Enter 正常提交，证明上一断言不是因路径失效造成的假绿
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: false, bubbles: true }))
      await waitForUpdate(el)
      expect(el.value).toEqual(['中文'])
      expect(el.inputValue).toBe('')

      cleanupElement(el)
    })
  })

  describe('Backspace 两段式删除、游标导航、clearable 与 readonly', () => {
    it('仅在空输入且光标位于 0 时响应 Backspace 与左右方向键，输入字符自动复位游标', async () => {
      const el = createCombobox()
      el.value = ['juan', 'design']
      await waitForUpdate(el)

      const input = query<HTMLInputElement>(el.shadowRoot, '.combobox-input')
      input.selectionStart = 0
      input.selectionEnd = 0

      // 左方向键选中最后一个 Token
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
      await waitForUpdate(el)
      expect(el.shadowRoot!.querySelectorAll('.token-pill')[1].hasAttribute('data-highlighted')).toBe(true)

      // 键入可打印字符自动复位游标
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
      await waitForUpdate(el)
      expect(el.shadowRoot!.querySelectorAll('.token-pill')[1].hasAttribute('data-highlighted')).toBe(false)

      // Backspace 两次删除最后一个 Token 后游标归零
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
      await waitForUpdate(el)
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
      await waitForUpdate(el)
      expect(el.value).toEqual(['juan'])
      expect(query(el.shadowRoot, '.token-pill').hasAttribute('data-highlighted')).toBe(false)

      cleanupElement(el)
    })

    it('clearable 同时清空 value 与 inputValue；readonly 隐藏删除与清除按钮并阻止修改', async () => {
      const el = createCombobox(OPTIONS_HTML, { clearable: '' })
      el.value = ['juan']
      el.inputValue = 'Des'
      await waitForUpdate(el)

      query<HTMLElement>(el.shadowRoot, '.clear-button').click()
      await waitForUpdate(el)
      expect(el.value).toEqual([])
      expect(el.inputValue).toBe('')

      el.value = ['juan']
      el.readonly = true
      await waitForUpdate(el)
      expect(queryA11y(el, '.token-remove')).toBeNull()
      expect(queryA11y(el, '.clear-button')).toBeNull()

      el.show({ instant: true })
      await waitForUpdate(el)
      expect(el.isOpen).toBe(false)

      // formResetCallback 恢复初始值并清空 inputValue
      el.readonly = false
      el.inputValue = 'abc'
      el.formResetCallback()
      await waitForUpdate(el)
      expect(el.inputValue).toBe('')
      expect(el.value).toEqual([])

      // 非数组防御
      el.value = fromAny(123)
      await waitForUpdate(el)
      expect(el.value).toEqual([])

      // ARIA 1.2 结构检查
      const combobox = query<HTMLInputElement>(el.shadowRoot, 'input[role="combobox"]')
      expect(combobox.getAttribute('aria-autocomplete')).toBe('list')

      cleanupElement(el)
    })

    it('+N 溢出按钮展开态仍可键盘聚焦、不拦截按钮自身键位，且 Tab 关闭下拉；未聚焦指针删除不强弹输入焦点', async () => {
      const el = createCombobox(OPTIONS_HTML, { 'max-tags': '1', clearable: '' })
      el.value = ['juan', 'design']
      await waitForUpdate(el)

      const overflowBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
      expect(overflowBtn.getAttribute('tabindex')).toBe('0')

      // 焦点在 +N 按钮上时 Backspace 不应删除 Token
      overflowBtn.focus()
      overflowBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, composed: true }))
      overflowBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, composed: true }))
      await waitForUpdate(el)
      expect(el.value).toEqual(['juan', 'design'])

      el.show({ instant: true })
      await waitForUpdate(el)
      expect(overflowBtn.getAttribute('tabindex')).toBe('0')

      // 展开态按 Tab 关闭下拉且不阻止默认焦点流
      const input = query<HTMLInputElement>(el.shadowRoot, '.combobox-input')
      input.focus()
      const tabEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
      el.dispatchEvent(tabEvent)
      await waitForUpdate(el)
      expect(el.isOpen).toBe(false)
      expect(tabEvent.defaultPrevented).toBe(false)

      // 未聚焦态指针点击行内 ×（detail=1）不强制聚焦输入框（避免移动端弹软键盘）
      input.blur()
      await waitForUpdate(el)
      const removeBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-remove')
      removeBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 1 }))
      await waitForUpdate(el)
      expect(el.value).toEqual(['juan'])
      expect(el.shadowRoot!.activeElement).not.toBe(input)

      // 未聚焦态指针点击清空按钮（detail=1）同样不强制聚焦输入框
      const clearBtn = query<HTMLElement>(el.shadowRoot, '.clear-button')
      clearBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 1 }))
      await waitForUpdate(el)
      expect(el.value).toEqual([])
      expect(el.shadowRoot!.activeElement).not.toBe(input)

      cleanupElement(el)
    })

    it('首按 Backspace 播报聚焦提示，Escape 取消高亮态，+N 按钮具名无障碍标签完整', async () => {
      const el = createCombobox(OPTIONS_HTML, { 'max-tags': '1' })
      el.value = ['juan', 'design', 'eng']
      await waitForUpdate(el)

      const overflowBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
      expect(overflowBtn.getAttribute('aria-label')).toBe('2 more selected')

      el.focus()
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
      await waitForUpdate(el)
      await flush()
      await waitForUpdate(el)
      expect(query(el.shadowRoot, '[role="status"]').textContent).toBe('Engineering, press Backspace to remove')
      expect(query(el.shadowRoot, '.token-list .token-pill').hasAttribute('data-highlighted')).toBe(true)

      let docEscapeCount = 0
      const docEscapeSpy = () => {
        docEscapeCount += 1
      }
      document.addEventListener('keydown', docEscapeSpy, true)
      try {
        el.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true })
        )
        await waitForUpdate(el)
        expect(query(el.shadowRoot, '.token-list .token-pill').hasAttribute('data-highlighted')).toBe(false)
        expect(el.value).toEqual(['juan', 'design', 'eng'])
        expect(docEscapeCount).toBe(0)

        el.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true })
        )
        expect(docEscapeCount).toBe(1)
      } finally {
        document.removeEventListener('keydown', docEscapeSpy, true)
      }

      // 折叠态二次 Backspace 删除右侧最新可见项，并把前一项从 +N 补回可见区
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
      await waitForUpdate(el)
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
      await waitForUpdate(el)
      expect(el.value).toEqual(['juan', 'design'])
      expect(query(el.shadowRoot, '.token-list .token-label').textContent?.trim()).toBe('Design')
      expect(query(el.shadowRoot, '.token-overflow').textContent?.trim()).toBe('+1')

      cleanupElement(el)
    })
  })
})
