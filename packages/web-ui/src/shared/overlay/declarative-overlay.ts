import { definePlugin } from '@greypan/js-kit'
import type { LitElement } from 'lit'

import { dispatchOpenChangeEvent } from '@/shared/open-state'

import { defineAnchoredPanel } from './anchored-panel'
import { defineOpenOverlay } from './open-overlay'
import type { OverlayOptions } from './overlay'
import type { OverlayPortal } from './portal'
import { defineTriggerController } from './trigger-controller'
import type { OverlayDelayHost } from './trigger-delay-props'

export interface DeclarativeOverlayOptions {
  host: LitElement & OverlayDelayHost
  getTrigger: () => string
  canOpen: () => boolean
  hoverOpensInstantly?: () => boolean
  getAnchor: () => HTMLElement | null
  getLocalPanel: () => HTMLElement | null
  getPositioning: () => OverlayOptions
  isPortal: () => boolean
  createPortal: () => OverlayPortal
  hasOverlayContent: (portal?: OverlayPortal) => boolean
  requestUpdate: (name?: string, oldValue?: unknown) => void
  /** 为 true 时在首渲和 open 切换时通过 overlay 帧事务异步打开（popover）；否则同步打开（tooltip）。 */
  deferOpenToFrame?: boolean
  /** 为 true 时把 local panel 与 portal panel 绑定到 triggerController 的 hover keep-alive（popover）。 */
  keepAliveOnPanel?: boolean
  /** open 变化落入 updated() 时先触发，供组件同步全局可见计数等状态。 */
  onOpenStateUpdated?: (open: boolean) => void
  /** 同步或帧内完成 _panel.open() 之后触发（如转发 CSS 变量、启动限高观测）。 */
  onAfterOverlayOpen?: (portal?: OverlayPortal) => void
  /** updated(open=true) 安排打开或完成同步打开后触发（如聚焦 autofocus、同步 aria-description）。 */
  onOpenEffect?: () => void
  /** updated(open=false) 关闭前触发（如归还焦点、清理 aria-description）。 */
  onCloseEffect?: () => void
  /** _closeOverlay() 真正关闭前触发（如停止限高观测）。 */
  onBeforeCloseOverlay?: () => void
  /** reconfigure 完成后且仍处于打开态时触发。 */
  onAfterReconfigureOpen?: () => void
}

export interface DeclarativeOverlayApi {
  getOpen: () => boolean
  getPanel: () => HTMLElement | null
  getPortal: () => OverlayPortal | undefined
  scheduleFrame: (callback: () => void) => void
  show: (options?: { instant?: boolean }) => void
  hide: (options?: { instant?: boolean }) => void
  toggle: (options?: { instant?: boolean }) => void
  applyDeclarativeOpen: (value: boolean) => void
  applyClose: (notify: boolean) => void
  cancelPending: () => void
  handleTriggerClick: (event: MouseEvent) => void
  connect: () => void
  firstUpdated: () => void
  updated: (changed: Map<string, unknown>) => void
  syncOpenWithContent: () => void
  disconnect: () => void
}

/**
 * 声明式浮层（popover / tooltip）的共享会话编排：
 * 收敛 trigger-controller、open-overlay 帧事务、anchored-panel、portal keep-alive、
 * 空内容门控与 open-change 通知，组件只保留自身语义（限高/焦点或全局计数/aria-description）。
 */
