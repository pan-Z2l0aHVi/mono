import { definePlugin } from '@greypan/js-kit'

import {
  type FocusModality,
  getCurrentFocusModality,
  installPointerFocusSuppression,
  runWithPointerFocusSuppressed,
  syncPointerFocusForActiveElement
} from '@/shared/focus/pointer-focus'
import { defineScrollLockLease } from '@/shared/scroll-lock/scroll-lock'
import { commitLayout } from '@/shared/transition/commit-layout'

import { registerModalLayer, unregisterModalLayer } from './modal-layer-stack'
import { defineOpenOverlay, type OpenOverlayHandle } from './open-overlay'
import { getTransitionDuration } from './presence'

export interface ModalDialogOptions {
  /** 宿主自定义元素；用于 open-overlay 逻辑组合树溯源（ancestryFrom）。 */
  readonly host: HTMLElement
  getDialog(): HTMLDialogElement | null
  getTransitionTarget?(): HTMLElement | null
  isConnected(): boolean
  isOpen(): boolean
  isNoScrollLock(): boolean
  /** 仲裁惰性判定（缺省 false；如 dialog 的 noEscapeClose、drawer 的拖拽进行中）。 */
  isInert?(): boolean
  /** Escape 仲裁命中本层时的关闭入口。 */
  requestClose(): void
  /** 视觉退场完成、原生 dialog 离开 top layer 的时刻；不参与 reconcile 的关闭收敛。 */
  onClosed?: () => void
}

/**
 * 原生 `<dialog>` 模态会话编排层（deep module）。
 *
 * 收敛 dialog / drawer / image-preview 三组件重复持有的 5 组共享接线：
 * 1. 原生 `<dialog>` top-layer presence（showModal / 退场过渡 / 重挂载 reconcile / selfClosePending）
 * 2. `open-overlay` 登记与重挂载恢复（claim / release / setInert）
 * 3. `scroll-lock` 租约配对
 * 4. 打开后清理文档活选区（防止双击打开时浏览器重解析活选区落入模态正文）
 * 5. 原生 `close` 事件分流（区分内部 finishClosing 排队事件与真实外部关闭）
 *
 * 注意：@greypan/js-kit 的 definePlugin 使用对象展开，会固化 getter；所有接口均为方法。
 */
export interface ModalDialogApi {
  /** 同步 open 变更：驱动 presence、清理选区并 claim/release 仲裁 handle。 */
  syncOpen(open: boolean): void
  /** 仅同步底层 presence（如 controlled 模式下拒绝外部原生关闭并恢复打开态）。 */
  syncPresence(open: boolean): void
  /** 同步滚动锁租约；缺省读取 `isOpen()`。 */
  syncScrollLock(open?: boolean): void
  /** 按 `isInert()` 同步当前 handle 的仲裁惰性态。 */
  syncInert(): void
  /** 显式设置当前 handle 的仲裁惰性态（如拖拽手势启停时即时切换）。 */
  setInert(inert: boolean): void
  /** `connectedCallback` 入口：重挂载对账 presence、恢复滚动锁与仲裁登记。 */
  connect(): void
  /** `disconnectedCallback` 入口：释放 presence、滚动锁与仲裁登记。 */
  disconnect(): void
  /** 转发 dialog/motionLayer 的 `transitionend` 给 presence。 */
  handleTransitionEnd(event: TransitionEvent): void
  /**
   * 处理原生 `close` 事件。
   * 返回 `true` 表示已在内部消化（当前处于关闭态或属于本模块自己 `dialog.close()` 排队的异步事件）；
   * 返回 `false` 表示打开态下的真实外部关闭，由调用方按 controlled / uncontrolled 策略收口。
   */
  handleNativeClose(): boolean
}

