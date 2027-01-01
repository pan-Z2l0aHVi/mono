import type { Placement } from '@floating-ui/dom'
import { canUseDOM } from '@greypan/browser-kit/env'
import { html, LitElement, unsafeCSS } from 'lit'
import { property } from 'lit/decorators.js'

import overlayMotion from '@/assets/overlay-motion.css?inline'
import touchStyle from '@/assets/touch.css?inline'
import glass from '@/classes/glass.css?inline'
import { customElement } from '@/shared/custom-element'
import {
  type FocusModality,
  installPointerFocusSuppression,
  runWithPointerFocusSuppressed
} from '@/shared/focus/pointer-focus'
import { LabelledbyController } from '@/shared/labelledby-bridge'
import { resolveBuiltinLabel } from '@/shared/locale/builtin-labels'
import { normalizeLiteral, normalizeNumber } from '@/shared/normalize'
import { hasOverlayContent } from '@/shared/overlay/content-presence'
import { defineDeclarativeOverlay, type DeclarativeOverlayApi } from '@/shared/overlay/declarative-overlay'
import { FLOATING_PLACEMENTS, defineOverlayDelayProps, normalizeTriggerSet } from '@/shared/overlay/overlay-props'
import {
  applyOverlayVariables,
  defineOverlayPortal,
  type OverlayContainer,
  type OverlayPortal
} from '@/shared/overlay/portal'
import { scrollbarStyle } from '@/shared/scrollbar'

import style from './style.css?inline'

/** 点击 trigger 开合，点 panel 外、失焦与 Escape 都能收。 */
const DEFAULT_TRIGGERS = ['click'] as const

let popoverIdCounter = 0

/** 从 start 沿父链上溯到 document（跨 shadow 边界时接 host）；toast modalRoot 的 syncTheme 同款遍历。 */
function ancestorChainOf(start: Element): Element[] {
  const chain: Element[] = []
  let node: Element | null = start
  while (node) {
    chain.push(node)
    const parent: Element | null = node.parentElement
    const root = node.getRootNode()
    node = parent ?? (root instanceof ShadowRoot ? root.host : null)
  }
  return chain
}

@customElement('web-ui-popover')
export class WebUiPopover extends defineOverlayDelayProps(LitElement) {
  static override styles = [
    unsafeCSS(touchStyle),
    unsafeCSS(glass),
    unsafeCSS(overlayMotion),
    unsafeCSS(scrollbarStyle),
    unsafeCSS(style)
  ]

  @property({ type: Boolean, reflect: true })
  get open(): boolean {
    return this._declarative.getOpen()
  }
  set open(v: boolean) {
    this._declarative.applyDeclarativeOpen(Boolean(v))
  }
  @property({ type: Boolean, reflect: true }) disabled = false

  @property({ type: String, reflect: true })
  get placement(): Placement {
    return this._placement
  }
  set placement(v: string) {
    const old = this._placement
    this._placement = normalizeLiteral(v, FLOATING_PLACEMENTS, 'bottom')
    this.requestUpdate('placement', old)
  }
  private _placement: Placement = 'bottom'

  @property({ type: Number })
  get offset(): number {
    return this._offset
  }
  set offset(v: number) {
    const old = this._offset
    this._offset = normalizeNumber(v, 0, 100, 8)
    this.requestUpdate('offset', old)
  }
  private _offset = 8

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

  @property({ type: Boolean, reflect: true }) portal = false
  @property({ attribute: false }) overlayContainer?: OverlayContainer
  @property({ type: String, attribute: 'aria-label' }) override ariaLabel: string | null = null
  @property({ type: String, attribute: 'aria-labelledby' }) ariaLabelledby: string | null = null

  private readonly _labelledby = new LabelledbyController(this, {
    getIdRefs: () => this.ariaLabelledby,
    getTarget: () => this._declarative.getPanel()
  })

  private _panelId = `wui-popover-panel-${++popoverIdCounter}`
  private _panelResizeObserver: ResizeObserver | null = null
  private _capSyncMutations: MutationObserver[] = []
  private _capSyncOnResize: (() => void) | null = null
  private _openModality: FocusModality | undefined

