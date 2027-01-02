import '..'
import '../../../classes/glow.css'
import '../../theme'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import type { WebUiDrawer } from '@/components/drawer'
import type { WebUiIcon } from '@/components/icon'
import { getDialog, pollUntil, query, queryA11y, waitForAnimationsToFinish, waitForFrame } from '@/shared/test-utils'
import { scrollWindowTo, setViewport } from '@/shared/test-utils/viewport'

import type { WebUiLayout } from '..'

const MOBILE_VIEWPORT = { width: 390, height: 844 }
const DESKTOP_VIEWPORT = { width: 1280, height: 720 }

function createLayout(): WebUiLayout {
  const layout = document.createElement('web-ui-layout')
  layout.innerHTML = `
    <header slot="header">Header</header>
    <div slot="sidebar" style="height: 100%">Sidebar</div>
    <main style="height: 2000px">Content</main>
  `
  document.body.append(layout)
  return layout
}

/** 受控契约：组件只派发请求，由消费者回写属性。 */
function syncControlledSidebarState(layout: WebUiLayout) {
  layout.addEventListener('sidebar-collapsed-change', event => {
    layout.sidebarCollapsed = (event as CustomEvent<{ collapsed: boolean }>).detail.collapsed
  })
  layout.addEventListener('sidebar-open-change', event => {
    layout.sidebarOpen = (event as CustomEvent<{ open: boolean }>).detail.open
  })
}

const byLabel = (layout: WebUiLayout, label: string): HTMLElement => {
  const found = queryA11y<HTMLElement>(layout, `[aria-label="${label}"]`)
  if (!found) throw new Error(`layout 未渲染 aria-label="${label}" 的 toggle`)
  return found
}

afterEach(async () => {
  await scrollWindowTo(0)
  document.body.replaceChildren()
  await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
})