// jsdom 的选择器引擎不认识 :modal（可能抛错）；抛错按「不在 top layer」处理，
// reconcile 随之走 close+showModal 的收敛路径，行为仍正确。
function isInTopLayer(dialog: HTMLDialogElement): boolean {
  try {
    return dialog.matches(':modal')
  } catch {
    return false
  }
}

export const defineModalDialog = () =>
  definePlugin<ModalDialogApi, ModalDialogOptions>(ctx => {
    const scrollLock = defineScrollLockLease().make()
    const overlay = defineOpenOverlay().make({
      requestClose: () => ctx.requestClose(),
      isConnected: () => ctx.isConnected()
    })

    let handle: OpenOverlayHandle | null = null
    let closeFallbackTimer: ReturnType<typeof setTimeout> | undefined
    let openFrame: number | undefined
    let isClosing = false
    // 由本模块 finishClosing 主动 dialog.close() 时置 true。原生 dialog 的 close 事件
    // 是异步任务（queue a task），可能在之后任意时刻才到达：正常时序在本关闭会话内
    // 到达（消费方 open 已为 false，本就该忽略）；快速「关闭→重开」时它在重新打开
    // 之后才到达，若消费方把它当成外部关闭，会把刚重开的 dialog 关掉——这是 drawer
    // 连续 toggle 后丢失过渡动画（重开即被误关）的根因。置位后由消费方的
    // handleNativeClose 消费；消费方 open 为 false 提前返回时也必须消费标志，
    // 避免泄漏到下一次真实关闭。
    let selfClosePending = false
    let openModality: FocusModality | undefined

    const clearCloseFallback = () => {
      if (closeFallbackTimer === undefined) return
      clearTimeout(closeFallbackTimer)
      closeFallbackTimer = undefined
    }

    const cancelOpenFrame = () => {
      if (openFrame === undefined) return
      cancelAnimationFrame(openFrame)
      openFrame = undefined
    }

    const closeDialogWithModality = (dialog: HTMLDialogElement, modality: FocusModality | undefined) => {
      selfClosePending = true
      if (modality === 'pointer') {
        runWithPointerFocusSuppressed(() => dialog.close?.())
      } else {
        dialog.close?.()
      }
    }

    const finishClosing = () => {
      const dialog = ctx.getDialog()
      if (!dialog || !isClosing || ctx.isOpen()) return
      clearCloseFallback()
      isClosing = false
      const modality = openModality
      openModality = undefined
      dialog.classList.remove('is-closing', 'is-visible')
      if (dialog.open) {
        closeDialogWithModality(dialog, modality)
      }
      unregisterModalLayer(dialog)
      ctx.onClosed?.()
    }

    const startOpening = (options?: { preserveModality?: boolean }) => {
      const dialog = ctx.getDialog()
      if (!dialog) return
      isClosing = false
      clearCloseFallback()
      dialog.classList.remove('is-closing')
      if (!dialog.open) {
        const nextModality = options?.preserveModality
          ? (openModality ?? getCurrentFocusModality())
          : getCurrentFocusModality()
        try {
          // 并发多个 modal dialog（nested drawer 场景）在规范中合法；
          // 此 try/catch 为防御性兜底（如对已在 top layer 的 dialog 重复 showModal
          // 会抛 InvalidStateError），失败时由下方 rAF 回调的 dialog.open 判断中止动画。
          dialog.showModal?.()
        } catch {
          // 保留未打开状态
        }
        if (dialog.open) {
          openModality = nextModality
          syncPointerFocusForActiveElement()
        } else {
          openModality = undefined
        }
      }
      if (dialog.open && ctx.isConnected()) registerModalLayer(dialog)
      // 强制计算初始 top-layer 布局，确保 Safari 等浏览器在下一帧切换 class 时
      // 有稳定的 transition 起点，而不是偶发跳过进场过渡。
      commitLayout(dialog)

      cancelOpenFrame()
      openFrame = requestAnimationFrame(() => {
        openFrame = undefined
        if (!ctx.isConnected() || !ctx.isOpen() || !dialog.open) return
        dialog.classList.add('is-visible')
      })
    }

    const startClosingTransition = (dialog: HTMLDialogElement) => {
      // WebKit may coalesce class changes in the same style scope and skip the transition
      // when the previous computed state has not been submitted yet.
      commitLayout(dialog)
      dialog.classList.add('is-closing')
      dialog.classList.remove('is-visible')
      clearCloseFallback()
      closeFallbackTimer = setTimeout(
        () => finishClosing(),
        getTransitionDuration(ctx.getTransitionTarget?.() ?? dialog) + 80
      )
    }

    const startClosing = () => {
      const dialog = ctx.getDialog()
      if (!dialog?.open) return
      const hasPendingOpenFrame = openFrame !== undefined
      cancelOpenFrame()
      isClosing = true
      if (dialog.classList.contains('is-visible')) {
        startClosingTransition(dialog)
        return
      }
      if (!hasPendingOpenFrame) {
        finishClosing()
        return
      }

      // 关闭可能先于打开路径的首个 rAF 到达。先用一帧补齐可见态并强制提交布局，
      // 再用下一帧切换 closing，让退出 transition 有稳定的起点。进场 transition
      // 不能参与这次布局提交，否则当前 transform 仍停在闭合起点。
      openFrame = requestAnimationFrame(() => {
        openFrame = undefined
        if (!isClosing || ctx.isOpen() || !dialog.open) return
        const transitionTarget = ctx.getTransitionTarget?.() ?? dialog
        const transition = transitionTarget.style.getPropertyValue('transition')
        const transitionPriority = transitionTarget.style.getPropertyPriority('transition')
        transitionTarget.style.setProperty('transition', 'none', 'important')
        dialog.classList.add('is-visible')
        commitLayout(transitionTarget)
        if (transition) {
          transitionTarget.style.setProperty('transition', transition, transitionPriority)
        } else {
          transitionTarget.style.removeProperty('transition')
        }
        openFrame = requestAnimationFrame(() => {
          openFrame = undefined
          if (!isClosing || ctx.isOpen() || !dialog.open) return
          startClosingTransition(dialog)
        })
      })
    }

    const syncPresence = (open: boolean) => {
      if (open) startOpening()
      else startClosing()
    }

    /**
     * 重挂载对账：宿主在打开态被移出文档再接回时调用。
     *
     * 平台行为（Chromium/WebKit 实测）：`<dialog>` 随宿主移出文档时脱离 top layer，
     * 但 `open` 属性残留。此时 `syncPresence(true)` 救不回来——`startOpening` 的
     * `if (!dialog.open)` 守卫会跳过 `showModal`，而直接对残留 open 的 dialog 调
     * `showModal` 会抛 `InvalidStateError`；且排队的 `close` 事件若被消费方当成
     * 外部关闭，会把 `open` 误置为 false。本方法先标记 self-close 再真正 close，
     * 随后走 `startOpening`（此刻 open 属性已清，`showModal` 正常执行，排队的
     * `close` 事件由 `handleNativeClose` 消费），dialog 因此同步回到 top layer。
     */
    const reconcilePresence = () => {
      const dialog = ctx.getDialog()
      if (!dialog) return

      if (!ctx.isOpen()) {
        // 宿主在断连期间被置为关闭（或关闭动画被 disconnect 打断）：
        // updated() 在断连时被跳过，inner dialog 可能仍残留 open 属性与
        // is-visible/is-closing class，补一次强制收敛到关闭态。
        cancelOpenFrame()
        clearCloseFallback()
        isClosing = false
        const modality = openModality
        openModality = undefined
        if (dialog.open) {
          closeDialogWithModality(dialog, modality)
        }
        unregisterModalLayer(dialog)
        dialog.classList.remove('is-closing', 'is-visible')
        return
      }

      // 打开态重挂载：open 属性残留但已脱离 top layer 时，必须先真关闭再重开，并保留原会话模态。
      if (dialog.open && !isInTopLayer(dialog)) {
        selfClosePending = true
        dialog.close()
      }
      startOpening({ preserveModality: true })
    }

    const consumeNativeClose = (): boolean => {
      if (selfClosePending) {
        // 我们自己的 dialog.close() 排队的事件：正常时序在本会话内到达、快速重开
        // 时是上一会话的过期事件——两种情况本模块都已在 finishClosing 完成全部清理，
        // 消费标志并让调用方跳过外部关闭处理即可。
        selfClosePending = false
        return true
      }
      // 真实的外部关闭：重置打开/关闭状态，等待消费方恢复（如 open=false）。
      cancelOpenFrame()
      clearCloseFallback()
      isClosing = false
      const dialog = ctx.getDialog()
      if (dialog) {
        unregisterModalLayer(dialog)
        dialog.classList.remove('is-closing', 'is-visible')
      }
      const modality = openModality
      if (!ctx.isOpen()) {
        openModality = undefined
      }
      if (modality === 'pointer') {
        // 原生关闭时浏览器已归还焦点，借空回调触发 finally 中的 activeElement 同步抑制标记
        runWithPointerFocusSuppressed(() => {})
      }
      return false
    }

    const disposePresence = () => {
      cancelOpenFrame()
      clearCloseFallback()
      isClosing = false
      selfClosePending = false
      if (!ctx.isOpen()) {
        openModality = undefined
      }
      const dialog = ctx.getDialog()
      if (dialog) unregisterModalLayer(dialog)
    }

    const syncInert = () => {
      handle?.setInert(ctx.isInert?.() ?? false)
    }

    const setInert = (inert: boolean) => {
      handle?.setInert(inert)
    }

    const syncScrollLock = (open = ctx.isOpen()) => {
      scrollLock.sync(open && !ctx.isNoScrollLock())
    }

    const releaseHandle = () => {
      handle?.release()
      handle = null
    }

    const claimHandle = () => {
      const dialog = ctx.getDialog()
      if (!dialog) return
      // 同一 panel 重新 claim = 新的一次开启：旧会话（含其子层）整体作废。
      handle?.release()
      handle = overlay.claim(dialog, { ancestryFrom: ctx.host })
      syncInert()
    }

    const reclaimIfOpen = () => {
      if (!ctx.isOpen() || handle) return
      const dialog = ctx.getDialog()
      if (!dialog) return
      handle = overlay.claim(dialog, { ancestryFrom: ctx.host })
      syncInert()
    }

    return {
      syncOpen(open) {
        syncPresence(open)
        if (open) {
          /*
           * syncPresence 内的 showModal() 把 dialog 提升进 top layer。双击手势留下的活选区
           * 会被浏览器拿去和提升后的新布局重新解析，落进刚挂载的模态正文；同时 showModal()
           * 不会清掉打开前已存在的页面选区。这里只清文档选区，不动 user-select，模态内正文
           * 仍可正常拖选。
           */
          window.getSelection()?.removeAllRanges()
          claimHandle()
        } else {
          if (!ctx.getDialog()?.open) {
            openModality = undefined
          }
          releaseHandle()
        }
      },

      syncPresence,
      syncScrollLock,
      syncInert,
      setInert,

      connect() {
        installPointerFocusSuppression()
        reconcilePresence()
        syncScrollLock()
        reclaimIfOpen()
      },

      disconnect() {
        disposePresence()
        scrollLock.release()
        releaseHandle()
      },

      handleTransitionEnd(event) {
        if (event.target !== (ctx.getTransitionTarget?.() ?? ctx.getDialog()) || event.propertyName !== 'transform')
          return
        finishClosing()
      },

      handleNativeClose() {
        const consumed = consumeNativeClose()
        if (!ctx.isOpen()) return true
        return consumed
      }
    }
  })
