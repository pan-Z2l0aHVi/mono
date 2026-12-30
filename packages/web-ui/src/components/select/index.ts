import '@/components/icon'

import type { Placement } from '@floating-ui/dom'
import { lucideChevronDown } from '@greypan/icons/lucide'
import { html, LitElement, nothing, type PropertyValues, unsafeCSS } from 'lit'
import { property, state } from 'lit/decorators.js'
import { classMap } from 'lit/directives/class-map.js'
import { ifDefined } from 'lit/directives/if-defined.js'

import overlayMotion from '@/assets/overlay-motion.css?inline'
import touchStyle from '@/assets/touch.css?inline'
import glass from '@/classes/glass.css?inline'
import type { WebUiOption } from '@/components/option'
import { type ComboboxSessionApi, defineComboboxSession } from '@/shared/combobox-session'
import { customElement } from '@/shared/custom-element'
import { type FieldVariant, setFieldVariant } from '@/shared/field-variant'
import { installPointerFocusSuppression } from '@/shared/focus/pointer-focus'
import { FormAssociated, FormAssociationController } from '@/shared/form-association'
import { normalizeLiteral } from '@/shared/normalize'
import {
  FLOATING_PLACEMENTS,
  defineOverlayDelayProps,
  isTriggerNone,
  normalizeTriggerSet
} from '@/shared/overlay/overlay-props'
import { MENU_ITEM_OVERLAY_VARIABLES, type OverlayContainer } from '@/shared/overlay/portal'
import { bindWheelScrollContainment } from '@/shared/scroll-lock/contain-wheel'
import { scrollbarStyle } from '@/shared/scrollbar'

import style from './style.css?inline'

installPointerFocusSuppression()

const DEFAULT_TRIGGERS = ['click'] as const
const SELECT_ALIGNS = ['left', 'center', 'right'] as const

export type SelectAlign = (typeof SELECT_ALIGNS)[number]

const OVERLAY_VARIABLES = [
  '--wui-overlay-min-width',
  '--wui-select-max-width',
  '--wui-select-max-height',
  ...MENU_ITEM_OVERLAY_VARIABLES,
  '--wui-option-height'
] as const

@customElement('web-ui-select')
export class WebUiSelect extends defineOverlayDelayProps(FormAssociated(LitElement)) {
  static override styles = [
    unsafeCSS(touchStyle),
    unsafeCSS(glass),
    unsafeCSS(overlayMotion),
    unsafeCSS(scrollbarStyle),
    unsafeCSS(style)
  ]

  @property({ type: String, reflect: true }) placeholder = ''
  @property({ type: Boolean, reflect: true }) disabled = false

  /**
   * 图标触发器形态：保留右侧箭头，将 `trigger` slot 渲染为左侧图标区，触发器贴合内容宽度。
   * 图标模式需要消费方提供 `trigger` slot 与 `aria-label`。
   */
  @property({ type: Boolean, reflect: true }) icon = false

  @property({ type: String, reflect: true })
  get variant(): FieldVariant {
    return this._variant
  }
  set variant(v: string) {
    setFieldVariant(this, this._variant, v, next => {
      this._variant = next
    })
  }
  private _variant: FieldVariant = 'glass'

  /** 触发器内容水平对齐方式：`left`（默认，箭头在右）、`center`（整体居中）或 `right`（靠右紧邻箭头）。 */
  @property({ type: String, reflect: true })
  get align(): SelectAlign {
    return this._align
  }
  set align(v: string) {
    const normalized = normalizeLiteral(v, SELECT_ALIGNS, 'left')
    if (this._align !== normalized) {
      const old = this._align
      this._align = normalized
      this.requestUpdate('align', old)
    }
    if (v !== normalized && this.hasAttribute('align') && this.getAttribute('align') !== normalized) {
      this.setAttribute('align', normalized)
    }
  }
  private _align: SelectAlign = 'left'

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

  @property({ type: Boolean, reflect: true }) required = false
  @property({ type: Boolean, reflect: true }) portal = false
  /** 下拉 panel 相对触发器的方向；默认贴着触发器左下角向下展开。 */
  @property({ type: String, reflect: true })
  get placement(): Placement {
    return this._placement
  }
  set placement(v: string) {
    const old = this._placement
    this._placement = normalizeLiteral(v, FLOATING_PLACEMENTS, 'bottom-start')
    this.requestUpdate('placement', old)
  }
  private _placement: Placement = 'bottom-start'
  @property({ type: Boolean, reflect: true, attribute: 'no-scroll-lock' }) noScrollLock = false
  @property({ attribute: false }) overlayContainer?: OverlayContainer
  @property({ type: String, reflect: true }) name = ''

