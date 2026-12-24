import type { Placement } from '@floating-ui/dom'
import { html, LitElement, nothing, unsafeCSS } from 'lit'
import { property } from 'lit/decorators.js'

import overlayMotion from '@/assets/overlay-motion.css?inline'
import touchStyle from '@/assets/touch.css?inline'
import glass from '@/classes/glass.css?inline'
import { customElement } from '@/shared/custom-element'
import { findFocusTarget } from '@/shared/focus/tabbable'
import { normalizeLiteral, normalizeNumber } from '@/shared/normalize'
import { hasOverlayContent } from '@/shared/overlay/content-presence'
import { defineDeclarativeOverlay, type DeclarativeOverlayApi } from '@/shared/overlay/declarative-overlay'
import { FLOATING_PLACEMENTS, defineOverlayDelayProps, normalizeTriggerSet } from '@/shared/overlay/overlay-props'
import { defineOverlayPortal, type OverlayContainer, type OverlayPortal } from '@/shared/overlay/portal'

import style from './style.css?inline'

/** 默认由指针悬停触发；`none` 表示只由 `open` / `show()` / `hide()` 控制。 */
const DEFAULT_TRIGGERS = ['hover'] as const

let visibleTooltipCount = 0
let tooltipIdCounter = 0

@customElement('web-ui-tooltip')
export class WebUiTooltip extends defineOverlayDelayProps(LitElement) {
  static override styles = [unsafeCSS(touchStyle), unsafeCSS(glass), unsafeCSS(overlayMotion), unsafeCSS(style)]

  @property({ type: String, reflect: true })
  get placement(): Placement {
    return this._placement
  }
  set placement(v: string) {
    const old = this._placement
    this._placement = normalizeLiteral(v, FLOATING_PLACEMENTS, 'top')
    this.requestUpdate('placement', old)
  }
  private _placement: Placement = 'top'

  @property({ type: String, reflect: true })
  get trigger(): string {
    return this._triggerValue
  }
  set trigger(v: string) {
    const old = this._triggerValue
    this._triggerValue = normalizeTriggerSet(v, DEFAULT_TRIGGERS)
    this.requestUpdate('trigger', old)
  }
  private _triggerValue: string = DEFAULT_TRIGGERS.join(',')

  @property({ type: Boolean, reflect: true }) disabled = false

  @property({ type: Number })
  get offset(): number {
    return this._offset
  }
  set offset(v: number) {
    const old = this._offset
    this._offset = normalizeNumber(v, 0, 100, 6)
    this.requestUpdate('offset', old)
  }
  private _offset = 6

  @property({ type: String }) content = ''

  @property({ type: Boolean, reflect: true })
  get open(): boolean {
    return this._declarative.getOpen()
  }
  set open(v: boolean) {
    this._declarative.applyDeclarativeOpen(Boolean(v))
  }
  @property({ type: Boolean, reflect: true }) portal = false
  @property({ attribute: false }) overlayContainer?: OverlayContainer

  private _isCountedVisible = false
  private readonly _panelId = `wui-tooltip-panel-${++tooltipIdCounter}`
  /*
   * 面板在 shadow DOM 里，而 trigger 的可聚焦元素可能在更内层的 shadow root：
   * `aria-describedby` 的 IDREF 无法跨 shadow 边界解析，面板 id 因此只能供消费者自行引用，
   * 读屏可达性由 `aria-description` 承担（打开时写入、关闭时按原值还原）。
   * 保存原值是为了不吞掉消费者自己写在 trigger 上的描述。
   */
  private readonly _descriptionTargets = new Map<HTMLElement, string | null>()

  private readonly _declarative: DeclarativeOverlayApi = defineDeclarativeOverlay().make({
    host: this,
    getTrigger: () => this.trigger,
    canOpen: () => !this.disabled,
    hoverOpensInstantly: () => visibleTooltipCount > 0,
    getAnchor: () => this.shadowRoot?.querySelector<HTMLElement>('.tooltip-trigger') ?? null,
    getLocalPanel: () => this.shadowRoot?.querySelector<HTMLElement>('.tooltip-panel') ?? null,
    getPositioning: () => ({
      placement: this.placement,
      offset: this.offset,
      strategy: this.portal ? 'fixed' : 'absolute'
    }),
    isPortal: () => this.portal,
    createPortal: () => this._createPortal(),
    /*
     * tooltip 的内容只有两个来源：`content` 文本或 `slot="content"` 节点。
     * 默认 trigger 在默认 slot 里，不能算内容；portal 里的 `.tooltip-text` 是
     * `content` 的渲染产物，没有 slot 属性，因此也不会被误判。
     */
    hasOverlayContent: portal => {
      if (this.content.trim()) return true
      return hasOverlayContent(portal?.panel ?? this, node =>
        node instanceof Element && node.slot === 'content' ? undefined : false
      )
    },
    requestUpdate: (name, oldValue) => this.requestUpdate(name, oldValue),
    deferOpenToFrame: false,
    keepAliveOnPanel: false,
    onOpenStateUpdated: open => this._syncVisibleTooltipCount(open),
    onOpenEffect: () => this._syncDescription(),
    onCloseEffect: () => this._clearDescription()
  })

  get isOpen(): boolean {
    return this.open
  }

  /** 命令式打开：派发 `open-change`。`none` 下同样可用。 */
  show(options?: { instant?: boolean }): void {
    this._declarative.show(options)
  }

  /** 命令式收起：派发 `open-change`。 */
  hide(options?: { instant?: boolean }): void {
    this._declarative.hide(options)
  }

  toggle(options?: { instant?: boolean }): void {
    this._declarative.toggle(options)
  }

