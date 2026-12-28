import '..'
import '@/components/icon'
import '@/components/option'

import { lucideUser } from '@greypan/icons/lucide'
import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import type { WebUiIcon } from '@/components/icon'
import { cleanupElement, flush, query, spyEvents, waitForFrame, waitForUpdate } from '@/shared/test-utils'
import { resolveEffectiveVisibleCount } from '@/shared/token-selection'

import type { WebUiMultiSelect } from '..'

afterEach(() => document.body.replaceChildren())

describe('WebUiMultiSelect 组件', () => {
  const OPTIONS_HTML = `
    <web-ui-option value="apple" label="Apple"></web-ui-option>
    <web-ui-option value="banana" label="Banana"></web-ui-option>
    <web-ui-option value="cherry" label="Cherry"></web-ui-option>
  `

  function createMultiSelect(optionsHtml = OPTIONS_HTML, attrs?: Record<string, string>): WebUiMultiSelect {
    const el = document.createElement('web-ui-multi-select')
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, v)
      }
    }
    el.innerHTML = optionsHtml
    document.body.append(el)
    return el
  }

  describe('value 契约、表单重置与校验', () => {
    it('value 默认为空数组，property-only 不反射 attribute，getter 返回浅拷贝', async () => {
      const el = createMultiSelect()
      await waitForUpdate(el)

      expect(el.value).toEqual([])
      expect(el.hasAttribute('value')).toBe(false)

      el.value = ['apple', 'banana', 'apple']
      await waitForUpdate(el)
      expect(el.value).toEqual(['apple', 'banana'])
      expect(el.hasAttribute('value')).toBe(false)

      // 外部原地 mutate getter 返回值不影响内部状态
      const snapshot = el.value
      snapshot.push('cherry')
      expect(el.value).toEqual(['apple', 'banana'])

      // 非数组输入安全防御为空数组
      el.value = fromAny('apple,banana')
      await waitForUpdate(el)
      expect(el.value).toEqual([])

      cleanupElement(el)
    })

    it('移除已选 option 后保留值并回退缓存 label，不剪枝未知值', async () => {
      const el = createMultiSelect()
      await waitForUpdate(el)
      el.value = ['apple', 'unknown-id']
      await waitForUpdate(el)

      // 移除 apple option，应回退缓存的 Apple label
      query(el, 'web-ui-option[value="apple"]').remove()
      await waitForUpdate(el)

      expect(el.value).toEqual(['apple', 'unknown-id'])
      const labels = Array.from(el.shadowRoot!.querySelectorAll('.token-label')).map(n => n.textContent?.trim())
      expect(labels).toEqual(['Apple', 'unknown-id'])

      cleanupElement(el)
    })

    it('formResetCallback 重置 value 为空数组', async () => {
      const el = createMultiSelect(OPTIONS_HTML, { name: 'fruits' })
      el.value = ['apple', 'banana']
      await waitForUpdate(el)

      el.formResetCallback()
      await waitForUpdate(el)
      expect(el.value).toEqual([])

      cleanupElement(el)
    })
  })

  describe('多选交互、清除与图标复用', () => {
    it('点击选项切换选中且不关闭面板，派发 input 与 change', async () => {
      const el = createMultiSelect()
      await waitForUpdate(el)
      const [inputEvents] = spyEvents(el, 'input')
      const [changeEvents] = spyEvents(el, 'change')

      el.show({ instant: true })
      await waitForUpdate(el)
      expect(el.isOpen).toBe(true)

      const apple = query<HTMLElement>(el, 'web-ui-option[value="apple"]')
      apple.click()
      await waitForUpdate(el)

      expect(el.value).toEqual(['apple'])
      expect(el.isOpen).toBe(true)
      expect(inputEvents).toHaveLength(1)
      expect(changeEvents).toHaveLength(1)

      // 再次点击取消选中
      apple.click()
      await waitForUpdate(el)
      expect(el.value).toEqual([])
      expect(el.isOpen).toBe(true)
      expect(inputEvents).toHaveLength(2)

      cleanupElement(el)
    })

    it('点击 Token × 与 clearable 按钮不影响面板开合态', async () => {
      const el = createMultiSelect(OPTIONS_HTML, { clearable: '' })
      el.value = ['apple', 'banana']
      await waitForUpdate(el)
      const [inputEvents] = spyEvents(el, 'input')

      const removeBtns = el.shadowRoot!.querySelectorAll<HTMLButtonElement>('.token-remove')
      expect(removeBtns.length).toBe(2)
      removeBtns[0].click()
      await waitForUpdate(el)

      expect(el.value).toEqual(['banana'])
      expect(el.isOpen).toBe(false)
      expect(inputEvents).toHaveLength(1)

      const clearBtn = query<HTMLElement>(el.shadowRoot, '.clear-button')
      clearBtn.click()
      await waitForUpdate(el)

      expect(el.value).toEqual([])
      expect(el.isOpen).toBe(false)
      expect(inputEvents).toHaveLength(2)

      cleanupElement(el)
    })

    it('复用 option 的 slot="prefix" web-ui-icon 与内联 svg（剥离 id）且不干扰受控 value', async () => {
      const el = createMultiSelect(`
        <web-ui-option value="u1" label="Juan Chavez">
          <web-ui-icon slot="prefix"></web-ui-icon>
        </web-ui-option>
        <web-ui-option value="u2" label="Design">
          <svg slot="prefix" id="dup-id" viewBox="0 0 16 16"><circle id="inner-id" cx="8" cy="8" r="6"></circle></svg>
        </web-ui-option>
      `)
      const iconEl = query<WebUiIcon>(el, 'web-ui-icon')
      iconEl.icon = lucideUser
      el.value = ['u1', 'u2']
      await waitForUpdate(el)

      const tokenIcon = query<WebUiIcon>(el.shadowRoot, 'web-ui-icon.token-prefix-icon')
      expect(tokenIcon.icon).toBe(lucideUser)

      const customSvg = query<SVGSVGElement>(el.shadowRoot, '.token-prefix-custom svg')
      expect(customSvg.hasAttribute('id')).toBe(false)
      expect(customSvg.querySelector('[id]')).toBeNull()
      expect(el.value).toEqual(['u1', 'u2'])

      cleanupElement(el)
    })
  })

  describe('键盘与 IME 守卫', () => {
    it('Backspace 两段式删除可见 Token 并在二次删除后归零游标，IME 组合态忽略', async () => {
      const el = createMultiSelect()
      el.value = ['apple', 'banana']
      await waitForUpdate(el)

      // IME 组合态忽略
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', isComposing: true, bubbles: true }))
      await waitForUpdate(el)
      expect(el.value).toEqual(['apple', 'banana'])

      // 第 1 次 Backspace 高亮末尾可见 Token
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
      await waitForUpdate(el)
      expect(el.value).toEqual(['apple', 'banana'])
      const pillsAfterFirst = el.shadowRoot!.querySelectorAll('.token-pill')
      expect(pillsAfterFirst[1].hasAttribute('data-highlighted')).toBe(true)

      // 第 2 次 Backspace 删除该 Token 且游标归零
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
      await waitForUpdate(el)
      expect(el.value).toEqual(['apple'])
      const pillsAfterSecond = el.shadowRoot!.querySelectorAll('.token-pill')
      expect(pillsAfterSecond[0].hasAttribute('data-highlighted')).toBe(false)

      // 再次 Backspace 只高亮不直接误删
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
      await waitForUpdate(el)
      expect(el.value).toEqual(['apple'])
      expect(query(el.shadowRoot, '.token-pill').hasAttribute('data-highlighted')).toBe(true)

      cleanupElement(el)
    })
  })

  describe('ARIA 1.2 与多语言标签', () => {
    it('role="combobox" 与 role="group" 平级，影子 listbox 带 aria-multiselectable，支持 ariaLabels 兜底', async () => {
      const el = createMultiSelect(OPTIONS_HTML, { 'aria-label': 'Fruits' })
      el.value = ['apple']
      el.ariaLabels = { removeToken: '删除' }
      await waitForUpdate(el)

      const combobox = query<HTMLElement>(el.shadowRoot, '[role="combobox"]')
      const group = query<HTMLElement>(el.shadowRoot, '[role="group"]')
      expect(combobox.contains(group)).toBe(false)

      const listbox = query<HTMLElement>(el.shadowRoot, '[role="listbox"]')
      expect(listbox.getAttribute('aria-multiselectable')).toBe('true')

      // removeToken 模板不含 {label} 时自动追加空格与 label
      const removeBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-remove')
      expect(removeBtn.getAttribute('aria-label')).toBe('删除 Apple')

      cleanupElement(el)
    })

    it('下拉展开时 Backspace 不误删 Token；+N 按钮保持可聚焦，Tab 关闭下拉且不阻断焦点流', async () => {
      const el = createMultiSelect(OPTIONS_HTML, { 'max-tags': '1' })
      el.value = ['apple', 'banana']
      await waitForUpdate(el)

      const overflowBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
      expect(overflowBtn.getAttribute('tabindex')).toBe('0')

      el.show({ instant: true })
      await waitForUpdate(el)
      expect(overflowBtn.getAttribute('tabindex')).toBe('0')

      // 展开态连按两次 Backspace 不高亮也不删除 Token
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
      await waitForUpdate(el)
      expect(el.value).toEqual(['apple', 'banana'])

      // 展开态按 Tab 自动关闭下拉，且不阻止原生焦点移动
      const tabEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
      el.dispatchEvent(tabEvent)
      await waitForUpdate(el)
      expect(el.isOpen).toBe(false)
      expect(tabEvent.defaultPrevented).toBe(false)

      cleanupElement(el)
    })

    it('首按 Backspace 播报聚焦提示，Escape 取消高亮，+N 按钮与列表具名无障碍标签完整', async () => {
      const el = createMultiSelect(OPTIONS_HTML, { 'max-tags': '1' })
      el.value = ['apple', 'banana', 'cherry']
      await waitForUpdate(el)

      const group = query<HTMLElement>(el.shadowRoot, '[role="group"]')
      expect(group.getAttribute('aria-label')).toBe('Selected items')

      const overflowBtn = query<HTMLButtonElement>(el.shadowRoot, '.token-overflow')
      expect(overflowBtn.getAttribute('aria-label')).toBe('2 more selected')

      // 首按 Backspace 高亮末尾可见（最新选中）胶囊并播报 tokenFocused
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
      await waitForUpdate(el)
      await flush()
      await waitForUpdate(el)
      const status = query<HTMLElement>(el.shadowRoot, '[role="status"]')
      expect(status.textContent).toBe('Cherry, press Backspace to remove')
      expect(query(el.shadowRoot, '.token-list .token-pill').hasAttribute('data-highlighted')).toBe(true)

      // Escape 取消高亮态且不向 document 捕获阶段（外层 Dialog/Drawer）泄漏，再次 Escape 才放行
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
        expect(el.value).toEqual(['apple', 'banana', 'cherry'])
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
      expect(el.value).toEqual(['apple', 'banana'])
      expect(query(el.shadowRoot, '.token-list .token-label').textContent?.trim()).toBe('Banana')
      expect(query(el.shadowRoot, '.token-overflow').textContent?.trim()).toBe('+1')

      cleanupElement(el)
    })
  })

  describe('边界回归：滚动跟随、maxTags 上限与 Portal 迁移', () => {
    it('resolveEffectiveVisibleCount 在已有测量值或负数 maxTags 下仍严格遵守 maxTags 上限', () => {
      expect(resolveEffectiveVisibleCount(5, 4, 2)).toBe(2)
      expect(resolveEffectiveVisibleCount(5, 1, 2)).toBe(1)
      expect(resolveEffectiveVisibleCount(5, 4, -1)).toBe(0)
      expect(resolveEffectiveVisibleCount(5, 4, 0)).toBe(0)
      expect(resolveEffectiveVisibleCount(5, 4, undefined)).toBe(4)
    })

    it('键盘导航到视口上下方选项时自动滚动列表使激活项可见', async () => {
      const el = createMultiSelect()
      try {
        await waitForUpdate(el)

        el.show({ instant: true })
        await waitForUpdate(el)

        const scroll = query<HTMLElement>(el.shadowRoot, '.multi-select-scroll')
        const apple = query<HTMLElement>(el, 'web-ui-option[value="apple"]')
        const cherry = query<HTMLElement>(el, 'web-ui-option[value="cherry"]')

        Object.defineProperty(scroll, 'clientHeight', { configurable: true, value: 80 })
        Object.defineProperty(scroll, 'clientTop', { configurable: true, value: 0 })
        scroll.getBoundingClientRect = () => fromPartial<DOMRect>({ top: 100, bottom: 180, width: 200, height: 80 })
        cherry.getBoundingClientRect = () => fromPartial<DOMRect>({ top: 210, bottom: 246, width: 200, height: 36 })
        apple.getBoundingClientRect = () => fromPartial<DOMRect>({ top: 40, bottom: 76, width: 200, height: 36 })

        // 向下导航至视口下方项
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
        await waitForUpdate(el)

        expect(cherry.hasAttribute('active')).toBe(true)
        const scrolledDown = scroll.scrollTop
        expect(scrolledDown).toBeGreaterThan(0)

        // 向上导航至视口上方项
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
        await waitForUpdate(el)

        expect(apple.hasAttribute('active')).toBe(true)
        expect(scroll.scrollTop).toBeLessThan(scrolledDown)
      } finally {
        cleanupElement(el)
      }
    })

    it('portal 模式下动态插入的非 option 子元素也会迁入 portal 内容容器', async () => {
      const el = createMultiSelect(OPTIONS_HTML, { portal: '' })
      try {
        await waitForUpdate(el)

        el.show({ instant: true })
        await waitForFrame()
        await flush()
        await waitForUpdate(el)

        const divider = document.createElement('div')
        divider.className = 'custom-group-header'
        divider.textContent = 'Group'
        el.append(divider)
        await flush()
        await waitForUpdate(el)

        expect(el.contains(divider)).toBe(false)
        expect(divider.isConnected).toBe(true)
        expect(divider.closest('.multi-select-content')).not.toBeNull()
      } finally {
        cleanupElement(el)
      }
    })
  })
})
