import '..'
import '@/components/dropdown-divider'
import '@/components/dropdown-item'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
// 全量构建的 vue：含运行时模板编译器，用于真实 v-if 翻转（false 分支产生注释锚点）
import { createApp, ref } from 'vue/dist/vue.esm-bundler.js'

import type { WebUiDropdownItem } from '@/components/dropdown-item'
import { cleanupElement, getMenuPanels, pollUntil, waitForUpdate } from '@/shared/test-utils'

import type { WebUiContextMenu } from '..'

function createContextMenu(attrs?: Record<string, string>, innerHtml = ''): WebUiContextMenu {
  const el = document.createElement('web-ui-context-menu')
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v)
    }
  }
  el.innerHTML = innerHtml
  document.body.appendChild(el)
  return el
}

const SIMPLE = '<web-ui-dropdown-item>编辑</web-ui-dropdown-item><web-ui-dropdown-item>复制</web-ui-dropdown-item>'

async function waitForMenuOpen(el: WebUiContextMenu) {
  await el.updateComplete
  await new Promise(resolve => requestAnimationFrame(resolve))
  await el.updateComplete

  await pollUntil(() => {
    const menu = getMenu()
    return Boolean(menu?.style.left && menu?.style.top)
  }, 'Expected the context menu to be positioned')
  await el.updateComplete
}

async function waitForMenuClose(el: WebUiContextMenu) {
  await el.updateComplete
  await pollUntil(() => !el.isOpen && !getMenu(), 'Expected the context menu to close and dispose')
}

function sameOrder(actual: unknown[], expected: unknown[]) {
  return JSON.stringify(actual) === JSON.stringify(expected)
}

async function waitForMenuItemTexts(expected: string[], read: () => string[]) {
  await pollUntil(() => sameOrder(read(), expected), `Expected menu items to settle to ${expected.join(', ')}`)
}

// 根 panel / submenu panel 都以公开语义 role="menu" + aria-label 挂载于 overlay 容器，
// 用 @/shared/test-utils 的共享定位器按 aria-label 区分。
function getMenu(): HTMLElement | null {
  return getMenuPanels('Context menu')[0] ?? null
}

function getSubmenu(): HTMLElement | null {
  return getMenuPanels('submenu')[0] ?? null
}

// panel 内容容器 = menu item 的直接父级（公开 DOM 可查询），不依赖内部 class `.wui-menu-content`。
// 通过任一 `web-ui-dropdown-item` 的 parentElement 定位，避免断言实现态的选择器。
function getPortalContent(): HTMLElement {
  const panel = getMenu()
  const content = panel?.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')?.parentElement ?? null
  if (!content) throw new Error('Expected portal content container')
  return content
}

function getFirstMenuItem(): HTMLElement {
  const item = getMenu()?.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')
  if (!item) throw new Error('Expected the context menu to contain a menu item')
  return item
}

function getMenuItems(): HTMLElement[] {
  return [...(getMenu()?.querySelectorAll<WebUiDropdownItem>('web-ui-dropdown-item') ?? [])]
}

