import '..'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { cleanupElement, query, queryA11y, spyEvents, waitForUpdate } from '@/shared/test-utils'

import type { WebUiDrawer } from '..'

// jsdom 没有原生 dialog 的 modal 语义。**逐 spec 局部**补足 showModal/close 对 open 的
// 影响 —— 装全局 shim 会让其它共享 presence 的 spec 里 `showModal?.()` 真正执行，
// 改变那些 spec 既有的观察点。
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

/*
 * drawer 关闭兜底窗口（shared/overlay/modal-dialog.ts 的
 * `getTransitionDuration(dialog) + 80`），环境口径不同：
 * - 真浏览器：退出过渡 --wui-duration-drawer-exit 默认 240ms → 窗口 320ms；
 * - jsdom：读不到阴影样式表，getTransitionDuration 落到 presence.ts 的
 *   DEFAULT_EXIT_DURATION（160ms）→ 窗口 240ms。
 * 推进常量取越过**较大口径**（320ms）的余量，两种环境下兜底都已收敛；它不是精确镜像，
 * 只是「越过整窗」的观察预算。16ms 的帧步进与此无关，保持字面。
 */
const CLOSE_FALLBACK_ADVANCE_MS = 400

/*
 * 拖拽释放收尾的兜底窗口（drawer/drag-controller.ts 的
 * `setTimeout(() => finishSettle(), duration + SETTLE_GRACE_MS)`）：
 * `duration` 是 `_settleDuration` 的返回值，钳在 [SETTLE_MIN_MS=180, SETTLE_MAX_MS=420]ms，
 * 加宽限 SETTLE_GRACE_MS=80ms 后窗口上界 500ms。推进取越过上界的余量——它与上面的
 * 关闭兜底是**两个不同的定时器**，窗口口径互不通用。
 */
const DRAG_SETTLE_ADVANCE_MS = 600

function createDrawer(): WebUiDrawer {
  const el = document.createElement('web-ui-drawer')
  document.body.appendChild(el)
  return el
}

/**
 * 关闭 button 按「有可访问名」定位，不按名字字面量（对齐 dialog 套件政策，
 * `closable.spec.ts` 的同名 helper）：可访问名必须存在是 AT 契约，具体文案走内置英文
 * 回退（ADR-0003）、可用 `aria-close-label` 覆盖——钉住 "Close" 字面量会让回退文案的
 * 调整误伤测试（假红类）。
 */
function closeButton(el: WebUiDrawer): HTMLElement | null {
  return (
    [...(el.shadowRoot?.querySelectorAll<HTMLElement>('[aria-label]') ?? [])].find(
      node => node.getAttribute('aria-label')?.trim() !== ''
    ) ?? null
  )
}

function dispatchTransformTransitionEnd(dialog: HTMLDialogElement) {
  const event = new Event('transitionend', { bubbles: true })
  Object.defineProperty(event, 'propertyName', { value: 'transform' })
  dialog.querySelector('.wui-drawer-motion')!.dispatchEvent(event)
}

function dispatchEscapeKey(target: EventTarget) {
  const event = new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    composed: true,
    cancelable: true
  })
  target.dispatchEvent(event)
  return event
}

/*
 * 真实浏览器的「点 backdrop 关闭」是一条 pointerdown（起点在 backdrop 上）+ 近静止 click 的
 * 指针链路。`dialog.click()` 的 detail 为 0、不来自指针，组件会忽略它（对齐
 * image-preview 的守卫，防止程序化 click 消费上一次指针交互的残留记录），所以
 * 测试 backdrop 关闭语义必须派发完整的指针链路。
 */
function clickBackdrop(dialog: HTMLDialogElement, clientX = 20, clientY = 20) {
  dialog.dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true, clientX, clientY })
  )
  dialog.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX, clientY }))
}

/** 定位器（非断言）：拖拽 drag zone 没有公开 role/aria，只能用内部 class 拿到它来派发指针事件。 */
function getDragZone(el: WebUiDrawer): HTMLElement {
  return query<HTMLElement>(el.shadowRoot, '.wui-drawer-drag-zone')
}