  private readonly _declarative: DeclarativeOverlayApi = defineDeclarativeOverlay().make({
    host: this,
    getTrigger: () => this.trigger,
    canOpen: () => !this.disabled,
    getAnchor: () => this.shadowRoot?.querySelector<HTMLElement>('.popover-trigger') ?? null,
    getLocalPanel: () => this.shadowRoot?.querySelector<HTMLElement>('.popover-panel') ?? null,
    getPositioning: () => ({
      placement: this.placement,
      offset: this.offset,
      strategy: this.portal ? 'fixed' : 'absolute'
    }),
    isPortal: () => this.portal,
    createPortal: () => this._createPortal(),
    hasOverlayContent: portal => hasOverlayContent(portal?.panel ?? this),
    requestUpdate: (name, oldValue) => this.requestUpdate(name, oldValue),
    deferOpenToFrame: true,
    keepAliveOnPanel: true,
    onAfterOverlayOpen: portal => {
      if (portal) applyOverlayVariables(portal.panel, this, ['--wui-popover-padding', '--wui-popover-max-height'])
      this._startPanelCapSync()
    },
    onOpenEffect: openModality => {
      this._openModality = openModality
      this._focusPanel()
    },
    onCloseEffect: () => this._returnFocus(),
    onBeforeCloseOverlay: () => this._stopPanelCapSync(),
    onAfterReconfigureOpen: () => this._startPanelCapSync()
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
    installPointerFocusSuppression()
    this._declarative.connect()
    // 打开态重连（框架 re-parent）后恢复限高同步观测；面板会话不在场时是 no-op。
    if (this.open) this._startPanelCapSync()
  }

  override firstUpdated() {
    // trigger slot 内容增删不触发宿主响应式更新：显式请求一轮渲染，
    // 由 updated() 的 ARIA 回写覆盖晚到的 trigger 元素。
    this.shadowRoot
      ?.querySelector<HTMLSlotElement>('slot[name="trigger"]')
      ?.addEventListener('slotchange', () => this.requestUpdate())

    this._declarative.firstUpdated()
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    this._openModality = undefined
    this._stopPanelCapSync()
    this._declarative.disconnect()
  }

  protected override updated(changed: Map<string, unknown>) {
    this._declarative.updated(changed)
    // ARIA 回写放在 declarative.updated 之后，确保 portal 面板与 open 状态均已同步。
    this._syncPanelAria()
    this._syncTriggerAria()
    // 打开态的 Lit 属性面重算：面板会话未建立时 getPanel() 为空，是 no-op。
    if (this.open) this._syncPanelScrollClass()
    this._declarative.syncOpenWithContent()
  }

  private _onContentSlotChange = () => {
    this.requestUpdate()
  }

  /*
   * 滚动容器语义只在 opt-in 限高时生效（见 style.css .wui-popover-scroll）：
   * 按 computed max-height 判断并挂类；portal 面板在 applyOverlayVariables
   * 之后读，转发过去的变量已经就位。
   */
  private _syncPanelScrollClass() {
    const panel = this._declarative.getPanel()
    if (!panel) return
    panel.classList.toggle('wui-popover-scroll', getComputedStyle(panel).maxHeight !== 'none')
  }

  /*
   * 打开态持续对齐滚动类：--wui-popover-max-height 的生效来源无法穷举（宿主内联
   * 样式、主题/祖先 class、样式表、媒体查询），单一几何信号覆盖不了「限高翻转但
   * 盒高不变」的组合，这里按 toast modalRoot 同步 --wui-* 的同款信号模型补齐：
   * 祖先链属性观察 + 视口 resize 覆盖属性面，ResizeObserver 覆盖几何面，
   * updated() 覆盖 Lit 属性面。末尾立即重算一次：重连/重配置前祖先可能已改写
   * 限高（新观测器收不到历史变更），对齐必须发生在挂载观测的同时而不是等下一
   * 个事件。仍不覆盖的盲区：媒体查询改写变量且盒高不变的组合——该状态下没有
   * 属性与几何事件可听，不做轮询；它不产生滚动需求，只影响绝对定位后代的
   * 裁剪语义。
   */
  private _startPanelCapSync() {
    this._stopPanelCapSync()
    const panel = this._declarative.getPanel()
    if (!panel) return
    this._syncPanelScrollClass()
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => this._syncPanelScrollClass())
      observer.observe(panel)
      this._panelResizeObserver = observer
    }
    if (typeof MutationObserver !== 'undefined') {
      for (const target of ancestorChainOf(this)) {
        const mutation = new MutationObserver(() => this._syncPanelScrollClass())
        mutation.observe(target, { attributes: true, attributeFilter: ['style', 'class', 'appearance'] })
        this._capSyncMutations.push(mutation)
      }
    }
    if (canUseDOM()) {
      this._capSyncOnResize = () => this._syncPanelScrollClass()
      window.addEventListener('resize', this._capSyncOnResize)
    }
  }

  private _stopPanelCapSync() {
    this._panelResizeObserver?.disconnect()
    this._panelResizeObserver = null
    for (const mutation of this._capSyncMutations) mutation.disconnect()
    this._capSyncMutations = []
    if (this._capSyncOnResize) window.removeEventListener('resize', this._capSyncOnResize)
    this._capSyncOnResize = null
  }

  private _migratableContentNodes(nodes: Node[]): Node[] {
    // 框架注释锚点（v-if/v-for 占位）必须留在宿主：panel 内容是实时渲染契约，
    // 框架后续 patch 以宿主内锚点为插入基准，锚点进 panel 会让插入落空。
    return nodes.filter(node => !(node instanceof Comment) && !(node instanceof HTMLElement && node.slot === 'trigger'))
  }

  private _createPortal(): OverlayPortal {
    const portal = defineOverlayPortal().make({
      container: this.overlayContainer,
      target: this,
      style: `${glass}\n${overlayMotion}\n${scrollbarStyle}\n${style}`,
      className: 'popover-panel portal wui-glass wui-floating-panel wui-scroll',
      // 已迁移节点被框架删除后的解除追踪是 portal 内建默认行为；这里只借变化事件
      // 重新评估「还有没有内容」。
      onContentChange: () => this.requestUpdate(),
      migrateAddedNodes: addedNodes => this._migratableContentNodes(addedNodes)
    })
    portal.panel.id = this._panelId
    portal.panel.setAttribute('role', 'dialog')
    portal.panel.setAttribute('aria-label', this._resolvedAriaLabel())
    portal.panel.tabIndex = -1
    portal.moveContent(this._migratableContentNodes(Array.from(this.childNodes)))
    return portal
  }

  private _resolvedAriaLabel(): string {
    const labelled = this._labelledby.getText()?.trim()
    if (labelled) return labelled
    const custom = this.ariaLabel?.trim()
    if (custom) return custom
    return resolveBuiltinLabel('popover')
  }

  private _syncPanelAria() {
    const panel = this._declarative.getPanel()
    if (!panel) return
    panel.setAttribute('aria-label', this._resolvedAriaLabel())
  }

  /*
   * trigger 包装 div 不可聚焦，AT 读不到其 aria 状态：把 aria-expanded
   * 同步回写到 trigger slot 的首个 assigned element（Q8a），
   * 不在 .popover-trigger 包装层上重复挂载，避免无 role 容器产生无效 ARIA 属性。
   */
  private _syncTriggerAria() {
    const trigger = this._queryTrigger()
    if (!trigger) return
    trigger.setAttribute('aria-expanded', String(this.open))
    // 不回写 aria-controls：本地与 portal 面板均位于独立 shadow root 内，
    // 在 light DOM trigger 上写 IDREF 会构成跨 shadow 悬空引用（axe aria-valid-attr-value 违规）。
  }

  private _focusPanel() {
    this._declarative.scheduleFrame(() => {
      const panel = this._declarative.getPanel()
      const autofocus = panel?.querySelector<HTMLElement>('[autofocus]')
      if (autofocus && !autofocus.matches(':disabled, [disabled]')) autofocus.focus()
    })
  }

  private static readonly _INTERACTIVE_TRIGGER_SELECTOR =
    'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"]), web-ui-button:not([disabled])'

  private _returnFocus() {
    const modality = this._openModality
    this._openModality = undefined
    const panel = this._declarative.getPanel()
    if (!panel?.matches(':focus-within')) return
    const trigger = this._queryTrigger()
    if (!trigger) return
    const innerFocusable = trigger.shadowRoot?.querySelector<HTMLElement>(
      'button:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'
    )
    // Escape 归还焦点到 trigger 时抑制同帧 focusin 冒泡，避免 trigger="focus" 立即重开刚关闭的面板。
    const suppressFocusOpen = (event: FocusEvent) => {
      event.stopImmediatePropagation()
    }
    const target = innerFocusable ?? trigger
    this.addEventListener('focusin', suppressFocusOpen, true)
    try {
      if (modality === 'pointer') {
        runWithPointerFocusSuppressed(() => target.focus())
      } else {
        target.focus()
      }
    } finally {
      this.removeEventListener('focusin', suppressFocusOpen, true)
    }
  }

  private _queryTrigger(): HTMLElement | null {
    const slot = this.shadowRoot?.querySelector<HTMLSlotElement>('slot[name="trigger"]')
    const el = slot?.assignedElements()[0]
    if (!(el instanceof HTMLElement)) return null
    if (el.matches(WebUiPopover._INTERACTIVE_TRIGGER_SELECTOR)) return el
    return el.querySelector<HTMLElement>(WebUiPopover._INTERACTIVE_TRIGGER_SELECTOR) ?? el
  }

  override render() {
    return html`
      <div class="popover-anchor">
        <div class="popover-trigger" @click=${this._declarative.handleTriggerClick}>
          <slot name="trigger"></slot>
        </div>
        <div
          id=${this._panelId}
          class="popover-panel wui-floating-panel wui-glass wui-scroll"
          hidden
          role="dialog"
          aria-label=${this._resolvedAriaLabel()}
          tabindex="-1"
        >
          <slot @slotchange=${this._onContentSlotChange}></slot>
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
    'web-ui-popover': WebUiPopover
  }
}
