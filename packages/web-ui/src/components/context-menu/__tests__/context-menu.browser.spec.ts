import '..'
import '@/components/button'
import '@/components/checkbox'
import '@/components/dropdown-item'
import '@/components/editable-text'
import '@/components/popover'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import type { WebUiDropdownItem } from '@/components/dropdown-item'
import type { WebUiPopover } from '@/components/popover'
import { getMenuChildren, getMovableMenuSubtrees } from '@/shared/menu-session'
import { getMenuPanels, getPortalPanels, pollUntil, query, waitForFrame } from '@/shared/test-utils'

import type { WebUiContextMenu } from '..'

const SUBMENU =
  '<web-ui-dropdown-item submenu>Export<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item>'

// 根 panel 与 submenu panel 都在 overlay 容器上（按文档序），统一用共享定位器枚举。
function getMenus(): HTMLElement[] {
  return getMenuPanels()
}

/**
 * 等 reconcile 的搬运结果在 portal 内容上落定。
 *
 * `_scheduleRefresh()` 把重排出放在下一帧的 rAF，所以宿主子树被改写后，portal 内容
 * **晚一帧**才与宿主对齐。这里轮询的是一条与断言取值无关的结构条件——portal 内的
 * 可搬运子树集合与顺序已与宿主当前集合一致——而不是断言里的具体文案或项数。
 * 断言仍逐字比较具体文本，本 helper 只负责「搬运已完成」。
 */
async function waitForMenuItemsReconciled(menu: WebUiContextMenu) {
  await pollUntil(() => {
    const content = getMenuPanels('Context menu')[0]
    if (!content) return false
    // 搬运完成的判据：宿主侧已无可搬运子树，且 portal 收编了至少一项。
    // 与断言的具体文案/项数无关——断言随后仍逐字比较实际顺序。
    return getMovableMenuSubtrees(menu).length === 0 && getMovableMenuSubtrees(content).length > 0
  }, 'Expected the portal content to reconcile with the host menu items')
}

/**
 * 等 menu 打开后的首项聚焦落定。
 *
 * 首项聚焦要晚一帧：`_focusFirstItem()` 必须等过 `showModal()` 排队的
 * dialog focusing steps，否则焦点会被 UA 从 menu item 挪回 `<dialog>`。组件侧理由与实测见
 * `context-menu/index.ts` 里 `_focusFirstItem()` 上方的注释。
 */
async function waitForMenuFocus() {
  await pollUntil(
    () => Boolean(getMenuPanels('Context menu')[0]?.querySelector('web-ui-dropdown-item')?.shadowRoot?.activeElement),
    'Expected the first menu item to take focus'
  )
}

/** 把菜单项高亮用的背景 token 解析成计算后的颜色，避免在断言里抄 rgb 字面量。 */
function highlightColor(scope: Element): string {
  const probe = document.createElement('span')
  probe.style.backgroundColor = 'var(--wui-color-border, rgb(0 0 0 / 0.1))'
  scope.append(probe)
  const color = getComputedStyle(probe).backgroundColor
  probe.remove()
  if (!color) throw new Error('无法解析 --wui-color-border')
  return color
}

/** 合成 Escape：仲裁者挂在 document 捕获阶段，合成事件足以命中它。 */
function dispatchEscape() {
  document.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true })
  )
}

// panel 内容区 = menu item 的直接父级（公开 DOM 可查询），统一用公共 overlay 定位器
// getMenuPanels 取 role="menu" panel，不依赖内部 class。
function getMenuContent() {
  const panel = getMenuPanels('Context menu')[0]
  if (!panel) throw new Error('Expected the context menu to be open')
  return panel
}

async function waitForObserverRefresh() {
  await waitForFrame()
  await waitForFrame()
}

async function waitForItemsReturned(menu: WebUiContextMenu, count: number) {
  // 关闭动画（transitionend ~160ms + 80ms 兜底）后才归还。用共享轮询而不是按帧数
  // 或按墙钟自算预算：帧时长随刷新率变化，墙钟预算在并发负载下会被吃光。
  await pollUntil(
    () => menu.querySelectorAll('web-ui-dropdown-item').length === count,
    () => `Expected ${count} menu items to be returned`
  )
}

afterEach(() => document.body.replaceChildren())

