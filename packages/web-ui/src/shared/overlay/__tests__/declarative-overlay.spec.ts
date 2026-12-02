import { fromAny } from '@total-typescript/shoehorn'
import type { LitElement } from 'lit'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { defineDeclarativeOverlay } from '../declarative-overlay'
import { defineOverlayPortal } from '../portal'
import type { OverlayDelayHost } from '../trigger-delay-props'

const activeHarnesses: Array<{ cleanup: () => void }> = []

afterEach(() => {
  while (activeHarnesses.length > 0) activeHarnesses.pop()?.cleanup()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

interface HarnessOptions {
  deferOpenToFrame?: boolean
  keepAliveOnPanel?: boolean
  hasContent?: boolean
  portal?: boolean
}

function createDeclarativeHarness(options: HarnessOptions = {}) {
  const host = fromAny<LitElement & OverlayDelayHost, unknown>(document.createElement('div'))
  host.showDelay = 0
  host.hideDelay = 0
  const shadow = host.attachShadow({ mode: 'open' })
  const trigger = document.createElement('div')
  const localPanel = document.createElement('div')
  localPanel.hidden = true
  shadow.append(trigger, localPanel)
  document.body.append(host)

  let hasContent = options.hasContent ?? true
  let portalMode = options.portal ?? false
  const onOpenStateUpdated = vi.fn<(open: boolean) => void>()
  const onAfterOverlayOpen = vi.fn<() => void>()
  const onOpenEffect = vi.fn<() => void>()
  const onCloseEffect = vi.fn<() => void>()
  const onBeforeCloseOverlay = vi.fn<() => void>()
  const onAfterReconfigureOpen = vi.fn<() => void>()

  const changedQueue = new Map<string, unknown>()
  const requestUpdate = vi.fn<(name?: string, oldValue?: unknown) => void>((name, oldValue) => {
    if (name) changedQueue.set(name, oldValue)
  })

  const overlay = defineDeclarativeOverlay().make({
    host,
    getTrigger: () => 'click',
    canOpen: () => true,
    getAnchor: () => trigger,
    getLocalPanel: () => localPanel,
    getPositioning: () => ({ placement: 'bottom', offset: 8, strategy: portalMode ? 'fixed' : 'absolute' }),
    isPortal: () => portalMode,
    createPortal: () =>
      defineOverlayPortal().make({
        target: host,
        style: '',
        className: 'test-declarative-portal'
      }),
    hasOverlayContent: () => hasContent,
    requestUpdate,
    deferOpenToFrame: options.deferOpenToFrame ?? false,
    keepAliveOnPanel: options.keepAliveOnPanel ?? false,
    onOpenStateUpdated,
    onAfterOverlayOpen,
    onOpenEffect,
    onCloseEffect,
    onBeforeCloseOverlay,
    onAfterReconfigureOpen
  })

  overlay.connect()
  overlay.firstUpdated()

  let cleaned = false
  const harness = {
    host,
    trigger,
    localPanel,
    overlay,
    setHasContent: (next: boolean) => {
      hasContent = next
    },
    setPortal: (next: boolean) => {
      portalMode = next
    },
    flushUpdated: (extra?: Map<string, unknown>) => {
      const changed = new Map(changedQueue)
      changedQueue.clear()
      if (extra) {
        for (const [k, v] of extra) changed.set(k, v)
      }
      overlay.updated(changed)
      overlay.syncOpenWithContent()
    },
    spies: {
      onOpenStateUpdated,
      onAfterOverlayOpen,
      onOpenEffect,
      onCloseEffect,
      onBeforeCloseOverlay,
      onAfterReconfigureOpen,
      requestUpdate
    },
    cleanup: () => {
      if (cleaned) return
      cleaned = true
      overlay.disconnect()
      host.remove()
    }
  }
  activeHarnesses.push(harness)
  return harness
}

const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

describe('shared/overlay declarative-overlay', () => {
  it('同步模式（tooltip）：show/hide 立即开关并触发 open-change 与生命周期钩子，声明式写入静默', () => {
    const h = createDeclarativeHarness({ deferOpenToFrame: false })
    const events: boolean[] = []
    h.host.addEventListener('open-change', e => {
      events.push((e as CustomEvent<{ open: boolean }>).detail.open)
    })

    h.overlay.show({ instant: true })
    h.flushUpdated()
    expect(h.overlay.getOpen()).toBe(true)
    expect(h.spies.onOpenStateUpdated).toHaveBeenCalledWith(true)
    expect(h.spies.onAfterOverlayOpen).toHaveBeenCalledTimes(1)
    expect(h.spies.onOpenEffect).toHaveBeenCalledTimes(1)
    expect(events).toEqual([true])

    h.overlay.hide({ instant: true })
    h.flushUpdated()
    expect(h.overlay.getOpen()).toBe(false)
    expect(h.spies.onCloseEffect).toHaveBeenCalledTimes(1)
    expect(h.spies.onBeforeCloseOverlay).toHaveBeenCalledTimes(1)
    expect(events).toEqual([true, false])

    // 声明式写入不派发 open-change
    h.overlay.applyDeclarativeOpen(true)
    h.flushUpdated()
    expect(h.overlay.getOpen()).toBe(true)
    expect(events).toEqual([true, false])
  })

  it('帧延迟模式（popover）：rAF 前关闭作废挂起帧，不触发延迟 onAfterOverlayOpen', async () => {
    const h = createDeclarativeHarness({ deferOpenToFrame: true, keepAliveOnPanel: true })

    h.overlay.show({ instant: true })
    h.flushUpdated()
    expect(h.overlay.getOpen()).toBe(true)
    expect(h.spies.onAfterOverlayOpen).not.toHaveBeenCalled()

    // rAF 执行前关闭
    h.overlay.hide({ instant: true })
    h.flushUpdated()
    await nextFrame()
    await nextFrame()

    expect(h.overlay.getOpen()).toBe(false)
    expect(h.spies.onAfterOverlayOpen).not.toHaveBeenCalled()
  })

  it('帧延迟模式（popover）：未提前关闭时，下一帧完成打开并触发一次 onAfterOverlayOpen', async () => {
    const h = createDeclarativeHarness({ deferOpenToFrame: true, keepAliveOnPanel: true })

    h.overlay.show({ instant: true })
    h.flushUpdated()
    expect(h.overlay.getOpen()).toBe(true)
    expect(h.spies.onAfterOverlayOpen).not.toHaveBeenCalled()

    await nextFrame()
    expect(h.overlay.getOpen()).toBe(true)
    expect(h.spies.onAfterOverlayOpen).toHaveBeenCalledTimes(1)
  })

  it('打开态切换 portal 与 overlayContainer 触发 reconfigureOverlay：重建 portal、解绑旧面板并在下一帧回调 onAfterReconfigureOpen', async () => {
    const h = createDeclarativeHarness({ deferOpenToFrame: false, keepAliveOnPanel: true, portal: false })

    h.overlay.show({ instant: true })
    h.flushUpdated()
    expect(h.overlay.getOpen()).toBe(true)
    expect(h.overlay.getPortal()).toBeUndefined()
    expect(h.overlay.getPanel()).toBe(h.localPanel)

    // 打开态从 local 切到 portal（第 1 帧执行 reconfigureOverlay，第 2 帧执行 onAfterReconfigureOpen）
    h.setPortal(true)
    h.flushUpdated(new Map([['portal', false]]))
    await nextFrame()
    const firstPortal = h.overlay.getPortal()
    expect(firstPortal).toBeDefined()
    expect(firstPortal?.panel.isConnected).toBe(true)
    expect(h.overlay.getPanel()).toBe(firstPortal?.panel)
    expect(h.spies.onAfterReconfigureOpen).not.toHaveBeenCalled()

    await nextFrame()
    expect(h.spies.onAfterReconfigureOpen).toHaveBeenCalledTimes(1)

    // 再次变更 overlayContainer 触发重建 portal，旧 portal 面板卸载并解绑 keep-alive
    const removeListenerSpy = vi.spyOn(firstPortal!.panel, 'removeEventListener')
    h.flushUpdated(new Map([['overlayContainer', undefined]]))
    await nextFrame()
    const secondPortal = h.overlay.getPortal()
    expect(secondPortal).toBeDefined()
    expect(secondPortal).not.toBe(firstPortal)
    expect(firstPortal?.panel.isConnected).toBe(false)
    expect(secondPortal?.panel.isConnected).toBe(true)
    expect(removeListenerSpy).toHaveBeenCalledWith('pointerenter', expect.any(Function))
    expect(removeListenerSpy).toHaveBeenCalledWith('pointerleave', expect.any(Function))

    await nextFrame()
    expect(h.spies.onAfterReconfigureOpen).toHaveBeenCalledTimes(2)
  })

  it('空内容门控：程序式空开不被立即收起，内容从有到无时自动关闭', () => {
    const h = createDeclarativeHarness({ hasContent: false })

    // 程序式空开保持打开
    h.overlay.show({ instant: true })
    h.flushUpdated()
    expect(h.overlay.getOpen()).toBe(true)

    // 内容出现后标记 openedWithContent = true
    h.setHasContent(true)
    h.overlay.syncOpenWithContent()
    expect(h.overlay.getOpen()).toBe(true)

    // 内容从有到无，自动收起
    h.setHasContent(false)
    h.overlay.syncOpenWithContent()
    expect(h.overlay.getOpen()).toBe(false)
  })
})