  override connectedCallback() {
    super.connectedCallback()
    this._declarative.connect()
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    this._syncVisibleTooltipCount(false)
    this._clearDescription()
    this._declarative.disconnect()
  }

  override firstUpdated() {
    this._declarative.firstUpdated()
  }

  protected override willUpdate(changed: Map<string, unknown>) {
    if (this.disabled && (changed.has('disabled') || changed.has('open'))) {
      this._declarative.cancelPending()
      this._declarative.applyClose(true)
    }
  }

  protected override updated(changed: Map<string, unknown>) {
    this._declarative.updated(changed)
    if (changed.has('content')) {
      this._syncPortalContent()
      if (this.open) this._syncDescription()
    }
    this._declarative.syncOpenWithContent()
  }

  private _createPortal(): OverlayPortal {
    const portal = defineOverlayPortal().make({
      container: this.overlayContainer,
      target: this,
      style: `${glass}\n${overlayMotion}\n${style}`,
      className: 'tooltip-panel portal wui-glass wui-floating-panel',
      // 已迁移节点被框架删除后的解除追踪是 portal 内建默认行为；这里只借变化事件
      // 重新评估「还有没有内容」。
      onContentChange: () => this.requestUpdate(),
      // 打开期实时渲染：新增的 slot=content 元素实时迁入 panel（注释锚点无法携带
      // slot 属性，天然留在宿主作为框架 patch 的插入基准）。
      migrateAddedNodes: addedNodes =>
        addedNodes.filter(node => node instanceof Element && node.getAttribute('slot') === 'content')
    })
    if (this.content) {
      const text = document.createElement('span')
      text.className = 'tooltip-text'
      text.textContent = this.content
      portal.panel.append(text)
    } else portal.moveContent(Array.from(this.querySelectorAll('[slot="content"]')))
    portal.panel.setAttribute('role', 'tooltip')
    portal.panel.id = this._panelId
    return portal
  }

  private _syncPortalContent() {
    if (!this.portal || !this.open) return
    const localPanel = this._declarative.getPanel()
    if (!localPanel) return
    const panel = this._declarative.getPortal()?.panel ?? localPanel
    const text = localPanel.querySelector<HTMLElement>('.tooltip-text')
    if (text) {
      text.textContent = this.content
      return
    }
    if (!this.content) return
    panel.replaceChildren()
    const nextText = document.createElement('span')
    nextText.className = 'tooltip-text'
    nextText.textContent = this.content
    panel.append(nextText)
  }

  private _getDescriptionTargets(): HTMLElement[] {
    const slot = this.shadowRoot?.querySelector<HTMLSlotElement>('.tooltip-trigger > slot')
    const targets: HTMLElement[] = []
    for (const element of slot?.assignedElements({ flatten: true }) ?? []) {
      if (!(element instanceof HTMLElement)) continue
      targets.push(findFocusTarget(element) ?? element)
    }
    return targets
  }

  private _readDescription(): string {
    if (this.content) return this.content.trim()
    const portalText = this.portal ? (this._declarative.getPortal()?.panel.textContent ?? '').trim() : ''
    if (portalText) return portalText
    const slot = this.shadowRoot?.querySelector<HTMLSlotElement>('.tooltip-panel > slot[name="content"]')
    return (slot?.assignedNodes({ flatten: true }) ?? [])
      .map(node => node.textContent ?? '')
      .join('')
      .trim()
  }

  private _syncDescription() {
    if (!this.open) {
      this._clearDescription()
      return
    }
    const description = this._readDescription()
    if (!description) {
      this._clearDescription()
      return
    }
    const targets = new Set(this._getDescriptionTargets())
    for (const [target, previous] of this._descriptionTargets) {
      if (targets.has(target)) continue
      this._restoreDescription(target, previous)
      this._descriptionTargets.delete(target)
    }
    for (const target of targets) {
      if (!this._descriptionTargets.has(target)) {
        this._descriptionTargets.set(target, target.getAttribute('aria-description'))
      }
      target.setAttribute('aria-description', description)
    }
  }

  private _clearDescription() {
    for (const [target, previous] of this._descriptionTargets) this._restoreDescription(target, previous)
    this._descriptionTargets.clear()
  }

  private _restoreDescription(target: HTMLElement, previous: string | null) {
    if (previous === null) target.removeAttribute('aria-description')
    else target.setAttribute('aria-description', previous)
  }

  private _onTriggerSlotChange = () => {
    if (this.open) this._syncDescription()
  }

  private _onContentSlotChange = () => {
    this.requestUpdate()
    if (this.open) this._syncDescription()
  }

  private _syncVisibleTooltipCount(isVisible: boolean) {
    if (isVisible && !this._isCountedVisible) {
      visibleTooltipCount += 1
      this._isCountedVisible = true
    } else if (!isVisible && this._isCountedVisible) {
      visibleTooltipCount = Math.max(0, visibleTooltipCount - 1)
      this._isCountedVisible = false
    }
  }

  override render() {
    return html`
      <div class="tooltip-anchor">
        <!-- 点击只挂在 trigger 包装层：panel 里的内容被点击不该把提示切走。 -->
        <div class="tooltip-trigger" @click=${this._declarative.handleTriggerClick}>
          <slot @slotchange=${this._onTriggerSlotChange}></slot>
        </div>
        <div
          class="tooltip-panel wui-floating-panel wui-glass"
          hidden
          role="tooltip"
          id=${this.portal ? nothing : this._panelId}
        >
          ${
            this.content
              ? html`<span class="tooltip-text">${this.content}</span>`
              : html`<slot name="content" @slotchange=${this._onContentSlotChange}></slot>`
          }
        </div>
      </div>
    `
  }

  declare readonly $events: {
    'open-change': CustomEvent<{ open: boolean }>
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-tooltip': WebUiTooltip
  }
}
