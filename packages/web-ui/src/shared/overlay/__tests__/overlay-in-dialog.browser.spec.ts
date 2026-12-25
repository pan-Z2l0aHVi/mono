import '@/components/autocomplete'
import '@/components/combobox'
import '@/components/context-menu'
import '@/components/dialog'
import '@/components/drawer'
import '@/components/dropdown-item'
import '@/components/multi-select'
import '@/components/option'
import '@/components/popover'
import '@/components/select'
import '@/components/tooltip'

import type * as floatingUi from '@floating-ui/dom'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { WebUiCombobox } from '@/components/combobox'
import type { WebUiDialog } from '@/components/dialog'
import type { WebUiDropdownItem } from '@/components/dropdown-item'
import type { WebUiMultiSelect } from '@/components/multi-select'
import type { WebUiOption } from '@/components/option'
import type { WebUiPopover } from '@/components/popover'
import type { WebUiTooltip } from '@/components/tooltip'
import { getDialog, pollUntil, query, queryA11y, waitForFrame } from '@/shared/test-utils'

// 默认直通 @floating-ui/dom；enabled 时扣住 context-menu/context-submenu panel 的首次定位结果，
// 供竞态用例以受控顺序放行「迟到的旧定位写入」（真实 dom platform 完成序恒 FIFO）。
const positioningStaleGate = vi.hoisted(() => ({
  // 计数门控：enabled 时目标 panel 的第 1 次定位被扣住，第 2 次起直通，
  // 供竞态用例构造「旧定位迟到、新定位先落位」的受控完成序。
  enabled: false,
  target: 'context-menu',
  offset: { x: 0, y: 0 },
  release: null as null | (() => void)
}))

vi.mock('@floating-ui/dom', async importOriginal => {
  const actual = await importOriginal<typeof floatingUi>()
  const callCounts = new WeakMap<HTMLElement, number>()
  const computePosition: typeof actual.computePosition = (reference, floating, config) => {
    const promise = actual.computePosition(reference, floating, config)
    if (
      !positioningStaleGate.enabled ||
      !(floating instanceof HTMLElement) ||
      !floating.classList.contains(positioningStaleGate.target)
    ) {
      return promise
    }
    const count = (callCounts.get(floating) ?? 0) + 1
    callCounts.set(floating, count)
    if (count > 1) return promise
    return promise.then(
      result =>
        new Promise<typeof result>(resolve => {
          positioningStaleGate.release = () =>
            resolve({
              ...result,
              x: result.x + positioningStaleGate.offset.x,
              y: result.y + positioningStaleGate.offset.y
            })
        })
    )
  }
  return { ...actual, computePosition }
})

afterEach(() => {
  positioningStaleGate.enabled = false
  positioningStaleGate.release?.()
  positioningStaleGate.release = null
  document.body.replaceChildren()
})

async function openDrawerDialog(): Promise<HTMLDialogElement> {
  const drawer = document.createElement('web-ui-drawer')
  document.body.append(drawer)
  await drawer.updateComplete

  drawer.open = true
  await drawer.updateComplete

  const dialog = getDialog(drawer)

  const deadline = performance.now() + 1000
  while (performance.now() < deadline) {
    if (dialog.open && dialog.classList.contains('is-visible')) break
    await waitForFrame()
  }
  if (!dialog.open || !dialog.classList.contains('is-visible')) {
    throw new Error('Expected the drawer dialog to become visible')
  }

  // 等入场 transform 过渡到位再返回：过渡中途打开 overlay 会拿到持续漂移的
  // dialog 坐标，定位断言（相邻性、视口边界）无法确定性成立。
  const settleDeadline = performance.now() + 2000
  while (performance.now() < settleDeadline) {
    const transform = getComputedStyle(dialog).transform
    if (transform === 'none' || transform === 'matrix(1, 0, 0, 1, 0, 0)') return dialog
    await waitForFrame()
  }
  throw new Error('Expected the drawer dialog to settle at its open position')
}

