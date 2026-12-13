import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { waitForFrame } from '@/shared/test-utils'

import { defineModalDialog, type ModalDialogApi } from '../modal-dialog'

const activeModals: Array<{ disconnect: () => void }> = []

afterEach(() => {
  while (activeModals.length > 0) activeModals.pop()?.disconnect()
  document.body.replaceChildren()
  document.documentElement.style.overflow = ''
  vi.restoreAllMocks()
})

function createModalHarness(options: { noScrollLock?: boolean; inert?: boolean } = {}) {
  const host = document.createElement('div')
  const shadow = host.attachShadow({ mode: 'open' })
  const dialog = document.createElement('dialog')
  // jsdom 缺少 showModal / close，局部按实例打桩，不装全局 shim
  dialog.showModal = vi.fn<() => void>(() => {
    dialog.setAttribute('open', '')
  })
  dialog.close = vi.fn<() => void>(() => {
    dialog.removeAttribute('open')
  })
  shadow.append(dialog)
  document.body.append(host)

  let open = false
  let noScrollLock = options.noScrollLock ?? false
  let inert = options.inert ?? false
  const requestClose = vi.fn<() => void>()
  const onClosed = vi.fn<() => void>()

  const modal = defineModalDialog().make({
    host,
    getDialog: () => dialog,
    isConnected: () => host.isConnected,
    isOpen: () => open,
    isNoScrollLock: () => noScrollLock,
    isInert: () => inert,
    requestClose,
    onClosed
  })

  activeModals.push(modal)

  return {
    host,
    dialog,
    modal,
    requestClose,
    onClosed,
    setOpen(next: boolean) {
      open = next
    },
    setNoScrollLock(next: boolean) {
      noScrollLock = next
    },
    setInert(next: boolean) {
      inert = next
    }
  }
}

// 复刻消费方接线：transitionend 交给 handleTransitionEnd 判定本轮关闭是否收尾。
// 判据取 dialog.open ——「退出过渡播完才真正离开 top layer」是这一层存在的全部理由。
function settleCloseTransition(dialog: HTMLDialogElement, modal: ModalDialogApi): void {
  dialog.addEventListener('transitionend', event => modal.handleTransitionEnd(event), { once: true })
  const event = new Event('transitionend')
  Object.defineProperty(event, 'propertyName', { value: 'transform' })
  dialog.dispatchEvent(event)
}