  // Explicitly delegated accessible naming attributes.
  @property({ type: String, attribute: 'aria-label' }) override ariaLabel: string | null = null

  // value 使用内部状态 + 访问器模式，在变更时同步 ElementInternals；
  // @property + reflect 让它与 input/textarea/slider/input-number 的 value 反射语义保持一致。
  @state() private _value = ''
  @property({ type: String, reflect: true })
  get value(): string {
    return this._value
  }
  set value(v: string) {
    const old = this._value
    this._value = v
    this._formAssociation.sync()
    this.toggleAttribute('data-has-value', !!v)
    this.requestUpdate('value', old)
  }

  private readonly _formAssociation = new FormAssociationController<string>(this, {
    initialize: () => {
      // 同步 HTML 属性中预设的 value，补全访问器模式不处理 attribute 反射。
      const attrValue = this.getAttribute('value')
      if (attrValue !== null) {
        this._value = attrValue
        this.toggleAttribute('data-has-value', !!attrValue)
      }
    },
    getState: () => this._value,
    setState: value => {
      this.value = value
    },
    getFormValue: () => this._value,
    getFormState: () => this._value,
    restoreState: state => {
      if (typeof state === 'string') this.value = state
    },
    syncValidity: () => this._syncValidity(),
    onDisabledChange: () => this._session.syncDisabled()
  })

  private get _isDisabled(): boolean {
    return this.disabled || this._formAssociation.isFormDisabled()
  }

  @state() private _isOpen = false
  /** 游标状态机在 combobox-session/navigation；这里是供 `aria-activedescendant` 计算的 @state 镜像。 */
  @state() private _activeIndex = -1
  @state() private _selectedLabel = ''
  @state() private _hasTriggerSlot = false
  private _disposeLocalScrollContainment?: () => void
  private _localScrollTarget: HTMLElement | null = null

  private static _nextInstanceId = 0

  private readonly _session: ComboboxSessionApi = defineComboboxSession().make({
    element: this,
    // 实例级前缀保证多实例同时展开时 option id 不冲突（aria 引用按 id 定位）
    idPrefix: `web-ui-select-${++WebUiSelect._nextInstanceId}`,
    getAnchor: () => this.shadowRoot?.querySelector<HTMLElement>('.select-trigger') ?? null,
    getLocalPanel: () => this.shadowRoot?.querySelector<HTMLElement>('.select-overlay') ?? null,
    getTrigger: () => this.trigger,
    getPlacement: () => this.placement,
    isPortal: () => this.portal,
    isNoScrollLock: () => this.noScrollLock,
    isDisabled: () => this._isDisabled,
    canOpen: () => !this._isDisabled,
    hasUpdated: () => this.hasUpdated,
    requestUpdate: () => this.requestUpdate(),
    portal: {
      getContainer: () => this.overlayContainer,
      style: `${glass}\n${overlayMotion}\n${scrollbarStyle}\n${style}`,
      className: 'wui-glass select-overlay portal wui-floating-panel',
      overlayVariables: OVERLAY_VARIABLES,
      scrollClassName: 'select-scroll wui-scroll',
      contentClassName: 'select-content',
      setupPanel: panel => {
        panel.setAttribute('role', 'listbox')
      },
      // 自定义 trigger 必须留在宿主内，不能随 options 迁入 portal panel
      moveInitialContent: (portal, content) => {
        portal.moveContent(
          Array.from(this.children).filter(child => child.slot !== 'trigger'),
          content
        )
      },
      getMigratableNodes: () => [...this.querySelectorAll<WebUiOption>('web-ui-option')]
    },
    navigation: {
      isEnabled: option => !option.disabled && this._isLive(option),
      getInitialAnchor: enabled => {
        const selectedIndex = enabled.findIndex(option => option.value === this.value)
        return selectedIndex >= 0 ? selectedIndex : enabled.length ? 0 : -1
      },
      // 起点失效（无激活/已失联）时折入选中项，而不是按方向默认
      getFallbackAnchor: enabled => {
        const selected = this._session
          .getOptions()
          .find(option => option.value === this.value && !option.disabled && this._isLive(option))
        return selected ? enabled.indexOf(selected) : -1
      },
      // 指针接管立即清空键盘激活
      canPointerTakeOver: nav => nav.activeIndex >= 0
    },
    optionListeners: {
      onClick: event => this._handleOptionClick(event),
      onPointerOver: event => this._handleOptionPointerOver(event),
      onPointerDown: event => this._handleOptionPointerDown(event),
      onUpdate: () => this._onOptionUpdate()
    },
    onOpen: () => {
      this._syncSelected()
    },
    onImmediateSync: () => {
      this._session.refreshOptions()
      this._syncSelected()
      this._session.syncActiveOption()
    },
    onActiveChange: index => {
      this._activeIndex = index
    },
    onOpenStateChange: open => {
      this._isOpen = open
    },
    isOptionActive: (option, index, activeIndex) => index === activeIndex && this._isLive(option)
  })

