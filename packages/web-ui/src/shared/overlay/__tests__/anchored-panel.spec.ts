import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { defineAnchoredPanel, type AnchoredPanelApi } from '../anchored-panel'
import { defineOpenOverlay, type OpenOverlay } from '../open-overlay'

/*
 * 退场第三态「可见但暂缓仲裁」（issue #138）。
 *
 * jsdom 不计算 CSS transition，`hideOverlayPresence` 会立刻 resolve；这里给 panel 写一条
 * inline transition-duration，让退场真的进入等待，再用合成 transitionend 收尾——与
 * modal-dialog.spec.ts 同一手法。
 */

const EXIT_DURATION = '160ms'

interface Harness {
  api: AnchoredPanelApi
  panel: HTMLElement
  requestClose: ReturnType<typeof vi.fn<() => void>>
}

afterEach(() => {
  document.body.replaceChildren()
})

function makePanel(parent: HTMLElement = document.body): Harness {
  const requestClose = vi.fn<() => void>()
  const host = document.createElement('div')
  const anchor = document.createElement('div')
  const panel = document.createElement('div')
  panel.style.transitionDuration = EXIT_DURATION
  parent.append(anchor, panel)
  document.body.append(host)

  const openOverlay: OpenOverlay = defineOpenOverlay().make({
    requestClose,
    isConnected: () => host.isConnected
  })
  const api = defineAnchoredPanel().make({
    getAnchor: () => anchor,
    getLocalPanel: () => panel,
    getPositioning: () => ({}),
    isPortal: () => false,
    createPortal: () => {
      throw new Error('本套件不走 portal')
    },
    openOverlay
  })
  return { api, panel, requestClose }
}

function pressEscape(): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  document.dispatchEvent(event)
  return event
}

/** 过渡真的结束：presence 只认 opacity / transform 的 transitionend。 */
function finishExit(panel: HTMLElement): void {
  const event = new Event('transitionend', { bubbles: true })
  Object.defineProperty(event, 'propertyName', { value: 'opacity' })
  panel.dispatchEvent(event)
}

describe('anchored panel 的退场第三态', () => {
  it('退场等待期间登记不撤：Escape 由这个看得见的 panel 接住，且不重复关闭', async () => {
    const { api, panel, requestClose } = makePanel()
    api.open()
    const closing = api.close(() => false)

    const event = pressEscape()

    expect(event.defaultPrevented).toBe(true)
    expect(requestClose).not.toHaveBeenCalled()

    finishExit(panel)
    expect(await closing).toBe(true)
    // 退场播完且宿主不再认为开着：panel 已隐藏、无人可见，Escape 交还出去。
    expect(pressEscape().defaultPrevented).toBe(false)
  })

  it('退场中途重新 open()：新会话接管，旧 close() 报告未关闭', async () => {
    const { api, requestClose } = makePanel()
    api.open()
    const closing = api.close(() => false)

    api.open()

    expect(await closing).toBe(false)
    pressEscape()
    expect(requestClose).toHaveBeenCalledTimes(1)
  })

  it('退场被中断后立刻按 Escape：关的是这个 panel，不是外层', async () => {
    const outer = makePanel()
    const inner = makePanel(outer.panel)
    outer.api.open()
    inner.api.open()
    const closing = inner.api.close(() => false)

    inner.api.open()
    expect(await closing).toBe(false)

    pressEscape()
    expect(inner.requestClose).toHaveBeenCalledTimes(1)
    expect(outer.requestClose).not.toHaveBeenCalled()
  })

  it('退场播完后撤销：紧接着的 Escape 归属外层（issue #120 无回归）', async () => {
    const outer = makePanel()
    const inner = makePanel(outer.panel)
    outer.api.open()
    inner.api.open()
    const closing = inner.api.close(() => false)

    finishExit(inner.panel)
    expect(await closing).toBe(true)

    pressEscape()
    expect(outer.requestClose).toHaveBeenCalledTimes(1)
    expect(inner.requestClose).not.toHaveBeenCalled()
  })

  it('退场等待期间外层仍在场：Escape 归属外层，不被退场动画吞掉', async () => {
    const outer = makePanel()
    const inner = makePanel(outer.panel)
    outer.api.open()
    inner.api.open()
    const closing = inner.api.close(() => false)

    // 暂缓层只是兜底候选：这一条是「第三态不等同于继续占住最内层名额」的判别锁。
    pressEscape()
    expect(outer.requestClose).toHaveBeenCalledTimes(1)
    expect(inner.requestClose).not.toHaveBeenCalled()

    finishExit(inner.panel)
    expect(await closing).toBe(true)
  })

  it('宿主仍认为开着时保留在场会话：不把 panel 留在未登记状态', async () => {
    const { api, panel } = makePanel()
    api.open()
    const closing = api.close(() => true)

    finishExit(panel)
    expect(await closing).toBe(false)
    // handle 没被丢弃：退场被打断时若清掉它，panel 就留在屏幕上且没有关闭归属。
    // 会话仍在场这一点由下一条（Escape 走宿主关闭入口）钉住。
    expect(api.getHandle()).not.toBeNull()
  })

  /*
   * 上一格状态的另一面：退场已播完（panel hidden）而宿主仍认为开着时，层交还仲裁。
   * 第三态的前提是「panel 可见」；看不见的 panel 继续暂缓会无限吞掉 Escape，用户再也没有
   * 按键路径把这个不一致的状态收敛掉。交还后 Escape 走宿主的关闭入口。
   */
  it('退场播完但宿主仍认为开着：Escape 走宿主关闭入口，不再被无限吞掉', async () => {
    const { api, panel, requestClose } = makePanel()
    api.open()
    const closing = api.close(() => true)

    finishExit(panel)
    expect(await closing).toBe(false)

    const event = pressEscape()

    expect(event.defaultPrevented).toBe(true)
    expect(requestClose).toHaveBeenCalledTimes(1)
  })
})

