import '@/components/button'
import '@/components/icon'

import { oouiClose } from '@greypan/icons/ooui'
import { html, LitElement, nothing, type PropertyValues, unsafeCSS } from 'lit'
import { property, state } from 'lit/decorators.js'

import modalSurface from '@/assets/modal-surface.css?inline'
import toastContainers from '@/assets/toast-containers.css?inline'
import touchStyle from '@/assets/touch.css?inline'
import glass from '@/classes/glass.css?inline'
import { customElement } from '@/shared/custom-element'
import { UserChangeController } from '@/shared/events/user-change'
import { trapNestedDialogTabKey } from '@/shared/focus/tabbable'
import { resolveBuiltinLabel } from '@/shared/locale/builtin-labels'
import { normalizeLiteral } from '@/shared/normalize'
import { dispatchClosedEvent, dispatchOpenChangeEvent } from '@/shared/open-state'
import { defineModalDialog } from '@/shared/overlay/modal-dialog'
import { scrollbarStyle } from '@/shared/scrollbar'

import style from './style.css?inline'

export type DialogFooterOrientation = 'vertical' | 'horizontal'

const ALLOWED_FOOTER_ORIENTATIONS = ['vertical', 'horizontal'] as const

@customElement('web-ui-dialog')
export class WebUiDialog extends LitElement {
  static override styles = [
    unsafeCSS(touchStyle),
    unsafeCSS(glass),
    unsafeCSS(modalSurface),
    unsafeCSS(scrollbarStyle),
    unsafeCSS(toastContainers),
    unsafeCSS(style)
  ]

  @property({ type: Boolean, reflect: true }) open = false
  @property({ type: Boolean, reflect: true }) closable = false

  /** footer 操作区的排列方向。默认纵向；横向时由子控件自己的布局能力决定宽度。 */
  @property({ type: String, reflect: true, attribute: 'footer-orientation' })
  get footerOrientation(): DialogFooterOrientation {
    return this._footerOrientation
  }
  set footerOrientation(value: string) {
    const previous = this._footerOrientation
    this._footerOrientation = normalizeLiteral(value, ALLOWED_FOOTER_ORIENTATIONS, 'vertical')
    this.requestUpdate('footerOrientation', previous)
  }
  private _footerOrientation: DialogFooterOrientation = 'vertical'

  @property({ type: Boolean, reflect: true, attribute: 'no-scroll-lock' }) noScrollLock = false
  @property({ type: Boolean, reflect: true, attribute: 'no-backdrop-close' }) noBackdropClose = false
  @property({ type: Boolean, reflect: true, attribute: 'no-escape-close' }) noEscapeClose = false

  /**
   * Controlled 模式下，Escape 和 backdrop 点击只派发 `open-change` 请求，
   * 不会自行修改 `open`。Consumer 回写 `open` 后才执行关闭动画。
   * 程序化 API（showModal/close/直接赋值 open）不受此模式影响，始终直通。
   */
  @property({ type: Boolean, reflect: true }) controlled = false

  /**
   * `header` 槽为空时的标题文案。槽优先：一旦有元素分配到 `header`，槽内容整条接管，
   * 属性被忽略。默认空串且槽也为空时不渲染 chrome 带。`headless` 模式不渲染 chrome 带，
   * `heading` 一并失效。
   */
  @property({ type: String }) heading = ''

  /**
   * Headless 模式：只保留 overlay 基础设施（backdrop、动画、scroll lock、`<dialog>` 语义），
   * 移除内置 UI（chrome 带、正文区、footer），默认槽的内容渲染进卡片内的滚动层
   * `.wui-dialog-content`，视觉交给 Consumer。形态与 `<web-ui-drawer>` 的 `headless` 一致。
   *
   * 该模式没有可自动关联的内置标题，内部原生 dialog 的 accessible name 必须由 Consumer
   * 用 `aria-dialog-label`（或自绘标题 + 自己的 `aria-labelledby`）提供。
   */
  @property({ type: Boolean, reflect: true }) headless = false

