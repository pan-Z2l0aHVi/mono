import '..'
import '@/components/dropdown-item'

import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import type { WebUiDropdownItem } from '@/components/dropdown-item'
import { flush, getMenuPanels, query, spyEvents, waitForFrame, waitForUpdate } from '@/shared/test-utils'

import type { WebUiDropdown } from '..'

function createDropdown(attrs?: Record<string, string>, innerHtml = ''): WebUiDropdown {
  const el = document.createElement('web-ui-dropdown')
  for (const [name, value] of Object.entries(attrs ?? {})) el.setAttribute(name, value)
  el.innerHTML = innerHtml
  document.body.appendChild(el)
  return el
}

const SIMPLE =
  '<button slot="trigger">M</button><web-ui-dropdown-item>a</web-ui-dropdown-item><web-ui-dropdown-item>b</web-ui-dropdown-item>'

const clickTrigger = (el: WebUiDropdown) => {
  query<HTMLElement>(el, '[slot="trigger"]').click()
}

function touchPointerEvent(type: string): PointerEvent {
  const event = new PointerEvent(type)
  Object.defineProperty(event, 'pointerType', { value: 'touch' })
  return event
}

/** panel 以公开语义 role="menu" 挂载于 overlay 容器（见 @/shared/test-utils 的 getMenuPanels）。 */
const menuItems = (): HTMLElement[] => {
  const panel = getMenuPanels()[0]
  return panel ? [...panel.querySelectorAll<WebUiDropdownItem>('web-ui-dropdown-item')] : []
}

const itemTexts = (): string[] => menuItems().map(item => item.textContent?.trim() ?? '')