function touchPointerEvent(type: string): PointerEvent {
  const event = new PointerEvent(type)
  Object.defineProperty(event, 'pointerType', { value: 'touch' })
  return event
}

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
})
describe('WebUiContextMenu 组件', () => {
  describe('基础渲染', () => {
    it('默认关闭', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)
      expect(el.isOpen).toBe(false)
      expect(getMenu()).toBeNull()
      cleanupElement(el)
    })
  })

  describe('属性：disabled', () => {
    // disabled 门控两条打开通道：程序化 openAt 与用户右键。两条都要守住，
    // 只测一条的话另一条漏了门控不会被发现。
    it('disabled 时 openAt() 与右键都不打开', async () => {
      const el = createContextMenu({ disabled: '' }, SIMPLE)
      await waitForUpdate(el)

      el.openAt(100, 100)
      await waitForUpdate(el)
      expect(el.isOpen).toBe(false)

      el.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          clientX: 100,
          clientY: 100
        })
      )
      await waitForUpdate(el)
      expect(el.isOpen).toBe(false)
      cleanupElement(el)
    })
  })

  describe('公开 API：openAt()', () => {
    /*
     * 精确坐标断言只落在 browser spec（`openAt(x, y) 把 panel 锚定在指定坐标` 与
     * `鼠标右键打开时 panel 锚定在落点`）。
     *
     * 模态化后 panel 走 Floating UI（`shift({ padding: 8, crossAxis: true })`），而 jsdom
     * 没有布局：`getBoundingClientRect()` 恒返回全 0，shift 必然把坐标夹到 8px。
     * 在 jsdom 里断言坐标量到的是「jsdom 能不能布局」，不是「openAt 的坐标映射」——
     * 对实现改动零判别力，却会逼着后来者为它调阈值。
     *
     * 这里保留的是 jsdom 能证的一半：panel 真的挂出，且定位器真的写入了坐标。
     */
    const coords: ReadonlyArray<readonly [label: string, x: number, y: number]> = [
      ['视口内坐标', 100, 200],
      ['超出右下角', 9999, 9999],
      ['负坐标', -100, -100]
    ]

    for (const [label, x, y] of coords) {
      it(`${label}：打开 menu 并写入定位坐标`, async () => {
        const el = createContextMenu({}, SIMPLE)
        await waitForUpdate(el)

        el.openAt(x, y)
        await waitForMenuOpen(el)

        expect(el.isOpen).toBe(true)
        expect(getMenu()?.style.left).not.toBe('')
        expect(getMenu()?.style.top).not.toBe('')
        cleanupElement(el)
      })
    }

    it('在外部点击事件中调用时保持打开', async () => {
      const el = createContextMenu({}, SIMPLE)
      const button = document.createElement('button')
      button.addEventListener('click', () => el.openAt(100, 200))
      document.body.appendChild(button)
      await waitForUpdate(el)

      button.click()
      await waitForMenuOpen(el)

      expect(el.isOpen).toBe(true)

      cleanupElement(el)
      button.remove()
    })
  })

  describe('公开 API：close()', () => {
    it('关闭打开的 menu', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)
      el.openAt(100, 100)
      await waitForMenuOpen(el)
      expect(el.isOpen).toBe(true)

      el.close()
      await waitForMenuClose(el)
      expect(el.isOpen).toBe(false)
      cleanupElement(el)
    })

    it('关闭未打开的 menu 无副作用', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)
      el.close()
      await waitForUpdate(el)
      expect(el.isOpen).toBe(false)
      cleanupElement(el)
    })
  })

  describe('事件：open-change', () => {
    // 以下「程序式静默 / 用户手势通知」四条契约已由共享矩阵
    // open-change-contract.spec.ts（web-ui-context-menu 覆盖）等价承接，本文件不再重复。

    it('重新定位已打开 menu 后，命令式关闭不派发残留事件', async () => {
      const el = createContextMenu({}, SIMPLE)
      el.openAt(100, 100)
      await waitForMenuOpen(el)

      const handler = vi.fn<(e: Event) => void>()
      el.addEventListener('open-change', handler)
      el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 200 }))
      await new Promise(resolve => requestAnimationFrame(resolve))
      el.close()
      await waitForMenuClose(el)

      expect(handler).not.toHaveBeenCalled()
      cleanupElement(el)
    })
  })

  describe('右键触发', () => {
    it('阻止浏览器原生 menu', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)

      const event = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 100,
        clientY: 100
      })
      const preventDefaultSpy = vi.spyOn(event, 'preventDefault')
      el.dispatchEvent(event)

      expect(preventDefaultSpy).toHaveBeenCalled()

      cleanupElement(el)
    })

    it('打开更新尚未完成时卸载不会遗留滚动锁', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)

      el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 100, clientY: 100 }))
      cleanupElement(el)
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

      // 滚动锁的文档级副作用是唯一观察面（组件之外的副作用）
      expect(document.documentElement.style.overflow).toBe('')
    })

    it('右键打开 menu', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)

      const x = 100
      const y = 200
      el.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          clientX: x,
          clientY: y
        })
      )
      await waitForMenuOpen(el)

      expect(el.isOpen).toBe(true)
      // 精确坐标断言在 browser spec（`鼠标右键打开时 panel 锚定在落点`），理由同上。
      expect(getMenu()?.style.left).not.toBe('')
      expect(getMenu()?.style.top).not.toBe('')

      cleanupElement(el)
    })
  })

  describe('点击外部关闭', () => {
    /*
     * 原「点击外部关闭 menu」已删除：它用 `document.dispatchEvent(click)` 触发关闭，
     * 而 menu 打开时 scrim 处于 `showModal()` 模态态 —— 真实浏览器里这个 click 到不了
     * document，下层收不到命中。jsdom 没有 top layer，合成事件照样派发，于是这条断言
     * 把一条已被模态契约关掉的通道当成了契约；`document` 捕获阶段那个兜底监听器正是它
     * 唯一的实现，那段监听器已随之删除。留着它就等于把假象留在套件里。
     *
     * 契约本身没有丢，迁到了 browser project：
     * `context-menu.browser.spec.ts` 的「点 scrim 关闭 menu，且下层 checkbox 既不被命中
     * 也不收到 click」——它证明得更强，除 menu 关闭外还证明了那次点击**没有**穿透到下层，
     * 而这一半在 jsdom 里根本无法表达。
     */

    it('点击普通 menu item 后关闭 menu', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)

      el.openAt(100, 100)
      await waitForMenuOpen(el)

      const item = getFirstMenuItem()
      item.click()
      await waitForMenuClose(el)

      expect(el.isOpen).toBe(false)

      cleanupElement(el)
    })
  })

  describe('menu item 交互', () => {
    it('点击 submenu item 时打开 submenu', async () => {
      const el = createContextMenu(
        {},
        '<web-ui-dropdown-item submenu>导出<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item>'
      )
      await waitForUpdate(el)

      el.openAt(100, 100)
      await waitForMenuOpen(el)

      const item = getFirstMenuItem()
      item.click()
      await waitForUpdate(el)

      const submenu = getSubmenu()
      expect(submenu?.querySelector('web-ui-dropdown-item')?.textContent).toContain('PDF')

      cleanupElement(el)
    })

    it('打开 menu 时锁定页面滚动，并在关闭后恢复', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)

      el.openAt(100, 100)
      await waitForMenuOpen(el)

      // 滚动锁的文档级副作用是唯一观察面
      expect(document.documentElement.style.overflow).toBe('hidden')

      el.close()
      await waitForMenuClose(el)

      expect(document.documentElement.style.overflow).toBe('')

      cleanupElement(el)
    })

    it('no-scroll-lock 为 true 时打开不锁定页面滚动', async () => {
      const el = createContextMenu({ 'no-scroll-lock': '' }, SIMPLE)
      await waitForUpdate(el)
      el.openAt(100, 100)
      await waitForMenuOpen(el)

      // 滚动锁的文档级副作用是唯一观察面
      expect(document.documentElement.style.overflow).toBe('')
      cleanupElement(el)
    })

    it('打开 menu 时阻止外部容器滚动', async () => {
      const el = createContextMenu({}, SIMPLE)
      const container = document.createElement('div')
      document.body.appendChild(container)
      await waitForUpdate(el)

      el.openAt(100, 100)
      await waitForMenuOpen(el)

      const event = new WheelEvent('wheel', { bubbles: true, cancelable: true })
      container.dispatchEvent(event)

      // 打开态阻止外部容器滚动是公开事件的默认行为（组件之外的副作用）
      expect(event.defaultPrevented).toBe(true)

      cleanupElement(el)
      container.remove()
    })

    it('在另一个区域右键打开时关闭当前 menu', async () => {
      const first = createContextMenu({}, SIMPLE)
      const second = createContextMenu({}, SIMPLE)
      await Promise.all([first.updateComplete, second.updateComplete])

      first.openAt(100, 100)
      await waitForMenuOpen(first)

      second.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 200 }))
      await Promise.all([first.updateComplete, second.updateComplete])

      expect(first.isOpen).toBe(false)
      expect(second.isOpen).toBe(true)

      cleanupElement(first)
      cleanupElement(second)
    })
  })

  describe('Escape 关闭', () => {
    it('Escape 关闭 menu', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)

      el.openAt(100, 100)
      await waitForMenuOpen(el)
      expect(el.isOpen).toBe(true)

      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await waitForMenuClose(el)
      expect(el.isOpen).toBe(false)

      cleanupElement(el)
    })

    it('有 submenu 时先关闭最深层 submenu', async () => {
      const el = createContextMenu(
        {},
        '<web-ui-dropdown-item submenu>导出<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item>'
      )
      await waitForUpdate(el)
      el.openAt(100, 100)
      await waitForMenuOpen(el)

      const item = getFirstMenuItem()
      item.click()
      await waitForUpdate(el)

      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await waitForUpdate(el)

      expect(el.isOpen).toBe(true)
      expect(getSubmenu()).toBeNull()

      cleanupElement(el)
    })
  })

  describe('submenu 悬停', () => {
    it('停留 200ms 后用 pointerenter 打开 submenu', async () => {
      const el = createContextMenu(
        {},
        '<web-ui-dropdown-item submenu>导出<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item>'
      )
      await waitForUpdate(el)
      el.openAt(100, 100)
      await waitForMenuOpen(el)
      await new Promise(resolve => requestAnimationFrame(resolve))

      // jsdom 31.3 的 RenderingScheduler 改用 setTimeout 推进 rAF：fake 期间组件一旦触发
      // rAF，调度器会记下假 timer 句柄；若直接 useRealTimers() 会把句柄悬空导致后续所有 rAF
      // 永不触发。因此在卸载元素后先 runOnlyPendingTimers() 让调度器清空 #timer 再切回真时钟。
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        const item = getFirstMenuItem()
        item.dispatchEvent(new PointerEvent('pointerenter'))
        // 「停留 200ms」就是被测的那件事（SUBMENU_HOVER_DELAY）：不先证明阈值前还没开，
        // 把延时整条删掉的实现也照样绿。
        await vi.advanceTimersByTimeAsync(199)
        expect(getSubmenu(), '未到悬停阈值就打开了 submenu').toBeNull()

        await vi.advanceTimersByTimeAsync(1)
        expect(getSubmenu()).toBeTruthy()
      } finally {
        cleanupElement(el)
        vi.runOnlyPendingTimers()
        vi.useRealTimers()
      }
    })

    it('touch pointerenter 不打开 submenu', async () => {
      const el = createContextMenu(
        {},
        '<web-ui-dropdown-item submenu>导出<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item>'
      )
      await waitForUpdate(el)
      el.openAt(100, 100)
      await waitForMenuOpen(el)
      await new Promise(resolve => requestAnimationFrame(resolve))

      // 同上：卸载后先清空 RenderingScheduler 的假 setTimeout，再切回真时钟
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        const item = getFirstMenuItem()
        item.dispatchEvent(touchPointerEvent('pointerenter'))
        await vi.advanceTimersByTimeAsync(200)

        expect(getSubmenu()).toBeNull()
      } finally {
        cleanupElement(el)
        vi.runOnlyPendingTimers()
        vi.useRealTimers()
      }
    })
  })

  describe('已打开时再次定位', () => {
    it('宿主重渲染嵌套子项后重新打开，新子项被重新隐藏', async () => {
      const el = createContextMenu(
        {},
        '<web-ui-dropdown-item submenu>导出<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item>'
      )
      await waitForUpdate(el)
      el.openAt(100, 100)
      await waitForMenuOpen(el)

      // 模拟宿主切换上下文：重建嵌套子项（新节点不携带隐藏 slot）
      const parentItem = getFirstMenuItem()
      parentItem.replaceChildren()
      const freshChild = document.createElement('web-ui-dropdown-item')
      freshChild.textContent = 'DOCX'
      parentItem.appendChild(freshChild)

      el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 200 }))
      await waitForMenuOpen(el)

      const nested = parentItem.querySelector('web-ui-dropdown-item')!
      // `slot="context-menu-hidden"` 不是内部实现细节：这是有真实消费方的跨包协议——
      // interweave 的 ResourceList.vue 模板手写 `slot="context-menu-hidden"`（:731，旁注
      // 明确「不能省」），靠它让组件关闭时隐藏包裹项。断言保留（协议面），改名即真红。
      expect(nested.getAttribute('slot')).toBe('context-menu-hidden')

      parentItem.click()
      await waitForUpdate(el)
      expect(getSubmenu()?.textContent).toContain('DOCX')

      cleanupElement(el)
    })

    it('无重定位的宿主重建嵌套子项，观察者刷新后新子项被重新隐藏', async () => {
      const el = createContextMenu(
        {},
        '<web-ui-dropdown-item submenu>导出<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item>'
      )
      await waitForUpdate(el)
      el.openAt(100, 100)
      await waitForMenuOpen(el)

      const parentItem = getFirstMenuItem()
      parentItem.replaceChildren()
      const freshChild = document.createElement('web-ui-dropdown-item')
      freshChild.textContent = 'DOCX'
      parentItem.appendChild(freshChild)

      // MutationObserver 微任务 + 刷新 rAF
      await new Promise(resolve => requestAnimationFrame(resolve))
      await new Promise(resolve => requestAnimationFrame(resolve))

      expect(el.isOpen).toBe(true)
      expect(freshChild.getAttribute('slot')).toBe('context-menu-hidden')

      cleanupElement(el)
    })

    it('submenu 打开期间重建子项后关闭 submenu，归还的子项被重新隐藏', async () => {
      const el = createContextMenu(
        {},
        '<web-ui-dropdown-item submenu>导出<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item>'
      )
      await waitForUpdate(el)
      el.openAt(100, 100)
      await waitForMenuOpen(el)

      const parentItem = getFirstMenuItem()
      parentItem.click()
      await waitForUpdate(el)
      expect(getSubmenu()).toBeTruthy()

      const freshChild = document.createElement('web-ui-dropdown-item')
      freshChild.textContent = 'DOCX'
      parentItem.appendChild(freshChild)
      await new Promise(resolve => requestAnimationFrame(resolve))

      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await waitForUpdate(el)
      await new Promise(resolve => requestAnimationFrame(resolve))

      expect(getSubmenu()).toBeNull()
      const nestedSlots = [...parentItem.querySelectorAll('web-ui-dropdown-item')].map(item =>
        item.getAttribute('slot')
      )
      expect(nestedSlots).toEqual(['context-menu-hidden', 'context-menu-hidden'])

      cleanupElement(el)
    })

    it('宿主替换整个父项节点，观察者刷新后新父项的嵌套子项被重新隐藏', async () => {
      const el = createContextMenu(
        {},
        '<web-ui-dropdown-item submenu>导出<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item>'
      )
      await waitForUpdate(el)
      el.openAt(100, 100)
      await waitForMenuOpen(el)

      const oldParent = getFirstMenuItem()
      const newParent = document.createElement('web-ui-dropdown-item')
      newParent.setAttribute('submenu', '')
      newParent.textContent = '导出'
      const nested = document.createElement('web-ui-dropdown-item')
      nested.textContent = 'DOCX'
      newParent.appendChild(nested)
      oldParent.replaceWith(newParent)

      await new Promise(resolve => requestAnimationFrame(resolve))
      await new Promise(resolve => requestAnimationFrame(resolve))

      expect(el.isOpen).toBe(true)
      expect(nested.getAttribute('slot')).toBe('context-menu-hidden')

      newParent.click()
      await waitForUpdate(el)
      expect(getSubmenu()?.textContent).toContain('DOCX')

      cleanupElement(el)
    })

    it('打开期间宿主新增顶层项，刷新后进入 portal 内容', async () => {
      const el = createContextMenu({}, '<web-ui-dropdown-item>编辑</web-ui-dropdown-item>')
      await waitForUpdate(el)
      el.openAt(100, 100)
      await waitForMenuOpen(el)

      const freshItem = document.createElement('web-ui-dropdown-item')
      freshItem.textContent = '复制'
      el.appendChild(freshItem)

      await new Promise(resolve => requestAnimationFrame(resolve))
      await new Promise(resolve => requestAnimationFrame(resolve))

      expect(el.isOpen).toBe(true)
      expect(getMenuItems().map(item => item.textContent?.trim())).toContain('复制')

      cleanupElement(el)
    })
  })

  describe('框架直接操作 portal 内容', () => {
    it('框架把新项直接插入 portal，刷新后纳入托管且顺序正确', async () => {
      const el = createContextMenu({}, '<web-ui-dropdown-item>编辑</web-ui-dropdown-item>')
      await waitForUpdate(el)
      el.openAt(100, 100)
      await waitForMenuOpen(el)

      const fresh = document.createElement('web-ui-dropdown-item')
      fresh.textContent = '直插项'
      getPortalContent().appendChild(fresh)

      await new Promise(resolve => requestAnimationFrame(resolve))
      await new Promise(resolve => requestAnimationFrame(resolve))

      expect(el.isOpen).toBe(true)
      expect(getMenuItems().map(item => item.textContent?.trim())).toEqual(['编辑', '直插项'])
      // 纳入托管的可观察后果：关闭后框架直插的新项随其它项一起归还宿主 light DOM（无残留、顺序稳定）
      el.close()
      await waitForMenuClose(el)
      expect([...el.querySelectorAll(':scope > web-ui-dropdown-item')].map(item => item.textContent?.trim())).toEqual([
        '编辑',
        '直插项'
      ])

      cleanupElement(el)
    })

    it('框架卸载 portal 内旧项并以注释锚点与新项替换，刷新后 menu 完整', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)
      el.openAt(100, 100)
      await waitForMenuOpen(el)

      const content = getPortalContent()
      const first = content.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')
      if (!first) throw new Error('Expected first menu item')
      const anchor = document.createComment('v-if')
      const fresh = document.createElement('web-ui-dropdown-item')
      fresh.textContent = '找回资源'
      first.replaceWith(anchor, fresh)

      await new Promise(resolve => requestAnimationFrame(resolve))
      await new Promise(resolve => requestAnimationFrame(resolve))

      expect(el.isOpen).toBe(true)
      expect(getMenuItems().map(item => item.textContent?.trim())).toEqual(['找回资源', '复制'])
      // 卸载+锚点替换的可观察后果：关闭后旧项被框架卸载、新项与未变项一并归还宿主 light DOM
      el.close()
      await waitForMenuClose(el)
      expect([...el.querySelectorAll(':scope > web-ui-dropdown-item')].map(item => item.textContent?.trim())).toEqual([
        '找回资源',
        '复制'
      ])

      cleanupElement(el)
    })

    it('翻转多次后关闭重开，menu item 完整归还且 content 无残留注释', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)
      el.openAt(100, 100)
      await waitForMenuOpen(el)

      const content = getPortalContent()
      const first = content.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')
      if (!first) throw new Error('Expected first menu item')
      const fresh = document.createElement('web-ui-dropdown-item')
      fresh.textContent = '找回资源'
      first.replaceWith(document.createComment('v-if'), fresh)
      const extra = document.createElement('web-ui-dropdown-item')
      extra.textContent = '直插项'
      content.appendChild(extra)
      await new Promise(resolve => requestAnimationFrame(resolve))
      await new Promise(resolve => requestAnimationFrame(resolve))

      el.close()
      await waitForMenuClose(el)
      await new Promise(resolve => requestAnimationFrame(resolve))

      const restored = [...el.querySelectorAll(':scope > web-ui-dropdown-item')].map(item => item.textContent?.trim())
      expect(restored).toEqual(['找回资源', '复制', '直插项'])
      // 关闭后无残留的可观察后果 = 宿主 light DOM 项集合 == 期望项
      // 框架 v-if 锚点随元素迁回宿主而非被销毁，否则框架持有 detached 引用下次 patch 崩溃
      expect([...content.childNodes]).toHaveLength(0)
      expect([...el.childNodes].some(node => node.nodeType === Node.COMMENT_NODE && node.textContent === 'v-if')).toBe(
        true
      )

      el.openAt(200, 200)
      await waitForMenuOpen(el)
      expect(getMenuItems().map(item => item.textContent?.trim())).toEqual(['找回资源', '复制', '直插项'])

      cleanupElement(el)
    })
  })

  describe('生命周期', () => {
    it('打开期间脱离文档后重连，状态复位且 menu 可重新打开', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)
      el.openAt(100, 100)
      await waitForMenuOpen(el)
      expect(el.isOpen).toBe(true)

      el.remove()
      document.body.appendChild(el)
      await waitForUpdate(el)

      expect(el.isOpen).toBe(false)

      // 重连后 openAt 走全新打开路径，portal 正常重建
      el.openAt(200, 200)
      await waitForMenuOpen(el)
      expect(el.isOpen).toBe(true)
      expect(getMenu()).toBeTruthy()
      expect(getMenuItems().map(item => item.textContent?.trim())).toEqual(['编辑', '复制'])

      cleanupElement(el)
    })
  })

  describe('焦点归还', () => {
    /*
     * 只覆盖「外部接管焦点」这一侧。另一侧（焦点仍在 menu 内 → 归还）在本引擎测不了：
     * menu item 把焦点放在自己 shadow root 内的控件上，而 panel 又挂在 overlay 容器的
     * shadow root 内，jsdom 对这种双层嵌套报出的 document.activeElement 挂在 body 上，
     * 与真实浏览器的 shadow host 语义不一致。该侧由 context-menu.browser.spec.ts 承担。
     */
    it('关闭期间焦点被外部接管时不再抢回', async () => {
      const el = createContextMenu({}, SIMPLE)
      const row = document.createElement('button')
      const editor = document.createElement('input')
      document.body.append(row, editor)
      await waitForUpdate(el)
      row.focus()

      el.openAt(100, 100)
      await waitForMenuOpen(el)

      // menu item 回调同步建立编辑态、微任务里 focus() 进 input；退场动画结束后才轮到归还。
      editor.focus()
      el.close()
      await waitForMenuClose(el)

      expect(document.activeElement).toBe(editor)
      cleanupElement(el)
      row.remove()
      editor.remove()
    })
  })

  describe('键盘 ContextMenu 键', () => {
    it('焦点离开时取消空格长按，嵌套输入框不被拦截', async () => {
      const el = createContextMenu({}, '<div tabindex="0"><input></div>' + SIMPLE)
      await waitForUpdate(el)
      const row = el.firstElementChild as HTMLElement
      const input = row.querySelector('input')!
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        row.focus()
        row.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, composed: true, cancelable: true }))
        input.focus()
        await vi.advanceTimersByTimeAsync(500)
        expect(el.isOpen).toBe(false)
        const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, composed: true, cancelable: true })
        input.dispatchEvent(event)
        await vi.advanceTimersByTimeAsync(500)
        expect(event.defaultPrevented).toBe(false)
        expect(el.isOpen).toBe(false)
      } finally {
        cleanupElement(el)
        vi.runOnlyPendingTimers()
        vi.useRealTimers()
      }
    })

    it('空格短按保留行操作，长按只打开菜单', async () => {
      const el = createContextMenu({}, '<div tabindex="0">资源</div>' + SIMPLE)
      await waitForUpdate(el)
      const row = el.firstElementChild as HTMLElement
      const activate = vi.fn<(event: KeyboardEvent) => void>(event => event.preventDefault())
      row.addEventListener('keydown', activate)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        row.focus()
        row.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, composed: true, cancelable: true }))
        await vi.advanceTimersByTimeAsync(200)
        row.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true, composed: true, cancelable: true }))
        expect(activate).toHaveBeenCalledTimes(1)
        expect(el.isOpen).toBe(false)

        row.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, composed: true, cancelable: true }))
        await vi.advanceTimersByTimeAsync(500)
        expect(el.isOpen).toBe(true)
        const repeated = new KeyboardEvent('keydown', { key: ' ', repeat: true, bubbles: true, cancelable: true })
        document.dispatchEvent(repeated)
        expect(repeated.defaultPrevented).toBe(true)
        row.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true, composed: true, cancelable: true }))
        expect(activate).toHaveBeenCalledTimes(1)
      } finally {
        cleanupElement(el)
        vi.runOnlyPendingTimers()
        vi.useRealTimers()
      }
    })

    it('ContextMenu 键打开 menu', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)

      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true }))
      await waitForMenuOpen(el)
      expect(el.isOpen).toBe(true)

      cleanupElement(el)
    })

    it('Shift+F10 不打开 menu', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)

      el.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'F10',
          shiftKey: true,
          bubbles: true
        })
      )
      await el.updateComplete
      expect(el.isOpen).toBe(false)

      cleanupElement(el)
    })
  })

  describe('无障碍', () => {
    it('menu 设置 role="menu"', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)

      el.openAt(100, 100)
      await waitForMenuOpen(el)

      const menu = getMenu()
      expect(menu?.getAttribute('role')).toBe('menu')

      cleanupElement(el)
    })
  })

  describe('滚动锁定', () => {
    it('滚动事件不会关闭已打开的 menu', async () => {
      const el = createContextMenu({}, SIMPLE)
      await waitForUpdate(el)

      el.openAt(100, 100)
      await waitForMenuOpen(el)
      expect(el.isOpen).toBe(true)

      document.dispatchEvent(new Event('scroll'))
      await waitForUpdate(el)
      expect(el.isOpen).toBe(true)

      cleanupElement(el)
    })
  })

  describe('条件渲染边界', () => {
    it('关闭状态把注释锚点替换为 wrapper 后，新成员进入 menu', async () => {
      const el = createContextMenu({}, '<!--items--><web-ui-dropdown-item>编辑</web-ui-dropdown-item>')
      await waitForUpdate(el)

      const comment = [...el.childNodes].find(node => node.nodeType === Node.COMMENT_NODE) as Comment
      const wrapper = document.createElement('div')
      wrapper.innerHTML = '<web-ui-dropdown-item>复制</web-ui-dropdown-item>'
      el.replaceChild(wrapper, comment)
      await waitForUpdate(el)

      el.openAt(100, 100)
      await waitForMenuOpen(el)

      expect(getMenuItems().map(item => item.textContent?.trim())).toEqual(['复制', '编辑'])

      cleanupElement(el)
    })

    it('打开时删除 wrapper 后立即从 menu 移除成员', async () => {
      const el = createContextMenu(
        {},
        '<web-ui-dropdown-item>编辑</web-ui-dropdown-item><div><web-ui-dropdown-item>复制</web-ui-dropdown-item></div>'
      )
      await waitForUpdate(el)
      const wrapper = el.querySelector('div')!
      el.openAt(100, 100)
      await waitForMenuOpen(el)

      wrapper.remove()
      await waitForUpdate(el)
      await waitForMenuItemTexts(['编辑'], () => getMenuItems().map(item => item.textContent?.trim() ?? ''))

      expect(el.isOpen).toBe(true)

      cleanupElement(el)
    })

    it('打开时删除嵌套 submenu wrapper 后同步移除子成员', async () => {
      const el = createContextMenu(
        {},
        '<web-ui-dropdown-item submenu>导出<div><web-ui-dropdown-item>PDF</web-ui-dropdown-item></div></web-ui-dropdown-item>'
      )
      await waitForUpdate(el)

      const wrapper = el.querySelector('web-ui-dropdown-item div')!
      el.openAt(100, 100)
      await waitForMenuOpen(el)

      getFirstMenuItem().click()
      await waitForUpdate(el)
      await new Promise(resolve => requestAnimationFrame(resolve))

      wrapper.remove()
      await waitForUpdate(el)
      await new Promise(resolve => requestAnimationFrame(resolve))

      expect(getSubmenu()?.querySelectorAll('web-ui-dropdown-item')).toHaveLength(0)

      cleanupElement(el)
    })
  })

  describe('Vue v-if 消费者集成（真实渲染器）', () => {
    interface VueMenuFixture {
      broken: { value: boolean }
      menuEl: () => WebUiContextMenu
      hostTexts: () => string[]
      unmount: () => void
    }

    function mountVueMenu(warnings: string[], template?: string): VueMenuFixture {
      const host = document.createElement('div')
      document.body.append(host)
      const broken = ref(false)
      const app = createApp({
        setup() {
          return { broken }
        },
        // 与原型页一致：v-if 切换 valid/broken menu item，false 分支产生注释锚点
        template:
          template ??
          `
            <web-ui-context-menu>
              <web-ui-dropdown-item v-if="!broken" key="a">预览</web-ui-dropdown-item>
              <web-ui-dropdown-item v-if="broken" key="b">找回资源</web-ui-dropdown-item>
              <web-ui-dropdown-item key="d">删除</web-ui-dropdown-item>
            </web-ui-context-menu>
          `
      })
      app.config.compilerOptions = {
        isCustomElement: (tag: string) => tag.startsWith('web-ui-')
      }
      app.config.warnHandler = (msg: string) => warnings.push('WARN: ' + msg.slice(0, 120))
      app.config.errorHandler = (err: unknown) => warnings.push('ERROR: ' + String((err as Error)?.message ?? err))
      app.mount(host)
      const getEl = () => {
        const el = host.querySelector('web-ui-context-menu')
        if (!el) throw new Error('Expected context menu element')
        return el
      }
      return {
        broken,
        menuEl: getEl,
        hostTexts: () =>
          [...getEl().querySelectorAll(':scope > web-ui-dropdown-item')].map(item => item.textContent?.trim()),
        unmount: () => app.unmount()
      }
    }

    const nextFrames = () =>
      new Promise(resolve => requestAnimationFrame(resolve)).then(
        () => new Promise(resolve => requestAnimationFrame(resolve))
      )

    it('menu 开着时 v-if 翻转、关闭后锚点迁回宿主，再翻转不崩溃', async () => {
      const warnings: string[] = []
      const fixture = mountVueMenu(warnings)
      try {
        fixture.menuEl().openAt(10, 10)
        await waitForMenuOpen(fixture.menuEl())
        await waitForMenuItemTexts(['预览', '删除'], () => getMenuItems().map(item => item.textContent?.trim() ?? ''))

        fixture.broken.value = true
        await waitForMenuItemTexts(['找回资源', '删除'], () =>
          getMenuItems().map(item => item.textContent?.trim() ?? '')
        )

        fixture.menuEl().close()
        await waitForMenuClose(fixture.menuEl())

        // 再翻转回 valid：Vue 以宿主为容器 patch，不应崩溃
        fixture.broken.value = false
        await nextFrames()
        await waitForMenuItemTexts(['预览', '删除'], () => fixture.hostTexts())

        expect(warnings).toEqual([])
      } finally {
        fixture.menuEl().remove()
        fixture.unmount()
      }
    })

    it('打开态双向 v-if 翻转 + divider 中间插入，content 顺序保持模板序', async () => {
      const warnings: string[] = []
      const fixture = mountVueMenu(
        warnings,
        `
          <web-ui-context-menu>
            <web-ui-dropdown-item v-if="!broken" key="preview">预览</web-ui-dropdown-item>
            <web-ui-dropdown-item v-if="!broken" key="openwith">打开方式</web-ui-dropdown-item>
            <web-ui-dropdown-item v-if="broken" key="recover">找回资源</web-ui-dropdown-item>
            <web-ui-dropdown-divider key="d1"></web-ui-dropdown-divider>
            <web-ui-dropdown-item v-if="!broken" key="tags">管理 tag</web-ui-dropdown-item>
            <web-ui-dropdown-divider v-if="!broken" key="d2"></web-ui-dropdown-divider>
            <web-ui-dropdown-item key="del">删除</web-ui-dropdown-item>
          </web-ui-context-menu>
        `
      )
      const el = fixture.menuEl()
      const broken = fixture.broken
      // 读取 portal 内容顺序（项 + 分隔符）：直接在 panel 内按文档序查询，不依赖内部 class
      const contentOrder = () => {
        const panel = getMenu()
        return Array.from(panel?.querySelectorAll('web-ui-dropdown-item, web-ui-dropdown-divider') ?? []).map(item =>
          item.tagName === 'WEB-UI-DROPDOWN-DIVIDER' ? 'DIV' : item.textContent?.trim()
        )
      }
      try {
        const validOrder = ['预览', '打开方式', 'DIV', '管理 tag', 'DIV', '删除']
        const brokenOrder = ['找回资源', 'DIV', '删除']
        const waitForContentOrder = (expected: string[]) =>
          pollUntil(
            () => sameOrder(contentOrder(), expected),
            `Expected context menu content order to settle to ${expected.join(', ')}`
          )

        el.openAt(10, 10)
        await waitForContentOrder(validOrder)

        // 打开态 valid → broken：找回资源 应在无条件 divider 之前
        broken.value = true
        await waitForContentOrder(brokenOrder)

        // 打开态 broken → valid：管理 tag 与条件 divider 回到无条件 divider 之后
        broken.value = false
        await waitForContentOrder(validOrder)

        el.close()
        await waitForMenuClose(el)
        el.openAt(20, 20)
        await waitForContentOrder(validOrder)

        expect(warnings).toEqual([])
      } finally {
        el.remove()
        fixture.unmount()
      }
    })

    it('多轮 v-if 翻转+全序锚点断言+reopen 稳定', async () => {
      const warnings: string[] = []
      const fixture = mountVueMenu(
        warnings,
        `
          <web-ui-context-menu>
            <web-ui-dropdown-item v-if="!broken" key="a">预览</web-ui-dropdown-item>
            <web-ui-dropdown-item v-if="!broken" key="b">打开方式</web-ui-dropdown-item>
            <web-ui-dropdown-item v-if="broken" key="c">找回资源</web-ui-dropdown-item>
            <web-ui-dropdown-divider key="d1"></web-ui-dropdown-divider>
            <web-ui-dropdown-item v-if="!broken" key="e">管理 tag</web-ui-dropdown-item>
            <web-ui-dropdown-divider v-if="!broken" key="f"></web-ui-dropdown-divider>
            <web-ui-dropdown-item key="g">删除</web-ui-dropdown-item>
          </web-ui-context-menu>
        `
      )
      const el = fixture.menuEl()
      const broken = fixture.broken
      // 全序（派生 itemOrder）：直接在 panel 内按文档序查询项 + 分隔符，不依赖内部 class
      const fullOrder = () => {
        const panel = getMenu()
        return Array.from(panel?.querySelectorAll('web-ui-dropdown-item, web-ui-dropdown-divider') ?? []).map(item =>
          item.tagName === 'WEB-UI-DROPDOWN-DIVIDER' ? 'DIV' : 'I:' + item.textContent?.trim()
        )
      }
      try {
        const validItems = ['I:预览', 'I:打开方式', 'DIV', 'I:管理 tag', 'DIV', 'I:删除']
        const brokenItems = ['I:找回资源', 'DIV', 'I:删除']
        const itemOrder = () => fullOrder()
        const waitForItemOrder = (expected: string[]) =>
          pollUntil(() => sameOrder(itemOrder(), expected), `Expected full order to settle to ${expected.join(', ')}`)

        el.openAt(10, 10)
        await waitForItemOrder(validItems)

        // 两轮连续翻转 + 最后 reopen
        // 判据是每次翻转后 menu item+分隔符的「顺序/集合稳定」，不是框架占位注释的数量。
        for (let round = 0; round < 2; round++) {
          broken.value = true
          await waitForItemOrder(brokenItems)

          broken.value = false
          await waitForItemOrder(validItems)
        }

        el.close()
        await waitForMenuClose(el)
        el.openAt(20, 20)
        await waitForItemOrder(validItems)

        expect(warnings).toEqual([])
      } finally {
        el.remove()
        fixture.unmount()
      }
    })
  })
})

// jsdom 未实现原生 dialog 的 modal 语义，这里局部补足 showModal/close 对 open 的影响。
// 刻意不做成 setup 里的全局 shim —— 那会让共享 presence 的 `showModal?.()` 真正执行，
// 改变 image-preview 等既有用例的观察点。依据见 setup.ts 末尾的说明。
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
}
if (!HTMLDialogElement.prototype.close) {
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
}