describe('WebUiLayout 组件（浏览器）', () => {
  it('桌面侧边栏卡片的上、左、下间距可分别覆盖', async () => {
    const layout = createLayout()
    layout.style.setProperty('--wui-layout-sidebar-padding-top', '40px')
    layout.style.setProperty('--wui-layout-sidebar-padding-left', '16px')
    layout.style.setProperty('--wui-layout-sidebar-padding-bottom', '24px')
    await layout.updateComplete
    const aside = query(layout.shadowRoot, 'aside').getBoundingClientRect()
    const panel = query(layout.shadowRoot, '.aside-panel').getBoundingClientRect()
    expect(panel.top - aside.top).toBeCloseTo(40)
    expect(panel.left - aside.left).toBeCloseTo(16)
    expect(aside.bottom - panel.bottom).toBeCloseTo(24)
  })
  it('--wui-layout-viewport-height 把内嵌 layout 与侧边栏限制在容器高度内', async () => {
    await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
    const container = document.createElement('div')
    container.style.cssText = 'height: 420px; overflow: auto; --wui-layout-viewport-height: 420px'
    const layout = document.createElement('web-ui-layout')
    layout.innerHTML = `
      <div slot="header">Header</div>
      <div slot="sidebar" style="height: 100%">Sidebar</div>
      <main style="height: 2000px">Content</main>
    `
    container.append(layout)
    document.body.append(container)
    await layout.updateComplete

    const aside = layout.shadowRoot?.querySelector<HTMLElement>('aside')
    expect(aside).toBeTruthy()
    expect(aside!.getBoundingClientRect().height).toBeCloseTo(420)
  })

  describe('桌面端 sidebar collapse', () => {
    it('未声明 sidebar-collapsible 时不渲染桌面 Toggle', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      await layout.updateComplete
      expect(queryA11y(layout, '.sidebar-toggle')).toBeFalsy()

      layout.sidebarCollapsible = true
      await layout.updateComplete
      expect(queryA11y(layout, '.sidebar-toggle')).toBeTruthy()
    })

    it('Toggle 请求受控 collapse，回写后 aria-label 反映新状态', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      layout.sidebarCollapsible = true
      await layout.updateComplete

      const requested: boolean[] = []
      layout.addEventListener('sidebar-collapsed-change', event => {
        requested.push((event as CustomEvent<{ collapsed: boolean }>).detail.collapsed)
        layout.sidebarCollapsed = (event as CustomEvent<{ collapsed: boolean }>).detail.collapsed
      })
      await layout.updateComplete

      byLabel(layout, 'Collapse sidebar').click()
      await layout.updateComplete

      expect(requested).toEqual([true])
      expect(layout.sidebarCollapsed).toBe(true)
      /*
       * 名字翻没翻，判两条：新名挂着，旧名不再挂在任何 toggle 上。不能写成
       * `byLabel(layout, 'Expand sidebar').getAttribute('aria-label')`——byLabel 的选择器就是
       * `[aria-label="Expand sidebar"]`，读回来的取值由选择器钉死，组件怎么渲染都红不了。
       */
      expect(
        queryA11y(layout, '[aria-label="Expand sidebar"]'),
        '折叠后没有渲染 Expand sidebar 的 toggle'
      ).not.toBeNull()
      expect(queryA11y(layout, '[aria-label="Collapse sidebar"]'), '折叠后 toggle 仍叫 Collapse sidebar').toBeNull()
    })

    // 受控语义：属性面变更不是用户请求，不该回派事件，否则消费者的回写会形成回环。
    it('外部受控属性更新会渲染，但不派发请求事件', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      layout.sidebarCollapsible = true
      await layout.updateComplete

      let eventCount = 0
      layout.addEventListener('sidebar-collapsed-change', () => eventCount++)

      layout.sidebarCollapsed = true
      await layout.updateComplete

      // 与上一条同判据：属性面变更照样把 toggle 的名字翻过来，而 eventCount 判的是另一件事。
      expect(
        queryA11y(layout, '[aria-label="Expand sidebar"]'),
        '外部置 collapsed 后没有渲染 Expand sidebar'
      ).not.toBeNull()
      expect(
        queryA11y(layout, '[aria-label="Collapse sidebar"]'),
        '外部置 collapsed 后仍留着 Collapse sidebar'
      ).toBeNull()
      expect(eventCount).toBe(0)
    })

    // Vue 的 `:sidebar-collapsed="false"` 会写入字符串 attribute "false"。Lit 布尔属性按
    // 存在语义解析，因此 kebab-case 绑定表达不了 false，只能走 camelCase property 绑定。
    it('kebab-case attribute 遵循存在语义，camelCase property 绑定才能表达 false', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      layout.sidebarCollapsible = true
      await layout.updateComplete

      layout.setAttribute('sidebar-collapsed', 'false')
      await layout.updateComplete
      expect(layout.sidebarCollapsed).toBe(true)

      layout.sidebarCollapsed = false
      await layout.updateComplete
      expect(layout.sidebarCollapsed).toBe(false)
      expect(layout.hasAttribute('sidebar-collapsed')).toBe(false)
    })
  })

  describe('ariaLabels 覆盖', () => {
    it('未覆盖时回退内置英文；覆盖后桌面 toggle 与 resize handle 用覆盖值', async () => {
      const layout = createLayout()
      layout.sidebarCollapsible = true
      layout.sidebarResizable = true
      await layout.updateComplete

      const toggle = layout.shadowRoot?.querySelector<HTMLElement>('.sidebar-toggle')
      expect(toggle?.getAttribute('aria-label')).toBe('Collapse sidebar')

      layout.ariaLabels = { collapseSidebar: '收起侧栏', resizeSidebar: '调宽' }
      await layout.updateComplete

      expect(toggle?.getAttribute('aria-label')).toBe('收起侧栏')
      const handle = layout.shadowRoot?.querySelector<HTMLElement>('[role="separator"]')
      expect(handle?.getAttribute('aria-label')).toBe('调宽')
    })
  })

  describe('无 sidebar 模式', () => {
    // 与 collapse 不同：collapse 只收窄桌面 aside，`no-sidebar` 把侧边栏结构整棵移出树。
    it('桌面端只渲染内容列：无 aside、无 Toggle，sidebar slot 内容仍留在 light DOM', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      layout.noSidebar = true
      await layout.updateComplete

      expect(layout.hasAttribute('no-sidebar')).toBe(true)
      expect(queryA11y(layout, 'aside')).toBeFalsy()
      expect(queryA11y(layout, '.sidebar-toggle')).toBeFalsy()
      expect(queryA11y(layout, 'slot[name="sidebar"]')).toBeFalsy()
      expect(queryA11y(layout, 'main')).toBeTruthy()
      expect(queryA11y(layout, 'slot[name="header"]')).toBeTruthy()
      expect(queryA11y(layout, 'slot[name="banner"]')).toBeTruthy()
      expect(queryA11y(layout, 'slot[name="tabbar"]')).toBeTruthy()
      // 只是不渲染：消费方的 light DOM 节点不被移除，撤下属性即可回到原布局。
      expect(layout.querySelector('[slot="sidebar"]')).toBeTruthy()
    })

    it('移动端不渲染 header Toggle 与 Drawer', async () => {
      await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
      const layout = createLayout()
      layout.mobile = true
      layout.noSidebar = true
      await layout.updateComplete

      expect(layout.mobile).toBe(true)
      expect(queryA11y(layout, '[aria-label="Open navigation menu"]')).toBeFalsy()
      expect(queryA11y(layout, 'web-ui-drawer')).toBeFalsy()
      expect(queryA11y(layout, 'aside')).toBeFalsy()
      expect(queryA11y(layout, 'main')).toBeTruthy()
    })

    it('撤下属性恢复原布局，并清理未提交的调宽临时宽度', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      layout.sidebarResizable = true
      await layout.updateComplete
      await waitForFrame()

      const handle = query<HTMLElement>(layout.shadowRoot, '[role="separator"]')
      handle.dispatchEvent(
        new PointerEvent('pointerdown', { pointerId: 1, clientX: 0, bubbles: true, composed: true, isPrimary: true })
      )
      handle.dispatchEvent(
        new PointerEvent('pointermove', { pointerId: 1, clientX: 48, bubbles: true, composed: true, isPrimary: true })
      )
      await layout.updateComplete

      const aside = layout.shadowRoot?.querySelector<HTMLElement>('aside')
      if (!aside) throw new Error('Expected the desktop aside to be rendered')
      const tempWidth = aside.style.width
      expect(tempWidth).not.toBe(layout.sidebarWidth)

      layout.noSidebar = true
      await layout.updateComplete
      expect(queryA11y(layout, 'aside')).toBeFalsy()

      layout.noSidebar = false
      await layout.updateComplete
      const restored = layout.shadowRoot?.querySelector<HTMLElement>('aside')
      expect(restored?.style.width).toBe(layout.sidebarWidth)
      expect(restored?.querySelector('[role="separator"]')).toBeTruthy()
    })
  })

  describe('移动端 drawer', () => {
    it('抽屉打开和退出期间隐藏导航按钮，关闭后恢复', async () => {
      await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
      const layout = createLayout()
      layout.mobile = true
      syncControlledSidebarState(layout)
      await layout.updateComplete
      const toggle = byLabel(layout, 'Open navigation menu')
      toggle.click()
      await layout.updateComplete
      expect(getComputedStyle(toggle).visibility).toBe('hidden')
      const drawer = query<WebUiDrawer>(layout.shadowRoot, 'web-ui-drawer')
      const dialog = getDialog(drawer)
      await pollUntil(() => dialog.classList.contains('is-visible'), 'Expected drawer to open')
      layout.sidebarOpen = false
      await layout.updateComplete
      expect(getComputedStyle(toggle).visibility).toBe('hidden')
      await pollUntil(() => getComputedStyle(toggle).visibility === 'visible', 'Expected toggle to return')
    })

    it('移动端启用全宽头部时，插槽内容不被导航按钮挤窄', async () => {
      await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
      const layout = createLayout()
      layout.mobile = true
      layout.mobileHeaderFullWidth = true
      layout.style.setProperty('--wui-layout-mobile-toggle-left', '96px')
      await layout.updateComplete
      const content = layout.querySelector<HTMLElement>('[slot="header"]')!
      const header = query(layout.shadowRoot, 'header')
      expect(content.getBoundingClientRect().width).toBeCloseTo(header.getBoundingClientRect().width)
    })

    it('移动端侧栏卡片沿用桌面端的上、左、下间距 token', async () => {
      await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
      const layout = createLayout()
      layout.mobile = true
      layout.sidebarOpen = true
      layout.style.setProperty('--wui-layout-sidebar-padding-top', '56px')
      layout.style.setProperty('--wui-layout-sidebar-padding-left', '16px')
      layout.style.setProperty('--wui-layout-sidebar-padding-bottom', '24px')
      await layout.updateComplete

      const drawer = query<WebUiDrawer>(layout.shadowRoot, 'web-ui-drawer')
      await pollUntil(() => drawer.hasAttribute('open'), 'Expected drawer to open')
      const dialog = getDialog(drawer)
      await waitForAnimationsToFinish([dialog], 8_000)
      const rect = dialog.getBoundingClientRect()
      expect(rect.top).toBeCloseTo(56)
      expect(rect.left).toBeCloseTo(16)
      expect(window.innerHeight - rect.bottom).toBeCloseTo(24)
    })

    it('移动端 toggle 的位置可通过 token 调整，侧栏内容占满 drawer', async () => {
      await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
      const layout = createLayout()
      layout.mobile = true
      layout.style.setProperty('--wui-layout-mobile-toggle-left', '80px')
      layout.style.setProperty('--wui-layout-mobile-toggle-top', '24px')
      layout.style.setProperty('--wui-layout-mobile-toggle-right', '16px')
      layout.style.setProperty('--wui-layout-mobile-toggle-bottom', '12px')
      syncControlledSidebarState(layout)
      await layout.updateComplete

      const toggle = byLabel(layout, 'Open navigation menu')
      const header = query(layout.shadowRoot, 'header').getBoundingClientRect()
      expect(toggle.getBoundingClientRect().left - header.left).toBeCloseTo(80)
      expect(toggle.getBoundingClientRect().top - header.top).toBeCloseTo(24)
      // 右侧与底部没有对齐锚点，断言的就是 token 落到对应外边距这一步。
      const toggleStyle = getComputedStyle(toggle)
      expect(toggleStyle.marginRight).toBe('16px')
      expect(toggleStyle.marginBottom).toBe('12px')

      toggle.click()
      const drawer = query<WebUiDrawer>(layout.shadowRoot, 'web-ui-drawer')
      await pollUntil(() => drawer.hasAttribute('open'), 'Expected drawer to open')
      await waitForAnimationsToFinish([drawer], 8_000)
      const viewport = query<HTMLElement>(layout.shadowRoot, '.sidebar-viewport')
      const content = query<HTMLElement>(drawer.shadowRoot, '.wui-drawer-content')
      const style = getComputedStyle(content)
      const innerHeight = content.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
      expect(viewport.getBoundingClientRect().height).toBeCloseTo(innerHeight)
    })

    // 由调用方选择桌面侧栏或移动端 drawer。
    it('移动端改用受控 drawer，不再渲染桌面 aside', async () => {
      await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
      const layout = createLayout()
      layout.mobile = true
      await layout.updateComplete

      expect(queryA11y(layout, 'aside')).toBeFalsy()
      const drawer = query<WebUiDrawer>(layout.shadowRoot, 'web-ui-drawer')
      expect(drawer).toBeTruthy()
      expect(drawer.hasAttribute('aria-dialog-label')).toBe(false)
      expect(getDialog(drawer).getAttribute('aria-label')).toBe('Main navigation')
      expect(drawer?.hasAttribute('draggable')).toBe(true)
    })

    it('Toggle 请求打开 drawer，回写后与 sidebarOpen 一致', async () => {
      await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
      const layout = createLayout()
      layout.mobile = true
      syncControlledSidebarState(layout)
      await layout.updateComplete

      const requested: boolean[] = []
      layout.addEventListener('sidebar-open-change', event =>
        requested.push((event as CustomEvent<{ open: boolean }>).detail.open)
      )

      byLabel(layout, 'Open navigation menu').click()
      await layout.updateComplete

      const drawer = query<WebUiDrawer>(layout.shadowRoot, 'web-ui-drawer')
      await pollUntil(() => drawer.hasAttribute('open'), 'Expected drawer to open')

      expect(requested).toEqual([true])
      expect(layout.sidebarOpen).toBe(true)
    })

    it('drawer 的关闭请求冒泡为 sidebar-open-change，组件自身不吞', async () => {
      await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
      const layout = createLayout()
      layout.mobile = true
      syncControlledSidebarState(layout)
      await layout.updateComplete

      const requested: boolean[] = []
      layout.addEventListener('sidebar-open-change', event =>
        requested.push((event as CustomEvent<{ open: boolean }>).detail.open)
      )

      byLabel(layout, 'Open navigation menu').click()
      await layout.updateComplete
      const drawer = query<WebUiDrawer>(layout.shadowRoot, 'web-ui-drawer')
      await pollUntil(() => drawer.hasAttribute('open'), 'Expected drawer to open')

      const dialog = query<HTMLDialogElement>(drawer.shadowRoot, 'dialog')
      dialog.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
      await layout.updateComplete

      expect(requested).toEqual([true, false])
      expect(layout.sidebarOpen).toBe(false)
      await pollUntil(() => !drawer.hasAttribute('open'), 'Expected drawer to close')
    })

    // 移动端侧栏打开时整页朝右让开 10vw（placement="left" 的进场方向）；关闭后归位。
    it('打开移动端 drawer 时整页让开，关闭后回到原位', { timeout: 20_000 }, async () => {
      await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
      const layout = createLayout()
      layout.mobile = true
      syncControlledSidebarState(layout)
      const marker = document.createElement('div')
      marker.style.cssText = 'width:10px;height:10px;margin-left:120px'
      document.body.append(marker)
      await layout.updateComplete
      const rest = marker.getBoundingClientRect().left

      byLabel(layout, 'Open navigation menu').click()
      const drawer = query<WebUiDrawer>(layout.shadowRoot, 'web-ui-drawer')
      await pollUntil(() => drawer.hasAttribute('open'), 'Expected drawer to open')
      await waitForAnimationsToFinish([document.documentElement, drawer], 8_000)

      const expectedShift = 10 * (window.innerWidth / 100)
      expect(marker.getBoundingClientRect().left - rest).toBeCloseTo(expectedShift, 1)

      const dialog = query<HTMLDialogElement>(drawer.shadowRoot, 'dialog')
      dialog.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
      await pollUntil(() => !drawer.hasAttribute('open'), 'Expected drawer to close')
      await waitForAnimationsToFinish([document.documentElement, drawer], 8_000)
      expect(marker.getBoundingClientRect().left - rest).toBeCloseTo(0, 1)
    })
  })

  describe('桌面端 sidebar 拖拽与键盘调宽', () => {
    async function resizableLayout(): Promise<WebUiLayout> {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      layout.setAttribute('sidebar-resizable', '')
      await layout.updateComplete
      await waitForFrame()
      return layout
    }

    const handleOf = (layout: WebUiLayout): HTMLElement => {
      const handle = queryA11y<HTMLElement>(layout, '[role="separator"]')
      if (!handle) throw new Error('layout 未渲染 resize handle')
      return handle
    }

    const pointer = (type: string, init: PointerEventInit) =>
      new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, ...init })

    it('未启用 sidebar-resizable 时不渲染 handle', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      await layout.updateComplete

      expect(queryA11y(layout, '[role="separator"]')).toBeFalsy()
    })

    it('拖拽 handle 松手派发一次调宽请求', async () => {
      const layout = await resizableLayout()
      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event =>
        widthRequests.push((event as CustomEvent<{ width: string }>).detail.width)
      )
      const handle = handleOf(layout)

      handle.dispatchEvent(pointer('pointerdown', { clientX: 0 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointermove', { clientX: 60 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointerup', { clientX: 60 }))
      await layout.updateComplete

      expect(widthRequests).toHaveLength(1)
      expect(parseFloat(widthRequests[0])).toBeCloseTo(parseFloat(layout.sidebarWidth) + 60, 0)
    })

    it('平板宽度下触摸拖拽侧栏 handle 可请求调宽', async () => {
      await setViewport(1024, 768)
      const layout = createLayout()
      layout.sidebarResizable = true
      await layout.updateComplete
      await waitForFrame()

      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event =>
        widthRequests.push((event as CustomEvent<{ width: string }>).detail.width)
      )
      const handle = handleOf(layout)
      handle.dispatchEvent(pointer('pointerdown', { clientX: 240, pointerType: 'touch' }))
      handle.dispatchEvent(pointer('pointermove', { clientX: 300, pointerType: 'touch' }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointerup', { clientX: 300, pointerType: 'touch' }))
      await layout.updateComplete

      expect(widthRequests).toHaveLength(1)
      expect(parseFloat(widthRequests[0])).toBeCloseTo(parseFloat(layout.sidebarWidth) + 60, 0)
    })

    // 受控契约：拖拽只请求，不自行改 sidebar-width，宽度仍归消费者管。
    it('拖拽只派发请求，不自行改写 sidebarWidth', async () => {
      const layout = await resizableLayout()
      layout.addEventListener('sidebar-width-change', () => {})
      const handle = handleOf(layout)
      const before = layout.sidebarWidth

      handle.dispatchEvent(pointer('pointerdown', { clientX: 0 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointermove', { clientX: 60 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointerup', { clientX: 60 }))
      await layout.updateComplete

      expect(layout.sidebarWidth).toBe(before)
    })

    it('零位移松手不派发调宽请求（点击而非拖拽）', async () => {
      const layout = await resizableLayout()
      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event =>
        widthRequests.push((event as CustomEvent<{ width: string }>).detail.width)
      )
      const handle = handleOf(layout)

      handle.dispatchEvent(pointer('pointerdown', { clientX: 0 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointerup', { clientX: 0 }))
      await layout.updateComplete

      expect(widthRequests).toHaveLength(0)
    })

    /*
     * 拖拽调宽的边界契约（README 记载）：请求值必须落在 `[min, max]` 内，且**不等于**
     * 越界目标值。判别力全在「不等于」那半句——只断 `toBeLessOrEqual(max)` 的话，
     * 把钳制整段删掉改成原样透传也能过。
     */
    it('拖拽越界时请求值被钳制到 min / max，而不是越界目标值', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      layout.setAttribute('sidebar-resizable', '')
      layout.setAttribute('sidebar-min-width', '200px')
      layout.setAttribute('sidebar-max-width', '300px')
      await layout.updateComplete
      await waitForFrame()

      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event =>
        widthRequests.push((event as CustomEvent<{ width: string }>).detail.width)
      )
      const handle = handleOf(layout)

      // 远大于 max 的拖拽：起点宽度 240 + 400 已远超上限 300。
      handle.dispatchEvent(pointer('pointerdown', { clientX: 0 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointermove', { clientX: 400 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointerup', { clientX: 400 }))
      await layout.updateComplete

      expect(widthRequests).toHaveLength(1)
      expect(parseFloat(widthRequests[0])).toBeCloseTo(300, 0)
      // 不等于未钳制的目标值（240 + 400）
      expect(parseFloat(widthRequests[0])).not.toBeCloseTo(640, 0)

      // 远小于 min 的拖拽：240 - 400 已低于下限 200。
      handle.dispatchEvent(pointer('pointerdown', { clientX: 0 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointermove', { clientX: -400 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointerup', { clientX: -400 }))
      await layout.updateComplete

      expect(widthRequests).toHaveLength(2)
      expect(parseFloat(widthRequests[1])).toBeCloseTo(200, 0)
      // 不等于未钳制的目标值（240 - 400）
      expect(parseFloat(widthRequests[1])).not.toBeCloseTo(-160, 0)
    })

    /*
     * `sidebar-min-width` 未设置时下限回退到 `collapsed-width`（README 明文记载）。
     * 判别力来自「等于 collapsedWidth」——把回退分支改成常数，这条立刻转红。
     * 不钉具体数值：collapsedWidth 是公开属性，测试自己从它取值。
     */
    it('未设 min-width 时下限回退为 collapsed-width', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      layout.setAttribute('sidebar-resizable', '')
      layout.collapsedWidth = '90px'
      await layout.updateComplete
      await waitForFrame()

      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event =>
        widthRequests.push((event as CustomEvent<{ width: string }>).detail.width)
      )
      const handle = handleOf(layout)

      handle.dispatchEvent(pointer('pointerdown', { clientX: 0 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointermove', { clientX: -600 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointerup', { clientX: -600 }))
      await layout.updateComplete

      expect(widthRequests).toHaveLength(1)
      expect(parseFloat(widthRequests[0])).toBeCloseTo(parseFloat(layout.collapsedWidth), 0)
    })

    /*
     * `sidebar-max-width` 的内置硬上限：无论配多大，Sidebar 最多占视口一半。
     * 配一个远超半屏的值，判别力来自「不等于配置值」——去掉硬上限就转红。
     */
    it('max-width 超过半屏时被内置上限接管', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      layout.setAttribute('sidebar-resizable', '')
      layout.setAttribute('sidebar-max-width', '5000px')
      await layout.updateComplete
      await waitForFrame()

      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event =>
        widthRequests.push((event as CustomEvent<{ width: string }>).detail.width)
      )
      const handle = handleOf(layout)

      handle.dispatchEvent(pointer('pointerdown', { clientX: 0 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointermove', { clientX: 4000 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointerup', { clientX: 4000 }))
      await layout.updateComplete

      expect(widthRequests).toHaveLength(1)
      const halfViewport = DESKTOP_VIEWPORT.width / 2
      expect(parseFloat(widthRequests[0])).toBeLessThanOrEqual(halfViewport)
      expect(parseFloat(widthRequests[0])).not.toBeCloseTo(5000, 0)
    })

    it('pointercancel 中断手势且不派发调宽请求', async () => {
      const layout = await resizableLayout()
      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event =>
        widthRequests.push((event as CustomEvent<{ width: string }>).detail.width)
      )
      const handle = handleOf(layout)
      // 判据是「手势没把 handle 的初始宽度带走」，所以参照取手势前的读数，而不是把默认档
      // 的像素值抄进用例——默认宽度属于设计值，改档时这条用例会跟着改参照一起绿。
      const widthBeforeGesture = layout.sidebarWidth

      handle.dispatchEvent(pointer('pointerdown', { clientX: 0 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointermove', { clientX: -100 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointercancel', {}))
      await layout.updateComplete

      expect(widthRequests).toHaveLength(0)
      expect(layout.sidebarWidth, 'pointercancel 后侧栏宽度应回到手势前的读数').toBe(widthBeforeGesture)
    })

    // 手写的 role=separator 必须自己补 tabindex，否则键盘用户永远到不了调宽 resize handle。
    it('handle 是可聚焦的 splitter', async () => {
      const layout = await resizableLayout()
      const handle = handleOf(layout)

      // role 不在这里判：handleOf 的选择器就是 `[role="separator"]`，取不到就抛错，
      // 再读一次 getAttribute('role') 读的是选择器自己钉住的那个值。
      expect(handle.getAttribute('tabindex')).toBe('0')
      expect(handle.getAttribute('aria-orientation')).toBe('vertical')
    })

    it('handle 初始化写出 px 整数 ARIA 值域，且兼容非 px sidebarWidth', async () => {
      const layout = await resizableLayout()
      layout.sidebarMinWidth = '180px'
      layout.sidebarMaxWidth = '420px'
      layout.sidebarWidth = '240px'
      await layout.updateComplete

      const handle = handleOf(layout)
      expect(handle.getAttribute('aria-valuemin')).toBe('180')
      expect(handle.getAttribute('aria-valuemax')).toBe('420')
      expect(handle.getAttribute('aria-valuenow')).toBe('240')
      expect(handle.hasAttribute('aria-valuetext')).toBe(false)

      await setViewport(1200, 800)
      const pctLayout = createLayout()
      pctLayout.sidebarResizable = true
      pctLayout.sidebarMinWidth = '150px'
      pctLayout.sidebarWidth = '25vw'
      await pctLayout.updateComplete
      await waitForFrame()
      await pctLayout.updateComplete

      const pctHandle = handleOf(pctLayout)
      expect(pctHandle.getAttribute('aria-valuemin')).toBe('150')
      expect(pctHandle.getAttribute('aria-valuemax')).toBe('600')
      expect(pctHandle.getAttribute('aria-valuenow')).toBe('300')
    })

    it('拖拽、键盘步进与 focus 懒同步正确更新 aria-valuemin / max / now', async () => {
      await setViewport(1200, 800)
      const layout = await resizableLayout()
      layout.sidebarMinWidth = '180px'
      layout.sidebarMaxWidth = '500px'
      layout.sidebarWidth = '240px'
      layout.addEventListener('sidebar-width-change', event => {
        layout.sidebarWidth = (event as CustomEvent<{ width: string }>).detail.width
      })
      await layout.updateComplete

      const handle = handleOf(layout)

      // 拖拽过程中实时更新 aria-valuenow，松手后由受控回写维持
      handle.dispatchEvent(pointer('pointerdown', { clientX: 0 }))
      await layout.updateComplete
      handle.dispatchEvent(pointer('pointermove', { clientX: 40 }))
      await layout.updateComplete
      expect(handle.getAttribute('aria-valuenow')).toBe('280')
      handle.dispatchEvent(pointer('pointerup', { clientX: 40 }))
      await layout.updateComplete
      expect(handle.getAttribute('aria-valuenow')).toBe('280')

      // 键盘步进与 Home / End 边界钳制
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
      await layout.updateComplete
      expect(handle.getAttribute('aria-valuenow')).toBe('296')

      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }))
      await layout.updateComplete
      expect(handle.getAttribute('aria-valuenow')).toBe('180')

      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }))
      await layout.updateComplete
      expect(handle.getAttribute('aria-valuenow')).toBe('500')

      // 视口缩窄后，仅在 focus 时懒重算 max 并钳制 now
      await setViewport(820, 800)
      handle.dispatchEvent(new FocusEvent('focus'))
      await layout.updateComplete
      expect(handle.getAttribute('aria-valuemax')).toBe('410')
      expect(handle.getAttribute('aria-valuenow')).toBe('410')
    })

    /*
     * 键盘焦点只由竖线表达：handle 自己不画 outline——显式 none 是必要的，只删掉
     * outline 规则时浏览器会补上默认焦点环；同时 3px 竖线在 :focus-visible 下显形。
     * 合成 focus() 不带键盘模态，先 Tab 建立模态（与桌面 toggle 的 focus ring 用例同手法）。
     */
    it('键盘聚焦只点亮竖线，不画焦点环', async () => {
      const layout = await resizableLayout()
      const handle = handleOf(layout)

      await userEvent.tab()
      handle.focus()
      await waitForAnimationsToFinish([handle], 2_000)

      expect(handle.matches(':focus-visible'), '需要键盘模态才算 focus-visible').toBe(true)
      expect(getComputedStyle(handle).outlineStyle).toBe('none')
      expect(getComputedStyle(handle, '::before').opacity).toBe('1')
    })

    it('键盘方向键立即派发 sidebar-width-change 请求，无需额外按 Enter', async () => {
      const layout = await resizableLayout()
      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event => {
        const width = (event as CustomEvent<{ width: string }>).detail.width
        widthRequests.push(width)
        layout.sidebarWidth = width
      })
      const handle = handleOf(layout)
      const initial = parseFloat(layout.sidebarWidth)

      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
      await layout.updateComplete
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
      await layout.updateComplete

      expect(widthRequests).toHaveLength(2)
      expect(parseFloat(widthRequests[0])).toBeCloseTo(initial + 16, 0)
      expect(parseFloat(widthRequests[1])).toBeCloseTo(initial + 32, 0)
    })

    /*
     * 受控契约：Consumer 未回写 sidebarWidth 时，每次键盘步进都必须从受控 prop
     * 起算，而不是在组件内部残留未回写的临时宽度并逐次累积。
     */
    it('Consumer 未回写时，键盘方向键始终从 prop 宽度起算，不私自累积', async () => {
      const layout = await resizableLayout()
      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event =>
        widthRequests.push((event as CustomEvent<{ width: string }>).detail.width)
      )
      const handle = handleOf(layout)
      const initial = parseFloat(layout.sidebarWidth)

      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
      await layout.updateComplete
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
      await layout.updateComplete

      expect(widthRequests).toHaveLength(2)
      expect(parseFloat(widthRequests[0])).toBeCloseTo(initial + 16, 0)
      expect(parseFloat(widthRequests[1])).toBeCloseTo(initial + 16, 0)
      expect(parseFloat(layout.sidebarWidth)).toBeCloseTo(initial, 0)
    })

    /*
     * Shift 加速步进（WAI-ARIA splitter 的常规约定）：同一起点、同一个 key，
     * 不带 Shift 走 4 步与带 Shift 走 1 步必须落到同一宽度。
     */
    it('Shift 加速：1 次 Shift 步进与 4 次普通步进落到同一宽度', async () => {
      const widthAfterArrowRight = async (presses: number, shiftKey: boolean) => {
        const layout = await resizableLayout()
        const widthRequests: string[] = []
        layout.addEventListener('sidebar-width-change', event => {
          const width = (event as CustomEvent<{ width: string }>).detail.width
          widthRequests.push(width)
          layout.sidebarWidth = width
        })
        const handle = handleOf(layout)

        for (let press = 0; press < presses; press += 1) {
          handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey }))
          await layout.updateComplete
        }

        expect(widthRequests).toHaveLength(presses)
        return parseFloat(widthRequests[widthRequests.length - 1])
      }

      const onePlainStep = await widthAfterArrowRight(1, false)
      const fourPlainSteps = await widthAfterArrowRight(4, false)
      const oneShiftStep = await widthAfterArrowRight(1, true)

      // 4 次普通步进 ≡ 1 次 Shift 步进。
      expect(oneShiftStep).toBeCloseTo(fourPlainSteps, 0)
      // 护栏：单次普通步进必须明显更小，否则上面那条可能因「两个分支都没动」而空转。
      expect(oneShiftStep).not.toBeCloseTo(onePlainStep, 0)
    })

    it('键盘 Home/End 立即提交到 min / max 边界，且到达边界后不再重复派发', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      layout.setAttribute('sidebar-resizable', '')
      layout.setAttribute('sidebar-min-width', '200px')
      layout.setAttribute('sidebar-max-width', '300px')
      await layout.updateComplete
      await waitForFrame()

      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event => {
        const width = (event as CustomEvent<{ width: string }>).detail.width
        widthRequests.push(width)
        layout.sidebarWidth = width
      })
      const handle = handleOf(layout)
      const key = (k: string) => handle.dispatchEvent(new KeyboardEvent('keydown', { key: k }))

      key('End')
      await layout.updateComplete
      expect(widthRequests).toHaveLength(1)
      expect(parseFloat(widthRequests[0])).toBeCloseTo(300, 0)

      // 已在 max 边界时再按 End / ArrowRight 不再派发冗余事件。
      key('End')
      key('ArrowRight')
      await layout.updateComplete
      expect(widthRequests).toHaveLength(1)

      key('Home')
      await layout.updateComplete
      expect(widthRequests).toHaveLength(2)
      expect(parseFloat(widthRequests[1])).toBeCloseTo(200, 0)

      // 已在 min 边界时再按 Home / ArrowLeft 不再派发冗余事件。
      key('Home')
      key('ArrowLeft')
      await layout.updateComplete
      expect(widthRequests).toHaveLength(2)
    })

    it('键盘方向键步进被 min / max 钳住，不越过边界', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      layout.setAttribute('sidebar-resizable', '')
      layout.setAttribute('sidebar-min-width', '200px')
      layout.setAttribute('sidebar-max-width', '300px')
      await layout.updateComplete
      await waitForFrame()

      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event => {
        const width = (event as CustomEvent<{ width: string }>).detail.width
        widthRequests.push(width)
        layout.sidebarWidth = width
      })
      const handle = handleOf(layout)

      // 从 240 连续右移会越过上限 300；最终停在边界。
      for (let step = 0; step < 10; step += 1) {
        handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
        await layout.updateComplete
      }

      expect(parseFloat(widthRequests[widthRequests.length - 1])).toBeCloseTo(300, 0)
      expect(parseFloat(widthRequests[widthRequests.length - 1])).not.toBeCloseTo(400, 0)

      // 连续左移会越过下限 200；最终停在边界。
      for (let step = 0; step < 10; step += 1) {
        handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
        await layout.updateComplete
      }

      expect(parseFloat(widthRequests[widthRequests.length - 1])).toBeCloseTo(200, 0)
      expect(parseFloat(widthRequests[widthRequests.length - 1])).not.toBeCloseTo(80, 0)
    })

    /*
     * 键盘入口同样要覆盖 `sidebar-min-width` 未设置时的回退分支：Home 必须落到
     * `collapsed-width` 而不是别处。判别力与拖拽那条一致——resolver 改掉即红。
     */
    it('键盘 Home 在未设 min-width 时回退到 collapsed-width', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      layout.setAttribute('sidebar-resizable', '')
      layout.collapsedWidth = '90px'
      await layout.updateComplete
      await waitForFrame()

      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event =>
        widthRequests.push((event as CustomEvent<{ width: string }>).detail.width)
      )
      const handle = handleOf(layout)

      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }))
      await layout.updateComplete

      expect(widthRequests).toHaveLength(1)
      expect(parseFloat(widthRequests[0])).toBeCloseTo(parseFloat(layout.collapsedWidth), 0)
      expect(parseFloat(widthRequests[0])).not.toBeCloseTo(parseFloat(layout.sidebarWidth), 0)
    })

    // 键盘入口同样受内置半屏硬上限约束，绕过它键盘用户能把侧栏撑满整个视口。
    it('键盘 End 在 max-width 超过半屏时被内置上限接管', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      layout.setAttribute('sidebar-resizable', '')
      layout.setAttribute('sidebar-max-width', '5000px')
      await layout.updateComplete
      await waitForFrame()

      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event =>
        widthRequests.push((event as CustomEvent<{ width: string }>).detail.width)
      )
      const handle = handleOf(layout)

      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }))
      await layout.updateComplete

      expect(widthRequests).toHaveLength(1)
      expect(parseFloat(widthRequests[0])).toBeLessThanOrEqual(DESKTOP_VIEWPORT.width / 2)
      expect(parseFloat(widthRequests[0])).not.toBeCloseTo(5000, 0)
    })

    // collapsed state 没有可调的侧栏，resize handle 必须随 collapse 一起消失。
    it('collapsed state 隐藏 handle，展开后重现', async () => {
      const layout = await resizableLayout()
      expect(queryA11y(layout, '[role="separator"]')).toBeTruthy()

      layout.sidebarCollapsed = true
      await layout.updateComplete
      expect(queryA11y(layout, '[role="separator"]')).toBeFalsy()

      layout.sidebarCollapsed = false
      await layout.updateComplete
      expect(queryA11y(layout, '[role="separator"]')).toBeTruthy()
    })

    it('拖拽中隐藏 sidebar 会取消手势，恢复后可以重新拖拽', async () => {
      const layout = await resizableLayout()
      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event =>
        widthRequests.push((event as CustomEvent<{ width: string }>).detail.width)
      )

      const handle = handleOf(layout)
      handle.dispatchEvent(pointer('pointerdown', { clientX: 0 }))
      handle.dispatchEvent(pointer('pointermove', { clientX: 60 }))
      await layout.updateComplete
      const aside = query<HTMLElement>(layout.shadowRoot, 'aside')
      expect(aside.style.width).not.toBe(layout.sidebarWidth)

      layout.noSidebar = true
      await layout.updateComplete
      expect(queryA11y(layout, 'aside')).toBeFalsy()
      expect(widthRequests).toEqual([])

      layout.noSidebar = false
      await layout.updateComplete
      const restoredHandle = handleOf(layout)
      restoredHandle.dispatchEvent(pointer('pointerdown', { clientX: 0 }))
      restoredHandle.dispatchEvent(pointer('pointermove', { clientX: 60 }))
      await layout.updateComplete
      restoredHandle.dispatchEvent(pointer('pointerup', { clientX: 60 }))
      await layout.updateComplete
      expect(widthRequests).toHaveLength(1)
      expect(parseFloat(widthRequests[0])).toBeCloseTo(parseFloat(layout.sidebarWidth) + 60, 0)
    })

    // 切换移动端会卸载桌面 layout（resize handle 随之消失）。悬挂的手势若不终结，切回桌面后
    // 所有新拖拽都会在入口被 `_isResizing()` 拦下。
    it('拖拽中切换移动端后，切回桌面仍可再次拖拽', async () => {
      const layout = await resizableLayout()
      const widthRequests: string[] = []
      layout.addEventListener('sidebar-width-change', event =>
        widthRequests.push((event as CustomEvent<{ width: string }>).detail.width)
      )

      handleOf(layout).dispatchEvent(pointer('pointerdown', { clientX: 0 }))
      await layout.updateComplete

      layout.mobile = true
      await layout.updateComplete
      await pollUntil(() => !queryA11y(layout, '[role="separator"]'), 'Expected handle to unmount on mobile')

      layout.mobile = false
      await layout.updateComplete
      await pollUntil(() => Boolean(queryA11y(layout, '[role="separator"]')), 'Expected handle to remount on desktop')
      expect(widthRequests).toHaveLength(0)

      const freshHandle = handleOf(layout)
      freshHandle.dispatchEvent(pointer('pointerdown', { clientX: 0 }))
      await layout.updateComplete
      freshHandle.dispatchEvent(pointer('pointermove', { clientX: 60 }))
      await layout.updateComplete
      freshHandle.dispatchEvent(pointer('pointerup', { clientX: 60 }))
      await layout.updateComplete

      expect(widthRequests).toHaveLength(1)
    })
  })

  describe('受控移动端状态', () => {
    it('由调用方控制布局并反射 attribute，视口变化不会改变该状态', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      await layout.updateComplete
      expect(layout.mobile).toBe(false)
      layout.mobile = true
      await layout.updateComplete
      expect(layout.hasAttribute('mobile')).toBe(true)
      expect(queryA11y(layout, 'web-ui-drawer')).toBeTruthy()
      expect(queryA11y(layout, 'aside')).toBeFalsy()
      await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
      layout.mobile = false
      await layout.updateComplete
      expect(layout.hasAttribute('mobile')).toBe(false)
      expect(queryA11y(layout, 'aside')).toBeTruthy()
    })
  })

  describe('banner 可见高度', () => {
    // banner 高度驱动 header 的晕染渐变起点。banner 滚出视口后必须收敛到 0，
    // 否则渐变会停在一个已经不可见的偏移上。
    it('banner 在场时报告可见高度，滚出视口后归零', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = document.createElement('web-ui-layout')
      layout.innerHTML = `
        <div slot="banner" style="height: 120px">Banner</div>
        <header slot="header">Header</header>
        <main style="height: 2000px">Content</main>
      `
      document.body.append(layout)
      await layout.updateComplete
      await waitForFrame()

      const visibleHeight = () => layout.style.getPropertyValue('--wui-layout-visible-banner-height')
      await pollUntil(() => visibleHeight() !== '', 'Expected the banner tracker to report an area')
      // 顶部视口内的 banner 按自身高度计入，不做逐像素比对。
      expect(Number.parseFloat(visibleHeight())).toBeGreaterThan(0)

      await scrollWindowTo(400)
      await pollUntil(() => visibleHeight() === '0px', 'Expected the visible banner height to settle at zero')
      expect(visibleHeight()).toBe('0px')
    })
  })

  describe('键盘可达性', () => {
    // 桌面 toggle 必须真的能被键盘拿到焦点，并且焦点样式对键盘用户可见，
    // 否则键盘用户既到不了它、到了也看不出焦点在哪。合成 focus() 不带键盘模态，
    // 先用真键盘 Tab 建立模态——与 focus-ring 用例同一手法。
    it('键盘 Tab 可聚焦桌面 toggle 并显示 focus ring', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createLayout()
      layout.sidebarCollapsible = true
      await layout.updateComplete
      await waitForFrame()

      await userEvent.tab()
      const toggle = byLabel(layout, 'Collapse sidebar')
      toggle.focus()

      const inner = toggle.shadowRoot?.querySelector<HTMLButtonElement>('button') ?? null
      expect(inner).toBeTruthy()
      expect(toggle.shadowRoot?.activeElement ?? inner).toBe(inner)
      expect(inner?.matches(':focus-visible')).toBe(true)
    })
  })

  describe('移动端 drawer ARIA 属性合规', () => {
    it('移动端 drawer 宿主不保留非标准 aria-dialog-label 属性，且内部 dialog 仍有可访问名称', async () => {
      await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
      const layout = createLayout()
      layout.mobile = true
      await layout.updateComplete

      const drawer = query<WebUiDrawer>(layout.shadowRoot, 'web-ui-drawer')
      expect(drawer.hasAttribute('aria-dialog-label')).toBe(false)
      expect(getDialog(drawer).getAttribute('aria-label')).toBe('Main navigation')
    })
  })

  /*
   * 两枚 Toggle 共用同一枚 codex:sidebar，且都显式抬到 18px：该图标 24 画布自带约 5px 内缩，
   * 按默认 16px 渲染会比其它同尺寸满幅图标小一档（见 layout/index.ts 的注释）。
   * 钉渲染宽度而不是只钉 size 属性，才能挡住「属性在、CSS 又覆盖回去」这类回归。
   */
  describe('Toggle 图标', () => {
    const EXPECTED_SIDEBAR_TOGGLE_ICON = {
      body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="M14 4h5a3 3 0 0 1 3 3v10a3 3 0 0 1 -3 3H5a3 3 0 0 1 -3 -3V7a3 3 0 0 1 3 -3h5"/><path d="M9 4v16"/></g>',
      width: 24,
      height: 24
    }

    const toggleIconSvg = (layout: WebUiLayout, selector: string) => {
      const button = query(layout.shadowRoot, selector)
      // 图标是 button 的 light DOM 子节点（经默认 slot 投影），不在它的 shadow root 里。
      const icon = query<WebUiIcon>(button, 'web-ui-icon')
      expect(icon.icon).toEqual(EXPECTED_SIDEBAR_TOGGLE_ICON)
      return query(icon.shadowRoot, 'svg')
    }

    it('桌面 Toggle 与移动端 Toggle 渲染同一尺寸的 iconmind:sidebar-outline-regular', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const desktop = createLayout()
      desktop.sidebarCollapsible = true
      await desktop.updateComplete
      const desktopSvg = toggleIconSvg(desktop, '.sidebar-toggle')
      await waitForFrame()
      const desktopWidth = desktopSvg.getBoundingClientRect().width
      expect(desktopWidth).toBeGreaterThan(0)

      document.body.replaceChildren()
      await setViewport(MOBILE_VIEWPORT.width, MOBILE_VIEWPORT.height)
      const mobile = createLayout()
      mobile.mobile = true
      await mobile.updateComplete
      const mobileSvg = toggleIconSvg(mobile, '.mobile-toggle')
      await waitForFrame()
      expect(mobileSvg.getBoundingClientRect().width).toBe(desktopWidth)
    })
  })

  describe('header-glow 渐进羽化', () => {
    const parseBlurPx = (filter: string) => {
      const m = /blur\(([+-]?\d+(?:\.\d+)?)px\)/.exec(filter)
      return m ? Number.parseFloat(m[1]!) : 0
    }

    it('开启 header-glow 时直接复用 .wui-glow.wui-glow-bottom 双段羽化（零额外 DOM）', async () => {
      const layout = createLayout()
      await layout.updateComplete
      const header = layout.shadowRoot?.querySelector<HTMLElement>('header')
      expect(header).not.toBeNull()
      expect(header!.classList.contains('wui-glow')).toBe(false)

      layout.headerGlow = true
      await layout.updateComplete
      expect(layout.shadowRoot?.querySelector('.header-glow-feather')).toBeNull()
      expect(header!.classList.contains('wui-glow')).toBe(true)
      expect(header!.classList.contains('wui-glow-bottom')).toBe(true)
      const before = getComputedStyle(header!, '::before')
      const after = getComputedStyle(header!, '::after')
      // 仅底边向下外探（负值），其余三边贴盒
      expect(Number.parseFloat(before.bottom)).toBeLessThan(0)
      expect(Number.parseFloat(before.top)).toBe(0)
      expect(Number.parseFloat(before.left)).toBe(0)
      expect(Number.parseFloat(before.right)).toBe(0)
      // 双段羽化：外缘轻模糊（::before）弱于主模糊（::after）
      const beforeBlur = parseBlurPx(before.backdropFilter)
      const afterBlur = parseBlurPx(after.backdropFilter)
      expect(beforeBlur).toBeGreaterThan(0)
      expect(afterBlur).toBeGreaterThan(beforeBlur)
      expect(before.maskImage).toContain('linear-gradient(')
      expect(after.maskImage).toContain('linear-gradient(')

      layout.headerGlow = false
      await layout.updateComplete
      expect(header!.classList.contains('wui-glow')).toBe(false)
    })

    it('header-glow 默认值不阻断祖先 --wui-glow-overhang / --wui-glow-fade 且不向 slotted 子元素泄漏', async () => {
      const wrapper = document.createElement('div')
      document.body.append(wrapper)

      const baseline = document.createElement('div')
      baseline.className = 'wui-glow wui-glow-bottom'
      document.body.append(baseline)

      const layout = document.createElement('web-ui-layout') as WebUiLayout
      layout.headerGlow = true
      const headerSlotted = document.createElement('div')
      headerSlotted.slot = 'header'
      headerSlotted.className = 'wui-glow wui-glow-bottom'
      const bodySlotted = document.createElement('div')
      bodySlotted.className = 'wui-glow wui-glow-bottom'
      layout.append(headerSlotted, bodySlotted)
      wrapper.append(layout)
      await layout.updateComplete

      const header = layout.shadowRoot?.querySelector<HTMLElement>('header')
      expect(header).not.toBeNull()
      const sharedOverhang = Math.abs(Number.parseFloat(getComputedStyle(baseline, '::before').bottom))
      const defaultOverhang = Math.abs(Number.parseFloat(getComputedStyle(header!, '::before').bottom))
      const defaultAfterMask = getComputedStyle(header!, '::after').maskImage
      expect(sharedOverhang).toBeGreaterThan(0)
      expect(defaultOverhang).toBeGreaterThan(sharedOverhang)

      // header 插槽与内容插槽内的 .wui-glow 均应回落到共享默认值，而非继承 header-glow 的抬高默认值
      expect(Math.abs(Number.parseFloat(getComputedStyle(headerSlotted, '::before').bottom))).toBeCloseTo(
        sharedOverhang,
        1
      )
      expect(Math.abs(Number.parseFloat(getComputedStyle(bodySlotted, '::before').bottom))).toBeCloseTo(
        sharedOverhang,
        1
      )

      // 祖先覆写变量优先于 header-glow 默认值，且正常透传到 header 插槽内
      const customOverhang = Math.max(8, Math.round(sharedOverhang / 2))
      wrapper.style.setProperty('--wui-glow-overhang', `${customOverhang}px`)
      wrapper.style.setProperty('--wui-glow-fade', '50px')
      expect(Math.abs(Number.parseFloat(getComputedStyle(header!, '::before').bottom))).toBeCloseTo(customOverhang, 1)
      expect(Math.abs(Number.parseFloat(getComputedStyle(headerSlotted, '::before').bottom))).toBeCloseTo(
        customOverhang,
        1
      )
      expect(getComputedStyle(header!, '::after').maskImage).not.toBe(defaultAfterMask)

      // 移除祖先覆盖后，header 恢复原默认外探，插槽元素仍保持共享默认值
      wrapper.style.removeProperty('--wui-glow-overhang')
      wrapper.style.removeProperty('--wui-glow-fade')
      expect(Math.abs(Number.parseFloat(getComputedStyle(header!, '::before').bottom))).toBeCloseTo(defaultOverhang, 1)
      expect(Math.abs(Number.parseFloat(getComputedStyle(headerSlotted, '::before').bottom))).toBeCloseTo(
        sharedOverhang,
        1
      )
      expect(getComputedStyle(bodySlotted).getPropertyValue('--wui-glow-overhang').trim()).toBe('')
      expect(getComputedStyle(bodySlotted).getPropertyValue('--wui-glow-fade').trim()).toBe('')
      baseline.remove()
      wrapper.remove()
    })
  })
  describe('sidebar-overlay（桌面悬浮侧边栏）', () => {
    function createOverlayLayout(
      slots: {
        banner?: string
        header?: string
        tabbar?: string
        content?: string
      } = {}
    ): WebUiLayout {
      const layout = document.createElement('web-ui-layout')
      layout.innerHTML = `
        ${slots.banner ? `<div slot="banner">${slots.banner}</div>` : ''}
        <div slot="header">${slots.header ?? '<div style="height:48px">Header</div>'}</div>
        <div slot="sidebar" style="height:100%">Sidebar</div>
        ${slots.content ?? '<div id="bleed-canvas" style="width:100%;height:100vh">Canvas</div>'}
        ${slots.tabbar ? `<div slot="tabbar">${slots.tabbar}</div>` : ''}
      `
      document.body.append(layout)
      return layout
    }

    it('开启后 main 全出血铺满宽度，header/footer 用 margin-left 避让，且外圈 8px 缝隙点击穿透到 main', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createOverlayLayout({
        content: '<div id="bleed-canvas" style="margin-top:-48px;width:100%;height:100vh">canvas</div>',
        header: '<div style="height:48px">header</div>',
        tabbar: '<div style="height:40px">tabbar</div>'
      })
      layout.sidebarOverlay = true
      layout.headerGlow = true
      layout.sidebarWidth = '240px'
      await layout.updateComplete
      await waitForFrame()

      const layoutRect = layout.getBoundingClientRect()
      const aside = query(layout.shadowRoot, 'aside')
      const main = query(layout.shadowRoot, 'main')
      const header = query(layout.shadowRoot, 'header')
      const footer = query(layout.shadowRoot, 'footer')

      const asideRect = aside.getBoundingClientRect()
      const mainRect = main.getBoundingClientRect()
      const headerRect = header.getBoundingClientRect()
      const footerRect = footer.getBoundingClientRect()

      // main 铺满整个 layout 宽度并与 aside 重叠
      expect(mainRect.left).toBeCloseTo(layoutRect.left, 0)
      expect(mainRect.width).toBeCloseTo(layoutRect.width, 0)
      expect(asideRect.width).toBeCloseTo(240, 0)

      // header 与 footer 从侧边栏右缘起算（margin-left 避让，不覆盖 [0, inset]）
      expect(headerRect.left).toBeCloseTo(asideRect.right, 0)
      expect(footerRect.left).toBeCloseTo(asideRect.right, 0)

      // 公开只读输出变量与 50vw 钳制
      expect(layout.style.getPropertyValue('--wui-layout-sidebar-inset').trim()).toBe('min(50vw, 240px)')

      // 侧边栏外圈左上角 4px 处（在 8px padding 缝隙内，且处于 headerHeight 范围内）应穿透命中底层 main 内容
      const hitAtOuterGap = document.elementFromPoint(layoutRect.left + 4, layoutRect.top + 4)
      expect(hitAtOuterGap?.id).toBe('bleed-canvas')

      // 卡片本体内部仍正常接收指针事件，不穿透
      const hitAtPanel = document.elementFromPoint(layoutRect.left + 40, layoutRect.top + 40)
      expect(hitAtPanel?.id).not.toBe('bleed-canvas')
    })

    it('折叠、拖拽调宽与 50vw 钳制同步更新 header/footer 避让，且拖拽期与模式翻转均无过渡滞后', async () => {
      await setViewport(800, 600)
      const layout = createOverlayLayout({
        content: '<div style="height:600px">canvas</div>',
        header: '<div style="height:48px">header</div>'
      })
      layout.sidebarOverlay = true
      layout.sidebarResizable = true
      layout.sidebarWidth = '500px'
      layout.collapsedWidth = '60px'
      await layout.updateComplete
      await waitForFrame()

      const header = query(layout.shadowRoot, 'header')
      const aside = query(layout.shadowRoot, 'aside')
      const body = query(layout.shadowRoot, '.layout-body')

      // 500px > 50vw(400px)：aside 与 header 左边距均被钳制到 400px
      expect(aside.getBoundingClientRect().width).toBeCloseTo(400, 0)
      expect(header.getBoundingClientRect().left).toBeCloseTo(400, 0)

      // 拖拽期间 .layout-body.is-resizing 禁用 header 过渡并实时同步 inset
      layout.sidebarWidth = '240px'
      await layout.updateComplete
      await waitForAnimationsToFinish(aside)
      const handle = query(layout.shadowRoot, '.sidebar-resize-handle')
      handle.dispatchEvent(
        new PointerEvent('pointerdown', { clientX: 0, pointerId: 1, isPrimary: true, bubbles: true })
      )
      await layout.updateComplete
      expect(body.classList.contains('is-resizing')).toBe(true)
      expect(getComputedStyle(header).transitionDuration).toBe('0s')

      handle.dispatchEvent(
        new PointerEvent('pointermove', { clientX: 60, pointerId: 1, isPrimary: true, bubbles: true })
      )
      await layout.updateComplete
      expect(layout.style.getPropertyValue('--wui-layout-sidebar-inset').trim()).toBe('min(50vw, 300px)')

      handle.dispatchEvent(new PointerEvent('pointerup', { clientX: 60, pointerId: 1, isPrimary: true, bubbles: true }))
      await layout.updateComplete
      // 释放瞬间仍由双帧抑过渡保护，避免受控异步回写期间产生回弹过渡
      expect(body.classList.contains('no-overlay-transition')).toBe(true)
      expect(getComputedStyle(header).transitionDuration).toBe('0s')
      await waitForFrame()
      await waitForFrame()
      await layout.updateComplete
      expect(body.classList.contains('no-overlay-transition')).toBe(false)

      // 折叠后 inset 切换为 collapsedWidth
      layout.sidebarCollapsed = true
      await layout.updateComplete
      expect(layout.style.getPropertyValue('--wui-layout-sidebar-inset').trim()).toBe('min(50vw, 60px)')
    })

    it('mobile、no-sidebar 与动态翻转 sidebar-overlay 正确短路并双帧抑制过渡跳动', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createOverlayLayout({
        content: '<div style="height:600px">canvas</div>',
        header: '<div style="height:48px">header</div>'
      })
      layout.sidebarWidth = '240px'
      await layout.updateComplete
      await waitForFrame()

      // 非 overlay 时 inset 恒为 0px
      expect(layout.style.getPropertyValue('--wui-layout-sidebar-inset').trim()).toBe('0px')

      // 动态开启 sidebar-overlay：触发双帧抑过渡
      layout.sidebarOverlay = true
      await layout.updateComplete
      const body = query(layout.shadowRoot, '.layout-body')
      const header = query(layout.shadowRoot, 'header')
      expect(body.classList.contains('no-overlay-transition')).toBe(true)
      expect(getComputedStyle(header).transitionDuration).toBe('0s')
      await waitForFrame()
      await waitForFrame()
      await layout.updateComplete
      expect(body.classList.contains('no-overlay-transition')).toBe(false)

      // 切到 mobile：inset 归零，原有 Drawer 正常
      layout.mobile = true
      await layout.updateComplete
      expect(layout.style.getPropertyValue('--wui-layout-sidebar-inset').trim()).toBe('0px')

      // 从 mobile 切回桌面：再次触发抑过渡，避免 header 单独滑跳
      layout.mobile = false
      await layout.updateComplete
      expect(query(layout.shadowRoot, '.layout-body').classList.contains('no-overlay-transition')).toBe(true)
      await waitForFrame()
      await waitForFrame()
      await layout.updateComplete

      // no-sidebar 短路：inset 归零
      layout.noSidebar = true
      await layout.updateComplete
      expect(layout.style.getPropertyValue('--wui-layout-sidebar-inset').trim()).toBe('0px')
    })

    it('存在 banner 时保持 sticky 缩高联动，不遮挡 banner', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, 600)
      const layout = createOverlayLayout({
        banner: '<div style="height:80px">banner</div>',
        content: '<div style="height:1600px">tall content</div>',
        header: '<div style="height:48px">header</div>'
      })
      layout.sidebarOverlay = true
      await layout.updateComplete
      await waitForFrame()
      await waitForFrame()

      const aside = query(layout.shadowRoot, 'aside')
      const initialHeight = aside.getBoundingClientRect().height
      expect(initialHeight).toBeLessThan(600)

      await scrollWindowTo(200)
      await waitForFrame()
      await waitForFrame()
      expect(aside.getBoundingClientRect().height).toBeGreaterThan(initialHeight)
    })

    it('在抑过渡窗口内断连重连后清除 no-overlay-transition，不永久锁死过渡', async () => {
      await setViewport(DESKTOP_VIEWPORT.width, DESKTOP_VIEWPORT.height)
      const layout = createOverlayLayout()
      await layout.updateComplete

      layout.sidebarOverlay = true
      await layout.updateComplete
      const body = query(layout.shadowRoot, '.layout-body')
      expect(body.classList.contains('no-overlay-transition')).toBe(true)

      const parent = layout.parentElement!
      layout.remove()
      parent.append(layout)
      await layout.updateComplete

      expect(body.classList.contains('no-overlay-transition')).toBe(false)
    })
  })

  describe('header-glow 滚动渐显', () => {
    function getHeaderGlowOpacity(layout: WebUiLayout): number {
      const header = query<HTMLElement>(layout.shadowRoot, 'header')
      return Number.parseFloat(getComputedStyle(header, '::before').opacity)
    }

    it('顶部静止为 0，滚入 header 下方时单调递增至 1，回顶后归 0', async () => {
      const layout = createLayout()
      layout.headerGlow = true
      await layout.updateComplete
      await waitForFrame()

      expect(getHeaderGlowOpacity(layout)).toBe(0)

      await scrollWindowTo(8)
      await pollUntil(
        () => getHeaderGlowOpacity(layout) > 0 && getHeaderGlowOpacity(layout) < 1,
        '滚中 opacity 应介于 0 和 1 之间'
      )
      const midOpacity = getHeaderGlowOpacity(layout)

      await scrollWindowTo(20)
      await pollUntil(() => getHeaderGlowOpacity(layout) === 1, '滚动 >=16px 后 opacity 应达到 1')
      expect(midOpacity).toBeLessThan(1)

      await scrollWindowTo(0)
      await pollUntil(() => getHeaderGlowOpacity(layout) === 0, '回顶或收缩后 opacity 应归零')
    })

    it('宿主显式设置 --wui-glow-opacity: 1 时在顶部也保持常显', async () => {
      const layout = createLayout()
      layout.headerGlow = true
      layout.style.setProperty('--wui-glow-opacity', '1')
      await layout.updateComplete
      await waitForFrame()

      expect(getHeaderGlowOpacity(layout)).toBe(1)
    })

    it('内容高度收缩使浏览器将 scrollY 夹回 0 时自动归零', async () => {
      const layout = createLayout()
      layout.headerGlow = true
      await layout.updateComplete

      await scrollWindowTo(40)
      await pollUntil(() => getHeaderGlowOpacity(layout) === 1, '滚动 >=16px 后 opacity 应达到 1')

      const mainEl = layout.querySelector('main')!
      mainEl.style.height = '120px'
      await pollUntil(() => getHeaderGlowOpacity(layout) === 0, '回顶或收缩后 opacity 应归零')
      expect(getHeaderGlowOpacity(layout)).toBe(0)
    })

    it('局部 overflow-auto 容器可正常驱动，且容器拉高消除滚动后归零', async () => {
      const container = document.createElement('div')
      container.style.cssText = 'height: 360px; overflow-y: auto; --wui-layout-viewport-height: 360px;'
      const layout = document.createElement('web-ui-layout')
      layout.headerGlow = true
      layout.innerHTML = `
        <header slot="header" style="height: 48px">Header</header>
        <div slot="sidebar" style="height: 100%">Sidebar</div>
        <main style="height: 600px">Content</main>
      `
      container.append(layout)
      document.body.append(container)
      await layout.updateComplete
      await waitForFrame()

      expect(getHeaderGlowOpacity(layout)).toBe(0)

      container.scrollTop = 24
      await pollUntil(() => getHeaderGlowOpacity(layout) === 1, '滚动 >=16px 后 opacity 应达到 1')

      container.style.height = '900px'
      container.style.setProperty('--wui-layout-viewport-height', '900px')
      await pollUntil(() => getHeaderGlowOpacity(layout) === 0, '回顶或收缩后 opacity 应归零')
    })

    it('document.documentElement 设置 overflow-y: scroll 时仍归一化到 window 响应滚动', async () => {
      const prevOverflow = document.documentElement.style.overflowY
      document.documentElement.style.overflowY = 'scroll'
      try {
        const layout = createLayout()
        layout.headerGlow = true
        await layout.updateComplete
        await waitForFrame()

        expect(getHeaderGlowOpacity(layout)).toBe(0)
        await scrollWindowTo(24)
        await pollUntil(() => getHeaderGlowOpacity(layout) === 1, '滚动 >=16px 后 opacity 应达到 1')
      } finally {
        document.documentElement.style.overflowY = prevOverflow
      }
    })

    it('存在 slot="banner" 且 header 尚未吸顶重叠时不提前点亮，滚过 banner 后再渐显', async () => {
      const layout = document.createElement('web-ui-layout')
      layout.headerGlow = true
      layout.innerHTML = `
        <div slot="banner" style="height: 100px">Banner</div>
        <header slot="header" style="height: 48px">Header</header>
        <div slot="sidebar" style="height: 100%">Sidebar</div>
        <main style="height: 2000px">Content</main>
      `
      document.body.append(layout)
      await layout.updateComplete
      await waitForFrame()

      // 滚到 banner 内（60px < 100px），header 尚未与 main 重叠
      await scrollWindowTo(60)
      const headerEl = query<HTMLElement>(layout.shadowRoot, 'header')
      const mainEl = query<HTMLElement>(layout.shadowRoot, 'main')
      expect(headerEl.getBoundingClientRect().bottom).toBeLessThanOrEqual(mainEl.getBoundingClientRect().top)
      expect(getHeaderGlowOpacity(layout)).toBe(0)

      // 越过 banner（100px + 24px）后，main 滚入 header 下方
      await scrollWindowTo(124)
      await pollUntil(() => getHeaderGlowOpacity(layout) === 1, '滚动 >=16px 后 opacity 应达到 1')
    })

    it('滚动到 banner 中段后动态移除与恢复 slot="banner" 时无需二次滚动即同步透明度', async () => {
      const layout = document.createElement('web-ui-layout')
      layout.headerGlow = true
      layout.innerHTML = `
        <div slot="banner" style="height: 100px">Banner</div>
        <header slot="header" style="height: 48px">Header</header>
        <div slot="sidebar" style="height: 100%">Sidebar</div>
        <main style="height: 2000px">Content</main>
      `
      document.body.append(layout)
      await layout.updateComplete
      await waitForFrame()

      await scrollWindowTo(40)
      expect(getHeaderGlowOpacity(layout)).toBe(0)

      // 移除 banner 后，原 40px 滚动位立刻使 main 压入 header 下方 40px（> 16px）
      const bannerEl = layout.querySelector('[slot="banner"]')!
      bannerEl.remove()
      await pollUntil(() => getHeaderGlowOpacity(layout) === 1, '移除 banner 后无需二次滚动 opacity 应升至 1')

      // 恢复 banner 后，原 40px 滚动位重新回到 banner 区间内，opacity 归零
      layout.prepend(bannerEl)
      await pollUntil(() => getHeaderGlowOpacity(layout) === 0, '恢复 banner 后无需二次滚动 opacity 应归零')
    })

    it('动态切换 mobile 与 noSidebar 重建 DOM 后仍保持正确透明度与收缩归零', async () => {
      const layout = createLayout()
      layout.headerGlow = true
      await layout.updateComplete

      await scrollWindowTo(24)
      await pollUntil(() => getHeaderGlowOpacity(layout) === 1, '滚动 >=16px 后 opacity 应达到 1')

      layout.mobile = true
      await layout.updateComplete
      expect(getHeaderGlowOpacity(layout)).toBe(1)

      layout.noSidebar = true
      await layout.updateComplete
      expect(getHeaderGlowOpacity(layout)).toBe(1)

      const mainEl = layout.querySelector('main')!
      mainEl.style.height = '100px'
      await pollUntil(() => getHeaderGlowOpacity(layout) === 0, '回顶或收缩后 opacity 应归零')
    })

    it('动态切换 headerGlow false -> true -> false 时正确激活并清理内联透明度变量', async () => {
      const layout = createLayout()
      await layout.updateComplete
      const headerEl = query<HTMLElement>(layout.shadowRoot, 'header')
      expect(headerEl.style.getPropertyValue('--wui-internal-glow-default-opacity')).toBe('')

      await scrollWindowTo(24)
      layout.headerGlow = true
      await layout.updateComplete
      await pollUntil(() => getHeaderGlowOpacity(layout) === 1, '动态开启 headerGlow 后在已滚动位置应立即渐显至 1')
      expect(headerEl.style.getPropertyValue('--wui-internal-glow-default-opacity')).toBe('1')

      layout.headerGlow = false
      await layout.updateComplete
      expect(headerEl.style.getPropertyValue('--wui-internal-glow-default-opacity')).toBe('')
    })

    it('不向 header 插槽内的 .wui-glow 后代元素泄漏透明度控制变量', async () => {
      const layout = document.createElement('web-ui-layout')
      layout.headerGlow = true
      layout.innerHTML = `
        <div slot="header">
          <div id="slotted-header-glow" class="wui-glow">Slotted Header Glow</div>
        </div>
        <div slot="sidebar" style="height: 100%">Sidebar</div>
        <main style="height: 2000px">Content</main>
      `
      document.body.append(layout)
      await layout.updateComplete
      await waitForFrame()

      expect(getHeaderGlowOpacity(layout)).toBe(0)
      const headerGlowChild = document.getElementById('slotted-header-glow')!
      expect(Number.parseFloat(getComputedStyle(headerGlowChild, '::before').opacity)).toBe(1)
    })

    it('深滚稳态下命中 O(1) 短路零 getBoundingClientRect 调用，上方外部元素增高或回滚后恢复实测', async () => {
      const layout = createLayout()
      layout.headerGlow = true
      await layout.updateComplete
      await waitForFrame()

      await scrollWindowTo(120)
      await pollUntil(() => getHeaderGlowOpacity(layout) === 1, '深滚后 opacity 应达到 1')
      await waitForFrame()

      const headerEl = query<HTMLElement>(layout.shadowRoot, 'header')
      const mainEl = query<HTMLElement>(layout.shadowRoot, 'main')
      const origHeaderRect = headerEl.getBoundingClientRect.bind(headerEl)
      const origMainRect = mainEl.getBoundingClientRect.bind(mainEl)
      let headerRectCalls = 0
      let mainRectCalls = 0
      headerEl.getBoundingClientRect = () => {
        headerRectCalls += 1
        return origHeaderRect()
      }
      mainEl.getBoundingClientRect = () => {
        mainRectCalls += 1
        return origMainRect()
      }

      const spacer = document.createElement('div')
      try {
        for (const y of [240, 420, 300]) {
          await scrollWindowTo(y)
          await waitForFrame()
        }
        expect(headerRectCalls).toBe(0)
        expect(mainRectCalls).toBe(0)
        expect(getHeaderGlowOpacity(layout)).toBe(1)

        // 上方插入外部文档流占位把 layout 下推，滚动高度变化应失效校准并在回滚后归零
        spacer.style.height = '600px'
        layout.before(spacer)
        await scrollWindowTo(200)
        await pollUntil(() => getHeaderGlowOpacity(layout) === 0, '上方外部元素增高并回滚后 opacity 应归零')
        expect(headerRectCalls).toBeGreaterThan(0)
        expect(mainRectCalls).toBeGreaterThan(0)
      } finally {
        spacer.remove()
        headerEl.getBoundingClientRect = origHeaderRect
        mainEl.getBoundingClientRect = origMainRect
      }
    })
  })
})
