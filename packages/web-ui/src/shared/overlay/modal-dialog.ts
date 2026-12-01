import { definePlugin } from '@greypan/js-kit'

import { defineScrollLockLease } from '@/shared/scroll-lock/scroll-lock'

import { defineNativeDialogPresence } from './native-dialog-presence'
import { defineOpenOverlay, type OpenOverlayHandle } from './open-overlay'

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
  /** 视觉退场完成、原生 dialog 离开 top layer 的时刻；透传给 native-dialog-presence。 */
  onClosed?: () => void
}

/**
 * 原生 `<dialog>` 模态会话编排层（deep module）。
 *
 * 收敛 dialog / drawer / image-preview 三组件重复持有的 5 组共享接线：
 * 1. `native-dialog-presence`（showModal / 退场过渡 / reconcile / selfClosePending）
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

export const defineModalDialog = () =>
  definePlugin<ModalDialogApi, ModalDialogOptions>(ctx => {
    const scrollLock = defineScrollLockLease().make()
    const presence = defineNativeDialogPresence().make({
      getDialog: () => ctx.getDialog(),
      getTransitionTarget: ctx.getTransitionTarget ? () => ctx.getTransitionTarget!() : undefined,
      isConnected: () => ctx.isConnected(),
      isOpen: () => ctx.isOpen(),
      onClosed: ctx.onClosed
    })
    const overlay = defineOpenOverlay().make({
      requestClose: () => ctx.requestClose(),
      isConnected: () => ctx.isConnected()
    })
    let handle: OpenOverlayHandle | null = null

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
        presence.sync(open)
        if (open) {
          /*
           * presence.sync 内的 showModal() 把 dialog 提升进 top layer。双击手势留下的活选区
           * 会被浏览器拿去和提升后的新布局重新解析，落进刚挂载的模态正文；同时 showModal()
           * 不会清掉打开前已存在的页面选区。这里只清文档选区，不动 user-select，模态内正文
           * 仍可正常拖选。
           */
          window.getSelection()?.removeAllRanges()
          claimHandle()
        } else {
          releaseHandle()
        }
      },

      syncPresence(open) {
        presence.sync(open)
      },

      syncScrollLock,
      syncInert,
      setInert,

      connect() {
        presence.reconcile()
        syncScrollLock()
        reclaimIfOpen()
      },

      disconnect() {
        presence.dispose()
        scrollLock.release()
        releaseHandle()
      },

      handleTransitionEnd(event) {
        presence.handleTransitionEnd(event)
      },

      handleNativeClose() {
        if (!ctx.isOpen()) {
          presence.handleNativeClose()
          return true
        }
        return presence.handleNativeClose()
      }
    }
  })
