import '..'
import '@/components/button'
import '@/components/drawer'
import '@/components/dropdown-item'
import '@/components/popover'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'

import type { WebUiButton } from '@/components/button'
import type { WebUiDropdownItem } from '@/components/dropdown-item'
import type { WebUiPopover } from '@/components/popover'
import { getMenuPanels, getPortalPanels, pollUntil, query, queryA11y, waitForFrame } from '@/shared/test-utils'
import { setViewport } from '@/shared/test-utils/viewport'

import type { WebUiDropdown } from '..'

const SUBMENU =
  '<button slot="trigger">Menu</button><web-ui-dropdown-item submenu>Export<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item>'
const NESTED_SUBMENU =
  '<button slot="trigger">Menu</button><web-ui-dropdown-item submenu>Export<web-ui-dropdown-item submenu>File type<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item></web-ui-dropdown-item><web-ui-dropdown-item>Delete</web-ui-dropdown-item>'

const SIMPLE = '<button slot="trigger">Menu</button><web-ui-dropdown-item>Open</web-ui-dropdown-item>'
const TWO_ITEMS =
  '<button slot="trigger">Menu</button><web-ui-dropdown-item>One</web-ui-dropdown-item><web-ui-dropdown-item>Two</web-ui-dropdown-item>'

/** 打开后的根 panel menu item（panel 在 overlay 容器上，不在宿主 shadow 内）。 */
function openRootItems(): WebUiDropdownItem[] {
  return [...(getMenuPanels()[0]?.querySelectorAll<WebUiDropdownItem>('web-ui-dropdown-item') ?? [])]
}

// drawer/dialog 的入场由多帧 rAF + presence 驱动，时钟时长不可依赖；
// 轮询到确定性信号（panel 挂载 / 拆卸到位）为止，避免固定 sleep 的竞态。
// `message` 收函数是有意的：诊断里带上期待值的**当前读数**，比只说「超时了」有用。
async function waitFor(predicate: () => boolean, message: string | (() => string)): Promise<void> {
  await pollUntil(predicate, message)
}

/**
 * 等 menu panel 数量到达期待值，返回那批 panel；**断言留给用例体**。
 *
 * 为什么不能只 `await waitForFrame()` 若干次再断言：panel 的挂载与拆卸都经由 presence 链
 * （进场 rAF + 退出过渡 + `transitionend`）落定，**帧数是赌的**。赌输了的形态是
 * 「断言读到的是上一状态」——CI 上「上一个 panel 还没卸」正是这一条：
 * `expected [ <div …> ] to have a length of 1 but got 2`。
 * 「两帧读数相同」证明不了「已经就位」，同一个道理。
 *
 * 条件到不了就带读数抛错，不会静默通过。
 *
 * **它只在「数量会变」的场合比固定帧数等待更强。** `waitFor` 在第一次
 * `await waitForFrame()` **之前**就检查条件，所以条件在 t0 已成立时本函数只让出一帧——
 * 比固定帧数等待的两帧（或四帧）**少**。因此适用面是「等数量到达 N」，不是「给后续断言多留
 * 沉降时间」：数量在 t0 就已经等于 N 的地方，轮询是空转，应当保留固定帧数等待。
 * 三处这样的点见本文件里带「同帧卸载」「收尾栈」注释的那几条。
 *
 * **断言不放在这里**是刻意的：本仓门禁 `vitest/expect-expect` 只看**语法上有无
 * `expect(...)`**（见 `shared/test-utils/index.ts` 里 `contractEvent` 那段说明），
 * 断言若只存在于 helper 内部，那条用例会变成门禁眼里的「零断言空过」。所以每个调用点
 * 仍然逐字保留 `expect(panels).toHaveLength(n)`。
 *
 * 只用于「等它变成 N」的正向与过渡性断言。**否定断言不适用**——见本文件末尾 dialog 用例
 * 里那条：panel「本就不该」出现在普通 overlay 容器里，等它只会把快速失败变成 1s 超时。
 */
async function waitForMenuPanels(count: number): Promise<HTMLElement[]> {
  await waitFor(
    () => getMenuPanels().length === count,
    () => `menu panel 数量未到达 ${count}（最新读到 ${getMenuPanels().length} 个）`
  )
  await waitForFrame()
  return getMenuPanels()
}

/** 焦点落点：panel 挂在 overlay root 的 shadow 里，文档级 activeElement 会重定位到那个 root。 */
const focusedControl = (host: HTMLElement): HTMLElement | null => queryA11y<HTMLElement>(host, '[role="menuitem"]')

/** 一项当前的底色读数：高亮的有无用「与未被聚焦那一项是否同底」判，不写死色值。 */
const bgOf = (host: HTMLElement): string => getComputedStyle(focusedControl(host)!).backgroundColor

/*
 * 游标位置跨用例、跨文件继承，且并行的浏览器文件共用同一个真实游标。它若压在 panel 上，
 * Chromium 会补发 hover 底色，把「未被聚焦那一项」这枚 Idle 参照污染成高亮同档——
 * 参照一坏，整条相对判据就失去意义。底色读数前先把指针停到 panel 之外。
 */
async function parkPointer(): Promise<void> {
  const park = document.createElement('div')
  park.style.cssText = 'position:fixed;right:0;bottom:0;width:8px;height:8px'
  document.body.append(park)
  await page.elementLocator(park).hover()
  await waitForFrame()
}

function createDropdown(innerHTML: string): WebUiDropdown {
  const menu = document.createElement('web-ui-dropdown')
  menu.innerHTML = innerHTML
  document.body.append(menu)
  return menu
}

/** 指针点击合成的 click 带 detail>=1；键盘 Enter/Space 激活的 click 带 detail===0。 */
const clickEvent = (detail: number): MouseEvent => new MouseEvent('click', { bubbles: true, composed: true, detail })

/** 打开后的根 panel 条目；panel 尚未挂载时抛错，而不是静默返回空数组让断言失去意义。 */
function requireRootItem(): HTMLElement {
  const item = getMenuPanels()[0]?.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')
  if (!item) throw new Error('根 menu panel 未挂载或没有 menu item')
  return item
}

/** 指定 panel 内的条目；panel 或条目缺失时抛错，标出是哪一层没到位。 */
function requireItemIn(panel: HTMLElement | undefined, label: string): HTMLElement {
  const item = panel?.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')
  if (!item) throw new Error(`${label}panel 未挂载或没有 menu item`)
  return item
}

/** 指定 menu item 文本；精确匹配，避免把 submenu 的后代误当成同级项。 */
function requireItemByText(panel: HTMLElement | undefined, text: string): HTMLElement {
  const item = [...(panel?.querySelectorAll<WebUiDropdownItem>('web-ui-dropdown-item') ?? [])].find(
    candidate => candidate.textContent?.trim() === text
  )
  if (!item) throw new Error(`找不到文本为「${text}」的 menu item`)
  return item
}

afterEach(() => document.body.replaceChildren())