  /**
   * 内部原生 dialog 的 accessible name。`headless` 模式必须由 Consumer 提供，
   * 因为该模式不会渲染可自动关联的内置 chrome 带。
   */
  @property({ type: String, attribute: 'aria-dialog-label' }) ariaDialogLabel = ''

  /*
   * `dialog-label` 自 11.1.0 发布，为已上线消费方保留兼容别名：attribute 仍可写，
   * 内部转发到 ariaDialogLabel。canonical 名是 aria-dialog-label；两个 attribute 同时
   * 设置时后处理者生效，文档不推荐这样做。下个 major 移除本别名。
   */
  /** @deprecated 用 `aria-dialog-label`。 */
  @property({ type: String, attribute: 'dialog-label' })
  get dialogLabel(): string {
    return this.ariaDialogLabel
  }
  set dialogLabel(value: string) {
    this.ariaDialogLabel = value
  }

  /** 关闭按钮的无障碍名称；未设置时回退内置英文文案（见 ADR-0003）。 */
  @property({ type: String, attribute: 'aria-close-label' }) ariaCloseLabel = ''

  @state() private _hasHeader = false
  private readonly _userOpenChange = new UserChangeController()

  /*
   * 模态对话框编排层（presence + open-overlay 仲裁 + scroll-lock + 活选区清理）。
   * `no-escape-close` 时 dialog 仍是仲裁候选（Escape 被吞掉、原生 cancel 被压掉），
   * 只是不走关闭入口，防止事件落到下层 overlay。
   */
  private readonly _modal = defineModalDialog().make({
    host: this,
    getDialog: () => this.dialog,
    getTransitionTarget: () => this.dialog?.querySelector('.wui-dialog-body') ?? null,
    isConnected: () => this.isConnected,
    isOpen: () => this.open,
    isNoScrollLock: () => this.noScrollLock,
    isInert: () => this.noEscapeClose,
    requestClose: () => this._closeFromUser(),
    onClosed: () => dispatchClosedEvent(this)
  })

  private get dialog() {
    return this.shadowRoot?.querySelector('dialog') ?? null
  }

  protected override updated(props: PropertyValues) {
    super.updated(props)
    if (!this.isConnected) return

    if (props.has('open')) {
      if (this._userOpenChange.consume()) this.emitOpenChange()
      this._modal.syncOpen(this.open)
    }
    if (props.has('open') || props.has('noScrollLock')) this._modal.syncScrollLock()
    this._modal.syncInert()
  }

  override connectedCallback() {
    super.connectedCallback()
    this._modal.connect()
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    this._modal.disconnect()
  }

  showModal() {
    if (this.open) return
    this.open = true
  }

  close() {
    this.open = false
  }

  /*
   * 仲裁者在 capture 阶段 preventDefault 了 Escape 的 keydown，UA 因此不再派发原生
   * cancel，但本 handler 仍有两个仲裁者不负责的职责，**不可删**：
   * ① 任何到达 dialog 的 cancel 都要 preventDefault，把 top layer 保留到视觉退场结束
   *    （否则原生关闭会跳过退出动画）；
   * ② 忽略子控件（例如 file input）冒泡上来的 cancel。
   * 实测（overlay-open-owner-260918，2026-09-18）摘掉 `@cancel` 后 dialog.browser.spec.ts
   * 的「no-escape-close 存在时 Escape/cancel 不关闭 dialog」与 remount-reconcile 的
   * 「打开态被移出文档再接回」两例立刻转红，断言正是 `dispatchEvent(cancel) === false`。
   */
  private handleCancel(e: Event) {
    if (e.target !== e.currentTarget) return

    e.preventDefault()
    if (this.noEscapeClose) return
    this._closeFromUser()
  }

  private handleBackdropClick(e: MouseEvent) {
    if (e.target !== (e.currentTarget as HTMLDialogElement)) return
    if (this.noBackdropClose) return
    this._closeFromUser()
  }

  private handleKeydown(e: KeyboardEvent) {
    trapNestedDialogTabKey(e, this.dialog)
  }

  /** 用户发起的关闭入口（Escape、backdrop 点击、关闭 button）共用一条路径。 */
  private readonly _closeFromUser = () => {
    if (this.controlled) {
      this.emitOpenChange(false)
      return
    }
    this._userOpenChange.mark()
    this.close()
  }