function openChangeEvents(el: WebUiDrawer): CustomEvent<{ open: boolean }>[] {
  const events: CustomEvent<{ open: boolean }>[] = []
  el.addEventListener('open-change', event => events.push(event as CustomEvent<{ open: boolean }>))
  return events
}

afterEach(() => {
  // 用例中途失败时不会走到体内的 vi.useRealTimers()，在这里统一复位。
  vi.useRealTimers()
  document.body.replaceChildren()
})

/*
 * 属性契约。
 *
 * 属性反射本身是公开契约（消费方按 `[placement=...]` 写样式，也按属性驱动组件），
 * 因此反射留下来了；但「非法值回退」与「默认值」合成一条，不各占一条用例。
 */
describe('WebUiDrawer 属性', () => {
  it('open 反射到 host，并随赋值来回切换', async () => {
    const el = createDrawer()

    el.open = true
    await waitForUpdate(el)
    expect(el.hasAttribute('open')).toBe(true)

    el.open = false
    await waitForUpdate(el)
    expect(el.hasAttribute('open')).toBe(false)

    cleanupElement(el)
  })

  it('placement 默认 right；非法值回退到默认值', async () => {
    const el = createDrawer()
    await waitForUpdate(el)
    expect(el.getAttribute('placement')).toBe('right')
    expect(el.placement).toBe('right')

    // 非法值必须落到默认档而不是照单全收 —— 照单全收会让 panel 停在一个不存在的
    // placement 上，样式全部失配且用户无从察觉。
    el.placement = 'invalid' as 'right'
    await waitForUpdate(el)
    expect(el.placement).toBe('right')
    expect(el.getAttribute('placement')).toBe('right')

    cleanupElement(el)
  })

  it('placement 反映到 host 属性', async () => {
    const el = createDrawer()

    for (const placement of ['left', 'top', 'bottom'] as const) {
      el.placement = placement
      await waitForUpdate(el)
      expect(el.getAttribute('placement')).toBe(placement)
    }

    cleanupElement(el)
  })

  it('closable 默认关闭，为 true 时反射到 host 并渲染关闭入口', async () => {
    const el = createDrawer()
    await waitForUpdate(el)
    expect(el.closable).toBe(false)
    // 负向形式是「不存在可访问名为关闭的按钮」（见 closeButton 注释），不钉 "Close" 字面量。
    expect(closeButton(el)).toBeNull()

    el.closable = true
    await waitForUpdate(el)
    expect(el.hasAttribute('closable')).toBe(true)
    expect(closeButton(el)).toBeTruthy()

    cleanupElement(el)
  })

  it('draggable 默认关闭且不反射，为 true 时反射', async () => {
    const el = createDrawer()
    await waitForUpdate(el)
    expect(el.draggable).toBe(false)
    expect(el.hasAttribute('draggable')).toBe(false)

    el.draggable = true
    await waitForUpdate(el)
    expect(el.hasAttribute('draggable')).toBe(true)

    cleanupElement(el)
  })

  it('heading 成为 dialog 的可访问名称来源', async () => {
    const el = createDrawer()
    el.heading = '我的标题'
    await waitForUpdate(el)

    const dialog = queryA11y<HTMLDialogElement>(el, 'dialog')
    expect(dialog?.getAttribute('aria-labelledby')).toBe('wui-drawer-heading')
    expect(el.shadowRoot?.getElementById('wui-drawer-heading')?.textContent?.trim()).toBe('我的标题')
    cleanupElement(el)
  })

  it('headless：aria-dialog-label 提供可访问名称', async () => {
    const el = createDrawer()
    el.headless = true
    el.ariaDialogLabel = 'Main navigation'
    await waitForUpdate(el)

    const dialog = query<HTMLDialogElement>(el.shadowRoot, 'dialog')
    // 可访问名称是硬契约（政策第 3 条）：headless drawer 没有可见标题，
    // 名称只能来自 aria-dialog-label，丢了它屏幕阅读器只报「dialog」。
    expect(dialog.getAttribute('aria-label')).toBe('Main navigation')
    expect(dialog.hasAttribute('aria-labelledby')).toBe(false)
    cleanupElement(el)
  })

  it('打开期间切换 headless：保留同一个处于 top layer 的 dialog', async () => {
    const el = createDrawer()
    el.open = true
    await waitForUpdate(el)

    const dialog = query<HTMLDialogElement>(el.shadowRoot, 'dialog')
    expect(dialog.open).toBe(true)

    // 换掉 dialog 元素会让 panel 退出 top layer：用户看到 backdrop 与 panel 分离，
    // 键盘路由与滚动锁都跟着断。
    el.headless = true
    await waitForUpdate(el)

    expect(queryA11y<HTMLDialogElement>(el, 'dialog')).toBe(dialog)
    expect(dialog.open).toBe(true)
    cleanupElement(el)
  })
})