describe('WebUiDropdown 组件（浏览器）', () => {
  it('菜单项迁入 portal 后保留宿主的尺寸变量', async () => {
    const menu = createDropdown(SIMPLE)
    menu.style.setProperty('--wui-dropdown-item-height', '44px')
    await menu.updateComplete
    menu.querySelector<HTMLElement>('[slot="trigger"]')!.click()
    await waitFor(() => openRootItems().length === 1, '菜单项没有迁入 portal')
    const item = openRootItems()[0]!
    await item.updateComplete
    expect(query<HTMLElement>(item.shadowRoot, '.item-inner').offsetHeight).toBe(44)
  })

  it('默认菜单项高度对齐 --wui-control-size（36px），面板圆角同心对齐（22px），并转发 --wui-control-size', async () => {
    const menu = createDropdown(SIMPLE)
    await menu.updateComplete
    menu.querySelector<HTMLElement>('[slot="trigger"]')!.click()
    const [panel] = await waitForMenuPanels(1)
    const item = openRootItems()[0]!
    await item.updateComplete
    const defaultItemHeight = query<HTMLElement>(item.shadowRoot, '.item-inner').offsetHeight
    const defaultPanelRadius = Number.parseFloat(getComputedStyle(panel!).borderRadius)
    expect(defaultItemHeight).toBeGreaterThan(0)
    expect(defaultPanelRadius).toBeGreaterThan(0)

    menu.remove()
    await waitForMenuPanels(0)
    const sized = createDropdown(SIMPLE)
    sized.style.setProperty('--wui-control-size', '40px')
    sized.style.setProperty('--wui-radius-control', '8px')
    await sized.updateComplete
    sized.querySelector<HTMLElement>('[slot="trigger"]')!.click()
    await waitFor(() => openRootItems().length === 1, 'sized 菜单项没有迁入 portal')
    const sizedItem = openRootItems()[0]!
    await sizedItem.updateComplete
    const sizedInner = query<HTMLElement>(sizedItem.shadowRoot, '.item-inner')
    expect(sizedInner.offsetHeight).toBe(40)
    expect(getComputedStyle(sizedInner).borderRadius).toBe('8px')

    sized.remove()
    await waitForMenuPanels(0)
    const overridden = createDropdown(SIMPLE)
    overridden.style.setProperty('--wui-control-size', '40px')
    overridden.style.setProperty('--wui-menu-item-height', '44px')
    await overridden.updateComplete
    overridden.querySelector<HTMLElement>('[slot="trigger"]')!.click()
    await waitFor(() => openRootItems().length === 1, 'overridden 菜单项没有迁入 portal')
    const overriddenItem = openRootItems()[0]!
    await overriddenItem.updateComplete
    expect(query<HTMLElement>(overriddenItem.shadowRoot, '.item-inner').offsetHeight).toBe(44)
  })

  it('直接设置 open 时根 menu 就位且带 menu 语义', async () => {
    const menu = createDropdown(SIMPLE)
    await menu.updateComplete

    menu.open = true
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    expect(menu.open).toBe(true)
    const panels = await waitForMenuPanels(1)
    expect(panels).toHaveLength(1)
    expect(panels[0]?.getAttribute('role')).toBe('menu')
    expect(panels[0]?.textContent).toContain('Open')
  })

  /*
   * menu 打开后焦点落在首项上，但指针点击不该让 focus ring 亮起来——那会让「点开 menu」
   * 看起来像键盘导航。判定用 `:focus-visible` 匹配与「和未被聚焦的那一项同不同底」这一
   * 关系，不读抑制标记，也不把某档高亮的 rgb 字面量钉进用例。
   *
   * 合成的 click 不更新 Chromium 的模态启发式，程序化 focus 仍匹配 :focus-visible ——
   * 与 WKWebView 实际出问题的渲染条件同构，所以高亮的有无只可能由抑制逻辑决定。
   */
  it('指针点击打开时首项抑制 focus-visible 高亮，方向键后恢复', async () => {
    await parkPointer()
    const menu = createDropdown(TWO_ITEMS)
    await menu.updateComplete

    query<HTMLButtonElement>(menu, 'button').dispatchEvent(clickEvent(1))
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    const items = openRootItems()
    expect(items[0]?.shadowRoot?.activeElement).toBe(focusedControl(items[0]!))
    expect(focusedControl(items[0]!)?.matches(':focus-visible')).toBe(true)
    // 未被聚焦的项始终是「Idle 底色」这一参照；抑制态与它同底 = 没有高亮。
    const idle = bgOf(items[1]!)
    expect(bgOf(items[0]!), '指针打开的首项不该带上高亮').toBe(idle)

    await userEvent.keyboard('{ArrowDown}')
    await waitForFrame()

    expect(items[1]?.shadowRoot?.activeElement).toBe(focusedControl(items[1]!))
    const highlighted = bgOf(items[1]!)
    expect(highlighted, '键盘走到的那一项应带上高亮').not.toBe(idle)

    await userEvent.keyboard('{ArrowUp}')
    await waitForFrame()

    expect(items[0]?.shadowRoot?.activeElement).toBe(focusedControl(items[0]!))
    expect(bgOf(items[0]!), '键盘走回首项后仍是同一档高亮').toBe(highlighted)
  })

  it('键盘激活打开时首项保留 focus-visible 高亮', async () => {
    await parkPointer()
    const menu = createDropdown(TWO_ITEMS)
    await menu.updateComplete

    query<HTMLButtonElement>(menu, 'button').dispatchEvent(clickEvent(0))
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    const items = openRootItems()
    expect(items[0]?.shadowRoot?.activeElement).toBe(focusedControl(items[0]!))
    expect(focusedControl(items[0]!)?.matches(':focus-visible')).toBe(true)
    expect(bgOf(items[0]!), '键盘打开的首项应带上高亮').not.toBe(bgOf(items[1]!))
  })

  it('Escape 关闭后将焦点交还 shadow trigger 并移除 aria-controls', async () => {
    const menu = createDropdown(
      '<web-ui-button slot="trigger">Menu</web-ui-button><web-ui-dropdown-item>Open</web-ui-dropdown-item>'
    )
    await menu.updateComplete

    const trigger = menu.querySelector<WebUiButton>('web-ui-button')!
    await trigger.updateComplete
    const triggerButton = trigger.shadowRoot?.querySelector<HTMLButtonElement>('button')
    expect(triggerButton).toBeTruthy()

    triggerButton!.focus()
    expect(trigger.shadowRoot?.activeElement).toBe(triggerButton)

    await userEvent.keyboard('{Enter}')
    await menu.updateComplete
    const [rootPanel] = await waitForMenuPanels(1)
    expect(rootPanel).toBeDefined()
    expect(trigger.getAttribute('aria-controls')).toBe(rootPanel!.id)

    await userEvent.keyboard('{Escape}')
    await menu.updateComplete
    rootPanel!.dispatchEvent(new TransitionEvent('transitionend', { propertyName: 'opacity', bubbles: true }))
    await waitFor(() => getMenuPanels().length === 0, 'Expected the dropdown to finish closing')

    expect(getMenuPanels()).toHaveLength(0)
    expect(trigger.shadowRoot?.activeElement).toBe(triggerButton)
    expect(trigger.getAttribute('aria-controls')).toBeNull()
  })

  it('关闭时焦点在 submenu 中也交还 trigger', async () => {
    const menu = createDropdown(
      '<web-ui-button slot="trigger">Menu</web-ui-button><web-ui-dropdown-item submenu>More<web-ui-dropdown-item>Child</web-ui-dropdown-item></web-ui-dropdown-item>'
    )
    await menu.updateComplete

    const trigger = menu.querySelector<WebUiButton>('web-ui-button')!
    await trigger.updateComplete
    const triggerButton = trigger.shadowRoot?.querySelector<HTMLButtonElement>('button')
    if (!triggerButton) throw new Error('web-ui-button trigger did not render its native button')
    triggerButton.focus()
    await userEvent.keyboard('{Enter}')

    const [rootPanel] = await waitForMenuPanels(1)
    expect(rootPanel).toBeDefined()
    requireRootItem().click()
    const panels = await waitForMenuPanels(2)
    expect(panels).toHaveLength(2)

    const submenuItem = requireItemIn(panels[1], 'submenu')
    const submenuControl = focusedControl(submenuItem)
    if (!submenuControl) throw new Error('submenu item did not render a focusable menuitem')
    submenuControl.focus()
    expect(submenuItem.shadowRoot?.activeElement).toBe(submenuControl)

    menu.hide()
    await menu.updateComplete
    rootPanel!.dispatchEvent(new TransitionEvent('transitionend', { propertyName: 'opacity', bubbles: true }))
    await waitFor(() => getMenuPanels().length === 0, 'Expected the dropdown and submenu to finish closing')

    expect(getMenuPanels()).toHaveLength(0)
    expect(trigger.shadowRoot?.activeElement).toBe(triggerButton)
  })

  it('点击外部输入框关闭后保留焦点并允许输入', async () => {
    const menu = createDropdown(
      '<web-ui-button slot="trigger">Menu</web-ui-button><web-ui-dropdown-item>Open</web-ui-dropdown-item>'
    )
    await menu.updateComplete

    const trigger = menu.querySelector<WebUiButton>('web-ui-button')!
    await trigger.updateComplete
    const triggerButton = trigger.shadowRoot?.querySelector<HTMLButtonElement>('button')
    if (!triggerButton) throw new Error('web-ui-button trigger did not render its native button')
    triggerButton.focus()
    triggerButton.dispatchEvent(clickEvent(1))

    const [rootPanel] = await waitForMenuPanels(1)
    expect(rootPanel).toBeDefined()

    const input = document.createElement('input')
    Object.assign(input.style, { position: 'fixed', top: '400px', left: '400px' })
    document.body.append(input)
    input.focus()
    input.dispatchEvent(clickEvent(1))
    expect(document.activeElement).toBe(input)
    expect(menu.open).toBe(false)

    rootPanel!.dispatchEvent(new TransitionEvent('transitionend', { propertyName: 'opacity', bubbles: true }))
    await waitFor(() => getMenuPanels().length === 0, 'Expected the dropdown to finish closing')

    expect(getMenuPanels()).toHaveLength(0)
    expect(document.activeElement).toBe(input)
    await userEvent.type(input, 'hello')
    expect(input.value).toBe('hello')
  })

  it('打开另一个 dropdown 时不把焦点抢回已关闭的 trigger', async () => {
    const firstMenu = createDropdown(
      '<web-ui-button slot="trigger">First</web-ui-button><web-ui-dropdown-item>First item</web-ui-dropdown-item>'
    )
    const secondMenu = createDropdown(
      '<web-ui-button slot="trigger">Second</web-ui-button><web-ui-dropdown-item>Second item</web-ui-dropdown-item>'
    )
    await Promise.all([firstMenu.updateComplete, secondMenu.updateComplete])

    const firstTrigger = firstMenu.querySelector<WebUiButton>('web-ui-button')!
    const secondTrigger = secondMenu.querySelector<WebUiButton>('web-ui-button')!
    await Promise.all([firstTrigger.updateComplete, secondTrigger.updateComplete])
    const firstButton = firstTrigger.shadowRoot?.querySelector<HTMLButtonElement>('button')
    const secondButton = secondTrigger.shadowRoot?.querySelector<HTMLButtonElement>('button')
    if (!firstButton || !secondButton) throw new Error('web-ui-button triggers did not render their native buttons')

    firstButton.focus()
    firstButton.dispatchEvent(clickEvent(1))
    const [firstPanel] = await waitForMenuPanels(1)
    expect(firstPanel).toBeDefined()

    secondButton.focus()
    secondButton.dispatchEvent(clickEvent(1))
    await waitFor(
      () => getMenuPanels().some(panel => panel.id === secondTrigger.getAttribute('aria-controls')),
      'Expected the second dropdown panel to open'
    )
    expect(firstMenu.open).toBe(false)
    expect(secondMenu.open).toBe(true)

    firstPanel!.dispatchEvent(new TransitionEvent('transitionend', { propertyName: 'opacity', bubbles: true }))
    await waitFor(() => getMenuPanels().length === 1, 'Expected only the second dropdown to remain open')

    expect(getMenuPanels()).toHaveLength(1)
    expect(getMenuPanels()[0]?.id).toBe(secondTrigger.getAttribute('aria-controls'))
    expect(getMenuPanels()[0]?.matches(':focus-within')).toBe(true)
    expect(firstTrigger.shadowRoot?.activeElement).toBeNull()
    expect(secondMenu.open).toBe(true)
  })

  it('按住已打开菜单的 trigger 时延迟处理 focusout，避免释放后重新打开', async () => {
    const menu = createDropdown(SIMPLE)
    await menu.updateComplete
    const trigger = menu.querySelector<HTMLButtonElement>('[slot="trigger"]')!

    await userEvent.click(trigger)
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)
    expect(menu.open).toBe(true)

    trigger.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerId: 1, pointerType: 'mouse', button: 0 })
    )
    trigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true, button: 0, buttons: 1 }))
    trigger.focus()
    await waitForFrame()
    await waitForFrame()

    expect(menu.open).toBe(true)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')

    trigger.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, composed: true, pointerId: 1, pointerType: 'mouse', button: 0 })
    )
    trigger.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, composed: true, button: 0 }))
    trigger.dispatchEvent(clickEvent(1))
    await waitFor(() => !menu.open, '释放 trigger 后 click 应关闭原菜单')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.documentElement.style.overscrollBehavior).toBe('')
  })

  it('焦点离开 menu panel 后关闭并保留新的焦点落点', async () => {
    const previous = document.createElement('button')
    previous.textContent = 'Previous'
    document.body.append(previous)

    const menu = createDropdown(TWO_ITEMS)
    menu.trigger = 'click focus'
    const outside = document.createElement('button')
    outside.textContent = 'Outside'
    document.body.append(outside)
    await menu.updateComplete

    previous.focus()
    menu.show({ instant: true })
    await menu.updateComplete
    const panels = await waitForMenuPanels(1)
    expect(panels).toHaveLength(1)
    expect(document.documentElement.style.overflow).toBe('hidden')
    expect(document.documentElement.style.overscrollBehavior).toBe('none')

    outside.focus()
    await waitFor(() => !menu.open, 'menu panel 失焦后应关闭')
    await menu.updateComplete
    const trigger = menu.querySelector<HTMLElement>('[slot="trigger"]')!

    expect(menu.open).toBe(false)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.documentElement.style.overscrollBehavior).toBe('')
    await waitForMenuPanels(0)
    expect(document.activeElement).toBe(outside)
  })

  it('focusout 没有 relatedTarget 时仍关闭已失去焦点的 menu', async () => {
    const menu = createDropdown(TWO_ITEMS)
    menu.trigger = 'click focus'
    await menu.updateComplete

    menu.show({ instant: true })
    await menu.updateComplete
    const panels = await waitForMenuPanels(1)
    expect(panels).toHaveLength(1)
    const item = openRootItems()[0]!
    const control = focusedControl(item)!
    expect(item.shadowRoot?.activeElement).toBe(control)

    control.blur()
    await waitFor(() => !menu.open, 'menu item 失焦后应关闭')
    await menu.updateComplete

    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.documentElement.style.overscrollBehavior).toBe('')
    await waitForMenuPanels(0)
  })

  it('点击 menu panel 内的非焦点空白处不会关闭 menu', async () => {
    const menu = createDropdown(TWO_ITEMS)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    const panels = await waitForMenuPanels(1)
    expect(panels).toHaveLength(1)

    const control = focusedControl(openRootItems()[0]!)!
    const panel = panels[0]!
    panel.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    control.blur()
    await waitForFrame()
    expect(menu.open).toBe(true)
    panel.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true }))
    panel.dispatchEvent(clickEvent(1))
    await waitForFrame()

    expect(menu.open).toBe(true)
    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('true')
    expect(document.documentElement.style.overflow).toBe('hidden')
    expect(document.documentElement.style.overscrollBehavior).toBe('none')
  })

  it('点击外部焦点控件关闭时保留点击后的焦点', async () => {
    const menu = createDropdown(TWO_ITEMS)
    const outside = document.createElement('button')
    outside.textContent = 'Outside'
    document.body.append(outside)
    await menu.updateComplete

    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    outside.focus()
    outside.dispatchEvent(clickEvent(1))
    await waitFor(() => !menu.open, '点击面板外控件后 menu 应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.documentElement.style.overscrollBehavior).toBe('')
    expect(document.activeElement).toBe(outside)
  })

  it('Tab 从当前 menu item 移至下一个 tab stop 并关闭 menu', async () => {
    const previous = document.createElement('button')
    previous.textContent = 'Previous'
    document.body.append(previous)

    const menu = createDropdown(TWO_ITEMS)
    const next = document.createElement('button')
    next.textContent = 'Next'
    document.body.append(next)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    await userEvent.keyboard('{ArrowDown}')
    await waitForFrame()
    const items = openRootItems()
    expect(items[1]?.shadowRoot?.activeElement).toBe(focusedControl(items[1]!))

    await userEvent.keyboard('{Tab}')
    await waitFor(() => !menu.open, 'Tab 离开 menu 后应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.documentElement.style.overscrollBehavior).toBe('')
    expect(document.activeElement).toBe(next)
  })

  it('Tab 从 web-ui-button trigger 菜单移至下一个 tab stop 并关闭 menu', async () => {
    const previous = document.createElement('button')
    previous.textContent = 'Previous'
    document.body.append(previous)

    const menu = createDropdown(
      '<web-ui-button slot="trigger">Menu</web-ui-button><web-ui-dropdown-item>One</web-ui-dropdown-item>'
    )
    const trigger = menu.querySelector<WebUiButton>('web-ui-button')!
    const next = document.createElement('button')
    next.textContent = 'Next'
    document.body.append(menu, next)
    await menu.updateComplete
    await trigger.updateComplete
    const triggerButton = trigger.shadowRoot?.querySelector<HTMLButtonElement>('button')
    expect(triggerButton).toBeTruthy()

    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    await userEvent.keyboard('{Tab}')
    await waitFor(() => !menu.open, 'Tab 离开 menu 后应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(document.activeElement).toBe(next)
    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.documentElement.style.overflow).toBe('')
  })

  it('Shift+Tab 从当前 menu item 移至上一个 tab stop 并关闭 menu', async () => {
    const previous = document.createElement('button')
    previous.textContent = 'Previous'
    document.body.append(previous)

    const menu = createDropdown(TWO_ITEMS)
    const next = document.createElement('button')
    next.textContent = 'Next'
    document.body.append(next)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    await userEvent.keyboard('{Shift>}{Tab}{/Shift}')
    await waitFor(() => !menu.open, 'Shift+Tab 离开 menu 后应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.documentElement.style.overscrollBehavior).toBe('')
    expect(document.activeElement).toBe(previous)
  })

  it('Tab 到达页面末尾时不跳回更早的 tab stop', async () => {
    const previous = document.createElement('button')
    previous.textContent = 'Previous'
    document.body.append(previous)

    const menu = createDropdown(TWO_ITEMS)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    let tabDefaultPrevented: boolean | undefined
    const captureTabDefault = (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        tabDefaultPrevented = event.defaultPrevented
        document.removeEventListener('keydown', captureTabDefault)
      }
    }
    document.addEventListener('keydown', captureTabDefault)
    await userEvent.keyboard('{Tab}')
    await waitFor(() => !menu.open, 'Tab 离开页面末尾的 menu 后应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.documentElement.style.overscrollBehavior).toBe('')
    expect(tabDefaultPrevented).toBe(false)
    expect(document.activeElement).toBe(document.body)
    expect(document.activeElement).not.toBe(previous)
  })

  it('Tab 将没有 tabindex 的 contenteditable 纳入页面顺序', async () => {
    const menu = createDropdown(TWO_ITEMS)
    const editor = document.createElement('div')
    editor.contentEditable = 'true'
    editor.textContent = 'Edit text'
    document.body.append(editor)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    await userEvent.keyboard('{Tab}')
    await waitFor(() => !menu.open, 'Tab 离开 menu 后应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(document.activeElement).toBe(editor)
    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
  })

  it('Tab 跳过 tabindex 为 -1 的 contenteditable', async () => {
    const menu = createDropdown(TWO_ITEMS)
    const editor = document.createElement('div')
    editor.contentEditable = 'true'
    editor.tabIndex = -1
    const next = document.createElement('button')
    next.textContent = 'Next'
    document.body.append(editor, next)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    await userEvent.keyboard('{Tab}')
    await waitFor(() => !menu.open, 'Tab 离开 menu 后应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(document.activeElement).toBe(next)
    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
  })

  it('Tab 保留 closed shadow root 内浏览器原生 tab stop', async () => {
    const tagName = 'web-ui-dropdown-closed-focus-test'
    if (!customElements.get(tagName)) {
      customElements.define(
        tagName,
        class extends HTMLElement {
          constructor() {
            super()
            const shadow = this.attachShadow({ mode: 'closed' })
            const control = document.createElement('button')
            control.textContent = 'Inside closed shadow root'
            shadow.append(control)
          }
        }
      )
    }
    const menu = createDropdown(TWO_ITEMS)
    const closedShadowHost = document.createElement(tagName)
    document.body.append(closedShadowHost)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    await userEvent.keyboard('{Tab}')
    await waitFor(() => !menu.open, 'Tab 离开 menu 后应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(document.activeElement).toBe(closedShadowHost)
    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
  })

  it('Tab 进入原生 radio group 时聚焦已选中的 radio', async () => {
    const menu = createDropdown(TWO_ITEMS)
    const unchecked = document.createElement('input')
    unchecked.type = 'radio'
    unchecked.name = 'choice'
    unchecked.value = 'unchecked'
    const checked = document.createElement('input')
    checked.type = 'radio'
    checked.name = 'choice'
    checked.value = 'checked'
    checked.checked = true
    document.body.append(unchecked, checked)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    await userEvent.keyboard('{Tab}')
    await waitFor(() => !menu.open, 'Tab 离开 menu 后应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(document.activeElement).toBe(checked)
    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
  })

  it('Tab 跳过仍处于退场 DOM 中的 submenu', async () => {
    const menu = createDropdown(SUBMENU)
    const next = document.createElement('button')
    next.textContent = 'Next'
    document.body.append(next)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    await waitForMenuPanels(1)

    const parentItem = requireRootItem()
    parentItem.click()
    const panels = await waitForMenuPanels(2)
    expect(panels).toHaveLength(2)
    const submenuPanel = panels[1]!
    submenuPanel.style.transition = 'opacity 5s'
    const submenuControl = focusedControl(requireItemIn(submenuPanel, 'submenu'))!
    submenuControl.focus()
    submenuControl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, composed: true }))
    await waitForFrame()

    await userEvent.keyboard('{Tab}')
    await waitFor(() => !menu.open, 'Tab 离开 menu 后应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(document.activeElement).toBe(next)
    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
  })

  it('Tab 将 inline SVG 的显式 tab stop 纳入顺序', async () => {
    const menu = createDropdown(TWO_ITEMS)
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('tabindex', '0')
    svg.setAttribute('width', '32')
    svg.setAttribute('height', '32')
    document.body.append(svg)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    await userEvent.keyboard('{Tab}')
    await waitFor(() => !menu.open, 'Tab 离开 menu 后应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(document.activeElement).toBe(svg)
    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
  })

  it('Tab 保留 shadow root 内正 tabindex 的局部顺序', async () => {
    const menu = createDropdown(TWO_ITEMS)
    const shadowHost = document.createElement('div')
    const shadowButton = document.createElement('button')
    shadowButton.tabIndex = 1
    shadowHost.attachShadow({ mode: 'open' }).append(shadowButton)
    const following = document.createElement('button')
    document.body.append(shadowHost, following)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    await userEvent.keyboard('{Tab}')
    await waitFor(() => !menu.open, 'Tab 离开 menu 后应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(shadowHost.shadowRoot?.activeElement).toBe(shadowButton)
    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
  })

  it('焦点离开正在退场的 submenu 后关闭根 menu', async () => {
    const content =
      '<button slot="trigger">Menu</button><web-ui-dropdown-item submenu>Export<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item><web-ui-dropdown-item>Other</web-ui-dropdown-item>'
    const menu = createDropdown(content)
    menu.trigger = 'click focus'
    const outside = document.createElement('button')
    document.body.append(outside)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    await waitForMenuPanels(1)

    const rootItems = openRootItems()
    const otherItem = rootItems[rootItems.length - 1]
    expect(otherItem?.textContent).toContain('Other')
    expect(rootItems[0]).toBeTruthy()
    rootItems[0]!.click()
    const panels = await waitForMenuPanels(2)
    expect(panels).toHaveLength(2)
    const submenuPanel = panels[1]!
    submenuPanel.style.transition = 'opacity 5s'
    const submenuControl = focusedControl(submenuPanel.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')!)!
    submenuControl.focus()

    await waitForFrame()
    await waitForFrame()
    await userEvent.hover(otherItem!)
    await waitFor(() => submenuPanel.dataset.wuiPresence === 'closing', 'hover 收起后 submenu 应进入退场状态')
    const submenuItem = submenuPanel.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')!
    expect(submenuItem.isConnected).toBe(true)
    expect(submenuItem.shadowRoot?.activeElement).toBe(submenuControl)

    outside.focus()
    await waitFor(() => !menu.open, '焦点离开退场 submenu 后根 menu 应关闭')
    await menu.updateComplete

    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.documentElement.style.overscrollBehavior).toBe('')
    expect(document.activeElement).toBe(outside)
  })

  it('Shift+Tab 到达页面开头时不跳回更晚的 tab stop', async () => {
    const menu = createDropdown(TWO_ITEMS)
    const next = document.createElement('button')
    next.textContent = 'Next'
    document.body.append(menu, next)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    let tabDefaultPrevented: boolean | undefined
    const captureTabDefault = (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        tabDefaultPrevented = event.defaultPrevented
        document.removeEventListener('keydown', captureTabDefault)
      }
    }
    document.addEventListener('keydown', captureTabDefault)
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}')
    await waitFor(() => !menu.open, 'Shift+Tab 离开页面开头的 menu 后应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.documentElement.style.overscrollBehavior).toBe('')
    expect(tabDefaultPrevented).toBe(false)
    expect(document.activeElement).toBe(document.body)
    expect(document.activeElement).not.toBe(next)
  })

  it('Tab 顺序留在包含 dropdown 的 modal scope 内', async () => {
    const dialog = document.createElement('dialog')
    const menu = createDropdown(TWO_ITEMS)
    const next = document.createElement('button')
    next.textContent = 'Dialog next'
    const outside = document.createElement('button')
    outside.textContent = 'Outside dialog'
    dialog.append(menu, next)
    document.body.append(dialog, outside)
    dialog.showModal()
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    await waitFor(() => dialog.querySelectorAll('[role="menu"]').length === 1, 'modal 中的 menu panel 应挂载')
    expect(dialog.querySelectorAll('[role="menu"]')).toHaveLength(1)

    await userEvent.keyboard('{Shift>}{Tab}{/Shift}')
    await waitFor(() => !menu.open, 'Shift+Tab 离开 modal 中的 menu 后应关闭')
    await menu.updateComplete
    await waitFor(() => dialog.querySelectorAll('[role="menu"]').length === 0, 'modal 中的 menu panel 应卸载')

    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(next)
    expect(document.activeElement).not.toBe(outside)
    expect(dialog.open).toBe(true)
    dialog.close()
  })

  it('modal 中 Tab 离开时会跳过打开期间动态加入的 menu item', async () => {
    const dialog = document.createElement('dialog')
    const menu = createDropdown('<button slot="trigger">Menu</button><web-ui-dropdown-item>One</web-ui-dropdown-item>')
    const next = document.createElement('button')
    next.textContent = 'Dialog next'
    dialog.append(menu, next)
    document.body.append(dialog)
    dialog.showModal()
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    await waitFor(() => dialog.querySelector('[role="menu"]') !== null, 'modal 中的 menu panel 应挂载')
    const panel = dialog.querySelector<HTMLElement>('[role="menu"]')!

    const dynamicItem = document.createElement('web-ui-dropdown-item')
    dynamicItem.textContent = 'Dynamic'
    menu.append(dynamicItem)
    const dynamicControl = () => dynamicItem.shadowRoot?.querySelector<HTMLElement>('[role="menuitem"]')
    await waitFor(() => panel!.textContent?.includes('Dynamic'), '动态 menu item 应迁入已打开的 panel')

    let dynamicTabIndexDuringTab: number | undefined
    const recordDynamicTabIndex = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      dynamicTabIndexDuringTab = dynamicControl()?.tabIndex
      window.removeEventListener('keydown', recordDynamicTabIndex)
    }
    window.addEventListener('keydown', recordDynamicTabIndex)
    await userEvent.keyboard('{Tab}')
    await waitFor(() => !menu.open, 'Tab 离开 modal 中的 menu 后应关闭')
    await menu.updateComplete
    await waitFor(() => dialog.querySelector('[role="menu"]') === null, 'modal 中的 menu panel 应卸载')

    expect(dynamicTabIndexDuringTab).toBe(-1)
    expect(document.activeElement).toBe(next)
    expect(document.activeElement).not.toBe(dynamicControl())
    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
    dialog.close()
  })

  it('被取消的 Tab 不会抑制后续 Escape 的焦点恢复', async () => {
    const previous = document.createElement('button')
    previous.textContent = 'Previous'
    const menu = createDropdown('<button slot="trigger">Menu</button><web-ui-dropdown-item>One</web-ui-dropdown-item>')
    const next = document.createElement('button')
    next.textContent = 'Next'
    document.body.append(previous, menu, next)
    previous.focus()
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)
    const item = requireItemIn(getMenuPanels()[0], 'root menu ')
    const control = focusedControl(item)
    expect(control).toBeTruthy()

    let tabPrevented = false
    window.addEventListener(
      'keydown',
      event => {
        if (event.key === 'Tab') {
          event.preventDefault()
          tabPrevented = event.defaultPrevented
        }
      },
      { once: true }
    )
    await userEvent.keyboard('{Tab}')
    expect(tabPrevented).toBe(true)
    expect(control?.matches(':focus')).toBe(true)
    expect(menu.open).toBe(true)

    await userEvent.keyboard('{Escape}')
    await waitFor(() => !menu.open, 'Escape 应关闭 menu')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(document.activeElement).toBe(previous)
    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).not.toBe(next)
  })

  it('断开期间结束的指针手势不会阻止重连后的 focusout 关闭', async () => {
    const menu = createDropdown(TWO_ITEMS)
    menu.trigger = 'click focus'
    const outside = document.createElement('button')
    document.body.append(outside)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    menu.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerId: 1 }))
    menu.remove()
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true, pointerId: 1 }))
    document.body.append(menu)
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    outside.focus()
    await waitFor(() => !menu.open, '重连后焦点离开 menu 应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.activeElement).toBe(outside)
  })

  it('菜单内点击让焦点回到 body 后，焦点进入页面控件时关闭 menu', async () => {
    const menu = createDropdown(TWO_ITEMS)
    menu.trigger = 'click focus'
    const next = document.createElement('button')
    next.textContent = 'Next'
    document.body.append(next)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    const panel = getMenuPanels()[0]!
    const control = focusedControl(requireItemIn(panel, 'root menu '))
    expect(control).toBeTruthy()
    panel.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, composed: true, pointerId: 1, pointerType: 'mouse', button: 0 })
    )
    control!.blur()
    panel.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, composed: true, pointerId: 1, pointerType: 'mouse', button: 0 })
    )
    panel.dispatchEvent(clickEvent(1))
    expect(menu.open).toBe(true)

    next.focus()
    await waitFor(() => !menu.open, '焦点进入页面控件后 menu 应关闭')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(document.activeElement).toBe(next)
    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.documentElement.style.overflow).toBe('')
  })

  it('菜单打开后被禁用时，Tab 仍会退出并关闭 menu', async () => {
    const menu = createDropdown(TWO_ITEMS)
    const next = document.createElement('button')
    next.textContent = 'Next'
    document.body.append(next)
    await menu.updateComplete
    menu.show({ instant: true })
    await menu.updateComplete
    expect(await waitForMenuPanels(1)).toHaveLength(1)

    menu.disabled = true
    await menu.updateComplete
    await userEvent.keyboard('{Tab}')
    await waitFor(() => !menu.open, 'Tab 应关闭已禁用的打开态 menu')
    await menu.updateComplete
    await waitForMenuPanels(0)

    expect(document.activeElement).toBe(next)
    expect(menu.querySelector('[slot="trigger"]')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.documentElement.style.overflow).toBe('')
  })

  // 上一会话的手势模态不能漏到下一会话：属性驱动的打开没有手势信息，必须回到默认口径。
  it('声明式 open 打开不沿用上一次键盘会话的 focus 模态', async () => {
    await parkPointer()
    const menu = createDropdown(TWO_ITEMS)
    await menu.updateComplete

    query<HTMLButtonElement>(menu, 'button').dispatchEvent(clickEvent(0))
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()
    const items = openRootItems()
    const keyboardBg = bgOf(items[0]!)
    expect(keyboardBg, '键盘打开的首项应带上高亮').not.toBe(bgOf(items[1]!))

    menu.hide()
    await menu.updateComplete
    await waitFor(() => getMenuPanels().length === 0, 'Expected the dropdown to finish closing')

    menu.open = true
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    const reopened = openRootItems()
    expect(bgOf(reopened[0]!), '声明式 open 不该沿用上一次键盘会话的高亮').toBe(bgOf(reopened[1]!))
    expect(bgOf(reopened[0]!)).not.toBe(keyboardBg)
  })

  it('指针点击可以打开 submenu', async () => {
    const warn = vi.spyOn(console, 'warn')
    try {
      const menu = createDropdown(SUBMENU)
      await menu.updateComplete

      query<HTMLButtonElement>(menu, 'button').dispatchEvent(clickEvent(1))
      await menu.updateComplete
      expect(await waitForMenuPanels(1)).toHaveLength(1)

      await waitForFrame()
      query<WebUiDropdownItem>(getMenuPanels()[0], 'web-ui-dropdown-item').click()

      const opened = await waitForMenuPanels(2)
      expect(opened).toHaveLength(2)
      expect(opened[1]?.textContent).toContain('PDF')
      expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('Element web-ui-dropdown scheduled an update'))
    } finally {
      warn.mockRestore()
    }
  })

  it('submenu 在窄视口内保持完整可见', async () => {
    const previousViewport = { width: window.innerWidth, height: window.innerHeight }
    const previousMinWidth = document.documentElement.style.getPropertyValue('--wui-overlay-min-width')

    try {
      await setViewport(390, 844)
      document.documentElement.style.setProperty('--wui-overlay-min-width', '200px')
      const menu = createDropdown(SUBMENU)
      menu.style.cssText = 'position:fixed;left:12px;top:120px;'
      await menu.updateComplete

      query<HTMLButtonElement>(menu, 'button').click()
      const rootPanels = await waitForMenuPanels(1)
      expect(rootPanels).toHaveLength(1)

      const parentControl = focusedControl(requireRootItem())!
      parentControl.focus()
      await userEvent.keyboard('{ArrowRight}')

      const panels = await waitForMenuPanels(2)
      expect(panels).toHaveLength(2)
      const submenu = panels[1]!
      await Promise.all(submenu.getAnimations().map(animation => animation.finished.catch(() => undefined)))

      const rect = submenu.getBoundingClientRect()
      expect(rect.left, `submenu 左缘 ${rect.left} 应留在视口内`).toBeGreaterThanOrEqual(8)
      expect(rect.right, `submenu 右缘 ${rect.right} 应留出 8px 视口间距`).toBeLessThanOrEqual(window.innerWidth - 8)
      expect(document.documentElement.scrollWidth).toBe(window.innerWidth)
    } finally {
      await setViewport(previousViewport.width, previousViewport.height)
      if (previousMinWidth) document.documentElement.style.setProperty('--wui-overlay-min-width', previousMinWidth)
      else document.documentElement.style.removeProperty('--wui-overlay-min-width')
    }
  })

  // 组件被卸载时 panel 必须跟着消失，焦点交还页面；否则用户会困在一个空 overlay 里。
  it('根 menu 打开后同帧卸载不重建 panel 或焦点', async () => {
    const menu = createDropdown(SIMPLE)
    await menu.updateComplete

    // 同帧卸载：`suspend()` 取消了待执行的建 panel 帧，panel 从未被建出来，
    // `toHaveLength(0)` 从一开始就成立。这是**否定断言**（它「本就不该」出现），
    // 轮询只会把快速失败变成 1s 超时，所以保留固定帧数等待。
    menu.open = true
    await menu.updateComplete
    menu.remove()
    await waitForFrame()
    await waitForFrame()

    expect(getMenuPanels()).toHaveLength(0)
    expect(document.activeElement).toBe(document.body)
  })

  /*
   * issue #120：`open` 是公开 prop，卸载不会改写它，而 Lit 在 detach 期间不记
   * changedProperties，所以重连后 `updated()` 不再命中 open 分支。真实引擎里验证的是
   * 用户可观测后果：panel 重新存在、焦点落回首项、方向键重新可用。
   */
  it('打开状态下重挂载会重建 panel 并把焦点交还 menu', async () => {
    const menu = createDropdown(TWO_ITEMS)
    await menu.updateComplete

    menu.open = true
    await menu.updateComplete
    await waitFor(() => getMenuPanels().length === 1, '根 menu panel 应挂载')

    // `disconnectedCallback` → `_disposeAll` → `overlay.remove()` 是同步的，数量在 t0
    // 就已是 0，轮询它是空转。与下面两处「同帧卸载」同理，保留固定帧数等待。
    menu.remove()
    await waitForFrame()

    expect(getMenuPanels()).toHaveLength(0)

    document.body.append(menu)
    await waitFor(() => getMenuPanels().length === 1, '重挂载后应重建根 menu panel')
    await waitForFrame()

    const items = openRootItems()
    expect(items).toHaveLength(2)
    const firstControl = focusedControl(items[0]!)
    expect(firstControl, '首项应有可聚焦的内部控件').toBeTruthy()
    expect(items[0]?.shadowRoot?.activeElement, '重挂载后焦点应回到首个可用 menu item').toBe(firstControl)

    expect(firstControl).toBeTruthy()
    firstControl!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }))
    await waitForFrame()
    expect(items[1]?.shadowRoot?.activeElement, 'ArrowDown 应把焦点移到下一项').toBe(focusedControl(items[1]!))
  })

  it('submenu 打开后同帧卸载不重建子 panel', async () => {
    const menu = createDropdown(SUBMENU)
    await menu.updateComplete

    menu.open = true
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    query<WebUiDropdownItem>(getMenuPanels()[0], 'web-ui-dropdown-item').click()
    await menu.updateComplete
    // 同帧卸载：submenu 那一帧同样被 `suspend()` 取消，拆卸是同步的，数量在 t0 就已是 0。
    menu.remove()
    await waitForFrame()
    await waitForFrame()

    expect(getMenuPanels()).toHaveLength(0)
  })

  it('dropdown panel 内的嵌套 overlay 点击不被当成外部点击', async () => {
    const menu = createDropdown(`
      <button slot="trigger">Menu</button>
      <web-ui-dropdown-item>
        Actions
        <web-ui-popover portal>
          <button slot="trigger">Nested</button>
          <div>Nested panel</div>
        </web-ui-popover>
      </web-ui-dropdown-item>
    `)
    await menu.updateComplete

    menu.open = true
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    const nested = getMenuPanels()[0]?.querySelector<WebUiPopover>('web-ui-popover')
    expect(nested).toBeTruthy()
    nested!.show()
    await nested!.updateComplete
    await waitForFrame()

    const nestedPanel = getPortalPanels('dialog').find(panel => panel.textContent?.includes('Nested panel'))
    expect(nestedPanel).toBeTruthy()
    expect(nestedPanel).toBeTruthy()
    nestedPanel!.click()
    await menu.updateComplete
    await nested!.updateComplete

    expect(menu.open).toBe(true)
    expect(nested!.open).toBe(true)

    document.body.click()
    await menu.updateComplete
    await nested!.updateComplete
    expect(menu.open).toBe(false)
    expect(nested!.open).toBe(false)
  })

  it('ArrowLeft 将焦点还给 submenu 父项，之后方向键仍可导航', async () => {
    const menu = createDropdown(NESTED_SUBMENU)
    await menu.updateComplete

    query<HTMLButtonElement>(menu, 'button').click()
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    const parentItem = requireRootItem()
    const parentControl = focusedControl(parentItem)!
    await userEvent.keyboard('{ArrowRight}')

    const opened = await waitForMenuPanels(2)
    expect(opened).toHaveLength(2)
    const nestedItem = requireItemIn(opened[1], 'File type')
    const nestedControl = focusedControl(nestedItem)!
    expect(opened[1]?.textContent).toContain('PDF')

    await userEvent.keyboard('{ArrowLeft}')
    const closingSubmenu = getMenuPanels()[1]
    if (closingSubmenu) {
      closingSubmenu.dispatchEvent(new TransitionEvent('transitionend', { propertyName: 'opacity', bubbles: true }))
    }

    expect(await waitForMenuPanels(1)).toHaveLength(1)
    expect(parentItem.shadowRoot?.activeElement, 'ArrowLeft 后焦点应回到 Export').toBe(parentControl)

    await userEvent.keyboard('{ArrowDown}')
    const siblingItem = requireItemByText(getMenuPanels()[0], 'Delete')
    const siblingControl = focusedControl(siblingItem)!
    expect(siblingItem.shadowRoot?.activeElement).toBe(siblingControl)

    await userEvent.keyboard('{ArrowUp}')
    expect(parentItem.shadowRoot?.activeElement).toBe(parentControl)
    await userEvent.keyboard('{Home}')
    expect(parentItem.shadowRoot?.activeElement).toBe(parentControl)
    await userEvent.keyboard('{End}')
    expect(siblingItem.shadowRoot?.activeElement).toBe(siblingControl)
    await userEvent.keyboard('{ArrowUp}')
    expect(parentItem.shadowRoot?.activeElement).toBe(parentControl)

    await userEvent.keyboard('{ArrowRight}')
    const reopened = await waitForMenuPanels(2)
    expect(reopened).toHaveLength(2)
    expect(nestedItem.shadowRoot?.activeElement).toBe(nestedControl)

    await userEvent.keyboard('{ArrowRight}')
    const deepest = await waitForMenuPanels(3)
    expect(deepest).toHaveLength(3)
    expect(deepest[2]?.textContent).toContain('PDF')

    await userEvent.keyboard('{ArrowLeft}')
    const closingDeepSubmenu = getMenuPanels()[2]
    if (closingDeepSubmenu) {
      closingDeepSubmenu.dispatchEvent(new TransitionEvent('transitionend', { propertyName: 'opacity', bubbles: true }))
    }
    expect(await waitForMenuPanels(2)).toHaveLength(2)
    expect(nestedItem.shadowRoot?.activeElement, '深层 ArrowLeft 后焦点应回到 File type').toBe(nestedControl)

    await userEvent.keyboard('{ArrowLeft}')
    const closingMidSubmenu = getMenuPanels()[1]
    if (closingMidSubmenu) {
      closingMidSubmenu.dispatchEvent(new TransitionEvent('transitionend', { propertyName: 'opacity', bubbles: true }))
    }
    expect(await waitForMenuPanels(1)).toHaveLength(1)
    expect(parentItem.shadowRoot?.activeElement).toBe(parentControl)
  })

  it('submenu 退出过渡中可以被键盘重新打开', async () => {
    const menu = createDropdown(SUBMENU)
    await menu.updateComplete

    query<HTMLButtonElement>(menu, 'button').click()
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    const parentItem = requireRootItem()
    const parentControl = focusedControl(parentItem)!
    parentItem.click()
    await waitForFrame()
    await waitForFrame()

    const submenu = getMenuPanels()[1]
    const submenuControl = focusedControl(requireItemIn(submenu, 'submenu'))!

    submenuControl.focus()
    submenuControl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, composed: true }))

    parentControl.focus()
    parentControl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true }))
    if (submenu) {
      submenu.dispatchEvent(new TransitionEvent('transitionend', { propertyName: 'opacity', bubbles: true }))
    }

    // 退场中的 submenu panel 在整个退出过渡里**都在 DOM 上**，所以「数量变成 2」在 t0 就成立，
    // 等它是空转。真正要等的是下面那条断言的主角：panel 不再被 `hidden`。
    await waitFor(
      () => !getMenuPanels()[1]?.hasAttribute('hidden'),
      () => `submenu panel 未就位（当前读到 ${getMenuPanels().length} 个 panel，仍 hidden 或已被移除）`
    )
    await waitForFrame()
    const panels = getMenuPanels()
    expect(panels).toHaveLength(2)
    expect(panels[1]?.hasAttribute('hidden')).toBe(false)
    expect(panels[1]?.textContent).toContain('PDF')
  })

  /*
   * 退场被打断时 panel 留在 DOM 里，而关闭分支已经撤销了登记。重开必须补登记：把仍在场
   * 的子层重新挂回新会话子树。否则 submenu item 可见却落在根 handle 子树之外，点它会被 document
   * 上的守卫当成外部点击，把整张 menu 关掉——submenu item 因此点不动。
   *
   * 退场过渡被刻意拉长，把「退场进行中重开」这个窗口钉成确定性的。
   */
  it('退场窗口内重开后，仍在场的 submenu panel 内点击不关闭整张 menu', async () => {
    const menu = createDropdown(SUBMENU)
    await menu.updateComplete

    menu.show({ instant: true })
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()
    const [rootPanel] = getMenuPanels()
    expect(rootPanel, '根 menu panel 应已挂载').toBeDefined()
    rootPanel!.style.transition = 'opacity 5s'

    // 用 requireRootItem 而非可选链：panel 没到位时要响亮失败，而不是静默跳过点击。
    requireRootItem().click()
    const submenuPanel = (await waitForMenuPanels(2))[1]
    expect(submenuPanel, 'submenu panel 应已挂载').toBeDefined()

    menu.hide()
    await menu.updateComplete
    await waitForFrame()

    menu.show({ instant: true })
    await menu.updateComplete
    await waitForFrame()
    await menu.updateComplete
    await waitForFrame()

    expect(getMenuPanels()[0]).toBe(rootPanel)
    expect(getMenuPanels()[1]).toBe(submenuPanel)
    expect(menu.open).toBe(true)

    expect(submenuPanel).toBeTruthy()
    submenuPanel!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await menu.updateComplete
    expect(menu.open).toBe(true)
  })

  /*
   * 同源的第二个入口：`open` 属性路径不经过 `show()`，claim 必须由复用分支自己补。
   * 否则会出现「open === true + panel 可见 + handle 为 null」，且点 panel 内部立刻关闭整张 menu：
   * 同一组件两个公开入口一个正常、一个彻底无登记。
   */
  it('退场窗口内经 open 属性重开时仍保持登记：panel 内点击不关闭 menu', async () => {
    const menu = createDropdown(SIMPLE)
    await menu.updateComplete

    menu.show({ instant: true })
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()
    const [rootPanel] = getMenuPanels()
    expect(rootPanel, '根 menu panel 应已挂载').toBeDefined()
    rootPanel!.style.transition = 'opacity 5s'

    menu.hide()
    await menu.updateComplete
    await waitForFrame()

    // 框架把 open 绑到响应式属性的常见形态：走 updated() 的 scheduleFrame 分支。
    menu.open = true
    await menu.updateComplete
    await waitForFrame()
    await menu.updateComplete
    await waitForFrame()

    expect(getMenuPanels()[0]).toBe(rootPanel)
    expect(menu.open).toBe(true)

    expect(rootPanel).toBeTruthy()
    rootPanel!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await menu.updateComplete
    expect(menu.open).toBe(true)
  })

  /*
   * 重挂的第三个来源：收尾栈。ArrowLeft 的非即时关闭路径把 submenu panel 移出内部集合，
   * 只剩收尾栈还记得它——panel 仍在 DOM 里、仍在退场中。根重开时若只重挂当前集合，
   * 这块 panel 就落在根 handle 子树之外，点它内部照样把整张 menu 关掉。
   *
   * 与上面两条的分工：那两条走 `hide()`，submenu 留在集合里；本条先用 ArrowLeft
   * 把 submenu 推进收尾栈。两次重开都必须发生，缺一条循环即转红。
   */
  it('退场窗口内重开后，收尾中的 submenu panel 内点击不关闭整张 menu', async () => {
    const menu = createDropdown(SUBMENU)
    await menu.updateComplete

    menu.show({ instant: true })
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()
    const [rootPanel] = getMenuPanels()
    expect(rootPanel, '根 menu panel 应已挂载').toBeDefined()
    rootPanel!.style.transition = 'opacity 5s'

    // 用 requireRootItem 而非可选链：panel 没到位时要响亮失败，而不是静默跳过点击。
    requireRootItem().click()
    await waitForFrame()
    await waitForFrame()
    const submenuPanel = getMenuPanels()[1]
    expect(submenuPanel, 'submenu panel 应已挂载').toBeDefined()
    submenuPanel!.style.transition = 'opacity 5s'

    // ArrowLeft 走非即时关闭路径：submenu panel 进收尾栈。
    const submenuControl = focusedControl(requireItemIn(submenuPanel, 'submenu'))!
    submenuControl.focus()
    // 收尾栈里的 ArrowLeft：断的是「panel**仍在场**」，数量从头到尾就是 2，
    // 等它变成 2 是空转。保留固定帧数等待。
    submenuControl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, composed: true }))
    await waitForFrame()
    await waitForFrame()
    expect(getMenuPanels()).toHaveLength(2)

    menu.hide()
    await menu.updateComplete
    await waitForFrame()

    menu.show({ instant: true })
    await menu.updateComplete
    await waitForFrame()
    await menu.updateComplete
    await waitForFrame()

    expect(getMenuPanels()[0]).toBe(rootPanel)
    expect(getMenuPanels()[1]).toBe(submenuPanel)
    expect(menu.open).toBe(true)

    expect(submenuPanel).toBeTruthy()
    submenuPanel!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await menu.updateComplete
    expect(menu.open).toBe(true)
  })
})

