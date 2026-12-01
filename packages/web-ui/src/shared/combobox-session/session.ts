import { definePlugin } from '@greypan/js-kit'
import type { LitElement } from 'lit'

import type { WebUiOption } from '@/components/option'
import { dispatchOpenChangeEvent } from '@/shared/open-state'
import { defineAnchoredPanel } from '@/shared/overlay/anchored-panel'
import { hasOverlayContent as checkOverlayContent } from '@/shared/overlay/content-presence'
import { defineOpenOverlay } from '@/shared/overlay/open-overlay'
import { applyOverlayVariables, defineOverlayPortal, type OverlayPortal } from '@/shared/overlay/portal'
import { defineTriggerController } from '@/shared/overlay/trigger-controller'
import { defineScrollLockLease } from '@/shared/scroll-lock/scroll-lock'

import { createComboboxNavigation } from './navigation'
import { defineOptionRegistry } from './option-registry'
import type {
  ComboboxSessionApi,
  ComboboxSessionCloseOptions,
  ComboboxSessionHost,
  ComboboxSessionOpenOptions
} from './types'

/**
 * select / autocomplete 共享的 combobox 会话编排层（deep module）。
 *
 * 收敛两组件重复持有的 8 组共享状态与接线：
 * 1. option 注册表与四事件监听配对（defineOptionRegistry）
 * 2. 游标导航状态机（createComboboxNavigation，作为内部接缝保留）
 * 3. open-overlay 实例与帧事务（invalidate / scheduleFrame / suspend / resume）
 * 4. anchored-panel 定位与本地/portal 切换
 * 5. trigger-controller 手势路由 + 本地/portal panel keepAlive
 * 6. scroll-lock 租约配对
 * 7. 空内容门控（openedWithContent / syncOpenWithContent）
 * 8. disabled 自动收口（syncDisabled）与 isInert 仲裁同步（不写 DOM inert 属性，仅作用于仲裁 handle）
 */