export function defineDeclarativeOverlay() {
  return definePlugin<DeclarativeOverlayApi, DeclarativeOverlayOptions>(options => {
    const {
      host,
      getTrigger,
      canOpen,
      hoverOpensInstantly = () => false,
      getAnchor,
      getLocalPanel,
      getPositioning,
      isPortal,
      createPortal,
      hasOverlayContent,
      requestUpdate,
      deferOpenToFrame = false,
      keepAliveOnPanel = false,
      onOpenStateUpdated,
      onAfterOverlayOpen,
      onOpenEffect,
      onCloseEffect,
      onBeforeCloseOverlay,
      onAfterReconfigureOpen
    } = options

    let openValue = false
    let shouldOpenInstantly = true
    let pendingNotify: boolean | undefined
    /** 本次打开会话是否见过内容；程序式空开不得被后续渲染立即关掉。 */
    let openedWithContent = false
    let portal: OverlayPortal | undefined
    let panelKeepAliveDisposers: (() => void)[] = []
    let portalKeepAliveDisposer: (() => void) | undefined

    const applyOpen = (instant: boolean, notify: boolean, automatic: boolean) => {
      if (openValue) return
      const hasContent = hasOverlayContent(portal)
      if (automatic && !hasContent) return
      openedWithContent = hasContent
      shouldOpenInstantly = instant
      openValue = true
      pendingNotify = notify
      requestUpdate('open', false)
    }

    const applyClose = (notify: boolean) => {
      if (!openValue) return
      openValue = false
      pendingNotify = notify
      requestUpdate('open', true)
    }

    const triggerController = defineTriggerController({
      host,
      getTrigger,
      canOpen,
      getOpen: () => openValue,
      hoverOpensInstantly,
      getPanelHandle: () => panel.getHandle(),
      requestOpen: meta => applyOpen(meta.instant, meta.notify, meta.automatic),
      requestClose: meta => applyClose(meta.notify)
    })

    const overlay = defineOpenOverlay().make({
      requestClose: () => triggerController.hide(),
      isConnected: () => host.isConnected
    })

    const createPortalInternal = (): OverlayPortal => {
      const nextPortal = createPortal()
      portal = nextPortal
      if (keepAliveOnPanel) {
        portalKeepAliveDisposer?.()
        portalKeepAliveDisposer = triggerController.bindPanelKeepAlive(nextPortal.panel)
      }
      return nextPortal
    }

    const panel = defineAnchoredPanel().make({
      getAnchor,
      getLocalPanel,
      getPositioning,
      isPortal,
      createPortal: createPortalInternal,
      openOverlay: overlay,
      arbitration: () => triggerController.arbitration()
    })

    const bindLocalPanelKeepAlive = () => {
      if (!keepAliveOnPanel) return
      const localPanel = getLocalPanel()
      if (localPanel) panelKeepAliveDisposers.push(triggerController.bindPanelKeepAlive(localPanel))
    }

    const openOverlay = (isInstant = false) => {
      panel.open(isInstant)
      onAfterOverlayOpen?.(portal)
    }

    const closeOverlay = async () => {
      onBeforeCloseOverlay?.()
      await panel.close(() => openValue, !hasOverlayContent(portal))
    }

    const reconfigureOverlay = () => {
      // portal 变更也会登记 rAF；宿主卸载后不得再通过 reconfigure 重建 panel。
      if (!host.isConnected) return
      portalKeepAliveDisposer?.()
      portalKeepAliveDisposer = undefined
      panel.reconfigure(openValue)
      if (openValue && onAfterReconfigureOpen) {
        overlay.scheduleFrame(onAfterReconfigureOpen)
      }
    }

    const syncOpenWithContent = () => {
      if (!openValue) {
        openedWithContent = false
        return
      }
      if (hasOverlayContent(portal)) {
        openedWithContent = true
        return
      }
      // 打开时就没有内容（程序式空开）保持原状；只有内容从有到无才收起。
      if (openedWithContent) triggerController.hide()
    }

    return {
      getOpen: () => openValue,
      getPanel: () => panel.getPanel(),
      getPortal: () => portal,
      scheduleFrame: callback => overlay.scheduleFrame(callback),
      show: opts => triggerController.show(opts),
      hide: opts => triggerController.hide(opts),
      toggle: opts => triggerController.toggle(opts),
      applyDeclarativeOpen: value => triggerController.applyDeclarativeOpen(value),
      applyClose,
      cancelPending: () => triggerController.cancelPending(),
      handleTriggerClick: event => triggerController.handleTriggerClick(event),
      connect: () => {
        overlay.resume()
        triggerController.connect()
        bindLocalPanelKeepAlive()
      },
      firstUpdated: () => {
        bindLocalPanelKeepAlive()
        if (!openValue) return
        const isInstant = shouldOpenInstantly
        shouldOpenInstantly = true
        if (deferOpenToFrame) {
          overlay.scheduleFrame(() => openOverlay(isInstant))
        } else {
          openOverlay(isInstant)
          onOpenEffect?.()
        }
      },
      updated: changed => {
        if (changed.has('trigger')) {
          triggerController.syncTriggerChange()
          panel.syncArbitration()
        }

        if (changed.has('portal') || changed.has('overlayContainer')) {
          // 同帧 open + reconfigure 可能排两个回调；先结束旧事务，让 reconfigure 成为本帧唯一入口。
          overlay.invalidate()
          overlay.scheduleFrame(reconfigureOverlay)
        } else if (changed.has('placement') || changed.has('offset')) {
          requestAnimationFrame(() => panel.updatePosition())
        }

        if (changed.has('open')) {
          onOpenStateUpdated?.(openValue)
          if (openValue) {
            const isInstant = shouldOpenInstantly
            shouldOpenInstantly = true
            if (deferOpenToFrame) {
              overlay.scheduleFrame(() => openOverlay(isInstant))
            } else {
              triggerController.cancelPending()
              openOverlay(isInstant)
            }
            onOpenEffect?.()
          } else {
            overlay.invalidate()
            onCloseEffect?.()
            void closeOverlay()
          }
          const notify = pendingNotify
          pendingNotify = undefined
          if (notify) dispatchOpenChangeEvent(host, openValue)
        }
      },
      syncOpenWithContent,
      disconnect: () => {
        triggerController.disconnect()
        // 停止帧调度；撤销登记由 panel.dispose() 完成（handle 归它持有）。
        overlay.suspend()
        for (const dispose of panelKeepAliveDisposers) dispose()
        panelKeepAliveDisposers = []
        portalKeepAliveDisposer?.()
        portalKeepAliveDisposer = undefined
        panel.dispose()
      }
    }
  })
}