describe('WebUiDropdown 内容门控', () => {
  it('内容清空时立即隐藏根 panel，不播空盒退场过渡', async () => {
    const menu = document.createElement('web-ui-dropdown')
    menu.innerHTML = '<button slot="trigger">Menu</button><web-ui-dropdown-item>Open</web-ui-dropdown-item>'
    document.body.append(menu)
    await menu.updateComplete

    // 打开后 menu item 会迁入 panel content，不再是宿主的后代：先留引用。
    const item = menu.querySelector('web-ui-dropdown-item')!
    menu.show({ instant: true })
    await menu.updateComplete
    await waitForFrame()

    const panel = getMenuPanels()[0]!
    expect(panel.hidden).toBe(false)

    item.remove()
    // 观察者在下一帧同步内容并收起；再等一帧确认落隐藏态。
    await waitForFrame()
    await waitForFrame()

    expect(menu.isOpen).toBe(false)
    expect(panel.hidden || !panel.isConnected).toBe(true)
  })
})

describe('WebUiDropdown 在已打开原生 dialog 内（top layer）', () => {
  // 已经模态化的 drawer 里的 menu 必须挂进那个 dialog（top layer），否则它会被 dialog
  // 自己的裁剪挡住，点击直接穿透到 backdrop。
  it('panel 挂载到 dialog 内而非普通 overlay 容器', async () => {
    const drawer = document.createElement('web-ui-drawer')
    const menu = document.createElement('web-ui-dropdown')
    menu.innerHTML = '<button slot="trigger">Open with</button><web-ui-dropdown-item>Default</web-ui-dropdown-item>'
    drawer.append(menu)
    document.body.append(drawer)
    await drawer.updateComplete
    await menu.updateComplete

    const drawerDialog = queryA11y<HTMLDialogElement>(drawer, 'dialog')
    if (!drawerDialog) throw new Error('Expected the drawer to contain a dialog')

    drawer.open = true
    await drawer.updateComplete
    await waitFor(() => drawerDialog.open, 'Expected the drawer dialog to open')

    menu.open = true
    await menu.updateComplete
    await waitFor(
      () => drawerDialog.querySelector('[role="menu"]') !== null,
      'Expected the dropdown menu to mount inside the drawer dialog'
    )

    expect(drawerDialog.querySelector('[role="menu"]')).toBeTruthy()
    expect(getMenuPanels()).toHaveLength(0)
  })
})