  get isOpen(): boolean {
    return this._isOpen
  }

  /** 声明式开关：静默变更，不派发 `open-change`。 */
  @property({ type: Boolean })
  get open(): boolean {
    return this._session.getIsOpen()
  }
  set open(v: boolean) {
    this._session.applyDeclarativeOpen(Boolean(v))
  }

  /** 命令式打开：派发 `open-change`。`none` 下同样可用。 */
  show(options?: { instant?: boolean }): void {
    this._session.show(options)
  }

  /** 命令式收起：派发 `open-change`。 */
  hide(options?: { instant?: boolean }): void {
    this._session.hide(options)
  }

  toggle(options?: { instant?: boolean }): void {
    this._session.toggle(options)
  }

  override connectedCallback() {
    super.connectedCallback()
    this._session.connect()
    this.addEventListener('keydown', this._onKeydown)
    void this.updateComplete.then(() => {
      if (this.isConnected) this._syncLocalScrollContainment()
    })
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    this.removeEventListener('keydown', this._onKeydown)
    this._disposeLocalScrollContainment?.()
    this._disposeLocalScrollContainment = undefined
    this._localScrollTarget = null
    this._session.disconnect()
  }

  private _syncLocalScrollContainment() {
    const localScroll = this.shadowRoot?.querySelector<HTMLElement>('.select-scroll') ?? null
    if (localScroll === this._localScrollTarget) return
    this._disposeLocalScrollContainment?.()
    this._disposeLocalScrollContainment = undefined
    this._localScrollTarget = localScroll
    if (localScroll) {
      this._disposeLocalScrollContainment = bindWheelScrollContainment(localScroll)
    }
  }

  override firstUpdated() {
    this._syncLocalScrollContainment()
    this._session.firstUpdated()
  }

  override willUpdate() {
    this._session.syncDisabled()
    this._session.refreshOptions()
    this._syncSelected()
  }

  override updated(changed: PropertyValues) {
    if (changed.has('portal') || changed.has('overlayContainer')) this._session.scheduleReconfigure()
    if (changed.has('noScrollLock')) this._session.syncScrollLock()
    if (changed.has('placement')) this._session.updatePosition()
    if (changed.has('trigger')) this._session.syncTriggerChange()
    this._syncOpenAttribute()
    this._session.syncInert()
    this._syncValidity()
    this._session.syncOpenWithContent()
  }

  private _syncValidity() {
    const internals = this._formAssociation.getInternals()
    if (!internals || typeof internals.setValidity !== 'function') return
    if (this._isDisabled || !this.required || this.value) internals.setValidity({})
    else internals.setValidity({ valueMissing: true }, 'Select an option')
  }

  private _syncOpenAttribute() {
    this.toggleAttribute('open', this._isOpen)
  }

  private _onTriggerSlotChange = (e: Event) => {
    const slot = e.target as HTMLSlotElement
    const hasContent = slot.assignedElements().length > 0
    if (this._hasTriggerSlot === hasContent) return
    this._hasTriggerSlot = hasContent
    this._session.reconfigure()
  }

  private _syncSelected() {
    const options = this._session.getOptions()
    options.forEach(o => {
      const selected = this.value !== '' && o.value === this.value
      o.selected = selected
      o.setAttribute('role', 'option')
      o.setAttribute('aria-selected', String(selected))
      o.setAttribute('aria-disabled', String(o.disabled))
    })
    if (!this.value) {
      this._selectedLabel = this.placeholder
      return
    }
    const option = options.find(o => o.value === this.value)
    this._selectedLabel = option?.label || this.placeholder
  }

  private _handleOptionClick = (e: Event) => {
    if (!(e.currentTarget instanceof HTMLElement)) return
    const option = e.currentTarget as WebUiOption
    if (option.disabled || !this._isLive(option)) return
    this.value = option.value
    this._session.close()
    this._notifyValueChange()
  }

  private _onOptionUpdate = () => {
    this._syncSelected()
    this._session.syncActiveOption()
  }

  private _handleOptionPointerOver = (e: PointerEvent) => {
    if (!(e.currentTarget instanceof HTMLElement)) return
    this._session.nav.handleOptionPointerOver(e)
  }

  private _handleOptionPointerDown = (e: PointerEvent) => {
    // 保持 trigger 焦点，避免 focusout 在 click 前关闭 overlay。
    e.preventDefault()
  }

  // slotchange 不冒泡，只能由模板内 slot 自行监听；稳定引用避免 Lit 重挂载
  private _onSlotChange = () => {
    this._session.scheduleRefresh()
  }