describe('shared/overlay modal-dialog', () => {
  it('syncOpen(true/false) 同步 presence、清理选区、登记/撤销 Escape 仲裁与滚动锁', () => {
    const h = createModalHarness()
    const removeAllRanges = vi.fn<() => void>()
    vi.spyOn(window, 'getSelection').mockReturnValue(fromPartial<Selection>({ removeAllRanges }))

    h.setOpen(true)
    h.modal.syncOpen(true)
    h.modal.syncScrollLock()

    expect(h.dialog.showModal).toHaveBeenCalledTimes(1)
    expect(removeAllRanges).toHaveBeenCalledTimes(1)
    expect(document.documentElement.style.overflow).toBe('hidden')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(h.requestClose).toHaveBeenCalledTimes(1)

    h.setOpen(false)
    h.modal.syncOpen(false)
    h.modal.syncScrollLock()
    expect(document.documentElement.style.overflow).toBe('')

    // 关闭后已撤销仲裁登记，Escape 不再触发 requestClose
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(h.requestClose).toHaveBeenCalledTimes(1)
  })

  it('syncInert / setInert 控制仲裁惰性态：inert 为 true 时吞掉 Escape 不调用 requestClose', () => {
    const h = createModalHarness({ inert: true })
    h.setOpen(true)
    h.modal.syncOpen(true)

    const inertEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    document.dispatchEvent(inertEscape)
    expect(inertEscape.defaultPrevented).toBe(true)
    expect(h.requestClose).not.toHaveBeenCalled()

    h.setInert(false)
    h.modal.syncInert()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(h.requestClose).toHaveBeenCalledTimes(1)

    h.modal.setInert(true)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(h.requestClose).toHaveBeenCalledTimes(1)
  })

  it('disconnect 释放滚动锁与仲裁，重挂载 connect 恢复登记与滚动锁', () => {
    const h = createModalHarness()
    h.setOpen(true)
    h.modal.syncOpen(true)
    h.modal.syncScrollLock()

    h.host.remove()
    h.modal.disconnect()
    expect(document.documentElement.style.overflow).toBe('')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(h.requestClose).not.toHaveBeenCalled()

    document.body.append(h.host)
    h.modal.connect()
    expect(document.documentElement.style.overflow).toBe('hidden')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(h.requestClose).toHaveBeenCalledTimes(1)
  })

  it('handleNativeClose 区分内部关闭与真实外部关闭', () => {
    const h = createModalHarness()
    h.setOpen(true)
    h.modal.syncOpen(true)

    // 打开态下外部直接触发 close（未经过本模块 finishClosing）：返回 false 交由调用方收口
    expect(h.modal.handleNativeClose()).toBe(false)

    // 关闭态下收到的 close 事件：返回 true 内部消化
    h.setOpen(false)
    expect(h.modal.handleNativeClose()).toBe(true)
  })

  // 以下 7 条迁自原 native-dialog-presence.spec.ts
  describe('native dialog presence 生命周期', () => {
    it('收尾关闭时回调 onClosed，重开再关各一次', async () => {
      const h = createModalHarness()

      h.setOpen(true)
      h.modal.syncPresence(true)
      await waitForFrame()
      h.setOpen(false)
      h.modal.syncPresence(false)
      expect(h.onClosed).not.toHaveBeenCalled()
      settleCloseTransition(h.dialog, h.modal)
      expect(h.onClosed).toHaveBeenCalledTimes(1)

      h.setOpen(true)
      h.modal.syncPresence(true)
      await waitForFrame()
      h.setOpen(false)
      h.modal.syncPresence(false)
      settleCloseTransition(h.dialog, h.modal)
      expect(h.onClosed).toHaveBeenCalledTimes(2)
    })

    it('reconcile 的关闭收敛不再回调 onClosed（宿主已知 open=false）', () => {
      const h = createModalHarness()
      h.setOpen(true)
      h.modal.syncPresence(true)
      expect(h.dialog.open).toBe(true)

      h.setOpen(false)
      h.modal.connect()

      expect(h.dialog.open).toBe(false)
      expect(h.onClosed).not.toHaveBeenCalled()
    })

    it('syncPresence(true) 使原生 dialog 进入 open 状态', () => {
      const h = createModalHarness()
      h.setOpen(true)

      h.modal.syncPresence(true)

      expect(h.dialog.open).toBe(true)
    })

    it('syncPresence(false) 不立刻离开 top layer，过渡收尾后才关闭，且该关闭被判定为自身排队的', async () => {
      const h = createModalHarness()
      h.setOpen(true)
      h.modal.syncPresence(true)
      await waitForFrame()

      h.setOpen(false)
      h.modal.syncPresence(false)

      // 退出过渡期间 dialog 必须留在 top layer，否则 backdrop 先消失、panel 还在原地。
      expect(h.dialog.open).toBe(true)

      settleCloseTransition(h.dialog, h.modal)

      expect(h.dialog.open).toBe(false)
      // 切回 open=true 验证返回 true 确实来自 selfClosePending 消费，而非 !ctx.isOpen() 兜底
      h.setOpen(true)
      expect(h.modal.handleNativeClose()).toBe(true)
      expect(h.modal.handleNativeClose()).toBe(false)
    })

    it('打开首帧前立刻关闭：dialog 仍留在 top layer，直到退出过渡收尾才关闭', async () => {
      const h = createModalHarness()

      h.setOpen(true)
      h.modal.syncPresence(true)
      h.setOpen(false)
      h.modal.syncPresence(false)

      // 尚未建立可见态就进入关闭：在收尾前必须仍然为 true。
      expect(h.dialog.open).toBe(true)

      await waitForFrame()
      await waitForFrame()
      expect(h.dialog.open).toBe(true)

      settleCloseTransition(h.dialog, h.modal)
      expect(h.dialog.open).toBe(false)
    })

    it('外部 dialog.close() 被判定为真实外部关闭，交给消费方恢复状态', async () => {
      const h = createModalHarness()
      h.setOpen(true)
      h.modal.syncPresence(true)
      await waitForFrame()

      h.dialog.close()
      expect(h.dialog.open).toBe(false)

      // 返回 false 表示「不是本模块排队的」，消费方必须据此恢复 open。
      expect(h.modal.handleNativeClose()).toBe(false)
      h.modal.disconnect()
    })

    it('自身排队的 close 只被消费一次：快速重开后过期事件不会误关刚重开的 dialog', async () => {
      const h = createModalHarness()
      h.setOpen(true)
      h.modal.syncPresence(true)
      await waitForFrame()

      // 关闭走完收尾 → 原生 close 事件在「路上」。
      h.setOpen(false)
      h.modal.syncPresence(false)
      settleCloseTransition(h.dialog, h.modal)
      expect(h.dialog.open).toBe(false)

      // 原生 close 是异步任务（queue a task），可能落在重开之后才到达。
      h.setOpen(true)
      h.modal.syncPresence(true)
      expect(h.dialog.open).toBe(true)

      // 过期事件：识别为本模块排队的，调用方据此跳过外部关闭处理，不会把刚重开的 dialog 关掉。
      expect(h.modal.handleNativeClose()).toBe(true)
      expect(h.dialog.open).toBe(true)
    })
  })
})