describe('anchored panel 深化能力（portal / keepAlive / 可取消定位 rAF / onPortalDispose）', () => {
  it('portal 模式下 getPortal / bindKeepAlive / onPortalDispose 在 open、close、reconfigure、dispose 中保持一致', async () => {
    const host = document.createElement('div')
    const anchor = document.createElement('div')
    const localPanel = document.createElement('div')
    document.body.append(host, anchor, localPanel)

    const localCleanup = vi.fn<() => void>()
    const portalCleanups: Array<ReturnType<typeof vi.fn<() => void>>> = []
    const bindKeepAlive = vi.fn<(el: HTMLElement) => () => void>(el => {
      if (el === localPanel) return localCleanup
      const fn = vi.fn<() => void>()
      portalCleanups.push(fn)
      return fn
    })
    const onPortalDispose = vi.fn<() => void>()
    const restoreContent = vi.fn<() => void>()
    const remove = vi.fn<() => void>()

    const openOverlay: OpenOverlay = defineOpenOverlay().make({
      requestClose: vi.fn<() => void>(),
      isConnected: () => host.isConnected
    })

    let portalIndex = 0
    const api = defineAnchoredPanel().make({
      getAnchor: () => anchor,
      getLocalPanel: () => localPanel,
      getPositioning: () => ({}),
      isPortal: () => true,
      createPortal: () => {
        portalIndex += 1
        const portalPanel = document.createElement('div')
        portalPanel.dataset.portalIndex = String(portalIndex)
        document.body.append(portalPanel)
        return {
          root: document.body,
          panel: portalPanel,
          moveContent: () => {},
          appendContent: () => {},
          removeContent: () => {},
          restoreContent,
          remove: () => {
            remove()
            portalPanel.remove()
          }
        }
      },
      openOverlay,
      bindKeepAlive,
      onPortalDispose
    })

    // 多次 bindLocalKeepAlive 会先清理旧监听，不泄漏
    api.bindLocalKeepAlive()
    api.bindLocalKeepAlive()
    expect(localCleanup).toHaveBeenCalledTimes(1)

    // open 创建 portal 并绑定 portal keepAlive
    expect(api.getPortal()).toBeUndefined()
    api.open(true)
    expect(api.getPortal()).toBeDefined()
    expect(portalCleanups).toHaveLength(1)

    // reconfigure 销毁旧 portal、触发 onPortalDispose、清理旧 portal keepAlive，但不清 local keepAlive
    api.reconfigure(true)
    expect(portalCleanups[0]).toHaveBeenCalledTimes(1)
    expect(onPortalDispose).toHaveBeenCalledTimes(1)
    expect(localCleanup).toHaveBeenCalledTimes(1)
    expect(api.getPortal()?.panel.dataset.portalIndex).toBe('2')
    expect(portalCleanups).toHaveLength(2)

    // close 完成后销毁 portal、清理 portal keepAlive、触发 onPortalDispose
    expect(await api.close(() => false, true)).toBe(true)
    expect(api.getPortal()).toBeUndefined()
    expect(portalCleanups[1]).toHaveBeenCalledTimes(1)
    expect(onPortalDispose).toHaveBeenCalledTimes(2)

    // dispose 清理 local keepAlive
    api.dispose()
    expect(localCleanup).toHaveBeenCalledTimes(2)
  })

  it('scheduleUpdatePosition 合并同帧多次调度，并在 close / dispose 时取消挂起 rAF', () => {
    const rafQueue = new Map<number, FrameRequestCallback>()
    let nextId = 1
    const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(cb => {
      const id = nextId++
      rafQueue.set(id, cb)
      return id
    })
    const cancelSpy = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(id => {
      rafQueue.delete(id)
    })

    const getPositioning = vi.fn<() => { placement: 'bottom' }>(() => ({ placement: 'bottom' }))
    const host = document.createElement('div')
    const anchor = document.createElement('div')
    const localPanel = document.createElement('div')
    document.body.append(host, anchor, localPanel)

    const openOverlay: OpenOverlay = defineOpenOverlay().make({
      requestClose: vi.fn<() => void>(),
      isConnected: () => host.isConnected
    })
    const api = defineAnchoredPanel().make({
      getAnchor: () => anchor,
      getLocalPanel: () => localPanel,
      getPositioning,
      isPortal: () => false,
      createPortal: () => {
        throw new Error('not used')
      },
      openOverlay
    })

    api.open(true)
    getPositioning.mockClear()

    api.scheduleUpdatePosition()
    api.scheduleUpdatePosition()
    expect(rafSpy).toHaveBeenCalledTimes(2)
    expect(cancelSpy).toHaveBeenCalledTimes(1)
    expect(rafQueue.size).toBe(1)

    // 执行合并后的单次 rAF
    for (const cb of rafQueue.values()) cb(16)
    rafQueue.clear()
    expect(getPositioning).toHaveBeenCalledTimes(1)

    // 挂起期间 dispose 必须取消 rAF
    api.scheduleUpdatePosition()
    expect(rafQueue.size).toBe(1)
    api.dispose()
    expect(rafQueue.size).toBe(0)

    rafSpy.mockRestore()
    cancelSpy.mockRestore()
  })
})