/*
 * 滚动锁。
 *
 * 锁定期间页面不能被滚走 —— 这正是 drawer 打开时用户依赖的行为；两实例时先释放的那个
 * 不能把锁一起解开（drawer 叠 drawer，内层关掉后外层仍开着，页面必须继续锁着）。
 */
describe('WebUiDrawer 滚动锁', () => {
  it('默认打开时锁定页面滚动', async () => {
    const el = createDrawer()
    el.open = true
    await waitForUpdate(el)

    expect(document.documentElement.style.overflow).toBe('hidden')
    cleanupElement(el)
  })

  it('no-scroll-lock 为 true 时不锁定页面滚动', async () => {
    const el = createDrawer()
    el.setAttribute('no-scroll-lock', '')
    el.open = true
    await waitForUpdate(el)

    expect(document.documentElement.style.overflow).toBe('')
    cleanupElement(el)
  })

  it('打开期间切换 no-scroll-lock 立即恢复页面滚动', async () => {
    const el = createDrawer()
    el.open = true
    await waitForUpdate(el)

    el.setAttribute('no-scroll-lock', '')
    await waitForUpdate(el)

    expect(document.documentElement.style.overflow).toBe('')
    cleanupElement(el)
  })
})

describe('WebUiDrawer 事件：open-change', () => {
  it('程序开合都不派发 open-change（它只报告用户意图）', async () => {
    const el = createDrawer()
    const [events] = spyEvents<CustomEvent<{ open: boolean }>>(el, 'open-change')

    el.open = true
    await waitForUpdate(el)
    el.open = false
    await waitForUpdate(el)
    // 重复赋同一个值同样不派发：消费方据事件驱动副作用，噪声事件会重复触发。
    el.open = true
    await waitForUpdate(el)

    expect(events).toHaveLength(0)
    cleanupElement(el)
  })

  it('show() 设置 open 但不派发 open-change', async () => {
    const el = createDrawer()
    const [events] = spyEvents<CustomEvent<{ open: boolean }>>(el, 'open-change')

    el.show()
    await waitForUpdate(el)
    expect(el.open).toBe(true)

    // 已打开时重复 show 也不派发。
    el.show()
    await waitForUpdate(el)
    expect(events).toHaveLength(0)
    cleanupElement(el)
  })

  it('点击内置关闭 button：关闭 drawer 并派发一次 open-change(false)', async () => {
    const el = createDrawer()
    el.closable = true
    el.open = true
    await waitForUpdate(el)

    const events = openChangeEvents(el)
    closeButton(el)!.click()
    await waitForUpdate(el)

    expect(el.open).toBe(false)
    expect(events.map(event => event.detail.open)).toEqual([false])
    cleanupElement(el)
  })
})

/*
 * controlled 语义：用户动作只**请求**关闭，open 归消费方写回。
 *
 * drawer 自改 open 会让受控用法彻底失效（消费方拿到的事件与它自己的状态对不上），
 * 而 native dialog 的关闭请求又必须被真正撤销 —— 两头都要断。
 */