// 轮询到确定性信号为止，避免固定 sleep 的竞态；panel 定位是异步完成的
// （Floating UI promise + presence 翻转），需等待 left/top 写入且 presence 翻转。
async function waitFor<T>(poll: () => T | null | undefined, ready: (value: T) => boolean, message: string): Promise<T> {
  // 1000ms 墙钟 + 单帧 rAF 自轮询的预算不够：10 包并发跑全仓测试时帧间隔被拉长，
  // 这条预算被吃光过一次（唯一一次全量失败）。这里用共享轮询：5000ms 预算、
  // 每步跨 rAF + 宏任务，超时信息带 waited/frames/budget。
  await pollUntil(() => {
    const value = poll()
    return value !== null && value !== undefined && ready(value)
  }, message)
  return poll() as T
}

async function waitForPanelPositioned(panel: HTMLElement | null | undefined, message: string): Promise<HTMLElement> {
  return waitFor(
    () => panel,
    value => Boolean(value.style.left && value.style.top && value.dataset.wuiPresence === 'open'),
    message
  )
}

async function waitForPanelAnimationsToSettle(panel: HTMLElement, message: string) {
  // `open` 在 requestAnimationFrame 回调里切换；当帧查询 `getAnimations()` 可能早于浏览器登记 CSS transition。
  // 跨过完整的样式更新后再判断，避免把尚未启动的 transition 当作已结束。
  await waitForFrame()
  await waitForFrame()
  await pollUntil(() => panel.getAnimations().length === 0, message)
}

function expectVisibleInDialog(panel: HTMLElement | null | undefined, dialog: HTMLDialogElement) {
  expect(dialog.matches(':modal')).toBe(true)

  const root = panel?.getRootNode()
  const portalHost = root instanceof ShadowRoot ? root.host : null
  expect(
    dialog.contains(panel ?? null) ||
      (portalHost !== null && dialog.contains(portalHost) && portalHost.shadowRoot?.contains(panel ?? null) === true)
  ).toBe(true)
}

/**
 * context-menu 模态化后的容器解析：panel 挂进 menu 自建的 scrim `<dialog>`，与 scrim 同处 top layer。
 *
 * 祖先发现查不到它 —— `findEnclosingOpenDialog` 找的是 target 的**祖先**里的已打开 dialog，
 * 而 scrim 是 panel 的反方向，方向相反；panel 也不在宿主 shadow root 内。所以这条路径只能由
 * `createMenuPortalOverlay` 的第三参显式指定容器，查询同理得从 scrim 起。
 */
function getMenuScrim(): HTMLDialogElement {
  const scrim = document.querySelector<HTMLDialogElement>('dialog[data-wui-menu-scrim]')
  if (!scrim) throw new Error('Expected an open context-menu scrim dialog')
  return scrim
}

function getContextMenuPanel(selector: string): HTMLElement | null {
  return getMenuScrim().querySelector<HTMLElement>(selector)
}

/**
 * context-menu 不适用 `expectVisibleInDialog`：模态化后「panel 在宿主 dialog 内」
 * 恰恰是**被反转**的那半条契约，所以这里额外断言它不再成立 —— 只断言前半条会让
 * 「panel 掉回宿主 dialog」这种真实回归伪装成通过。
 */
function expectVisibleInMenuScrim(panel: HTMLElement | null | undefined, dialog: HTMLDialogElement) {
  const scrim = getMenuScrim()
  expect(scrim.matches(':modal')).toBe(true)
  expect(scrim.open).toBe(true)
  expect(scrim.contains(panel ?? null)).toBe(true)
  expect(dialog.contains(panel ?? null)).toBe(false)
}