/** submenu panel：与根 panel 同为 role="menu"，用层级区分。 */
const submenuPanels = (): HTMLElement[] =>
  getMenuPanels().filter(panel => panel.dataset.level && panel.dataset.level !== '0')

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('WebUiDropdown 组件', () => {
  describe('trigger 的 ARIA 契约', () => {
    // menu 型 trigger 必须自报 haspopup 与展开态；漏掉任何一个，AT 都读不出这是个 menu button。
    it('aria-haspopup 常驻，aria-expanded 跟随开合', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)
      const trigger = el.querySelector<HTMLElement>('[slot="trigger"]')!

      expect(trigger.getAttribute('aria-haspopup')).toBe('menu')
      expect(trigger.getAttribute('aria-expanded')).toBe('false')

      clickTrigger(el)
      await waitForUpdate(el)
      await waitForFrame()
      await waitForUpdate(el)

      expect(trigger.getAttribute('aria-expanded')).toBe('true')
      expect(trigger.getAttribute('aria-controls')).not.toBe('')
    })
  })

  describe('属性：trigger', () => {
    // 集合读取走共享 normalizeTriggerSet：空格与逗号等价，读回统一逗号规范串。
    it('默认为 click，集合规范化，未知 token 丢弃', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)
      expect(el.trigger).toBe('click')

      el.trigger = 'hover focus'
      expect(el.trigger).toBe('hover,focus')

      el.trigger = 'manual hover'
      await waitForUpdate(el)
      expect(el.trigger).toBe('hover')

      el.trigger = 'none hover'
      await waitForUpdate(el)
      expect(el.trigger).toBe('none')

      el.trigger = fromAny<string, unknown>(['hover'])
      await waitForUpdate(el)
      expect(el.trigger).toBe('click')
    })

    it('none 下点击不打开，show() 仍可用', async () => {
      const el = createDropdown({ trigger: 'none' }, SIMPLE)
      await waitForUpdate(el)

      clickTrigger(el)
      await waitForUpdate(el)
      expect(el.isOpen).toBe(false)

      el.show({ instant: true })
      await waitForUpdate(el)
      expect(el.isOpen).toBe(true)
    })
  })

  describe('disabled', () => {
    it('disabled 时两条打开入口都被挡住', async () => {
      const el = createDropdown({ disabled: '' }, SIMPLE)
      await waitForUpdate(el)

      clickTrigger(el)
      await waitForUpdate(el)
      expect(el.isOpen).toBe(false)

      el.show({ instant: true })
      await waitForUpdate(el)
      expect(el.isOpen).toBe(false)
    })
  })

  describe('打开与关闭', () => {
    it('show() / hide() 切换公开的 open 与 isOpen', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)

      el.show({ instant: true })
      await waitForUpdate(el)
      expect(el.isOpen).toBe(true)
      expect(el.open).toBe(true)

      el.hide()
      await waitForUpdate(el)
      expect(el.isOpen).toBe(false)
      expect(el.open).toBe(false)
    })

    it('trigger 点击切换开合', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)

      clickTrigger(el)
      await waitForUpdate(el)
      expect(el.isOpen).toBe(true)

      clickTrigger(el)
      await waitForUpdate(el)
      expect(el.isOpen).toBe(false)
    })

    // 打开 menu 会锁住页面滚动；元素被卸载时若不释放，页面就永久滚不动。
    it('打开时锁定页面滚动，卸载后恢复', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)

      el.show({ instant: true })
      await waitForUpdate(el)
      expect(document.documentElement.style.overflow).toBe('hidden')

      el.remove()
      expect(document.documentElement.style.overflow).toBe('')
    })

    it('no-scroll-lock 时不锁定页面滚动', async () => {
      const el = createDropdown({ 'no-scroll-lock': '' }, SIMPLE)
      await waitForUpdate(el)

      el.show({ instant: true })
      await waitForUpdate(el)

      expect(document.documentElement.style.overflow).toBe('')
    })

    it('打开后修改定位属性保持 menu 可用', async () => {
      const el = createDropdown({}, SIMPLE)
      el.show({ instant: true })
      await waitForUpdate(el)

      el.placement = 'top'
      el.offset = 12
      el.matchWidth = true
      await waitForUpdate(el)
      await waitForFrame()

      expect(el.isOpen).toBe(true)
      expect(menuItems()).toHaveLength(2)
    })
  })

  describe('外部点击关闭', () => {
    it('点击 panel 外部关闭', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)
      el.show({ instant: true })
      await waitForUpdate(el)

      await flush()
      document.body.click()
      await waitForUpdate(el)

      expect(el.isOpen).toBe(false)
    })

    it('点击 menu item 不关闭', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)
      el.show({ instant: true })
      await waitForUpdate(el)

      el.querySelector('web-ui-dropdown-item')!.click()
      await waitForUpdate(el)

      expect(el.isOpen).toBe(true)
    })

    // 打开 panel 的那次点击若被当成外部点击，menu 会「开了又关」，用户根本看不到它。
    it('打开 menu 的同一次外部点击不关闭', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)

      el.show({ instant: true })
      document.body.click()
      await waitForUpdate(el)

      expect(el.isOpen).toBe(true)
    })

    it('外部设置 open=true 的同一点击周期不关闭 menu', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)

      el.open = true
      document.body.click()
      await waitForUpdate(el)

      expect(el.isOpen).toBe(true)
    })
  })

  describe('键盘', () => {
    it('Escape 关闭 menu', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)
      el.show({ instant: true })
      await waitForUpdate(el)

      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await waitForUpdate(el)

      expect(el.isOpen).toBe(false)
    })

    // 占位层没被释放的话，宿主重挂载后它会重新成为候选并吞掉按键。
    it('panel 未建好就卸载时不留下占位层：重挂载后 Escape 不被吞掉', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)
      el.show({ instant: true })
      expect(el.isOpen).toBe(true)

      // 同一任务内卸载：open 帧没机会跑，内部仍是空的。
      document.body.removeChild(el)
      await waitForUpdate(el)
      await waitForFrame()

      document.body.append(el)
      await waitForUpdate(el)

      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      document.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(false)
    })
  })

  /*
   * 重挂载对账：`open` 是公开 prop，卸载不改写它；Lit 又在 detach 期间不记
   * changedProperties，重连后 `updated()` 不再命中 open 分支。锁的是重连后
   * 「open 与真实打开态重新一致」这个不变量，只认公开 panel 与焦点落点。
   */
  describe('重挂载对账', () => {
    it('打开状态下重挂载会重建根 panel 与 menu item', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)
      el.show({ instant: true })
      await waitForFrame()
      await waitForFrame()
      expect(getMenuPanels()).toHaveLength(1)

      document.body.removeChild(el)
      await waitForUpdate(el)
      expect(getMenuPanels()).toHaveLength(0)

      document.body.append(el)
      await waitForFrame()
      await waitForFrame()

      expect(getMenuPanels()).toHaveLength(1)
      expect(itemTexts()).toEqual(['a', 'b'])
    })

    it('重挂载后 Escape 仍关得掉这一层', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)
      el.show({ instant: true })
      await waitForFrame()
      await waitForFrame()

      document.body.removeChild(el)
      await waitForUpdate(el)
      document.body.append(el)
      await waitForFrame()
      await waitForFrame()
      expect(getMenuPanels()).toHaveLength(1)

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      await waitForUpdate(el)

      expect(el.isOpen).toBe(false)
    })

    // 重挂载后抢焦点会把用户正在用的地方顶掉，焦点已在别处时必须保持不动。
    it('detach 期间焦点已被别处持有时，重挂载重建 panel 但不抢焦点', async () => {
      const other = document.createElement('button')
      document.body.append(other)
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)
      el.show({ instant: true })
      await waitForFrame()
      await waitForFrame()

      document.body.removeChild(el)
      await waitForUpdate(el)
      other.focus()
      expect(document.activeElement).toBe(other)

      document.body.append(el)
      await waitForFrame()
      await waitForFrame()

      expect(itemTexts()).toEqual(['a', 'b'])
      expect(document.activeElement).toBe(other)
    })

    it('关闭状态重挂载不会凭空打开 panel', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)

      document.body.removeChild(el)
      await waitForUpdate(el)
      document.body.append(el)
      await waitForFrame()
      await waitForFrame()

      expect(getMenuPanels()).toHaveLength(0)
    })
  })

  describe('submenu', () => {
    // 触屏上 hover 是指针划过时的假象；按它开 submenu 会让点击子项永远打不开。
    it('touch pointerenter 不打开 submenu', async () => {
      const el = createDropdown(
        {},
        '<button slot="trigger">M</button><web-ui-dropdown-item submenu>导出<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item>'
      )
      await waitForUpdate(el)
      el.show({ instant: true })
      await waitForFrame()
      await waitForFrame()

      vi.useFakeTimers()
      try {
        menuItems()[0]!.dispatchEvent(touchPointerEvent('pointerenter'))
        await vi.advanceTimersByTimeAsync(200)
        await el.updateComplete

        // 公开可观察后果是只有一级（根）panel，没有第二级 submenu panel。
        expect(getMenuPanels()).toHaveLength(1)
      } finally {
        vi.useRealTimers()
        el.remove()
      }
    })
  })

  /*
   * 条件渲染边界：framework 的 v-if 会随时增删 menu item。panel 里的条目是托管出去的，
   * 源侧的变化必须同步到 panel，否则用户点得到一个已经不在数据里的项。
   */
  describe('条件渲染边界', () => {
    it('关闭状态把注释锚点替换为 wrapper 后，新成员进入 menu', async () => {
      const el = createDropdown(
        {},
        '<button slot="trigger">M</button><!--items--><web-ui-dropdown-item>a</web-ui-dropdown-item>'
      )
      await waitForUpdate(el)

      const comment = [...el.childNodes].find(node => node.nodeType === Node.COMMENT_NODE) as Comment
      const wrapper = document.createElement('div')
      wrapper.innerHTML = '<web-ui-dropdown-item>b</web-ui-dropdown-item>'
      el.replaceChild(wrapper, comment)
      await waitForUpdate(el)

      el.show({ instant: true })
      await waitForUpdate(el)
      await waitForFrame()

      expect(itemTexts()).toEqual(['b', 'a'])
    })

    it('打开时删除 wrapper 后立即从 menu 移除成员并保持键盘导航有效', async () => {
      const el = createDropdown(
        {},
        '<button slot="trigger">M</button><web-ui-dropdown-item>a</web-ui-dropdown-item><div><web-ui-dropdown-item>b</web-ui-dropdown-item></div>'
      )
      await waitForUpdate(el)
      const wrapper = el.querySelector('div')!
      el.show({ instant: true })
      await waitForUpdate(el)
      await waitForFrame()

      wrapper.remove()
      await waitForUpdate(el)
      await waitForFrame()

      expect(itemTexts()).toEqual(['a'])

      expect(getMenuPanels()[0]).toBeTruthy()
      getMenuPanels()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
      await waitForUpdate(el)
      const items = menuItems()
      // 键盘导航仍然有效：删掉成员后剩下的首项仍能接住焦点，而不是导航链断掉。
      expect(items[0]?.shadowRoot?.activeElement, '剩余首项应接住键盘焦点').toBeTruthy()
    })

    it('打开时删除嵌套 submenu wrapper 后同步移除子成员', async () => {
      const el = createDropdown(
        {},
        '<button slot="trigger">M</button><web-ui-dropdown-item submenu>导出<div><web-ui-dropdown-item>PDF</web-ui-dropdown-item></div></web-ui-dropdown-item>'
      )
      await waitForUpdate(el)
      const wrapper = el.querySelector('web-ui-dropdown-item div')!
      el.show({ instant: true })
      await waitForUpdate(el)
      await waitForFrame()

      query<WebUiDropdownItem>(getMenuPanels()[0], 'web-ui-dropdown-item[submenu]').click()
      await waitForUpdate(el)
      await waitForFrame()
      await waitForFrame()

      wrapper.remove()
      await waitForUpdate(el)
      await waitForFrame()

      // 子层 panel 里不应残留任何已经不在源侧的条目。
      expect(submenuPanels().flatMap(panel => [...panel.querySelectorAll('web-ui-dropdown-item')])).toEqual([])
    })
  })

  describe('内容门控', () => {
    it('没有 menu 内容时点击不打开', async () => {
      const el = createDropdown({}, '<button slot="trigger">M</button>')
      await waitForUpdate(el)

      clickTrigger(el)
      await waitForUpdate(el)

      expect(el.isOpen).toBe(false)
    })

    it('show() 可以空开；内容从有到无才收起', async () => {
      const el = createDropdown({}, '<button slot="trigger">M</button>')
      await waitForUpdate(el)

      el.show({ instant: true })
      await waitForUpdate(el)
      expect(el.isOpen).toBe(true)

      const item = document.createElement('web-ui-dropdown-item')
      item.textContent = 'a'
      el.append(item)
      await waitForFrame()
      expect(el.isOpen).toBe(true)

      item.remove()
      await waitForFrame()
      expect(el.isOpen).toBe(false)
    })
  })

  describe('open-change 派发规则', () => {
    it('声明式 open 静默，show() / hide() 派发', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)
      const [events] = spyEvents<CustomEvent<{ open: boolean }>>(el, 'open-change')

      el.open = true
      await waitForUpdate(el)
      expect(events).toHaveLength(0)

      el.open = false
      await waitForUpdate(el)
      expect(events).toHaveLength(0)

      el.show({ instant: true })
      await waitForUpdate(el)
      expect(events).toHaveLength(1)
      expect(events[0].detail).toEqual({ open: true })

      el.hide()
      await waitForUpdate(el)
      expect(events).toHaveLength(2)
      expect(events[1].detail).toEqual({ open: false })
    })
  })

  describe('动态属性更新', () => {
    it('动态修改 placement 触发 Lit 更新并反射属性', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)
      expect(el.isUpdatePending).toBe(false)

      el.placement = 'top-end'
      expect(el.isUpdatePending).toBe(true)
      await waitForUpdate(el)

      expect(el.placement).toBe('top-end')
      expect(el.getAttribute('placement')).toBe('top-end')
    })

    it('动态修改 offset 单独触发 Lit 更新', async () => {
      const el = createDropdown({}, SIMPLE)
      await waitForUpdate(el)
      expect(el.isUpdatePending).toBe(false)

      el.offset = 12
      expect(el.isUpdatePending).toBe(true)
      await waitForUpdate(el)

      expect(el.offset).toBe(12)
      expect(el.isUpdatePending).toBe(false)
    })
  })
})