describe('WebUiDrawer controlled', () => {
  it('Escape 与 backdrop 点击都只请求 open=false，不自行修改 open', async () => {
    const el = createDrawer()
    el.controlled = true
    el.open = true
    await waitForUpdate(el)

    const events = openChangeEvents(el)
    const dialog = query<HTMLDialogElement>(el.shadowRoot, 'dialog')
    dispatchEscapeKey(dialog)
    await waitForUpdate(el)

    expect(el.open).toBe(true)
    expect(events.map(event => event.detail.open)).toEqual([false])

    clickBackdrop(dialog)
    await waitForUpdate(el)

    expect(el.open).toBe(true)
    expect(events.map(event => event.detail.open)).toEqual([false, false])
    cleanupElement(el)
  })

  it('内置关闭 button 仅请求关闭，不自行修改 open', async () => {
    const el = createDrawer()
    el.closable = true
    el.controlled = true
    el.open = true
    await waitForUpdate(el)

    const events = openChangeEvents(el)
    closeButton(el)!.click()
    await waitForUpdate(el)

    expect(el.open).toBe(true)
    expect(events.map(event => event.detail.open)).toEqual([false])
    cleanupElement(el)
  })

  it('controlled 消费方回写 open=false 后，drawer 真正关闭', async () => {
    const el = createDrawer()
    el.controlled = true
    el.open = true
    await waitForUpdate(el)

    const dialog = query<HTMLDialogElement>(el.shadowRoot, 'dialog')
    el.addEventListener('open-change', event => {
      if (!(event as CustomEvent<{ open: boolean }>).detail.open) el.open = false
    })

    dispatchEscapeKey(dialog)
    await waitForUpdate(el)

    expect(el.open).toBe(false)
    dispatchTransformTransitionEnd(dialog)
    await waitForUpdate(el)
    expect(dialog.open).toBe(false)
    cleanupElement(el)
  })
})

/*
 * 关闭过渡与 top layer。
 *
 * drawer 关闭时必须播完退出动画才真正离开 top layer：dialog 提前 `close()` 会让 backdrop 先
 * 消失而 panel 还在原地滑出，用户看到的是「backdrop 先没了」。`transitionend` 缺失时（用户
 * 在动画播完前就切走 tab、或 reduced motion 下过渡根本没跑）由兜底定时器收尾，
 * 否则 drawer 永久卡在打开态。
 */