describe('WebUiContextMenu 组件（浏览器）', () => {
  it('短按空格滚动触发区域，并保留嵌套按钮的长按行为', async () => {
    const menu = document.createElement('web-ui-context-menu')
    const trigger = document.createElement('div')
    trigger.tabIndex = 0
    trigger.style.cssText = 'height: 80px; overflow-y: auto;'
    const inner = document.createElement('div')
    inner.style.height = '500px'
    const nested = document.createElement('button')
    nested.textContent = '嵌套按钮'
    let clicks = 0
    nested.addEventListener('click', () => clicks++)
    inner.append(nested)
    trigger.append(inner)
    menu.append(trigger, document.createElement('web-ui-dropdown-item'))
    document.body.append(menu)
    await menu.updateComplete
    trigger.focus()
    await userEvent.keyboard('[Space]')
    await pollUntil(() => trigger.scrollTop > 0, 'Expected Space to scroll the trigger')
    nested.focus()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await userEvent.keyboard('[Space>]')
      await vi.advanceTimersByTimeAsync(550)
      expect(menu.isOpen).toBe(false)
      await userEvent.keyboard('[/Space]')
    } finally {
      vi.useRealTimers()
    }
    expect(clicks).toBe(1)
  })

  it('以 web-ui-button 为触发目标时支持空格短按与长按', async () => {
    const menu = document.createElement('web-ui-context-menu')
    const button = document.createElement('web-ui-button')
    button.textContent = '打开'
    let clicks = 0
    button.addEventListener('click', () => clicks++)
    const item = document.createElement('web-ui-dropdown-item')
    item.textContent = '详情'
    menu.append(button, item)
    document.body.append(menu)
    await Promise.all([menu.updateComplete, button.updateComplete])
    const nativeButton = button.shadowRoot?.querySelector('button')
    expect(nativeButton).not.toBeNull()
    nativeButton!.focus()
    await userEvent.keyboard('[Space]')
    expect(clicks).toBe(1)
    await userEvent.keyboard('[Space>]')
    await pollUntil(() => menu.isOpen, 'Expected a held Space to open the context menu')
    await userEvent.keyboard('[/Space]')
    await waitForMenuFocus()
    expect(clicks).toBe(1)
  })

  it('空格短按保留按钮点击，长按打开菜单并在 Escape 后恢复焦点', async () => {
    const menu = document.createElement('web-ui-context-menu')
    const button = document.createElement('button')
    button.textContent = '打开'
    let clicks = 0
    button.addEventListener('click', () => clicks++)
    const item = document.createElement('web-ui-dropdown-item')
    item.textContent = '详情'
    menu.append(button, item)
    document.body.append(menu)
    await menu.updateComplete
    button.focus()

    await userEvent.keyboard('[Space]')
    expect(clicks).toBe(1)
    expect(menu.isOpen).toBe(false)

    await userEvent.keyboard('[Space>]')
    await pollUntil(() => menu.isOpen, 'Expected a held Space to open the context menu')
    await userEvent.keyboard('[/Space]')
    await waitForMenuFocus()
    expect(clicks).toBe(1)
    dispatchEscape()
    await waitForItemsReturned(menu, 1)
    expect(document.activeElement).toBe(button)
  })

  it('disabled 不把消费者 slotted 内容整体降不透明度', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.setAttribute('disabled', '')
    menu.innerHTML = '<div class="consumer-trigger">触发区</div>'
    document.body.append(menu)
    await menu.updateComplete

    // disabled 只抑制 menu 行为，menu 不渲染；宿主级降 opacity 唯一能作用到的就是
    // 消费者自己画在 default slot 里的触发区，那属于消费者，不归本组件置灰。
    // opacity 不继承，触发区自身任何计算值都读不出宿主这道合成闸门，所以只有宿主
    // 的 opacity 值得断言。cursor 会继承到触发区，因此触发区的 cursor 也能反映宿主
    // 的 cursor——钉成 auto 而非 not.toBe('not-allowed')：not 形式放过除该值外的任何
    // 错值，钉不住「恢复成继承的初始值」这个真实契约。
    // 不要给触发区加 inline color 再断言它的 color：inline 声明压过一切作者样式表，
    // 而祖先 opacity 从不影响后代 color 的计算值，那样的断言在任何实现下都不会红，
    // #191 完整回归时也不会——是条恒真断言。
    const trigger = menu.querySelector<HTMLElement>('.consumer-trigger')!
    expect(trigger).toBeTruthy()
    expect(getComputedStyle(menu).opacity).toBe('1')
    expect(getComputedStyle(trigger).cursor).toBe('auto')
  })

  it('openAt() 以即时状态显示根 menu', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = '<web-ui-dropdown-item>Open</web-ui-dropdown-item>'
    document.body.append(menu)
    await menu.updateComplete

    menu.openAt(100, 100)
    await menu.updateComplete
    await waitForFrame()

    const panel = getMenuPanels('Context menu')[0]
    expect(menu.isOpen).toBe(true)
    expect(panel).toBeTruthy()
    expect(panel?.getAttribute('role')).toBe('menu')
    expect(panel?.getAttribute('aria-label')).toBe('Context menu')
    expect(panel?.hasAttribute('hidden')).toBe(false)
  })

  it('指针右键打开根 menu', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = '<web-ui-dropdown-item>Open</web-ui-dropdown-item>'
    document.body.append(menu)
    await menu.updateComplete

    menu.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, clientX: 100, clientY: 100 }))
    await menu.updateComplete
    await waitForMenuFocus()

    const panel = getMenuPanels('Context menu')[0]
    expect(menu.isOpen).toBe(true)
    expect(panel).toBeTruthy()
    expect(panel?.getAttribute('role')).toBe('menu')
    expect(panel?.getAttribute('aria-label')).toBe('Context menu')
  })

  /*
   * 鼠标右键路径**锚定落点**，走 Floating UI 的 bottom-start + shift。
   *
   * 落点选在视口中部且 menu 装得下，于是没有任何 shift —— 「锚定」可以按等式断言，
   * 不留容差口子。
   *
   * 反向断言（panel 离下缘很远）是这条用例区别于长按用例的关键：只断言锚定的话，
   * 某些窗口尺寸下两条路径的落点会重合，触屏路径的落点策略悄悄蔓延到右键路径也测不出来。
   */
  it('鼠标右键打开时 panel 锚定在落点，未被贴底逻辑带偏', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = '<web-ui-dropdown-item>Open</web-ui-dropdown-item>'
    document.body.append(menu)
    await menu.updateComplete

    menu.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, clientX: 120, clientY: 140 }))
    await menu.updateComplete
    await waitForMenuFocus()

    const panel = getMenuPanels('Context menu')[0]
    expect(panel).toBeTruthy()
    // 等入场过渡落定：进场 scale 会污染 getBoundingClientRect() 的读数。
    // 用共享轮询：未落定直接带诊断失败，不会量到动画中途的盒子。
    await pollUntil(() => panel!.getAnimations().length === 0, 'context menu entrance transition never settled')

    const rect = panel!.getBoundingClientRect()
    expect(rect.left).toBeCloseTo(120, 0)
    expect(rect.top).toBeCloseTo(140, 0)
    // 反向：离视口下缘很远，说明没走贴底算术。
    expect(window.innerHeight - rect.bottom).toBeGreaterThan(100)
  })

  /*
   * 坐标→定位映射走公开 API 面。精确值断言只能在 browser mode 做：
   * 模态化后 panel 走 Floating UI + `shift({ padding: 8, crossAxis: true })`，jsdom 无布局时
   * `getBoundingClientRect()` 恒返回全 0，shift 必然把坐标夹到 padding —— 那条断言在
   * jsdom 里量不到任何实现改动（详见 context-menu.spec.ts 同名用例的注释）。
   *
   * 这里读 inline style 而不是 getBoundingClientRect()：前者是定位器**写入**的视口坐标，
   * 不受进场 scale 污染，所以不必等过渡落定。但「不必等过渡」不等于「不必等写入」：
   * 定位在 `_openAt` 之后的 rAF 里才排程（`_refreshMenu → _positionMenu → _applyMenuPosition`），
   * 调用点当帧 inline style 尚为空串。下面的轮询等的是这条写入完成，不是等动画结束。
   */
  it('openAt(x, y) 把 panel 锚定在指定坐标', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = '<web-ui-dropdown-item>Open</web-ui-dropdown-item>'
    document.body.append(menu)
    await menu.updateComplete

    menu.openAt(140, 180)
    await menu.updateComplete
    // 等待定位器把视口坐标写进 inline style；轮询条件与断言的具体取值无关。
    await pollUntil(
      () => Boolean(getMenuPanels('Context menu')[0]?.style.left),
      'Expected the positioner to write inline coordinates'
    )

    const panel = getMenuPanels('Context menu')[0]
    expect(panel).toBeTruthy()
    expect(panel?.style.left).toBe('140px')
    expect(panel?.style.top).toBe('180px')
  })

  it('初始聚焦不绘制高亮，方向键导航后恢复键盘焦点视觉', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML =
      '<web-ui-dropdown-item>Open</web-ui-dropdown-item><web-ui-dropdown-item>Copy</web-ui-dropdown-item>'
    document.body.append(menu)
    await menu.updateComplete

    menu.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, clientX: 100, clientY: 100 }))
    await menu.updateComplete
    // 首项聚焦晚一帧（须等过 showModal() 排队的 dialog focusing steps），
    // 单帧不够 —— 同 `指针右键打开根 menu` 用例的理由。
    await waitForMenuFocus()

    const panel = getMenuPanels('Context menu')[0]
    const items = [...(panel?.querySelectorAll<WebUiDropdownItem>('web-ui-dropdown-item') ?? [])]
    const firstControl = items[0]?.shadowRoot?.querySelector<HTMLElement>('[role="menuitem"]')
    const secondControl = items[1]?.shadowRoot?.querySelector<HTMLElement>('[role="menuitem"]')
    const highlight = highlightColor(firstControl?.parentElement ?? items[0] ?? document.body)
    const idleColor = getComputedStyle(secondControl!).color
    expect(items[0]?.shadowRoot?.activeElement).toBe(firstControl)
    expect(firstControl?.matches(':focus-visible')).toBe(true)
    expect(getComputedStyle(firstControl!).backgroundColor).not.toBe(highlight)

    await userEvent.hover(firstControl!)
    expect(getComputedStyle(firstControl!).backgroundColor).toBe(highlight)

    await userEvent.keyboard('{ArrowDown}')
    await waitForFrame()

    expect(items[1]?.shadowRoot?.activeElement).toBe(secondControl)
    expect(secondControl?.matches(':focus-visible')).toBe(true)
    expect(getComputedStyle(secondControl!).backgroundColor).toBe(highlight)
    expect(getComputedStyle(secondControl!).color).toBe(idleColor)

    await userEvent.keyboard('{ArrowUp}')
    await waitForFrame()

    expect(items[0]?.shadowRoot?.activeElement).toBe(firstControl)
    expect(getComputedStyle(firstControl!).backgroundColor).toBe(highlight)
    expect(getComputedStyle(firstControl!).color).toBe(idleColor)
  })

  it('键盘打开 menu 时首项保留焦点视觉', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = '<web-ui-dropdown-item>Open</web-ui-dropdown-item>'
    document.body.append(menu)
    await menu.updateComplete

    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, composed: true }))
    await menu.updateComplete
    await waitForMenuFocus()

    const firstItem = getMenuPanels('Context menu')[0]?.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')
    const firstControl = firstItem?.shadowRoot?.querySelector<HTMLElement>('[role="menuitem"]')
    expect(firstItem?.shadowRoot?.activeElement).toBe(firstControl)
    expect(firstControl?.matches(':focus-visible')).toBe(true)
    expect(getComputedStyle(firstControl!).backgroundColor).toBe(
      highlightColor(firstControl?.parentElement ?? firstItem ?? document.body)
    )
  })

  /*
   * Escape 关闭 menu**恰好一次** —— `open-change(false)` 只派发一次，且不留残余 scrim。
   *
   * 「恰好一次」是这里的重点。模态化引入了新的关闭动力：原生 `<dialog>` 自己也监听 Escape
   * 并派发 `cancel`。组件吞掉了 `cancel` 的默认行为（`_onScrimCancel`），但如果哪天那道
   * 吞拦失效，UA 会直接把 scrim 关掉 —— 那条路径**不经过组件状态机**，于是既可能漏派
   * `open-change`，也会多出一条与组件无关的关闭。这条断言就是为了把那种双关钉住。
   */
  it('Escape 恰好关闭一次：open-change(false) 只派发一次且不留残余 scrim', async () => {
    const menu = document.createElement('web-ui-context-menu')
    const row = document.createElement('div')
    row.tabIndex = 0
    menu.append(row, document.createElement('web-ui-dropdown-item'))
    document.body.append(menu)
    await menu.updateComplete

    const changes: CustomEvent<{ open: boolean }>[] = []
    menu.addEventListener('open-change', event => changes.push(event as CustomEvent<{ open: boolean }>))

    row.focus()
    menu.openAt(120, 120)
    await menu.updateComplete
    await waitForFrame()
    expect(menu.isOpen).toBe(true)
    expect(document.querySelector('dialog[data-wui-menu-scrim]')).toBeTruthy()

    dispatchEscape()
    await waitForItemsReturned(menu, 1)

    const closed = changes.filter(event => !event.detail.open)
    expect(closed).toHaveLength(1)
    expect(menu.isOpen).toBe(false)
    // 关闭后 top layer 里不能残留仍 showModal() 的 dialog：残留会把整页锁死。
    expect(document.querySelector('dialog[data-wui-menu-scrim]')).toBeNull()
  })

  it('Escape 关闭后焦点回到打开前持焦的行', async () => {
    const menu = document.createElement('web-ui-context-menu')
    // 行可聚焦且在 light DOM 里：键盘打开路径从 document.activeElement 取归还目标，
    // 与 interweave 资源行（tabindex="0"）同构。
    const row = document.createElement('div')
    row.tabIndex = 0
    row.textContent = '资源行'
    menu.append(row, document.createElement('web-ui-dropdown-item'))
    document.body.append(menu)
    await menu.updateComplete

    row.focus()
    expect(document.activeElement).toBe(row)

    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, composed: true }))
    await menu.updateComplete
    await waitForFrame()
    expect(document.activeElement).not.toBe(row)

    dispatchEscape()
    await waitForItemsReturned(menu, 1)

    expect(document.activeElement).toBe(row)
  })

  /*
   * 复刻 interweave 资源列表的右键重命名时序（两个组件都是本包的，无跨包依赖）：
   * 行持焦 → 右键开 menu → 点「重命名」→ 回调同步把行换成编辑态并 select()，
   * 焦点在下一帧落进 textarea。menu 的退场动画在宏任务里才结束，无条件归还会在那时
   * 把焦点拽回行，blur 掉编辑器，而 editable-text 的 blur 契约会提交未改动的标题。
   */
  it('menu item 回调进入编辑态后，关闭 menu 不会 blur 掉编辑器或提交未改动的值', async () => {
    const menu = document.createElement('web-ui-context-menu')
    const editable = document.createElement('web-ui-editable-text')
    editable.value = '原始标题'

    const row = document.createElement('div')
    row.tabIndex = 0
    const changes: string[] = []
    editable.addEventListener('change', () => changes.push(editable.value))

    // 行内按 editing 态在标题与编辑器之间切换，等价于消费者的 v-if。
    const render = (editing: boolean) => {
      row.replaceChildren(...(editing ? [editable] : [document.createTextNode('原始标题')]))
    }
    render(false)
    const item = document.createElement('web-ui-dropdown-item')
    item.textContent = '重命名'
    menu.append(row, item)
    document.body.append(menu, editable)
    await menu.updateComplete

    row.focus()
    // 键盘打开路径：menu-session 从 document.activeElement 取归还目标，此时焦点必在行上。
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, composed: true }))
    await menu.updateComplete
    await waitForFrame()

    // menu item 回调：同步建编辑态并在微任务里 focus()——与 interweave 的 emit + nextTick 同构。
    item.addEventListener('click', () => {
      render(true)
      void Promise.resolve().then(() => editable.select())
    })
    item.click()
    await waitForFrame()
    await waitForFrame()

    expect(editable.hasAttribute('editing')).toBe(true)
    expect(editable.shadowRoot?.activeElement?.tagName).toBe('TEXTAREA')

    await waitForItemsReturned(menu, 1)
    await waitForFrame()

    expect(editable.hasAttribute('editing')).toBe(true)
    expect(editable.shadowRoot?.activeElement?.tagName).toBe('TEXTAREA')
    expect(changes).toEqual([])
    expect(editable.value).toBe('原始标题')
  })

  /*
   * 上一条覆盖的是「回调不自己关 menu」的形状。消费方在自己的 menu item 回调里直接调
   * `close()` 是同样常见的一种（interweave 的右键重命名就是 `emit` 之后自己关），
   * 这条路径同样要拿得到提前出顶层：
   *
   * `close()` 的出顶层判定只看 `_closeSource`，那个标志由 panel 上的 `_onMenuClick` 置位，
   * 可它在**冒泡**阶段；而消费方的回调挂在条目上，先跑，于是在它调 `close()` 的那一刻
   * `_closeSource` 仍是 `'default'`。scrim 因此留在 top layer 里不退，模态期间整份文档
   * 是 inert 的 —— 紧接着送进编辑器的焦点被浏览器静默丢弃，编辑器停在「有 editing 属性
   * 但没有焦点」的状态。实测（issue #220）症状正是「重命名后焦点停在列表项上，编辑器
   * 根本没进编辑态」。
   *
   * 判据用 `document.activeElement` 而不是 editable-text 的内部状态：`_editing` 在两种
   * 形状下都为 true，区分不出「进了编辑态」与「进了编辑态且真的拿到了焦点」——后者才是
   * 这条要守的东西。
   */
  it('menu item 回调里自己 close() 时，编辑器仍拿到焦点且不被提交', async () => {
    const menu = document.createElement('web-ui-context-menu')
    const editable = document.createElement('web-ui-editable-text')
    editable.value = '原始标题'

    const row = document.createElement('div')
    row.tabIndex = 0
    const changes: string[] = []
    editable.addEventListener('change', () => changes.push(editable.value))

    const render = (editing: boolean) => {
      row.replaceChildren(...(editing ? [editable] : [document.createTextNode('原始标题')]))
    }
    render(false)
    const item = document.createElement('web-ui-dropdown-item')
    item.textContent = '重命名'
    menu.append(row, item)
    document.body.append(menu, editable)
    await menu.updateComplete

    row.focus()
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, clientX: 60, clientY: 60 }))
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()
    expect(menu.isOpen).toBe(true)

    // 与 interweave 的 handleStartRename 同构：先建编辑态、微任务里 select()，再自己 close()。
    item.addEventListener('click', () => {
      render(true)
      void Promise.resolve().then(() => editable.select())
      menu.close()
    })
    // MutationObserver：观测 scrim 的 open 属性变化（出顶层的可观测瞬间）
    let recordedState: { modal: boolean; isConnected: boolean } | undefined
    const scrim = document.querySelector<HTMLDialogElement>('dialog[data-wui-menu-scrim]')
    if (scrim) {
      const observer = new MutationObserver(_mutations => {
        // 属性变化触发时，无条件记录当前状态，不判断谓词
        recordedState = {
          modal: scrim.matches(':modal'),
          isConnected: scrim.isConnected
        }
        observer.disconnect()
      })
      observer.observe(scrim, {
        attributes: true,
        attributeFilter: ['open'],
        subtree: true
        // 只观察 open 属性：子树里的增删不是本用例的信号，观察它会让无关 DOM 变更提前触发记录
      })
    }
    await userEvent.click(item)
    // 等待 observer 记录到状态（出顶层瞬间），而不是等固定帧数
    await pollUntil(() => recordedState !== undefined, 'Expected the menu scrim to leave the top layer')

    // 断言使用记录在出顶层瞬间的 recordedState，而不是即时的 querySelector
    // recordedState.modal 在 observer 触发的时刻：出顶层后应为 false
    expect(recordedState!.modal).toBe(false)
    // recordedState.isConnected 在 observer 触发的时刻：出顶层后 scrim 仍在 DOM 里
    expect(recordedState!.isConnected).toBe(true)
    // 焦点仍要在 menu 里、编辑态刚建起的那一刻就已经落到 textarea 上：出顶层必须早于退场结束。
    // 这是持续状态，等 observer 记录完成后直接查活值即可
    expect(document.activeElement, 'menu item 激活后 scrim 应立刻出顶层').toBe(editable)
    expect(editable.shadowRoot?.activeElement?.tagName).toBe('TEXTAREA')

    await waitForItemsReturned(menu, 1)
    await waitForFrame()

    // 退场结束也不能把焦点拽回去：那会把编辑器 blur 掉，触发未改动标题的提交。
    expect(document.activeElement).toBe(editable)
    expect(editable.shadowRoot?.activeElement?.tagName).toBe('TEXTAREA')
    expect(changes).toEqual([])
    expect(editable.value).toBe('原始标题')
  })

  /*
   * 关闭来源决定 scrim 何时出顶层，这层区分必须有测试守着。
   *
   * menu item 激活：立刻出顶层（`close()` 里的 `_releaseScrimModality`）。理由见 index.ts
   * 的 `close()` —— 此刻焦点还在 menu 里，UA 的归还能落在 opener 上；等退场结束就晚了。
   *
   * 其余关闭（Escape / 点 scrim / 程序式）：保留 dialog 默认效果，scrim 在退场结束前
   * 一直是 `:modal`，下层保持不可命中。
   *
   * 变异验证：把区分抹掉（所有关闭都提前出顶层）后，context-menu 的 95 条用例全绿，
   * 一条都不会红。所以没有这条，下一个人很容易把「提前出顶层」推广到所有路径，
   * 把点击穿透的窗口扩大到每一种关闭方式。
   */
  it('menu item 点击立刻让 scrim 出顶层，Escape 则撑到退场结束', async () => {
    const itemMenu = document.createElement('web-ui-context-menu')
    itemMenu.innerHTML = '<web-ui-dropdown-item>Open</web-ui-dropdown-item>'
    document.body.append(itemMenu)
    await itemMenu.updateComplete

    itemMenu.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, clientX: 60, clientY: 60 }))
    await itemMenu.updateComplete
    await waitForMenuFocus()
    const itemScrim = document.querySelector<HTMLDialogElement>('dialog[data-wui-menu-scrim]')
    expect(itemScrim?.matches(':modal')).toBe(true)

    query<HTMLElement>(getMenuPanels('Context menu')[0], 'web-ui-dropdown-item').click()
    // close() 在同一次调用里同步决定是否提前出顶层；用 updateComplete 而不是 waitForFrame，
    // 避免高负载 CI 上单帧耗时跨过整个退场动画导致 scrim 已摘除的假红。
    await itemMenu.updateComplete
    expect(itemScrim?.matches(':modal'), 'menu item 点击后 scrim 应立刻出顶层').toBe(false)
    // 出顶层不等于摘除：panel 还要走完退场动画，否则视觉上会「啪」地消失。
    expect(itemScrim?.isConnected).toBe(true)
    await waitForItemsReturned(itemMenu, 1)
    expect(itemScrim?.isConnected).toBe(false)

    const escMenu = document.createElement('web-ui-context-menu')
    escMenu.innerHTML = '<web-ui-dropdown-item>Open</web-ui-dropdown-item>'
    document.body.append(escMenu)
    await escMenu.updateComplete

    escMenu.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, clientX: 60, clientY: 60 }))
    await escMenu.updateComplete
    await waitForMenuFocus()
    const escScrim = document.querySelector<HTMLDialogElement>('dialog[data-wui-menu-scrim]')
    expect(escScrim?.matches(':modal')).toBe(true)

    dispatchEscape()
    await escMenu.updateComplete
    expect(escScrim?.matches(':modal'), 'Escape 关闭应保留 dialog 默认效果，撑到退场结束').toBe(true)
    await waitForItemsReturned(escMenu, 1)
    expect(escScrim?.isConnected).toBe(false)
  })

  /*
   * 「menu item 激活」的作用域必须精确等于那一次派发。
   *
   * 勾选型条目（README 的 `stopPropagation()` 用法）点了之后 menu 留着，于是「这一次的激活」
   * 没有被任何关闭消费掉。若实现把它记成一个留到会话结束的布尔标志，接下来每一次关闭——
   * 这里的 Escape——都会被误判成 menu item 激活而提前出顶层，「点外面 / Escape / 程序式关闭不抢
   * 焦点、撑到退场结束」的承诺整个失效。所以这条守的是**划界**，与上一条守的**判定**是两件事。
   *
   * 变异验证：把划界放宽成「只要记过就算」（`_isDispatchingMenuItemActivation` 恒为 true），
   * 本条红；把划界收得太紧（标志在捕获阶段就作废），上面那条「编辑器仍拿到焦点」红。
   * 两条一起才夹住这个实现。
   */
  it('勾 option stopPropagation 之后 menu 仍开着，随后的 Escape 仍撑到退场结束', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = '<web-ui-dropdown-item>选择资源</web-ui-dropdown-item>'
    document.body.append(menu)
    await menu.updateComplete

    menu.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, clientX: 60, clientY: 60 }))
    await menu.updateComplete
    await waitForMenuFocus()

    // 与 interweave 的勾选型条目同构：条目自己吞掉冒泡，panel 收不到，menu 不关。
    const item = query<HTMLElement>(getMenuPanels('Context menu')[0], 'web-ui-dropdown-item')
    item.addEventListener('click', event => event.stopPropagation())
    await userEvent.click(item)
    await waitForFrame()
    expect(menu.isOpen, 'stopPropagation 的条目不该关闭 menu').toBe(true)

    const scrim = document.querySelector<HTMLDialogElement>('dialog[data-wui-menu-scrim]')
    expect(scrim?.matches(':modal'), 'menu 还开着，scrim 仍在 top layer').toBe(true)

    dispatchEscape()
    await menu.updateComplete
    expect(menu.isOpen).toBe(false)
    expect(scrim?.matches(':modal'), '那一次点击不得让随后的 Escape 也提前出顶层').toBe(true)
    await waitForItemsReturned(menu, 1)
    expect(scrim?.isConnected).toBe(false)
  })

  /*
   * 行为面：menu 打开时，下层目标既收不到命中，也收不到那次 click。
   *
   * 断言分两段，缺一不可：
   *
   * 1. **命中测试**：在 checkbox 中心做 elementFromPoint，必须解析到 scrim 而不是 checkbox。
   *    这一段是「收不到命中」的直接证据；只断言「menu 关了」无法区分「被 scrim 挡住」与
   *    「关掉了但事件照样穿透」。scrim 在 light DOM（document.body 下），不在 shadow 内，
   *    因此这里用 document 级查询即可。
   * 2. **行为**：点 scrim 后 menu 关闭，而 checkbox 的 click 计数保持 0、checked 保持 false。
   */
  it('点 scrim 关闭 menu，且下层 checkbox 既不被命中也不收到 click', async () => {
    const menu = document.createElement('web-ui-context-menu')
    const row = document.createElement('div')
    const checkbox = document.createElement('web-ui-checkbox')
    checkbox.textContent = '选择资源'
    checkbox.addEventListener('click', event => event.stopPropagation())
    row.append(checkbox)
    menu.append(row, document.createElement('web-ui-dropdown-item'))
    menu.querySelector('web-ui-dropdown-item')!.textContent = 'Select'
    document.body.append(menu)
    await menu.updateComplete

    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, clientX: 100, clientY: 100 }))
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()
    expect(menu.isOpen).toBe(true)

    let checkboxClicks = 0
    checkbox.addEventListener('click', () => checkboxClicks++)

    const scrim = document.querySelector<HTMLDialogElement>('dialog[data-wui-menu-scrim]')
    expect(scrim).toBeTruthy()

    // scrim 必须真的处于 top layer：`:modal` 只在 showModal() 真正生效时匹配。
    // jsdom 不实现 `:modal`（theme.spec 那边只能断言 open），这条断言是它在真实
    // 浏览器里唯一的落点 —— 「挂了个 dialog 元素」不等于「模态生效」。
    expect(scrim!.matches(':modal')).toBe(true)

    // ::backdrop 必须纯透明。它是独立伪元素、**不继承**元素的 background：只把 scrim
    // 自己的 background 清成 transparent 挡不住它，`showModal()` 一开 UA 照样画默认的
    // `rgba(0, 0, 0, 0.1)`。真机症状是「menu 一打开整页灰一层」，而元素级检查全部干净 ——
    // 那层颜色不在元素上，所以这里只能直接问伪元素。
    // jsdom 没有 ::backdrop，这条只能落在 browser spec。
    const backdrop = getComputedStyle(scrim as Element, '::backdrop')
    expect(backdrop.backgroundColor).toBe('rgba(0, 0, 0, 0)')

    // (1) 命中测试：checkbox 所在位置被 scrim 占据。
    const rect = checkbox.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    expect(document.elementFromPoint(cx, cy)).toBe(scrim)

    // (2) 行为：点 scrim 只关 menu，下层目标零激活。
    scrim!.click()
    await menu.updateComplete
    await waitForFrame()

    expect(menu.isOpen).toBe(false)
    expect(checkboxClicks).toBe(0)
    expect(checkbox.checked).toBe(false)
  })

  it('menu panel 内嵌套子 overlay 的 wheel 不被父 menu 抑制', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = `
      <web-ui-dropdown-item>
        Actions
        <web-ui-popover portal>
          <button slot="trigger">Nested</button>
          <div>Nested panel</div>
        </web-ui-popover>
      </web-ui-dropdown-item>
    `
    document.body.append(menu)
    await menu.updateComplete

    menu.openAt(100, 100)
    await menu.updateComplete
    await waitForFrame()

    const nested = getMenuContent().querySelector<WebUiPopover>('web-ui-popover')
    expect(nested).toBeTruthy()
    nested!.show()
    await nested!.updateComplete
    await waitForFrame()

    const nestedPanel = getPortalPanels('dialog').find(panel => panel.textContent?.includes('Nested panel'))
    expect(nestedPanel).toBeTruthy()
    const wheel = new WheelEvent('wheel', { bubbles: true, composed: true, cancelable: true })
    expect(nestedPanel).toBeTruthy()
    nestedPanel!.dispatchEvent(wheel)

    expect(wheel.defaultPrevented).toBe(false)
    expect(menu.isOpen).toBe(true)
  })

  it('重定位打开后，宿主重建的嵌套子项重新隐藏（不叠加一级 menu）', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = SUBMENU
    document.body.append(menu)
    await menu.updateComplete

    menu.openAt(100, 100)
    await menu.updateComplete
    await waitForFrame()

    const parentItem = getMenus()[0]?.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')
    if (!parentItem) throw new Error('Expected a submenu parent item')
    parentItem.replaceChildren()
    const fresh = document.createElement('web-ui-dropdown-item')
    fresh.textContent = 'DOCX'
    parentItem.appendChild(fresh)

    menu.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, clientX: 200, clientY: 200 }))
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    const nested = parentItem.querySelector('web-ui-dropdown-item')!
    expect(nested.getAttribute('slot')).toBe('context-menu-hidden')
  })

  it('无重定位的宿主重建嵌套子项，观察者刷新后不再可见叠加', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = SUBMENU
    document.body.append(menu)
    await menu.updateComplete

    menu.openAt(100, 100)
    await menu.updateComplete
    await waitForFrame()

    const parentItem = getMenus()[0]?.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')
    if (!parentItem) throw new Error('Expected a submenu parent item')

    parentItem.replaceChildren()
    const fresh = document.createElement('web-ui-dropdown-item')
    fresh.textContent = 'DOCX'
    parentItem.appendChild(fresh)

    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    expect(menu.isOpen).toBe(true)
    expect(fresh.getAttribute('slot')).toBe('context-menu-hidden')
  })

  it('menu 保持打开时重定位，移除 stale 子树并保持框架新子树顺序', async () => {
    const menu = document.createElement('web-ui-context-menu')
    const validItems =
      '<web-ui-dropdown-item>预览</web-ui-dropdown-item><web-ui-dropdown-item submenu>打开方式<web-ui-dropdown-item>Safari</web-ui-dropdown-item></web-ui-dropdown-item><web-ui-dropdown-item>删除</web-ui-dropdown-item>'
    const brokenItems =
      '<web-ui-dropdown-item>找回资源</web-ui-dropdown-item><web-ui-dropdown-item>删除</web-ui-dropdown-item>'
    menu.innerHTML = validItems
    document.body.append(menu)
    await menu.updateComplete

    const getContent = () => getMenuPanels('Context menu')[0]!
    // 模拟框架 keyed 更新的移除侧：portal 内旧项被 removeChild、宿主子树整体替换。
    // 插入侧由框架锚点所在容器决定：旧元素在 portal 才插 portal，mount 期锚点仍在
    // 宿主的分支则插宿主；本测试放回宿主由 reconcile 搬运，直插 portal 的路径由
    // 「v-if 翻转式替换」用例覆盖。
    const setItems = (html: string) => {
      const content = getContent()
      for (const item of getMenuChildren(content)) item.remove()
      menu.replaceChildren()
      menu.append(...new DOMParser().parseFromString(html, 'text/html').body.children)
    }
    // panel 扁平顺序断言需排除嵌套 submenu 子项（否则 PDF 会被重复计入），
    // 公开 querySelectorAll('web-ui-dropdown-item') 不等价，故保留 getMenuChildren。
    const getPortalItemText = () =>
      getMenuChildren(getMenuPanels('Context menu')[0]!).map(item => item.textContent?.trim())

    menu.openAt(100, 100)
    await menu.updateComplete
    await waitForMenuItemsReconciled(menu)
    expect(getPortalItemText()).toEqual(['预览', '打开方式Safari', '删除'])

    setItems(brokenItems)
    await menu.updateComplete
    menu.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, clientX: 200, clientY: 200 }))
    await menu.updateComplete
    await waitForMenuItemsReconciled(menu)
    expect(getPortalItemText()).toEqual(['找回资源', '删除'])

    setItems(validItems)
    await menu.updateComplete
    menu.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, clientX: 300, clientY: 300 }))
    await menu.updateComplete
    await waitForMenuItemsReconciled(menu)
    expect(getPortalItemText()).toEqual(['预览', '打开方式Safari', '删除'])
  })

  it('portal 顺序稳定时不再触发 childList mutation', async () => {
    // 无抖动契约：稳态下 portal 不产生任何 DOM 变更，防止 marker 繁殖活锁；
    // MutationRecord 是该契约（"无 childList 变更"）的唯一可观察面，故作为有据例外保留。
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML =
      '<web-ui-dropdown-item>预览</web-ui-dropdown-item><web-ui-dropdown-item>打开方式</web-ui-dropdown-item><web-ui-dropdown-item>删除</web-ui-dropdown-item>'
    document.body.append(menu)
    await menu.updateComplete

    menu.openAt(100, 100)
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    // 记录必须累加在回调里：`takeRecords()` 取的是「已排队但还没派发」的那份，
    // 而回调在微任务检查点就被调用、队列随即排空——回调体为空时它**恒返回空数组**，
    // 于是「无 childList 变更」这条守卫永远成立，看着完整却量不到任何东西。
    // 实测：往被观察子树里真的插拔一个节点，这条守卫照样绿。
    const records: MutationRecord[] = []
    const observer = new MutationObserver(mutations => records.push(...mutations))
    observer.observe(getMenus()[0]!, { childList: true, subtree: true })
    await waitForObserverRefresh()
    expect(records).toHaveLength(0)

    await waitForFrame()
    await waitForFrame()
    await waitForFrame()
    expect(records).toHaveLength(0)
    observer.disconnect()
  })

  it('框架移除部分 menu item 后，prune 失效锚点并保持剩余顺序', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML =
      '<web-ui-dropdown-item>预览</web-ui-dropdown-item><web-ui-dropdown-item>打开方式</web-ui-dropdown-item><web-ui-dropdown-item>删除</web-ui-dropdown-item>'
    document.body.append(menu)
    await menu.updateComplete

    menu.openAt(100, 100)
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    const content = getMenuContent()
    const [, openWith] = Array.from(content.querySelectorAll('web-ui-dropdown-item'))
    openWith.remove()
    await waitForObserverRefresh()

    expect(Array.from(content.querySelectorAll('web-ui-dropdown-item')).map(item => item.textContent?.trim())).toEqual([
      '预览',
      '删除'
    ])

    // prune 的可观察后果：关闭后宿主项集合与顺序 == 期望（而非断言内部 marker 计数）
    menu.close()
    await menu.updateComplete
    await waitForItemsReturned(menu, 2)
    expect(Array.from(menu.querySelectorAll('web-ui-dropdown-item')).map(item => item.textContent?.trim())).toEqual([
      '预览',
      '删除'
    ])
  })

  it('框架直接移除单项后关闭，重开 menu item 完整无重复', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML =
      '<web-ui-dropdown-item>预览</web-ui-dropdown-item><web-ui-dropdown-item>打开方式</web-ui-dropdown-item><web-ui-dropdown-item>删除</web-ui-dropdown-item>'
    document.body.append(menu)
    await menu.updateComplete

    menu.openAt(100, 100)
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    const [, openWith] = Array.from(getMenuContent().querySelectorAll('web-ui-dropdown-item'))
    openWith.remove()
    menu.close()
    await menu.updateComplete
    await waitForObserverRefresh()
    await waitForItemsReturned(menu, 2)

    expect(menu.isOpen).toBe(false)
    expect(Array.from(menu.querySelectorAll('web-ui-dropdown-item')).map(item => item.textContent?.trim())).toEqual([
      '预览',
      '删除'
    ])

    // 孤儿 marker 的真实症状是下次打开时条目重复/丢失：重开后断言无重复且顺序正确
    menu.openAt(100, 100)
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()
    const reopened = Array.from(getMenuContent().querySelectorAll('web-ui-dropdown-item')).map(item =>
      item.textContent?.trim()
    )
    expect(reopened).toEqual(['预览', '删除'])
    expect(new Set(reopened).size).toBe(reopened.length)
  })

  it('v-if 翻转式替换 portal 内项后重定位，menu 完整且重开后顺序正确', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML =
      '<web-ui-dropdown-item>预览</web-ui-dropdown-item><web-ui-dropdown-item>打开方式</web-ui-dropdown-item><web-ui-dropdown-item>删除</web-ui-dropdown-item>'
    document.body.append(menu)
    await menu.updateComplete

    menu.openAt(100, 100)
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    // 模拟 Vue v-if 翻转：在 portal 内把「预览」卸载为注释锚点并就地插入新项
    const content = getMenuContent()
    const [preview] = Array.from(content.querySelectorAll('web-ui-dropdown-item'))
    const fresh = document.createElement('web-ui-dropdown-item')
    fresh.textContent = '找回资源'
    preview.replaceWith(document.createComment('v-if'), fresh)
    await waitForObserverRefresh()

    expect(Array.from(content.querySelectorAll('web-ui-dropdown-item')).map(item => item.textContent?.trim())).toEqual([
      '找回资源',
      '打开方式',
      '删除'
    ])

    menu.close()
    await menu.updateComplete
    await waitForItemsReturned(menu, 3)

    // 关闭后宿主项集合 == 期望（替代原 marker 计数 / 锚点残留断言）
    expect(Array.from(menu.querySelectorAll('web-ui-dropdown-item')).map(item => item.textContent?.trim())).toEqual([
      '找回资源',
      '打开方式',
      '删除'
    ])

    menu.openAt(200, 200)
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()
    const reopened = Array.from(getMenuContent().querySelectorAll('web-ui-dropdown-item')).map(item =>
      item.textContent?.trim()
    )
    expect(reopened).toEqual(['找回资源', '打开方式', '删除'])
  })

  it('框架直接向 portal 插入带 submenu 的项，刷新后纳入托管且嵌套隐藏', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = '<web-ui-dropdown-item>编辑</web-ui-dropdown-item>'
    document.body.append(menu)
    await menu.updateComplete

    menu.openAt(100, 100)
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    // 绕过宿主直接向 portal 插入带嵌套子项的 submenu 父项（新节点无隐藏 slot）。
    // 组件监听的是 items 所在的内容区（既有 item 的父容器），需插入该容器而非 panel 自身，
    // 否则嵌套子项不会被 reconcile 纳入托管、也不会被 hideNestedMenuChildren 隐藏。
    const content = getMenuContent()
    const itemsContainer = content.querySelector('web-ui-dropdown-item')?.parentElement ?? content
    const fresh = document.createElement('web-ui-dropdown-item')
    fresh.setAttribute('submenu', '')
    fresh.textContent = '导出'
    const nested = document.createElement('web-ui-dropdown-item')
    nested.textContent = 'PDF'
    fresh.appendChild(nested)
    itemsContainer.appendChild(fresh)
    await waitForObserverRefresh()
    await waitForObserverRefresh()

    expect(menu.isOpen).toBe(true)
    // panel 内条目顺序（含嵌套 submenu 父项的拼接文本）；getMenuChildren 不递归进 submenu 子项，
    // 与公开 querySelectorAll('web-ui-dropdown-item') 不等价，故保留内部定位器表达扁平顺序。
    expect(getMenuChildren(content).map(item => item.textContent?.trim())).toEqual(['编辑', '导出PDF'])
    // 嵌套子项必须被投影出去，否则它会与父项一起出现在根 menu 里（多出一层）。
    expect(nested.getAttribute('slot')).toBe('context-menu-hidden')
  })

  it('键盘打开后，submenu 在退出中重新打开仍可用', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = SUBMENU
    document.body.append(menu)
    await menu.updateComplete

    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, composed: true }))
    await menu.updateComplete
    await waitForFrame()

    const rootPanel = getMenuPanels('Context menu')[0]
    expect(menu.isOpen).toBe(true)
    expect(rootPanel).toBeTruthy()
    expect(rootPanel?.getAttribute('role')).toBe('menu')
    expect(rootPanel?.getAttribute('aria-label')).toBe('Context menu')
    expect(rootPanel?.hasAttribute('hidden')).toBe(false)

    await waitForFrame()

    const parentItem = getMenus()[0]?.querySelector<WebUiDropdownItem>('web-ui-dropdown-item') ?? null
    expect(parentItem).not.toBeNull()
    parentItem!.click()
    await waitForFrame()
    await waitForFrame()

    expect(menu.isOpen).toBe(true)
    expect(getMenus()).toHaveLength(2)
    expect(getMenus()[1]?.textContent).toContain('PDF')

    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }))
    parentItem!.click()
    await waitForFrame()

    expect(getMenus()).toHaveLength(2)
    expect(getMenus()[1]?.hasAttribute('hidden')).toBe(false)
    expect(getMenus()[1]?.textContent).toContain('PDF')
  })

  /*
   * 退场被打断时 `_closeMenuAfterPresence` 会在 `hideOverlayPresence` 返回 false 后提前
   * 退出，`_menu` 因此仍在，而关闭分支已经撤了 handle。重开必须补 claim：否则 menu 可见却无登记，
   * Escape 关不掉它，且每次 document click（含 panel 内部）都会被判成外部点击而关闭 menu。
   */
  it('退场中重开后仍保持登记：panel 内点击不关闭，Escape 仍可关闭', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = '<web-ui-dropdown-item>Open</web-ui-dropdown-item>'
    document.body.append(menu)
    await menu.updateComplete

    menu.openAt(20, 20)
    await menu.updateComplete
    await waitForFrame()
    const panel = getMenuContent()

    dispatchEscape()
    await menu.updateComplete
    await waitForFrame()
    expect(menu.isOpen).toBe(false)

    menu.openAt(40, 40)
    await menu.updateComplete
    await waitForFrame()
    await menu.updateComplete
    expect(getMenuContent()).toBe(panel)
    expect(menu.isOpen).toBe(true)

    panel.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await menu.updateComplete
    expect(menu.isOpen).toBe(true)

    dispatchEscape()
    await menu.updateComplete
    expect(menu.isOpen).toBe(false)
  })

  /*
   * 根层在退场窗口内重新 claim 时，收尾栈里的 submenu panel 仍在 DOM 里、仍然可见，但已经
   * 离开 `_activeSubmenus`。它必须在**取回之前与之后**都被挂回新会话的子树，否则会被
   * 判成 panel 外 —— 点它内部就关掉整张 menu（base 的登记树直到 dispose 才注销，故属回归）。
   *
   * 两个 panel 的 transition 都钉长：根 panel 撑开「重开窗口」，submenu panel 让 closing 栈条目
   * 不被提前 dispose —— 否则 take 走的是新建分支（自带 adopt），覆盖不到这个窗口。
   */
  it('退场窗口内重开后，收尾中的 submenu panel 在取回前后都不可被当成 panel 外', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = SUBMENU
    document.body.append(menu)
    await menu.updateComplete

    menu.openAt(20, 20)
    await menu.updateComplete
    await waitForFrame()
    const rootPanel = getMenus()[0]!
    rootPanel.style.transition = 'opacity 5s'

    const parentItem = rootPanel.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')!
    parentItem.click()
    await waitForFrame()
    await waitForFrame()
    expect(getMenus()).toHaveLength(2)
    const submenuPanel = getMenus()[1]!
    submenuPanel.style.transition = 'opacity 5s'

    // 第一次 Escape 让 submenu 进 closing 栈，第二次关闭根 menu（handle 随之撤销）。
    dispatchEscape()
    await waitForFrame()
    dispatchEscape()
    await menu.updateComplete
    await waitForFrame()

    // 退场窗口内重开：根 handle 换代。
    menu.openAt(40, 40)
    await menu.updateComplete
    await waitForFrame()
    await menu.updateComplete
    expect(getMenus()[0]).toBe(rootPanel)
    expect(menu.isOpen).toBe(true)
    expect(submenuPanel.hidden).toBe(false)

    submenuPanel.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await menu.updateComplete
    expect(menu.isOpen).toBe(true)

    // 取回之后：同一断言再次成立（`_openSubmenu` 的 take 分支必须补 adopt）。
    parentItem.click()
    await waitForFrame()
    await waitForFrame()
    expect(menu.isOpen).toBe(true)
    expect(getMenus()[1]).toBeTruthy()
    getMenus()[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await menu.updateComplete
    expect(menu.isOpen).toBe(true)
  })

  it('退场中的 submenu 被重新取回并再次关闭后，释放台账与 overlay 子树均无句柄泄漏', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = SUBMENU
    document.body.append(menu)
    await menu.updateComplete

    menu.openAt(20, 20)
    await menu.updateComplete
    await waitForFrame()
    const rootPanel = getMenus()[0]!

    const parentItem = rootPanel.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')!
    parentItem.click()
    await waitForFrame()
    await waitForFrame()
    expect(getMenus()).toHaveLength(2)
    const submenuPanel = getMenus()[1]!
    submenuPanel.style.transition = 'opacity 5s'

    // 1. 子菜单进入 closing 栈，但在退场完成前被重新取回（走 closingSubmenu 复用分支）。
    dispatchEscape()
    await waitForFrame()
    submenuPanel.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true }))
    await menu.updateComplete
    expect(menu.isOpen, 'closing 中的 submenu 仍应归属根 overlay 子树').toBe(true)

    parentItem.click()
    await waitForFrame()
    await waitForFrame()
    expect(getMenus()).toHaveLength(2)
    expect(getMenus()[1]).toBe(submenuPanel)
    submenuPanel.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true }))
    await menu.updateComplete
    expect(menu.isOpen, '取回后的 submenu 应继续归属根 overlay 子树').toBe(true)

    // 2. 再次关闭子菜单并让退场完成：submenu 彻底移出 DOM 与 overlay 子树，不留句柄泄漏。
    submenuPanel.style.transition = 'none'
    dispatchEscape()
    await waitForFrame()
    await waitForFrame()
    expect(getMenus()).toHaveLength(1)
    expect(submenuPanel.isConnected).toBe(false)

    // 3. 若旧句柄泄漏在根子树中，重新挂载的 submenuPanel 会被误判为「内部」而不关闭根菜单。
    document.body.append(submenuPanel)
    submenuPanel.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true }))
    await menu.updateComplete
    expect(menu.isOpen, '已释放的旧 submenu panel 不应再留在根 overlay 子树中').toBe(false)
    submenuPanel.remove()
  })

  it('根菜单退场窗口内重开并取回 closing submenu 后，再次关闭子菜单同样清空台账与子树', async () => {
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = SUBMENU
    document.body.append(menu)
    await menu.updateComplete

    menu.openAt(20, 20)
    await menu.updateComplete
    await waitForFrame()
    const rootPanel = getMenus()[0]!
    rootPanel.style.transition = 'opacity 5s'

    const parentItem = rootPanel.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')!
    parentItem.click()
    await waitForFrame()
    await waitForFrame()
    const submenuPanel = getMenus()[1]!
    submenuPanel.style.transition = 'opacity 5s'

    // 子菜单进 closing 栈，随后根菜单进入退场并在窗口内重开（触发 claim 重挂 + take 重认领）。
    dispatchEscape()
    await waitForFrame()
    dispatchEscape()
    await menu.updateComplete
    await waitForFrame()

    menu.openAt(40, 40)
    await menu.updateComplete
    await waitForFrame()
    await menu.updateComplete
    submenuPanel.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true }))
    await menu.updateComplete
    expect(menu.isOpen, '根重开后 closing 中的 submenu 应已被重新 adopt').toBe(true)

    parentItem.click()
    await waitForFrame()
    await waitForFrame()
    expect(getMenus()).toHaveLength(2)
    expect(getMenus()[1]).toBe(submenuPanel)

    submenuPanel.style.transition = 'none'
    dispatchEscape()
    await waitForFrame()
    await waitForFrame()
    expect(getMenus()).toHaveLength(1)
    expect(submenuPanel.isConnected).toBe(false)

    document.body.append(submenuPanel)
    submenuPanel.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true }))
    await menu.updateComplete
    expect(menu.isOpen, '再次关闭子菜单后旧 panel 句柄应已彻底释放').toBe(false)
    submenuPanel.remove()
  })
})