describe('Portal overlay 在已打开原生 dialog 内（top layer）', () => {
  it('popover panel 挂载到 dialog 内并保持可视', async () => {
    const dialog = await openDrawerDialog()
    const popover = document.createElement('web-ui-popover')
    popover.portal = true
    popover.innerHTML = '<button slot="trigger">Trigger</button><div>Popover content</div>'
    drawerDialogAppend(dialog, popover)
    await popover.updateComplete

    popover.show()
    await popover.updateComplete
    await waitForFrame()
    await waitForFrame()

    const panel = getPortalPanel(dialog, '.popover-panel')
    expectVisibleInDialog(panel, dialog)
    expect(popover.open).toBe(true)
  })

  it('tooltip panel 挂载到 dialog 内并保持可视', async () => {
    const dialog = await openDrawerDialog()
    const tooltip = document.createElement('web-ui-tooltip')
    tooltip.portal = true
    tooltip.content = 'Tooltip in dialog'
    tooltip.innerHTML = '<button>Trigger</button>'
    drawerDialogAppend(dialog, tooltip)
    await tooltip.updateComplete

    tooltip.open = true
    await tooltip.updateComplete
    await waitForFrame()

    const panel = getPortalPanel(dialog, '.tooltip-panel')
    expectVisibleInDialog(panel, dialog)
    expect(tooltip.open).toBe(true)
  })

  it('dialog 内 portal popover 迁移内容中的嵌套 tooltip 仍解析进 dialog', async () => {
    const dialog = await openDrawerDialog()
    const popover = document.createElement('web-ui-popover')
    popover.portal = true
    popover.innerHTML =
      '<button slot="trigger">Trigger</button><web-ui-tooltip portal content="nested"><span class="tooltip-anchor">anchor</span></web-ui-tooltip>'
    drawerDialogAppend(dialog, popover)
    await popover.updateComplete

    popover.open = true
    await popover.updateComplete
    await waitForFrame()

    const popoverPanel = getPortalPanel(dialog, '.popover-panel')
    expectVisibleInDialog(popoverPanel, dialog)

    // tooltip 宿主已随内容迁入 popover 的 portal shadow（跨过 shadow 边界后
    // parentNode 链断裂），其容器解析必须仍能找到 dialog，panel 不得落入 fallback root。
    const tooltip = popoverPanel.querySelector<WebUiTooltip>('web-ui-tooltip')!
    expect(tooltip).toBeTruthy()
    tooltip.open = true
    await tooltip.updateComplete
    await waitForFrame()

    const tooltipPanel = getPortalPanel(dialog, '.tooltip-panel')
    expectVisibleInDialog(tooltipPanel, dialog)
    expect(tooltip.open).toBe(true)
  })

  it('select panel 挂载到 dialog 内并可交互', async () => {
    const dialog = await openDrawerDialog()
    const select = document.createElement('web-ui-select')
    select.portal = true
    select.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    drawerDialogAppend(dialog, select)
    await select.updateComplete

    query<HTMLElement>(select.shadowRoot, '[role="combobox"]').click()
    await select.updateComplete
    await waitForFrame()

    const panel = getPortalPanel(dialog, '.select-overlay')
    expectVisibleInDialog(panel, dialog)

    query<WebUiOption>(panel, 'web-ui-option').click()
    await select.updateComplete
    expect(select.value).toBe('apple')
  })

  it('autocomplete panel 挂载到 dialog 内并可交互', async () => {
    const dialog = await openDrawerDialog()
    const autocomplete = document.createElement('web-ui-autocomplete')
    autocomplete.portal = true
    autocomplete.innerHTML = '<web-ui-option value="apple" label="Apple"></web-ui-option>'
    drawerDialogAppend(dialog, autocomplete)
    await autocomplete.updateComplete

    const combobox = query<HTMLElement>(autocomplete.shadowRoot, '[role="combobox"]')
    combobox.focus()
    combobox.click()
    await autocomplete.updateComplete
    await waitForFrame()

    const panel = getPortalPanel(dialog, '.autocomplete-overlay')
    expectVisibleInDialog(panel, dialog)

    query<WebUiOption>(panel, 'web-ui-option').click()
    await autocomplete.updateComplete
    expect(autocomplete.value).toBe('Apple')
  })

  it('context-menu 模态化后 panel 挂进 scrim 而非宿主 dialog', async () => {
    const dialog = await openDrawerDialog()
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = '<web-ui-dropdown-item>Preview</web-ui-dropdown-item>'
    drawerDialogAppend(dialog, menu)
    await menu.updateComplete

    menu.openAt(80, 80)
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()

    // 契约已反转：模态化让 context-menu 自建 scrim 接管「点外面关闭」，panel 因此必须
    // 与 scrim 同处 top layer 才能在模态期间保持可点（top layer 只拦自身子树）。
    const panel = getContextMenuPanel('.context-menu')
    expectVisibleInMenuScrim(panel, dialog)
    expect(menu.isOpen).toBe(true)
    expect(panel?.textContent).toContain('Preview')
  })

  /*
   * submenu 的相邻性语义：placement 是 `right-start` 且没有 offset middleware，
   * submenu 左缘即触发项右缘、顶边对齐（right-start 的纵向语义是**顶边对齐**，
   * submenu 可比触发项高，不得因此上移）。
   *
   * 判据是两条边的**关系**，不是 submenu 落在视口里的某个像素位置 ——
   * 钳制那条由 `context-menu/viewport-fit.browser.spec.ts` 承担。
   * CI 的 Chromium 实测 submenu 与触发项重叠 1.34375 CSS px。这里限重叠不超过 2px，
   * 同时仍要求可见间隙不超过 1px。
   *
   * 两处必须等入场过渡落定再量：入场期间 panel 带 scale，触发项的 rect 被缩放，
   * submenu 就会拿这份**过期参考矩形**去定位。这里只消除测试自身的竞态，不掩盖它 ——
   * 相邻性断言反过来把这份竞态钉住了。
   */
  it('context-menu submenu 与触发项相邻（right-start：左缘贴右缘、顶边对齐）', async () => {
    const dialog = await openDrawerDialog()
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML =
      '<web-ui-dropdown-item submenu>Export<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item>'
    drawerDialogAppend(dialog, menu)
    await menu.updateComplete

    // x 取视口左缘附近：右开方向给 submenu 留出充裕空间，保证右开语义成立，
    // 不因空间不足翻转朝左（翻转朝左会走另一条分支）。
    menu.openAt(8, 60)
    await menu.updateComplete
    // 本用例用合成事件控制 hover；隔离无头浏览器的真实指针，避免它取消打开计时器。
    getMenuScrim().style.pointerEvents = 'none'
    const mainPanel = await waitForPanelPositioned(
      getContextMenuPanel('.context-menu'),
      'Expected the context menu to be positioned'
    )

    await waitForPanelAnimationsToSettle(mainPanel, 'Expected the main menu enter transition to settle')
    const parentItem = mainPanel.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')
    expect(parentItem).toBeTruthy()
    parentItem!.click()
    const submenu = await waitForPanelPositioned(
      getContextMenuPanel('.context-submenu'),
      'Expected the context submenu to be positioned'
    )

    // 同理，submenu 自身的入场过渡也要落定，否则量到的是 scale 中间态。
    await waitForPanelAnimationsToSettle(submenu, 'Expected the submenu enter transition to settle')

    const parentRect = parentItem!.getBoundingClientRect()
    const submenuRect = submenu.getBoundingClientRect()
    const horizontalDelta = submenuRect.left - parentRect.right
    expect(
      horizontalDelta,
      `submenu 左缘 ${submenuRect.left} 与触发项右缘 ${parentRect.right} 的偏差超出 [-2, 1] CSS px`
    ).toBeGreaterThanOrEqual(-2)
    expect(horizontalDelta).toBeLessThanOrEqual(1)
    expect(
      Math.abs(submenuRect.top - parentRect.top),
      `submenu 顶边 ${submenuRect.top} 未与触发项顶边 ${parentRect.top} 对齐`
    ).toBeLessThanOrEqual(1)

    // 相邻性之外还要确认它仍在模态 scrim 内可用 —— 这条场景正是「submenu 在 drawer 的
    // dialog 内打开」，掉回宿主 dialog 的话 panel 会被下层抢走命中。
    expectVisibleInMenuScrim(submenu, dialog)
    expect(menu.isOpen).toBe(true)
    expect(submenu.textContent).toContain('PDF')
  })

  it('context-menu 主 menu 快速 openAt 后最终定位为最新代', async () => {
    const dialog = await openDrawerDialog()
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML = '<web-ui-dropdown-item>Preview</web-ui-dropdown-item>'
    drawerDialogAppend(dialog, menu)
    await menu.updateComplete

    // 扣住首次 dialog 定位，随后快速换坐标触发第二次定位并先行完成；
    // 再放行旧 promise，验证迟到的旧写入不会覆盖最新 left/top。
    positioningStaleGate.enabled = true
    positioningStaleGate.target = 'context-menu'
    positioningStaleGate.offset = { x: 400, y: 400 }
    menu.openAt(20, 20)
    await menu.updateComplete
    const panel = await waitFor(
      () => getContextMenuPanel('.context-menu'),
      value => value !== null && value.style.visibility === 'hidden',
      'Expected the gated context menu panel to be created'
    )

    menu.openAt(80, 80)
    await menu.updateComplete
    await waitForFrame()
    await waitForFrame()
    await waitForPanelPositioned(panel, 'Expected the latest context menu positioning to complete')

    const latestLeft = panel.style.left
    const latestTop = panel.style.top
    expect(latestLeft).not.toBe('')
    expect(latestTop).not.toBe('')

    positioningStaleGate.release?.()
    await waitForFrame()
    await waitForFrame()

    expect(panel.style.left).toBe(latestLeft)
    expect(panel.style.top).toBe(latestTop)
    expectVisibleInMenuScrim(panel, dialog)
    expect(menu.isOpen).toBe(true)
  })

  it('context-menu submenu 同帧关闭重开后以最新定位落位', async () => {
    const dialog = await openDrawerDialog()
    const menu = document.createElement('web-ui-context-menu')
    menu.innerHTML =
      '<web-ui-dropdown-item submenu>Export<web-ui-dropdown-item>PDF</web-ui-dropdown-item></web-ui-dropdown-item><web-ui-dropdown-item>Copy</web-ui-dropdown-item>'
    drawerDialogAppend(dialog, menu)
    await menu.updateComplete

    // submenu 打开走 hover 延时路径（modal dialog 内 focus() 受 :modal 焦点约束，
    // 键盘导航不可用），全程不依赖焦点即可构造同帧关闭→重开。
    positioningStaleGate.enabled = true
    positioningStaleGate.target = 'context-submenu'
    positioningStaleGate.offset = { x: 300, y: 0 }
    // 拉长退出过渡：hover 关闭走 200ms 定时器重开，需保证重开时 panel 仍在 closing
    // 缓存内（默认 160ms 出场 + 80ms 兜底会在重开前完成收尾并移除 panel，复用不成立）。
    // 注意「声明 2000ms」不等于「实际 2000ms」——必须同时等入场过渡跑完，见下方注释。
    menu.openAt(8, 60)
    await menu.updateComplete
    // 本用例只控制合成 hover 的完成顺序，真实指针不得取消 submenu 的打开计时器。
    getMenuScrim().style.pointerEvents = 'none'
    const mainPanel = await waitForPanelPositioned(
      getContextMenuPanel('.context-menu'),
      'Expected the context menu to be positioned'
    )
    // 必须设在 **scrim** 上而不是宿主 dialog：模态化后 panel 挂进了 scrim，
    // `--wui-internal-duration-float-exit: var(--wui-duration-float-exit, 160ms)`
    // 沿继承链从容器解析。设在 dialog 上对它完全不可见 —— 2000ms 声明形同虚设，
    // panel 在重开前就被移出 closing 缓存，竞态前提消失、用例退化成「重建新 panel」的假绿。
    getMenuScrim().style.setProperty('--wui-duration-float-exit', '2000ms')
    const parentItem = mainPanel.querySelector<WebUiDropdownItem>('web-ui-dropdown-item')
    // 可选链会把「面板里没有 item」静默成「submenu 一直没出现」，两种成因混成一句报错。
    if (!parentItem) throw new Error('Expected the context menu panel to contain a dropdown item')
    parentItem.dispatchEvent(new PointerEvent('pointerenter'))
    await waitFor(
      () => getContextMenuPanel('.context-submenu'),
      submenu => submenu !== null && submenu.dataset.wuiPresence === 'open',
      'Expected the gated submenu panel to be present'
    )

    // 等入场过渡跑完再触发关闭：入场尚未结束时关闭会形成**反向过渡**，
    // 其实际时长 = 反向缩短因子 × 声明时长（实测把 2000ms 压到 ~151ms），
    // 于是 panel 在 200ms 的 hover 重开定时器之前就完成收尾并被移出 closing 缓存，
    // 重开退化为重建新 panel——复用前提不成立，本用例的竞态也就无从发生。
    // 入场结束后关闭是全新过渡，声明时长如实生效，panel 得以存活到重开。
    await waitFor(
      () => getContextMenuPanel('.context-submenu'),
      submenu => submenu !== null && submenu.dataset.wuiPresence === 'open' && submenu.getAnimations().length === 0,
      'Expected the gated submenu enter transition to settle'
    )
    const panelBeforeClose = getContextMenuPanel('.context-submenu')

    // 悬停普通项触发关闭（非即时，panel 进 closing 缓存），同帧悬停回父项重开：
    // 复用同一 panel 发起第二次定位并先行完成；随后放行被扣的首次定位——
    // 迟到的旧写入会把 panel 推离触发项、顶出视口。
    const copyItem = parentItem.nextElementSibling
    if (!copyItem) throw new Error('Expected the Copy item next to the submenu parent')
    copyItem.dispatchEvent(new PointerEvent('pointerenter'))
    expect(panelBeforeClose?.dataset.wuiPresence).toBe('closing')
    parentItem.dispatchEvent(new PointerEvent('pointerenter'))
    // 竞态断言落在动态解析出的当前活跃 submenu panel 上；panel 身份则必须**仍是同一个** ——
    // 换成重建 panel 就说明 2000ms 声明没生效、closing 缓存没命中，竞态从未发生，
    // 后面那条「坐标不被迟到写入覆盖」会变成恒真断言。这条即 R18 的负向对照。
    const submenu = await waitFor(
      () => getContextMenuPanel('.context-submenu'),
      panel => Boolean(panel.style.left && panel.style.top && panel.dataset.wuiPresence === 'open'),
      'Expected the reopened submenu to be positioned'
    )
    expect(submenu).toBe(panelBeforeClose)

    // 放行被扣的首次定位前，先记录重开定位已写入的 inline left/top：其坐标已被重开
    // 定位覆盖，迟到的旧写入必须被丢弃而非覆盖——与「主 menu 快速 openAt」用例同一契约形态。
    const reopenLeft = submenu.style.left
    const reopenTop = submenu.style.top
    expect(reopenLeft).not.toBe('')
    expect(reopenTop).not.toBe('')

    positioningStaleGate.release?.()
    await waitForFrame()
    await waitForFrame()

    // submenu 的 inline left/top 不应因迟到旧定位而改变（代际竞态契约，非几何断言）。
    expect(submenu.style.left).toBe(reopenLeft)
    expect(submenu.style.top).toBe(reopenTop)
    expectVisibleInMenuScrim(submenu, dialog)
    expect(menu.isOpen).toBe(true)
    expect(submenu.textContent).toContain('PDF')
  })

  it('dialog 从 drawer 内打开时自身进入 top layer', async () => {
    const drawerDialog = await openDrawerDialog()
    const component = document.createElement('web-ui-dialog')
    component.textContent = 'Nested dialog'
    drawerDialogAppend(drawerDialog, component)
    await component.updateComplete

    component.showModal()
    await component.updateComplete
    await waitForFrame()

    const nestedDialog = queryA11y<HTMLDialogElement>(component, 'dialog')
    expect(drawerDialog.matches(':modal')).toBe(true)
    expect(nestedDialog?.open).toBe(true)
    expect(nestedDialog?.matches(':modal')).toBe(true)
  })

  it.each(['web-ui-combobox', 'web-ui-multi-select'] as const)(
    '%s 在 modal dialog 内的 +N popover 挂入原生 dialog top layer 并可交互',
    async tagName => {
      const dialog = await openModalDialog()
      const control = document.createElement(tagName) as WebUiCombobox | WebUiMultiSelect
      control.portal = true
      control.style.setProperty('--wui-input-width', '200px')
      control.maxTags = 1
      control.innerHTML = `
        <web-ui-option value="a" label="Alpha">Alpha</web-ui-option>
        <web-ui-option value="b" label="Beta">Beta</web-ui-option>
        <web-ui-option value="c" label="Gamma">Gamma</web-ui-option>
      `
      control.value = ['a', 'b', 'c']
      drawerDialogAppend(dialog, control)
      await control.updateComplete

      await pollUntil(() => Boolean(control.shadowRoot?.querySelector('.token-overflow')), '+N 折叠胶囊未出现')
      const overflowBtn = query<HTMLButtonElement>(control.shadowRoot, '.token-overflow')
      const popover = query<WebUiPopover>(control.shadowRoot, '.token-overflow-popover')

      overflowBtn.click()
      await pollUntil(() => popover.isOpen, '+N popover 未打开')
      await waitForFrame()
      await waitForFrame()

      const panel = getPortalPanel(dialog, '.popover-panel')
      expectVisibleInDialog(panel, dialog)
      const removeBtn = query<HTMLButtonElement>(panel, '.token-remove')
      removeBtn.click()
      await control.updateComplete
      expect(control.value).toHaveLength(2)
    }
  )

  it('drawer 内 combobox 的 +N popover 挂入 drawer 原生 dialog top layer', async () => {
    const dialog = await openDrawerDialog()
    const combobox = document.createElement('web-ui-combobox')
    combobox.portal = true
    combobox.style.setProperty('--wui-input-width', '200px')
    combobox.maxTags = 1
    combobox.innerHTML = `
      <web-ui-option value="a" label="Alpha">Alpha</web-ui-option>
      <web-ui-option value="b" label="Beta">Beta</web-ui-option>
    `
    combobox.value = ['a', 'b']
    drawerDialogAppend(dialog, combobox)
    await combobox.updateComplete

    await pollUntil(() => Boolean(combobox.shadowRoot?.querySelector('.token-overflow')), '+N 折叠胶囊未出现')
    const overflowBtn = query<HTMLButtonElement>(combobox.shadowRoot, '.token-overflow')
    const popover = query<WebUiPopover>(combobox.shadowRoot, '.token-overflow-popover')

    overflowBtn.click()
    await pollUntil(() => popover.isOpen, '+N popover 未打开')
    await waitForFrame()
    await waitForFrame()

    const panel = getPortalPanel(dialog, '.popover-panel')
    expectVisibleInDialog(panel, dialog)
    expect(popover.isOpen).toBe(true)
  })

  it('slot-in-slot 包装组件内 combobox 的 +N popover 仍挂入原生 dialog top layer', async () => {
    const wrapperTag = 'test-slot-forward-dialog'
    if (!customElements.get(wrapperTag)) {
      class SlotForwardDialog extends HTMLElement {
        constructor() {
          super()
          const shadow = this.attachShadow({ mode: 'open' })
          shadow.innerHTML = '<web-ui-dialog><slot></slot></web-ui-dialog>'
        }
      }
      customElements.define(wrapperTag, SlotForwardDialog)
    }

    const wrapper = document.createElement(wrapperTag)
    const combobox = document.createElement('web-ui-combobox')
    combobox.portal = true
    combobox.style.setProperty('--wui-input-width', '200px')
    combobox.maxTags = 1
    combobox.innerHTML = `
      <web-ui-option value="a" label="Alpha">Alpha</web-ui-option>
      <web-ui-option value="b" label="Beta">Beta</web-ui-option>
    `
    combobox.value = ['a', 'b']
    wrapper.append(combobox)
    document.body.append(wrapper)

    const innerDialogHost = query<WebUiDialog>(wrapper.shadowRoot, 'web-ui-dialog')
    await innerDialogHost.updateComplete
    innerDialogHost.open = true
    await innerDialogHost.updateComplete

    const nativeDialog = getDialog(innerDialogHost)
    await pollUntil(() => nativeDialog.open && nativeDialog.matches(':modal'), '内层 dialog 未打开')
    await combobox.updateComplete
    await pollUntil(() => Boolean(combobox.shadowRoot?.querySelector('.token-overflow')), '+N 折叠胶囊未出现')

    const overflowBtn = query<HTMLButtonElement>(combobox.shadowRoot, '.token-overflow')
    const popover = query<WebUiPopover>(combobox.shadowRoot, '.token-overflow-popover')
    overflowBtn.click()
    await pollUntil(() => popover.isOpen, '+N popover 未打开')
    await waitForFrame()
    await waitForFrame()

    const panel = getPortalPanel(nativeDialog, '.popover-panel')
    expectVisibleInDialog(panel, nativeDialog)
    expect(popover.isOpen).toBe(true)
  })
})

async function openModalDialog(): Promise<HTMLDialogElement> {
  const modal = document.createElement('web-ui-dialog')
  document.body.append(modal)
  await modal.updateComplete

  modal.open = true
  await modal.updateComplete

  const dialog = getDialog(modal)
  await pollUntil(() => dialog.open && dialog.matches(':modal'), 'Expected modal dialog to open')
  await waitForFrame()
  await waitForFrame()
  return dialog
}

function getPortalPanel(dialog: HTMLDialogElement, selector: string): HTMLElement {
  const host = Array.from(dialog.children).find(element => element.shadowRoot?.querySelector(selector))
  const panel = host?.shadowRoot?.querySelector<HTMLElement>(selector)
  if (!panel) throw new Error(`Expected a ${selector} panel inside the drawer dialog`)
  return panel
}

function drawerDialogAppend(dialog: HTMLDialogElement, element: HTMLElement) {
  const drawer = dialog.getRootNode() as ShadowRoot
  const host = drawer.host as HTMLElement
  element.style.display = 'block'
  element.style.padding = '16px'
  host.append(element)
  return element
}