describe('WebUiDrawer 关闭生命周期', () => {
  it('关闭过渡完成前 dialog 留在 top layer，完成后关闭', async () => {
    vi.useFakeTimers()
    const el = createDrawer()
    el.open = true
    await waitForUpdate(el)
    await vi.advanceTimersByTimeAsync(16)
    const dialog = queryA11y<HTMLDialogElement>(el, 'dialog')

    const events = openChangeEvents(el)

    el.close()
    await waitForUpdate(el)
    expect(el.open).toBe(false)
    expect(dialog?.open).toBe(true)

    if (dialog) dispatchTransformTransitionEnd(dialog)
    expect(el.open).toBe(false)
    expect(events).toHaveLength(0)
    expect(dialog?.open).toBe(false)

    vi.useRealTimers()
    cleanupElement(el)
  })

  it('transitionend 缺失时兜底定时器完成关闭', async () => {
    vi.useFakeTimers()
    const el = createDrawer()
    el.open = true
    await waitForUpdate(el)
    await vi.advanceTimersByTimeAsync(16)
    const dialog = queryA11y<HTMLDialogElement>(el, 'dialog')

    // 不派发 transitionend（reduced motion 下过渡不跑）：drawer 必须仍能收尾，
    // 否则它永远停在「open=false 但 dialog 仍开着」的卡死态。
    el.close()
    await waitForUpdate(el)
    await vi.advanceTimersByTimeAsync(CLOSE_FALLBACK_ADVANCE_MS)

    expect(dialog?.open).toBe(false)

    vi.useRealTimers()
    cleanupElement(el)
  })

  it('关闭过程中重新打开会取消关闭与兜底定时器', async () => {
    vi.useFakeTimers()
    const el = createDrawer()
    el.open = true
    await waitForUpdate(el)
    await vi.advanceTimersByTimeAsync(16)
    const dialog = queryA11y<HTMLDialogElement>(el, 'dialog')

    el.close()
    await waitForUpdate(el)
    expect(dialog?.open).toBe(true)

    // 快速连点：关闭后立刻重开。兜底定时器若没被取消，它会在重开后把 drawer 关掉 ——
    // 表现为「快速连点后 drawer 开了又自己消失」。
    el.show()
    await waitForUpdate(el)
    await vi.advanceTimersByTimeAsync(16)
    expect(el.open).toBe(true)
    expect(dialog?.open).toBe(true)

    if (dialog) dispatchTransformTransitionEnd(dialog)
    await vi.advanceTimersByTimeAsync(CLOSE_FALLBACK_ADVANCE_MS)
    expect(dialog?.open).toBe(true)

    vi.useRealTimers()
    cleanupElement(el)
  })

  it('重开后到达的过期 close 事件不误关刚重开的 drawer；真实外部关闭仍生效', async () => {
    vi.useFakeTimers()
    const el = createDrawer()
    el.open = true
    await waitForUpdate(el)
    await vi.advanceTimersByTimeAsync(16)

    const dialog = query<HTMLDialogElement>(el.shadowRoot, 'dialog')

    // 关闭：jsdom 的 dialog.close() 不派发 close 事件，finishClosing 置位
    // self-close 标志后事件永远「在路上」——等价于真实浏览器中异步 close 事件
    // 尚未送达的状态。等待 fallback 计时器触发 finishClosing → dialog.close()。
    el.open = false
    await waitForUpdate(el)
    await vi.advanceTimersByTimeAsync(CLOSE_FALLBACK_ADVANCE_MS)
    expect(dialog.open).toBe(false)

    // 快速重开：真实浏览器中上一会话排队的 close 事件可能在此之后才到达。
    el.open = true
    await waitForUpdate(el)
    await vi.advanceTimersByTimeAsync(16)
    expect(dialog.open).toBe(true)

    // 模拟上一会话的过期 close 事件此刻才到达：不得把刚重开的 drawer 误关
    // （否则重开即被误关，表现为连续 toggle 丢失过渡动画——真机「快速连点后后续
    // drawer toggle 丢失过渡」的根因之一）。
    dialog.dispatchEvent(new Event('close'))
    await waitForUpdate(el)
    expect(el.open).toBe(true)
    expect(dialog.open).toBe(true)

    // self-close 标志已被上一步消费：真实外部关闭（如表单 method="dialog"）
    // 仍走正常关闭管线。
    dialog.dispatchEvent(new Event('close'))
    await waitForUpdate(el)
    expect(el.open).toBe(false)

    vi.useRealTimers()
    cleanupElement(el)
  })

  it('子元素冒泡上来的 cancel 事件不触发 preventDefault 也不关闭 drawer', async () => {
    const el = createDrawer()
    const input = document.createElement('input')
    input.type = 'file'
    el.append(input)
    el.open = true
    await waitForUpdate(el)

    const event = new Event('cancel', { bubbles: true, cancelable: true, composed: true })
    input.dispatchEvent(event)
    await waitForUpdate(el)

    expect(event.defaultPrevented).toBe(false)
    expect(el.open).toBe(true)
    cleanupElement(el)
  })
})

/*
 * Escape 与 backdrop 的关闭语义。
 *
 * 两者的默认值相反（Escape 关、backdrop 也关），`no-backdrop-close` 只改后者：
 * 带上该属性后用户仍有 Escape 这条键盘出口，同时点 backdrop 不再误关。
 */