describe('WebUiDropdown trigger 宽度跟随 host 拉伸', () => {
  it('host 被 flex 容器拉伸时，trigger 槽位元素撑满 host 宽度', async () => {
    const row = document.createElement('div')
    row.style.display = 'flex'
    row.style.width = '300px'
    row.style.gap = '10px'

    const sibling = document.createElement('button')
    sibling.type = 'button'
    sibling.textContent = 'Sibling'
    sibling.style.flex = '1'
    sibling.style.minWidth = '0'
    sibling.style.padding = '0'
    sibling.style.border = '0'

    const menu = document.createElement('web-ui-dropdown')
    menu.style.flex = '1'
    menu.style.minWidth = '0'
    menu.innerHTML =
      '<button slot="trigger" type="button" style="width: 100%">Open</button><web-ui-dropdown-item>Default</web-ui-dropdown-item>'

    row.append(sibling, menu)
    document.body.append(row)
    await menu.updateComplete

    const trigger = menu.querySelector<HTMLButtonElement>('button[slot="trigger"]')!
    const siblingRect = sibling.getBoundingClientRect()
    const menuRect = menu.getBoundingClientRect()
    const triggerRect = trigger.getBoundingClientRect()

    expect(Math.abs(triggerRect.width - menuRect.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(triggerRect.width - siblingRect.width)).toBeLessThanOrEqual(1)
  })
})

describe('WebUiDropdown 退场定位冻结', () => {
  it('退场过渡期间 trigger 隐藏时 panel 保持原位，不跳到左上角', async () => {
    const wrapper = document.createElement('div')
    wrapper.style.cssText = 'position:fixed;top:40px;left:220px;'

    const menu = createDropdown(SIMPLE)
    menu.setAttribute('placement', 'bottom-end')
    wrapper.append(menu)
    document.body.append(wrapper)
    await menu.updateComplete

    menu.show({ instant: true })
    await menu.updateComplete
    const [panel] = await waitForMenuPanels(1)
    expect(panel).toBeDefined()

    await waitFor(
      () => {
        const rect = panel!.getBoundingClientRect()
        return Boolean(panel!.style.left && panel!.style.top && rect.left > 80 && rect.top > 50)
      },
      () =>
        `panel 未按 trigger 定位完成（left=${panel?.style.left ?? ''}, top=${panel?.style.top ?? ''}, rect=${JSON.stringify(panel?.getBoundingClientRect().toJSON())}）`
    )

    const initialLeft = Number.parseFloat(panel!.style.left)
    const initialTop = Number.parseFloat(panel!.style.top)
    let maxShiftX = 0
    let maxShiftY = 0
    let lastLeft = initialLeft
    let lastTop = initialTop

    const record = () => {
      if (!panel!.isConnected || panel!.hidden) return
      const left = Number.parseFloat(panel!.style.left)
      const top = Number.parseFloat(panel!.style.top)
      if (!Number.isFinite(left) || !Number.isFinite(top)) return
      lastLeft = left
      lastTop = top
      maxShiftX = Math.max(maxShiftX, Math.abs(left - initialLeft))
      maxShiftY = Math.max(maxShiftY, Math.abs(top - initialTop))
    }

    const observer = new MutationObserver(record)
    let tracking = true
    let rafId = 0
    const track = () => {
      record()
      if (tracking) rafId = requestAnimationFrame(track)
    }

    try {
      observer.observe(panel!, { attributes: true, attributeFilter: ['style'] })
      rafId = requestAnimationFrame(track)

      wrapper.style.display = 'none'
      menu.hide()
      await menu.updateComplete

      await waitFor(
        () => !panel!.isConnected || Boolean(panel!.hidden),
        () => `panel 未完成退场（presence=${panel?.dataset.wuiPresence ?? ''}, left=${lastLeft}, top=${lastTop}）`
      )
    } finally {
      tracking = false
      cancelAnimationFrame(rafId)
      observer.disconnect()
    }

    expect(
      maxShiftX,
      `退场期间 panel 水平跳变了 ${maxShiftX}px（${initialLeft}px -> ${lastLeft}px）`
    ).toBeLessThanOrEqual(1)
    expect(
      maxShiftY,
      `退场期间 panel 垂直跳变了 ${maxShiftY}px（${initialTop}px -> ${lastTop}px）`
    ).toBeLessThanOrEqual(1)
  })

  it('滚轮到达菜单顶部/底部或不可滚动时阻止默认行为以防滚动穿透', async () => {
    const items = Array.from(
      { length: 16 },
      (_, i) => `<web-ui-dropdown-item>Item ${i + 1}</web-ui-dropdown-item>`
    ).join('')
    const menu = createDropdown(`<button slot="trigger">Menu</button>${items}`)
    menu.noScrollLock = true
    await menu.updateComplete

    menu.show({ instant: true })
    const panels = await waitForMenuPanels(1)
    expect(panels).toHaveLength(1)
    const scroll = query<HTMLElement>(panels[0], '.wui-menu-scroll')
    expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight)

    const topWheel = new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true })
    scroll.dispatchEvent(topWheel)
    expect(topWheel.defaultPrevented).toBe(true)

    const midWheel = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true })
    scroll.dispatchEvent(midWheel)
    expect(midWheel.defaultPrevented).toBe(false)

    scroll.scrollTop = scroll.scrollHeight - scroll.clientHeight
    const bottomWheel = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true })
    scroll.dispatchEvent(bottomWheel)
    expect(bottomWheel.defaultPrevented).toBe(true)

    menu.hide({ instant: true })
  })

  it('show({ takeFocus: false }) 打开菜单时不抢占当前焦点', async () => {
    const editor = document.createElement('input')
    document.body.append(editor)
    const menu = createDropdown(TWO_ITEMS)
    menu.trigger = 'none'
    await menu.updateComplete

    editor.focus()
    expect(document.activeElement).toBe(editor)

    menu.show({ instant: true, takeFocus: false })
    const panels = await waitForMenuPanels(1)
    expect(panels).toHaveLength(1)
    expect(document.activeElement).toBe(editor)

    menu.hide({ instant: true })
  })
})
