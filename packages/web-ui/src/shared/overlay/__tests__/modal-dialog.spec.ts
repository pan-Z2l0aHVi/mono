import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { defineModalDialog } from '../modal-dialog'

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
  // jsdom 缺少 showModal / close，与 native-dialog-presence.spec.ts 同一桩写法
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

describe('shared/overlay modal-dialog', () => {
  it('syncOpen(true/false) 同步 presence、清理选区、登记/撤销 Escape 仲裁与滚动锁', () => {
    const h = createModalHarness()
    const removeAllRanges = vi.fn<() => void>()
    vi.spyOn(window, 'getSelection').mockReturnValue(fromAny<Selection, unknown>({ removeAllRanges }))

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
})