describe('WebUiDrawer Escape 与 backdrop', () => {
  it('默认点 backdrop 关闭 drawer', async () => {
    const el = createDrawer()
    el.open = true
    await waitForUpdate(el)

    clickBackdrop(query<HTMLDialogElement>(el.shadowRoot, 'dialog'))
    await waitForUpdate(el)

    expect(el.open).toBe(false)
    cleanupElement(el)
  })

  it('no-backdrop-close：点 backdrop 不关闭', async () => {
    const el = createDrawer()
    el.setAttribute('no-backdrop-close', '')
    el.open = true
    await waitForUpdate(el)

    expect(el.noBackdropClose).toBe(true)
    clickBackdrop(query<HTMLDialogElement>(el.shadowRoot, 'dialog'))
    await waitForUpdate(el)

    expect(el.open).toBe(true)
    cleanupElement(el)
  })

  it('no-backdrop-close 时 Escape 仍通过关闭过渡退出', async () => {
    vi.useFakeTimers()
    const el = createDrawer()
    el.setAttribute('no-backdrop-close', '')
    el.open = true
    await waitForUpdate(el)
    await vi.advanceTimersByTimeAsync(16)
    const dialog = queryA11y<HTMLDialogElement>(el, 'dialog')

    // Escape 不能被 no-backdrop-close 一起挡掉 —— 它只该管 backdrop 点击。
    // 若这条被误挡，用户在没有鼠标的场景下就彻底关不掉 drawer。
    const event = new Event('cancel', { cancelable: true })
    expect(dialog).not.toBeNull()
    dialog!.dispatchEvent(event)
    await waitForUpdate(el)

    expect(event.defaultPrevented).toBe(true)
    expect(el.open).toBe(false)
    expect(dialog?.open).toBe(true)

    if (dialog) dispatchTransformTransitionEnd(dialog)
    expect(dialog?.open).toBe(false)

    vi.useRealTimers()
    cleanupElement(el)
  })

  it('no-escape-close 按 Boolean 语义双向同步', async () => {
    const el = createDrawer()

    el.noEscapeClose = true
    await waitForUpdate(el)
    expect(el.hasAttribute('no-escape-close')).toBe(true)

    el.noEscapeClose = false
    await waitForUpdate(el)
    expect(el.hasAttribute('no-escape-close')).toBe(false)

    el.setAttribute('no-escape-close', 'false')
    await waitForUpdate(el)
    expect(el.noEscapeClose).toBe(true)
    cleanupElement(el)
  })

  it('no-escape-close：Escape 与原生 cancel 都不关闭、也不派发 open-change；backdrop 仍关闭', async () => {
    const el = createDrawer()
    el.controlled = true
    el.noEscapeClose = true
    el.open = true
    await waitForUpdate(el)
    const dialog = query<HTMLDialogElement>(el.shadowRoot, 'dialog')
    const events = openChangeEvents(el)

    const keydown = dispatchEscapeKey(dialog)
    await waitForUpdate(el)
    expect(keydown.defaultPrevented).toBe(true)

    // 非 composed 的 keydown 到不了 document 上的仲裁者，只能由组件自身的 keydown 兜底拦下。
    const localKeydown = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    dialog.dispatchEvent(localKeydown)
    await waitForUpdate(el)
    expect(localKeydown.defaultPrevented).toBe(true)

    // cancel 仍须 preventDefault：否则 UA 会原生关掉 dialog，绕开组件状态。
    const cancel = new Event('cancel', { cancelable: true })
    expect(dialog.dispatchEvent(cancel)).toBe(false)
    await waitForUpdate(el)

    expect(events).toHaveLength(0)
    expect(el.open).toBe(true)

    // 只挡 Escape：backdrop 这条出口照常发出关闭请求。
    clickBackdrop(dialog)
    await waitForUpdate(el)
    expect(events.map(event => event.detail.open)).toEqual([false])
    cleanupElement(el)
  })

  it('no-escape-close 运行时摘除后 Escape 恢复关闭', async () => {
    const el = createDrawer()
    el.noEscapeClose = true
    el.open = true
    await waitForUpdate(el)
    const dialog = query<HTMLDialogElement>(el.shadowRoot, 'dialog')

    dispatchEscapeKey(dialog)
    await waitForUpdate(el)
    expect(el.open).toBe(true)

    el.noEscapeClose = false
    await waitForUpdate(el)
    dispatchEscapeKey(dialog)
    await waitForUpdate(el)
    expect(el.open).toBe(false)
    cleanupElement(el)
  })
})

