import '@/components/option'
import '@/components/select'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import type { WebUiOption } from '@/components/option'
import type { WebUiSelect } from '@/components/select'
import { defineComboboxSession } from '@/shared/combobox-session'
import type { OverlayDelayHost } from '@/shared/overlay/trigger-delay-props'
import { waitForUpdate } from '@/shared/test-utils'

const activeHarnesses: Array<{ cleanup: () => void }> = []

afterEach(() => {
  while (activeHarnesses.length > 0) activeHarnesses.pop()?.cleanup()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

const OPTIONS_HTML_THREE = `
  <web-ui-option value="apple" label="Apple"></web-ui-option>
  <web-ui-option value="banana" label="Banana"></web-ui-option>
  <web-ui-option value="cherry" label="Cherry"></web-ui-option>
`

interface HarnessOptions {
  portal?: boolean
  isDisabled?: () => boolean
  canOpen?: () => boolean
  canClose?: () => boolean
  isInert?: () => boolean
  withOptions?: boolean
  isOptionActive?: (option: WebUiOption, index: number, activeIndex: number) => boolean
}

function createSessionHarness(opts: HarnessOptions = {}) {
  const host = document.createElement('div') as unknown as HTMLElement & OverlayDelayHost
  host.showDelay = 0
  host.hideDelay = 0

  // trigger 与 local-panel 必须放在 shadow DOM，light DOM 仅放 option；
  // 否则 hasOverlayContent(host) 会把 .trigger 误判为可见内容，导致空内容门控失效。
  const shadow = host.attachShadow({ mode: 'open' })
  const trigger = document.createElement('div')
  trigger.className = 'trigger'
  const localPanel = document.createElement('div')
  localPanel.className = 'local-panel'
  localPanel.hidden = true
  const slot = document.createElement('slot')
  localPanel.append(slot)
  shadow.append(trigger, localPanel)

  if (opts.withOptions !== false) {
    host.innerHTML = OPTIONS_HTML_THREE
  }
  document.body.append(host)

  let portalMode = opts.portal ?? false
  let disabledState = false
  let inertState = false
  let updatedFlag = true

  const onAfterOverlayOpen = vi.fn<() => void>()
  const onAfterOverlayClose = vi.fn<() => void>()
  const onAfterReconfigure = vi.fn<() => void>()
  const onOpenStateChange = vi.fn<(open: boolean) => void>()
  const onActiveChange = vi.fn<(index: number) => void>()
  const requestUpdate = vi.fn<() => void>()

  const session = defineComboboxSession().make({
    element: host,
    idPrefix: 'test-combobox',
    getAnchor: () => trigger,
    getLocalPanel: () => localPanel,
    getTrigger: () => 'click',
    getPlacement: () => 'bottom-start',
    isPortal: () => portalMode,
    isNoScrollLock: () => true,
    isDisabled: () => (opts.isDisabled ? opts.isDisabled() : disabledState),
    canOpen: () => (opts.canOpen ? opts.canOpen() : !disabledState),
    canClose: opts.canClose,
    isInert: () => (opts.isInert ? opts.isInert() : inertState),
    hasUpdated: () => updatedFlag,
    requestUpdate,
    portal: {
      getContainer: () => undefined,
      style: '',
      className: 'test-portal-panel',
      overlayVariables: [],
      scrollClassName: 'test-scroll',
      contentClassName: 'test-content',
      moveInitialContent: (portal, content) => {
        portal.moveContent(Array.from(host.children), content)
      },
      getMigratableNodes: () => [...host.querySelectorAll<WebUiOption>('web-ui-option')]
    },
    navigation: {
      isEnabled: option => !option.disabled,
      getInitialAnchor: enabled => (enabled.length ? 0 : -1),
      canPointerTakeOver: nav => nav.activeIndex >= 0
    },
    optionListeners: {
      onClick: vi.fn<(event: Event) => void>(),
      onPointerOver: vi.fn<(event: PointerEvent) => void>(),
      onPointerDown: vi.fn<(event: PointerEvent) => void>(),
      onUpdate: vi.fn<() => void>()
    },
    onAfterOverlayOpen,
    onAfterOverlayClose,
    onAfterReconfigure,
    onOpenStateChange,
    onActiveChange,
    isOptionActive: opts.isOptionActive
  })

  session.connect()
  session.refreshOptions()

  let cleaned = false
  const harness = {
    host,
    trigger,
    localPanel,
    session,
    setPortal: (next: boolean) => {
      portalMode = next
    },
    setDisabled: (next: boolean) => {
      disabledState = next
    },
    setInert: (next: boolean) => {
      inertState = next
    },
    setUpdated: (next: boolean) => {
      updatedFlag = next
    },
    spies: {
      onAfterOverlayOpen,
      onAfterOverlayClose,
      onAfterReconfigure,
      onOpenStateChange,
      onActiveChange,
      requestUpdate
    },
    cleanup: () => {
      if (cleaned) return
      cleaned = true
      session.disconnect()
      host.remove()
    }
  }
  activeHarnesses.push(harness)
  return harness
}

const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

describe('shared/combobox-session', () => {
  describe('状态机与开合通知', () => {
    it('open / close 正确翻转状态并派发 open-change，声明式写入静默不派发', () => {
      const h = createSessionHarness()
      const events: boolean[] = []
      h.host.addEventListener('open-change', event => {
        events.push((event as CustomEvent<{ open: boolean }>).detail.open)
      })

      h.session.open()
      expect(h.session.getIsOpen()).toBe(true)
      expect(h.session.getOpenValue()).toBe(true)
      expect(events).toEqual([true])
      expect(h.spies.onAfterOverlayOpen).toHaveBeenCalledTimes(1)

      h.session.close()
      expect(h.session.getIsOpen()).toBe(false)
      expect(h.session.getOpenValue()).toBe(false)
      expect(events).toEqual([true, false])

      // 声明式写入静默，不派发 open-change
      h.session.applyDeclarativeOpen(true)
      expect(h.session.getIsOpen()).toBe(true)
      expect(events).toEqual([true, false])

      h.session.applyDeclarativeOpen(false)
      expect(h.session.getIsOpen()).toBe(false)
      expect(events).toEqual([true, false])

      h.cleanup()
    })
  })

  describe('portal 帧事务取消与 firstUpdated 防重入', () => {
    it('portal 模式 open 在 rAF 前 close 会取消挂起帧，不触发延迟 openOverlay', async () => {
      const h = createSessionHarness({ portal: true })

      h.session.open()
      expect(h.session.getIsOpen()).toBe(true)
      expect(h.spies.onAfterOverlayOpen).not.toHaveBeenCalled()

      // rAF 执行前关闭
      h.session.close()
      await nextFrame()
      await nextFrame()

      expect(h.session.getIsOpen()).toBe(false)
      expect(h.spies.onAfterOverlayOpen).not.toHaveBeenCalled()
      expect(h.session.getPortal()).toBeUndefined()

      h.cleanup()
    })

    it('portal 模式 open 在 rAF 前 disconnect 会 suspend 帧事务，不触发延迟 openOverlay', async () => {
      const h = createSessionHarness({ portal: true })

      h.session.open()
      h.session.disconnect()
      await nextFrame()
      await nextFrame()

      expect(h.spies.onAfterOverlayOpen).not.toHaveBeenCalled()
      h.host.remove()
    })

    it('firstUpdated 同步打开前会先 invalidate 挂起帧，避免 portal 模式下重复打开', async () => {
      const h = createSessionHarness({ portal: true })

      h.session.open()
      expect(h.spies.onAfterOverlayOpen).not.toHaveBeenCalled()

      // 首渲同步打开一次，并取消先前排队的 rAF 帧
      h.session.firstUpdated()
      expect(h.spies.onAfterOverlayOpen).toHaveBeenCalledTimes(1)

      await nextFrame()
      await nextFrame()
      expect(h.spies.onAfterOverlayOpen).toHaveBeenCalledTimes(1)

      h.cleanup()
    })
  })

  describe('reconfigure 防抖', () => {
    it('同帧内多次 scheduleReconfigure 经 invalidate 合并为单次 reconfigure', async () => {
      const h = createSessionHarness()
      h.session.open()
      expect(h.spies.onAfterReconfigure).not.toHaveBeenCalled()

      h.session.scheduleReconfigure()
      h.session.scheduleReconfigure()
      h.session.scheduleReconfigure()
      expect(h.spies.onAfterReconfigure).not.toHaveBeenCalled()

      await nextFrame()
      expect(h.spies.onAfterReconfigure).toHaveBeenCalledTimes(1)

      h.cleanup()
    })
  })

  describe('空内容门控', () => {
    it('自动来源在空内容时被拦下；程序式 show() 允许空开且不被 syncOpenWithContent 立即关掉，内容从有到无才收起', () => {
      const h = createSessionHarness({ withOptions: false })
      expect(h.session.hasOverlayContent()).toBe(false)

      // 自动来源（automatic: true）空内容不打开
      h.session.open({ automatic: true })
      expect(h.session.getIsOpen()).toBe(false)

      // 程序式空开（show）允许打开，且后续 syncOpenWithContent 保持打开
      h.session.show()
      expect(h.session.getIsOpen()).toBe(true)
      h.session.syncOpenWithContent()
      expect(h.session.getIsOpen()).toBe(true)

      // 注入内容后标记 openedWithContent = true
      const opt = document.createElement('web-ui-option') as WebUiOption
      opt.value = 'a'
      opt.label = 'A'
      h.host.append(opt)
      h.session.syncOpenWithContent()
      expect(h.session.getIsOpen()).toBe(true)

      // 内容从有到无后，syncOpenWithContent 自动关闭
      opt.remove()
      h.session.syncOpenWithContent()
      expect(h.session.getIsOpen()).toBe(false)

      h.cleanup()
    })
  })

  describe('syncDisabled 禁用自动收口', () => {
    it('isDisabled 切为 true 时自动关闭已展开会话并派发 open-change', () => {
      const h = createSessionHarness()
      const events: boolean[] = []
      h.host.addEventListener('open-change', e => {
        events.push((e as CustomEvent<{ open: boolean }>).detail.open)
      })

      h.session.open({ isKeyboardNavigation: true })
      expect(h.session.getIsOpen()).toBe(true)
      expect(h.session.getActiveIndex()).toBe(0)

      // 未禁用时 syncDisabled 不关闭
      h.session.syncDisabled()
      expect(h.session.getIsOpen()).toBe(true)

      // 禁用后 syncDisabled 立即关闭、重置 activeIndex 并派发 open-change(false)
      h.setDisabled(true)
      h.session.syncDisabled()
      expect(h.session.getIsOpen()).toBe(false)
      expect(h.session.getOpenValue()).toBe(false)
      expect(h.session.getActiveIndex()).toBe(-1)
      expect(events).toEqual([true, false])

      h.cleanup()
    })

    it('portal 帧事务挂起期间禁用，syncDisabled 作废该帧不打开 overlay', () => {
      const rafCallbacks: FrameRequestCallback[] = []
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(cb => {
        rafCallbacks.push(cb)
        return rafCallbacks.length
      })

      const h = createSessionHarness({ portal: true })
      h.session.open()
      expect(h.session.getIsOpen()).toBe(true)
      expect(h.spies.onAfterOverlayOpen).not.toHaveBeenCalled()

      h.setDisabled(true)
      h.session.syncDisabled()
      expect(h.session.getIsOpen()).toBe(false)

      for (const cb of rafCallbacks) cb(16)
      expect(h.spies.onAfterOverlayOpen).not.toHaveBeenCalled()

      h.cleanup()
    })
  })

  describe('syncInert 仲裁同步', () => {
    it('isInert 为 true 时 Escape 被吞掉但不关闭，切回 false 后 Escape 正常关闭', () => {
      const h = createSessionHarness()
      h.setInert(true)
      h.session.open()
      expect(h.session.getIsOpen()).toBe(true)

      const inertEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      document.dispatchEvent(inertEscape)
      expect(inertEscape.defaultPrevented).toBe(true)
      expect(h.session.getIsOpen()).toBe(true)

      // 切回非惰性并同步，下一次 Escape 正常关闭
      h.setInert(false)
      h.session.syncInert()
      const activeEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      document.dispatchEvent(activeEscape)
      expect(h.session.getIsOpen()).toBe(false)

      h.cleanup()
    })
  })

  describe('syncActiveOption', () => {
    it('按 activeIndex 与 isOptionActive 判据同步 active 属性，关闭时清空', () => {
      const h = createSessionHarness({
        isOptionActive: (option, index, activeIndex) => index === activeIndex && !option.disabled
      })
      const options = h.session.getOptions()
      expect(options).toHaveLength(3)

      h.session.open({ isKeyboardNavigation: true })
      expect(h.session.getActiveIndex()).toBe(0)
      expect(options[0].hasAttribute('active')).toBe(true)
      expect(options[1].hasAttribute('active')).toBe(false)

      h.session.nav.navigate(1)
      expect(h.session.getActiveIndex()).toBe(1)
      expect(options[0].hasAttribute('active')).toBe(false)
      expect(options[1].hasAttribute('active')).toBe(true)

      h.session.close()
      expect(h.session.getActiveIndex()).toBe(-1)
      expect(options.every(o => !o.hasAttribute('active'))).toBe(true)

      h.cleanup()
    })
  })

  // 迁自原 option-portal.spec.ts：通过宿主 select 驱动 option id 分配与时序稳定性
  describe('option id 分配与稳定性', () => {
    it('同一宿主内 option id 唯一；跨实例 id 也不冲突', async () => {
      const elA = document.createElement('web-ui-select') as WebUiSelect
      elA.innerHTML = OPTIONS_HTML_THREE
      document.body.append(elA)
      const elB = document.createElement('web-ui-select') as WebUiSelect
      elB.innerHTML = OPTIONS_HTML_THREE
      document.body.append(elB)
      await Promise.all([waitForUpdate(elA), waitForUpdate(elB)])

      // 实例级 idPrefix（含实例序号）+ 冲突循环：文档级唯一，供 aria 引用定位
      const optionsA = [...elA.querySelectorAll<WebUiOption>('web-ui-option')]
      const optionsB = [...elB.querySelectorAll<WebUiOption>('web-ui-option')]
      const allIds = new Set([...optionsA, ...optionsB].map(o => o.id))
      expect(allIds.size).toBe(optionsA.length + optionsB.length)

      elA.remove()
      elB.remove()
    })

    it('remove/reorder 后 option id 保持稳定（aria 引用依赖的时序稳定性）', async () => {
      const el = document.createElement('web-ui-select') as WebUiSelect
      el.innerHTML = OPTIONS_HTML_THREE
      document.body.append(el)
      await waitForUpdate(el)

      const [apple, banana, cherry] = [...el.querySelectorAll<WebUiOption>('web-ui-option')]
      const appleId = apple.id

      banana.remove()
      await waitForUpdate(el)
      expect(apple.id).toBe(appleId)
      expect(cherry.id).toBeTruthy()

      // 重排后 id 仍跟随元素身份而非位置
      el.append(banana)
      await waitForUpdate(el)
      expect(banana.id).not.toBe(appleId)
      expect(apple.id).toBe(appleId)
      el.remove()
    })

    it('外部已设置的 option id 不被覆盖', async () => {
      const el = document.createElement('web-ui-select') as WebUiSelect
      el.innerHTML = '<web-ui-option value="a" label="A" id="custom-id"></web-ui-option>'
      document.body.append(el)
      await waitForUpdate(el)

      expect(el.querySelector<WebUiOption>('web-ui-option')!.id).toBe('custom-id')
      el.remove()
    })
  })
})