export const defineComboboxSession = () =>
  definePlugin<ComboboxSessionApi, ComboboxSessionHost>(host => {
    let isOpen = false
    let openValue = false
    /** 本次打开会话是否见过内容；程序式空开不得被后续渲染立即关掉。 */
    let openedWithContent = false
    let options: WebUiOption[] = []
    let portal: OverlayPortal | undefined
    let portalContent: HTMLElement | undefined
    let localPanelKeepAliveDisposer: (() => void) | undefined
    let portalKeepAliveDisposer: (() => void) | undefined

    const scrollLock = defineScrollLockLease().make()

    const optionRegistry = defineOptionRegistry().make({
      element: host.element,
      idPrefix: host.idPrefix,
      getPortal: () => portal,
      getPortalContent: () => portalContent,
      isOpen: () => host.isPortal() && isOpen,
      getMigratableNodes: () => host.portal.getMigratableNodes(),
      hasUpdated: () => host.hasUpdated(),
      requestUpdate: () => host.requestUpdate(),
      onImmediateSync: () => host.onImmediateSync?.(),
      optionListeners: host.optionListeners
    })

    const syncActiveOption = () => {
      const activeIndex = nav.activeIndex
      options.forEach((option, index) => {
        const active = host.isOptionActive ? host.isOptionActive(option, index, activeIndex) : index === activeIndex
        option.toggleAttribute('active', active)
      })
      host.onAfterActiveSync?.()
    }

    const nav = createComboboxNavigation({
      getOptions: () => options,
      isEnabled: option => host.navigation.isEnabled(option),
      isOpen: () => isOpen,
      onActiveChange: () => {
        host.onActiveChange?.(nav.activeIndex)
        syncActiveOption()
      },
      getInitialAnchor: enabled => host.navigation.getInitialAnchor(enabled),
      getFallbackAnchor: host.navigation.getFallbackAnchor
        ? enabled => host.navigation.getFallbackAnchor!(enabled)
        : undefined,
      canPointerTakeOver: () => host.navigation.canPointerTakeOver(nav)
    })

    const hasOverlayContent = () => checkOverlayContent(portalContent ?? host.element, host.hasOverlayContentFilter)

    const syncScrollLock = (openState = isOpen) => {
      scrollLock.sync(openState && !host.isNoScrollLock())
    }

    const syncInert = () => {
      panel.getHandle()?.setInert(host.isInert?.() ?? false)
    }

    const bindLocalPanelKeepAlive = () => {
      localPanelKeepAliveDisposer?.()
      localPanelKeepAliveDisposer = undefined
      const localPanel = host.getLocalPanel()
      if (localPanel) localPanelKeepAliveDisposer = triggerController.bindPanelKeepAlive(localPanel)
    }

    const disposeKeepAlives = () => {
      localPanelKeepAliveDisposer?.()
      localPanelKeepAliveDisposer = undefined
      portalKeepAliveDisposer?.()
      portalKeepAliveDisposer = undefined
    }

    const createPortal = (): OverlayPortal => {
      const nextPortal = defineOverlayPortal().make({
        container: host.portal.getContainer(),
        target: host.element,
        style: host.portal.style,
        className: host.portal.className,
        onContentChange: () => optionRegistry.scheduleRefresh()
      })
      portal = nextPortal
      applyOverlayVariables(nextPortal.panel, host.element, [...host.portal.overlayVariables])
      host.portal.setupPanel?.(nextPortal.panel)
      portalKeepAliveDisposer?.()
      portalKeepAliveDisposer = triggerController.bindPanelKeepAlive(nextPortal.panel)
      const scroll = document.createElement('div')
      scroll.className = host.portal.scrollClassName
      const content = document.createElement('div')
      content.className = host.portal.contentClassName
      portalContent = content
      scroll.append(content)
      nextPortal.panel.append(scroll)
      host.portal.moveInitialContent(nextPortal, content)
      return nextPortal
    }

    /*
     * 开启态 overlay 承载「我开着吗」（issue #120 Block 1）：宿主级监听在 portal 模式下
     * 收不到 panel 内的 Escape，由唯一仲裁者在 document 捕获阶段判定最内层。
     */
    const overlay = defineOpenOverlay().make({
      requestClose: () => triggerController.hide(),
      isConnected: () => host.element.isConnected
    })

    const panel = defineAnchoredPanel().make({
      getAnchor: () => host.getAnchor(),
      getLocalPanel: () => host.getLocalPanel(),
      getPositioning: () => ({
        placement: host.getPlacement(),
        offset: 4,
        minAnchorWidth: true,
        strategy: host.isPortal() ? 'fixed' : 'absolute'
      }),
      isPortal: () => host.isPortal(),
      createPortal,
      openOverlay: overlay,
      arbitration: () => triggerController.arbitration()
    })

    const triggerController = defineTriggerController({
      host: host.element,
      getTrigger: () => host.getTrigger(),
      canOpen: () => host.canOpen(),
      canClose: host.canClose ? () => host.canClose!() : undefined,
      getOpen: () => isOpen,
      hoverOpensInstantly: () => false,
      getPanelHandle: () => panel.getHandle(),
      clickOpensOnly: host.clickOpensOnly,
      requestOpen: meta =>
        open({
          isKeyboardNavigation: meta.source === 'focus',
          notify: meta.notify,
          automatic: meta.automatic
        }),
      requestClose: meta => close({ notify: meta.notify })
    })

    const openOverlay = (isKeyboardNavigation = false) => {
      panel.open(isKeyboardNavigation)
      host.onAfterOverlayOpen?.()
      // 新会话的 handle 刚建立，惰性状态需按当前 disabled/readonly 重新同步。
      syncInert()
    }

    const closeOverlay = async () => {
      const closed = await panel.close(() => isOpen, !hasOverlayContent())
      if (closed) {
        host.onAfterOverlayClose?.()
        portalKeepAliveDisposer?.()
        portalKeepAliveDisposer = undefined
        portal = undefined
        portalContent = undefined
      }
    }

    const open = ({
      isKeyboardNavigation = false,
      notify = true,
      automatic = true
    }: ComboboxSessionOpenOptions = {}) => {
      nav.resetTypeahead()
      host.onBeforeOpen?.()
      const hasContent = hasOverlayContent()
      if (automatic && !hasContent) {
        if (isOpen) close()
        return
      }
      if (!host.canOpen() || isOpen) return

      openedWithContent = hasContent
      isOpen = true
      openValue = true
      host.onOpenStateChange?.(true)
      if (notify) dispatchOpenChangeEvent(host.element as unknown as LitElement, true)
      host.onOpen?.(isKeyboardNavigation)
      if (isKeyboardNavigation) nav.activateInitialAnchor()
      else syncActiveOption()
      syncScrollLock(true)

      overlay.invalidate()
      if (host.isPortal()) {
        overlay.scheduleFrame(() => {
          if (isOpen) openOverlay(isKeyboardNavigation)
        })
      } else {
        openOverlay(isKeyboardNavigation)
      }
    }

    const close = ({ notify = true }: ComboboxSessionCloseOptions = {}) => {
      nav.resetTypeahead()
      if (!isOpen) return

      host.onBeforeClose?.()
      overlay.invalidate()
      isOpen = false
      openValue = false
      openedWithContent = false
      host.onOpenStateChange?.(false)
      if (notify) dispatchOpenChangeEvent(host.element as unknown as LitElement, false)
      nav.resetForClose()
      host.onActiveChange?.(nav.activeIndex)
      options.forEach(o => o.removeAttribute('active'))
      host.onAfterClose?.()
      syncScrollLock(false)
      void closeOverlay()
    }

    const reconfigure = () => {
      overlay.invalidate()
      portalKeepAliveDisposer?.()
      portalKeepAliveDisposer = undefined
      portal = undefined
      portalContent = undefined
      panel.reconfigure(isOpen)
      host.onAfterReconfigure?.()
      syncInert()
    }

    const scheduleReconfigure = () => {
      overlay.invalidate()
      overlay.scheduleFrame(() => reconfigure())
    }

    const refreshOptions = () => {
      const activeOption = options[nav.activeIndex]
      const next = optionRegistry.refresh(options, activeOption)
      options = next.options
      nav.setActiveIndex(next.activeIndex)
      host.onActiveChange?.(next.activeIndex)
      optionRegistry.ensureOptionIds(options)
    }

    const syncDisabled = () => {
      if (!host.isDisabled()) return
      triggerController.cancelPending()
      if (isOpen) close()
    }

    const syncOpenWithContent = () => {
      if (!isOpen) {
        openedWithContent = false
        return
      }
      if (hasOverlayContent()) {
        openedWithContent = true
        return
      }
      // 打开时就没有内容（程序式空开）保持原状；只有内容从有到无才收起。
      if (openedWithContent) close()
    }

    return {
      nav,
      getIsOpen: () => isOpen,
      getOpenValue: () => openValue,
      getOptions: () => options,
      getActiveIndex: () => nav.activeIndex,
      getPortal: () => portal,
      getPortalContent: () => portalContent,
      getPanel: () => panel.getPanel(),
      show: opts => triggerController.show(opts),
      hide: opts => triggerController.hide(opts),
      toggle: opts => triggerController.toggle(opts),
      applyDeclarativeOpen: nextOpen => triggerController.applyDeclarativeOpen(nextOpen),
      handleTriggerClick: event => triggerController.handleTriggerClick(event),
      open,
      close,
      connect() {
        overlay.resume()
        optionRegistry.bindHost()
        triggerController.connect()
        bindLocalPanelKeepAlive()
      },
      disconnect() {
        overlay.suspend()
        optionRegistry.dispose()
        triggerController.disconnect()
        disposeKeepAlives()
        close()
        optionRegistry.unbindAll(options)
        options = []
        portal = undefined
        portalContent = undefined
        panel.dispose()
        scrollLock.release()
      },
      firstUpdated() {
        bindLocalPanelKeepAlive()
        requestAnimationFrame(() => {
          if (host.element.isConnected) optionRegistry.scheduleRefresh()
        })
        if (isOpen) {
          overlay.invalidate()
          openOverlay(true)
        }
      },
      refreshOptions,
      ensureOptionIds: () => optionRegistry.ensureOptionIds(options),
      syncPortalContent: () => optionRegistry.syncPortalContent(),
      scheduleRefresh: () => optionRegistry.scheduleRefresh(),
      syncActiveOption,
      syncOpenWithContent,
      hasOverlayContent,
      syncScrollLock,
      updatePosition: () => panel.updatePosition(),
      syncTriggerChange() {
        triggerController.syncTriggerChange()
        panel.syncArbitration()
      },
      syncDisabled,
      syncInert,
      reconfigure,
      scheduleReconfigure
    }
  })