  // slotchange/unregister 的刷新依赖 Lit 渲染调度；键盘或 click 事件可能先于其触发，
  // 已从 DOM 移除或被移出 Select/portal panel 的 option 不得再被激活或选中。
  private _isLive(option: WebUiOption): boolean {
    const panel = this.portal ? this._session.getPanel() : null
    return option.isConnected && (this.contains(option) || (!!panel && panel.contains(option)))
  }

  private _onKeydown = (e: KeyboardEvent) => {
    if (this._isDisabled || e.isComposing || e.keyCode === 229) return
    // `none` 只接受程序式开关：关闭态下键盘不再是打开入口，但已打开时仍可导航。
    const canOpen = !isTriggerNone(this.trigger)

    // Escape 不在本组件处理：由共享仲裁者在 document 捕获阶段归属（issue #120 Block 1）。
    switch (e.key) {
      case 'ArrowDown':
        if (!this._isOpen && !canOpen) return
        e.preventDefault()
        if (!this._isOpen) {
          this._session.open({ isKeyboardNavigation: true })
        } else {
          this._session.nav.navigate(1)
        }
        break
      case 'ArrowUp':
        if (!this._isOpen && !canOpen) return
        e.preventDefault()
        if (!this._isOpen) this._session.open({ isKeyboardNavigation: true })
        else this._session.nav.navigate(-1)
        break
      case 'Home':
        if (!this._isOpen) break
        e.preventDefault()
        this._session.nav.moveToBoundary(true)
        break
      case 'End':
        if (!this._isOpen) break
        e.preventDefault()
        this._session.nav.moveToBoundary(false)
        break
      case 'Enter': {
        if (!this._isOpen && !canOpen) return
        e.preventDefault()
        if (e.repeat) break
        if (!this._isOpen) this._session.open({ isKeyboardNavigation: true })
        else if (this._activeIndex >= 0) this._selectActiveOption()
        break
      }
      case ' ':
      case 'Space':
      case 'Spacebar': {
        if (!this._isOpen && !canOpen) return
        e.preventDefault()
        if (e.repeat) break
        if (!this._isOpen) this._session.open({ isKeyboardNavigation: true })
        else if (this._activeIndex >= 0) this._selectActiveOption()
        break
      }
      default:
        if (this._isOpen && !e.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey && Array.from(e.key).length === 1) {
          e.preventDefault()
          this._session.nav.typeahead(e.key)
        }
        break
    }
  }

  private _selectActiveOption() {
    const option = this._session.getOptions()[this._activeIndex]
    if (option && this._isLive(option) && !option.disabled) {
      this.value = option.value
      this._notifyValueChange()
    }
    this._session.close()
  }

  private _notifyValueChange() {
    this.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    this.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
  }

  override render() {
    // portal 模式下 options 被 moveContent 移入 overlay shadow root，id 引用无法跨树作用域
    // 解析，因此 activedescendant 仅在非 portal 模式输出；aria-controls 同理指向同根内 listbox
    const listboxId = `${this.localName}-listbox`
    const activeDescendant =
      !this.portal && this._isOpen && this._activeIndex >= 0
        ? (this._session.getOptions()[this._activeIndex]?.id ?? nothing)
        : nothing

    return html`
      <div class="wui-select-inner">
        <div
          class=${classMap({ 'wui-glass': this.variant === 'glass', 'select-trigger': true })}
          ?data-custom-trigger=${this._hasTriggerSlot}
          @click=${this._session.handleTriggerClick}
          tabindex=${this._isDisabled ? '-1' : '0'}
          role="combobox"
          aria-expanded=${this._isOpen}
          aria-haspopup="listbox"
          aria-controls=${this.portal ? nothing : listboxId}
          aria-disabled=${String(this._isDisabled)}
          aria-activedescendant=${activeDescendant}
          aria-label=${ifDefined(this.ariaLabel)}
        >
          <span class="label">
            <slot name="trigger" @slotchange=${this._onTriggerSlotChange}>
              ${this._hasTriggerSlot ? nothing : this._selectedLabel}
            </slot>
          </span>
          <web-ui-icon class="arrow" .icon=${lucideChevronDown}></web-ui-icon>
        </div>
        <div class="select-overlay wui-floating-panel wui-glass" hidden role="listbox" id=${listboxId}>
          <div class="select-scroll wui-scroll">
            <div class="select-content">
              <slot @slotchange=${this._onSlotChange}></slot>
            </div>
          </div>
        </div>
      </div>
    `
  }

  declare readonly $events: {
    input: Event
    change: Event
    'open-change': CustomEvent<{ open: boolean }>
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-select': WebUiSelect
  }
}