  // controlled 下派发关闭请求：detail 固定 false（用户只能请求关闭，打开永远由 Consumer 写）。
  private emitOpenChange(open = this.open) {
    dispatchOpenChangeEvent(this, open)
  }

  private _onTransitionEnd = (event: TransitionEvent) => {
    this._modal.handleTransitionEnd(event)
  }

  private _onNativeClose = () => {
    if (this._modal.handleNativeClose()) return

    // controlled 下原生关闭（如表单 method="dialog"）视为未经 Consumer 批准的状态丢失：
    // 恢复受控状态并派发关闭请求，由 Consumer 决定是否关闭。
    if (this.controlled) {
      this._modal.syncPresence(true)
      this.emitOpenChange(false)
      return
    }

    this._userOpenChange.mark()
    this.open = false
  }

  /**
   * 只在「有/无」翻转时写 state：slotchange 在每次分配变化时都会触发，逐次赋值会让
   * Lit 无谓重渲染。`heading` 与槽共同决定 chrome 带的存在，见 `_showHeader`。
   */
  private _onHeaderSlotChange(e: Event) {
    if (!(e.target instanceof HTMLSlotElement)) return
    const has = e.target.assignedElements().length > 0
    if (has !== this._hasHeader) this._hasHeader = has
  }

  private get _showHeader(): boolean {
    return this._hasHeader || this.heading !== ''
  }

  /**
   * 默认模式与 `headless` 模式共用同一枚关闭 button：都绝对定位到卡片右上角，偏移由
   * `--wui-dialog-close-top` / `--wui-dialog-close-right` 控制（见 style.css）。
   * 它在两种模式下都是卡片的直接子元素，定位参照是卡片本身（.wui-dialog-body）。
   */
  private _renderCloseButton() {
    return html`
      <web-ui-button
        class="wui-dialog-close"
        @click=${this._closeFromUser}
        aria-label=${resolveBuiltinLabel('close', this.ariaCloseLabel)}
        variant="secondary"
        icon
        size="var(--wui-dialog-close-size, 26px)"
      >
        <web-ui-icon size="14" .icon=${oouiClose}></web-ui-icon>
      </web-ui-button>
    `
  }

  override render() {
    const showHeader = this._showHeader
    /*
     * accessible name：显式 `aria-dialog-label` 优先；否则（非 headless 且带可见时）把原生 dialog
     * 的 `aria-labelledby` 指向 chrome 带——与 drawer 同形。headless 模式没有可自动关联的
     * 内置标题，名字留给 Consumer。
     */
    const dialogLabel = this.ariaDialogLabel.trim()
    const dialogLabelledBy = !dialogLabel && !this.headless && showHeader ? 'wui-dialog-heading' : nothing

    return html`
      <dialog
        aria-label=${dialogLabel || nothing}
        aria-labelledby=${dialogLabelledBy}
        @cancel=${this.handleCancel}
        @close=${this._onNativeClose}
        @click=${this.handleBackdropClick}
        @keydown=${this.handleKeydown}
        @transitionend=${this._onTransitionEnd}
      >
        <div class="wui-dialog-body wui-glass">
          ${
            this.headless
              ? html`
                  <div class="wui-dialog-content wui-scroll">
                    <slot></slot>
                  </div>
                  ${this.closable ? this._renderCloseButton() : nothing}
                `
              : html`
                  <div class="header" id="wui-dialog-heading" ?hidden=${!showHeader}>
                    <slot name="header" @slotchange=${this._onHeaderSlotChange}>
                      ${this.heading ? html`<span class="wui-dialog-heading">${this.heading}</span>` : nothing}
                    </slot>
                  </div>
                  <div class="desc wui-scroll"><slot></slot></div>
                  <div class="wui-dialog-footer"><slot name="footer"></slot></div>
                  ${this.closable ? this._renderCloseButton() : nothing}
                `
          }
        </div>
      </dialog>
    `
  }

  declare readonly $events: {
    'open-change': CustomEvent<{ open: boolean }>
    closed: CustomEvent<void>
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-dialog': WebUiDialog
  }
}