/*
 * 原生 dialog 的关闭请求。
 *
 * 表单 `method="dialog"` 与宿主程序化 `dialog.close()` 都会真的把 dialog 关掉。
 * 组件必须把它当成用户关闭处理（同步 open、派发 open-change），否则 drawer 的
 * `open` 会与真实 dialog 状态脱节，后续 show() 直接失灵。
 */
describe('WebUiDrawer 原生 dialog 关闭', () => {
  it('controlled 时恢复 native dialog 并仅请求关闭', async () => {
    const el = createDrawer()
    el.controlled = true
    el.open = true
    await waitForUpdate(el)
    const dialog = query<HTMLDialogElement>(el.shadowRoot, 'dialog')
    const events = openChangeEvents(el)

    dialog.close()
    dialog.dispatchEvent(new Event('close'))
    await waitForUpdate(el)

    // 受控下组件替宿主把 dialog 拉回打开态，panel 不会凭空消失。
    expect(el.open).toBe(true)
    expect(dialog.open).toBe(true)
    expect(events.map(event => event.detail.open)).toEqual([false])
    cleanupElement(el)
  })

  it('原生关闭后同步 open 并允许再次 show', async () => {
    const el = createDrawer()
    el.open = true
    await waitForUpdate(el)
    const dialog = queryA11y<HTMLDialogElement>(el, 'dialog')
    const events = openChangeEvents(el)

    expect(dialog).not.toBeNull()
    dialog!.close()
    dialog!.dispatchEvent(new Event('close'))
    await waitForUpdate(el)

    expect(el.open).toBe(false)
    expect(events.map(event => event.detail.open)).toEqual([false])

    // 同步之后必须还能重开：状态不同步时 show() 会被当成「已经开着」而空转。
    el.show()
    await waitForUpdate(el)
    expect(el.open).toBe(true)
    expect(dialog?.open).toBe(true)

    cleanupElement(el)
  })
})

/*
 * 拖拽关闭（手势与状态转换）。
 *
 * 判据只留阈值行为（拖过阈值 → open=false + 一次 open-change）与归宿（open、原生
 * dialog、事件次数）。拖动过程中的 transform 位移、backdrop opacity 与 `is-dragging`
 * 等内部状态类不留 —— 定位 drag zone 用内部 class 只是为了派发事件，断言仍落在公开面上。
 */
describe('WebUiDrawer 拖拽关闭', () => {
  /** 沿闭合方向（默认 right → 向右）拖过阈值后松手。首段 move 只用于校准判定零点。 */
  async function dragToClose(el: WebUiDrawer, from = 300, to = 520) {
    const zone = getDragZone(el)
    zone.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true, clientX: from }))
    await waitForUpdate(el)
    zone.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, pointerId: 1, isPrimary: true, clientX: from + 40 })
    )
    await waitForUpdate(el)
    zone.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, isPrimary: true, clientX: to }))
    await waitForUpdate(el)
    zone.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true, clientX: to }))
    await waitForUpdate(el)
    // 释放后的收尾已交还 CSS transition（issue #123）：jsdom 不运行过渡、也不派发
    // transitionend，收尾由拖拽收尾的兜底定时器完成，这里把时间推过它（窗口见
    // DRAG_SETTLE_ADVANCE_MS 注释）。
    await vi.advanceTimersByTimeAsync(DRAG_SETTLE_ADVANCE_MS)
    await waitForUpdate(el)
  }

  it('draggable 时拖过阈值走关闭管线', async () => {
    vi.useFakeTimers()
    const el = createDrawer()
    el.draggable = true
    el.open = true
    await waitForUpdate(el)
    await vi.advanceTimersByTimeAsync(16)

    const events = openChangeEvents(el)
    await dragToClose(el)

    // 用户手势关闭与点击关闭 button 同语义：派发一次 open-change(false)
    expect(el.open).toBe(false)
    expect(events.map(event => event.detail.open)).toEqual([false])

    vi.useRealTimers()
    cleanupElement(el)
  })

  it('未启用 draggable 时，同样的指针序列既不关闭也不派发 open-change', async () => {
    vi.useFakeTimers()
    const el = createDrawer()
    el.open = true
    await waitForUpdate(el)
    await vi.advanceTimersByTimeAsync(16)

    const events = openChangeEvents(el)
    const dialog = query<HTMLDialogElement>(el.shadowRoot, 'dialog')

    dialog.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true, clientX: 300 })
    )
    await waitForUpdate(el)
    dialog.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, pointerId: 1, isPrimary: true, clientX: 520 })
    )
    await waitForUpdate(el)
    dialog.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true, clientX: 520 }))
    await waitForUpdate(el)

    // panel 内容上落手不该触发拖拽关闭：正文可滚动、可选中，只有 drag zone 才是起手区。
    expect(el.open).toBe(true)
    expect(events).toHaveLength(0)

    vi.useRealTimers()
    cleanupElement(el)
  })

  it('controlled 下拖拽松手只派发 open-change 请求，不修改 open', async () => {
    vi.useFakeTimers()
    const el = createDrawer()
    el.draggable = true
    el.controlled = true
    el.open = true
    await waitForUpdate(el)
    await vi.advanceTimersByTimeAsync(16)

    const events = openChangeEvents(el)
    await dragToClose(el)

    expect(el.open).toBe(true)
    expect(events.map(event => event.detail.open)).toEqual([false])

    vi.useRealTimers()
    cleanupElement(el)
  })

  it('拖拽进行中 Escape 被抑制；手势结束后 Escape 恢复关闭', async () => {
    vi.useFakeTimers()
    const el = createDrawer()
    el.draggable = true
    el.open = true
    await waitForUpdate(el)
    await vi.advanceTimersByTimeAsync(16)

    const dragZone = getDragZone(el)
    const events = openChangeEvents(el)

    dragZone.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true, clientX: 300 })
    )
    await waitForUpdate(el)
    const dialog = query<HTMLDialogElement>(el.shadowRoot, 'dialog')

    // 按住拖拽时按 Escape 会把 panel「关一半」——它留在原地，用户无从恢复。
    dispatchEscapeKey(dialog)
    await waitForUpdate(el)
    expect(events).toHaveLength(0)
    expect(el.open).toBe(true)

    dragZone.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true, clientX: 300 })
    )
    await waitForUpdate(el)
    dispatchEscapeKey(dialog)
    await waitForUpdate(el)
    expect(events).toHaveLength(1)
    expect(el.open).toBe(false)

    vi.useRealTimers()
    cleanupElement(el)
  })

  it('no-escape-close：拖拽手势结束后 Escape 仍被禁止', async () => {
    vi.useFakeTimers()
    const el = createDrawer()
    el.draggable = true
    el.noEscapeClose = true
    el.open = true
    await waitForUpdate(el)
    await vi.advanceTimersByTimeAsync(16)

    const dragZone = getDragZone(el)
    const events = openChangeEvents(el)
    dragZone.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true, clientX: 300 })
    )
    await waitForUpdate(el)
    dragZone.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true, clientX: 300 })
    )
    await waitForUpdate(el)

    dispatchEscapeKey(query<HTMLDialogElement>(el.shadowRoot, 'dialog'))
    await waitForUpdate(el)
    expect(events).toHaveLength(0)
    expect(el.open).toBe(true)

    vi.useRealTimers()
    cleanupElement(el)
  })
})
