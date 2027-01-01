import '@/components/button'
import '@/components/icon'
import '@/components/popover'

import type { Placement } from '@floating-ui/dom'
import { heroiconsXMark16Solid } from '@greypan/icons/heroicons'
import { jamCloseCircleF } from '@greypan/icons/jam'
import { html, LitElement, nothing, type PropertyValues, unsafeCSS } from 'lit'
import { property, state } from 'lit/decorators.js'
import { classMap } from 'lit/directives/class-map.js'
import { ifDefined } from 'lit/directives/if-defined.js'
import { createRef, ref } from 'lit/directives/ref.js'

import overlayMotion from '@/assets/overlay-motion.css?inline'
import touchStyle from '@/assets/touch.css?inline'
import glass from '@/classes/glass.css?inline'
import type { WebUiOption } from '@/components/option'
import type { WebUiPopover } from '@/components/popover'
import { type ComboboxSessionApi, defineComboboxSession } from '@/shared/combobox-session'
import { customElement } from '@/shared/custom-element'
import { type FieldVariant, setFieldVariant } from '@/shared/field-variant'
import { installPointerFocusSuppression } from '@/shared/focus/pointer-focus'
import { FormAssociated, FormAssociationController } from '@/shared/form-association'
import { getLayoutScale } from '@/shared/gesture/physics'
import { LabelledbyController } from '@/shared/labelledby-bridge'
import { normalizeLiteral } from '@/shared/normalize'
import {
  FLOATING_PLACEMENTS,
  defineOverlayDelayProps,
  isTriggerNone,
  normalizeTriggerSet
} from '@/shared/overlay/overlay-props'
import { applyOverlayVariables, MENU_ITEM_OVERLAY_VARIABLES, type OverlayContainer } from '@/shared/overlay/portal'
import { scrollbarStyle } from '@/shared/scrollbar'
import {
  clampTokenCursor,
  defineTokenCache,
  defineTokenLayoutMeasure,
  focusOverflowRemoveButton,
  formatTokenAriaLabel,
  handleOverflowListKeydown,
  hasSelectedTokenLabelText,
  isEventInsideOverflowPopover,
  isSecondaryControlKeydown,
  isTokenLabelEvent,
  moveTokenCursorLeft,
  moveTokenCursorRight,
  normalizeStringArray,
  parseRestoredStringArray,
  renderTokenPrefix,
  resolveEffectiveVisibleCount,
  resolveVisibleTokenValue,
  sliceVisibleTail,
  scheduleOverflowPopoverBlurHide,
  TOKEN_OVERLAY_VARIABLES,
  type TokenSelectionAriaLabels,
  tokenStyle,
  valuesEqual
} from '@/shared/token-selection'

import style from './style.css?inline'

const FILTER_MODES = ['none', 'prefix', 'contains'] as const
export type ComboboxFilterMode = (typeof FILTER_MODES)[number]

const DEFAULT_TRIGGERS = ['click'] as const
const INPUT_MIN_RESERVED_WIDTH = 52

const OVERLAY_VARIABLES = [
  '--wui-overlay-min-width',
  '--wui-combobox-max-width',
  '--wui-combobox-max-height',
  ...MENU_ITEM_OVERLAY_VARIABLES,
  '--wui-option-height'
] as const

function isAdornmentSlotNode(node: Node): node is Element {
  return node instanceof Element && (node.slot === 'prefix' || node.slot === 'suffix')
}

installPointerFocusSuppression()

@customElement('web-ui-combobox')
export class WebUiCombobox extends defineOverlayDelayProps(FormAssociated(LitElement)) {
  static override styles = [
    unsafeCSS(touchStyle),
    unsafeCSS(glass),
    unsafeCSS(overlayMotion),
    unsafeCSS(scrollbarStyle),
    unsafeCSS(tokenStyle),
    unsafeCSS(style)
  ]

  @property({ type: String, reflect: true }) placeholder = ''
  @property({ type: Boolean, reflect: true }) disabled = false
  @property({ type: Boolean, reflect: true }) readonly = false
  @property({ type: Boolean, reflect: true }) required = false
  @property({ type: Boolean, reflect: true }) clearable = false
  @property({ type: Boolean, reflect: true }) full = false
  @property({ type: Boolean, reflect: true }) portal = false
  @property({ type: Boolean, reflect: true, attribute: 'no-scroll-lock' }) noScrollLock = false
  @property({ type: Boolean, reflect: true, attribute: 'filter-selected' }) filterSelected = false
  @property({ type: Boolean, reflect: true, attribute: 'allow-custom-value' }) allowCustomValue = false
  @property({ attribute: false }) overlayContainer?: OverlayContainer
  @property({ type: String, reflect: true }) name = ''
  @property({ type: Number, attribute: 'max-tags' }) maxTags?: number

  @property({ type: String, attribute: 'aria-label' }) override ariaLabel: string | null = null
  @property({ type: String, attribute: 'aria-labelledby' }) ariaLabelledby: string | undefined
  @property({ attribute: false }) ariaLabels?: TokenSelectionAriaLabels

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

  @property({ type: String, reflect: true })
  get filter(): ComboboxFilterMode {
    return this._filter
  }
  set filter(v: string) {
    const old = this._filter
    this._filter = normalizeLiteral(v, FILTER_MODES, 'contains')
    this.requestUpdate('filter', old)
  }
  private _filter: ComboboxFilterMode = 'contains'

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

  /** Property-only 多选值数组；不反射 attribute，不做逗号解析。 */
  @state() private _value: string[] = []
  @property({ attribute: false })
  get value(): string[] {
    return [...this._value]
  }
  set value(v: string[]) {
    const next = normalizeStringArray(v)
    if (valuesEqual(this._value, next)) return
    const old = this._value
    this._value = next
    this._formAssociation.sync()
    this.toggleAttribute('data-has-value', next.length > 0)
    this._highlightedTokenIndex = clampTokenCursor(this._highlightedTokenIndex, this._visibleCount)
    this.requestUpdate('value', old)
    this._layoutMeasure.schedule()
  }

  /** 当前过滤/输入文本；与多选 `value: string[]` 完全解耦。 */
  @state() private _inputValue = ''
  @property({ type: String, attribute: 'input-value' })
  get inputValue(): string {
    return this._inputValue
  }
  set inputValue(v: string) {
    const next = typeof v === 'string' ? v : ''
    if (this._inputValue === next) return
    const old = this._inputValue
    this._inputValue = next
    if (next.length > 0) this._highlightedTokenIndex = -1
    this.requestUpdate('inputValue', old)
  }

  private readonly _formAssociation = new FormAssociationController<string[]>(this, {
    getState: () => this._value,
    setState: value => {
      this.value = value
    },
    copyState: state => [...state],
    getFormValue: () => {
      if (!this.name || this._value.length === 0) return null
      const formData = new FormData()
      for (const item of this._value) {
        formData.append(this.name, item)
      }
      return formData
    },
    getFormState: () => JSON.stringify(this._value),
    restoreState: state => {
      const parsed = parseRestoredStringArray(state)
      if (parsed !== null) this.value = parsed
    },
    syncValidity: () => this._syncValidity(),
    onDisabledChange: () => this._session.syncDisabled()
  })

  private get _isDisabled(): boolean {
    return this.disabled || this._formAssociation.isFormDisabled()
  }

  @state() private _isOpen = false
  @state() private _activeIndex = -1
  @state() private _focused = false
  @state() private _visibleCount = 0
  @state() private _highlightedTokenIndex = -1
  @state() private _hasPrefix = false
  @state() private _hasSuffix = false
  @state() private _liveAnnouncement = ''

  private static _nextInstanceId = 0
  private readonly _idPrefix = `web-ui-combobox-${++WebUiCombobox._nextInstanceId}`
  private readonly _labelledby = new LabelledbyController(this, {
    getIdRefs: () => this.ariaLabelledby
  })
  private readonly _a11yOptionIds = new WeakMap<WebUiOption, string>()
  private _nextA11yOptionId = 0
  private _scrollInteractionElement?: HTMLElement
  private readonly _tokenCache = defineTokenCache().make({})
  private readonly _overflowListRef = createRef<HTMLElement>()
  private _pendingFocusOverflowPopover = false
  private _managingOverflowFocus = false
  private _cancelOverflowFocusout: (() => void) | null = null
  private _pendingDeleteEscapeClaimed = false

  private readonly _layoutMeasure = defineTokenLayoutMeasure().make({
    getContainer: () => this.shadowRoot?.querySelector<HTMLElement>('.token-area') ?? null,
    getMeasureTrack: () => this.shadowRoot?.querySelector<HTMLElement>('.token-measure-track') ?? null,
    getTotalCount: () => this._value.length,
    getMaxTags: () => this.maxTags,
    getReservedWidth: () => (this._value.length > 0 ? INPUT_MIN_RESERVED_WIDTH : 0),
    isConnected: () => this.isConnected,
    onVisibleCountChange: count => {
      this._visibleCount = count
      this._highlightedTokenIndex = clampTokenCursor(this._highlightedTokenIndex, count)
    }
  })

  private readonly _session: ComboboxSessionApi = defineComboboxSession().make({
    element: this,
    idPrefix: `${this._idPrefix}-option`,
    getAnchor: () => this.shadowRoot?.querySelector<HTMLElement>('.combobox-control') ?? null,
    getLocalPanel: () => this.shadowRoot?.querySelector<HTMLElement>('.combobox-overlay') ?? null,
    getTrigger: () => this.trigger,
    getPlacement: () => this.placement,
    isPortal: () => this.portal,
    isNoScrollLock: () => this.noScrollLock,
    isDisabled: () => this._isDisabled,
    isEventInsideExtra: event => isEventInsideOverflowPopover(this._overflowListRef.value, event),
    canOpen: () => !this._isDisabled && !this.readonly,
    canClose: () => !this._isDisabled,
    isInert: () => this.readonly,
    clickOpensOnly: true,
    hasUpdated: () => this.hasUpdated,
    requestUpdate: () => this.requestUpdate(),
    portal: {
      getContainer: () => this.overlayContainer,
      style: `${glass}\n${overlayMotion}\n${scrollbarStyle}\n${style}`,
      className: 'wui-glass combobox-overlay portal wui-floating-panel',
      overlayVariables: OVERLAY_VARIABLES,
      scrollClassName: 'combobox-scroll wui-scroll',
      contentClassName: 'combobox-content',
      setupPanel: panel => {
        panel.setAttribute('aria-hidden', 'true')
        panel.addEventListener('pointerdown', this._handlePanelPointerDown)
      },
      moveInitialContent: (portal, content) => {
        for (const node of Array.from(this.childNodes)) {
          if (node instanceof Comment) continue
          if (isAdornmentSlotNode(node)) continue
          portal.appendContent([node], content)
        }
      },
      getMigratableNodes: () => Array.from(this.childNodes).filter(node => !isAdornmentSlotNode(node))
    },
    navigation: {
      isEnabled: option => !option.disabled && !option.hasAttribute('data-filtered') && this._isLive(option),
      getInitialAnchor: enabled => (enabled.length ? 0 : -1),
      canPointerTakeOver: nav => !nav.isKeyboardNavigationActive()
    },
    optionListeners: {
      onClick: event => this._handleOptionClick(event),
      onPointerOver: event => this._handleOptionPointerOver(event),
      onPointerDown: event => this._handleOptionPointerDown(event),
      onUpdate: () => this._onOptionUpdate()
    },
    hasOverlayContentFilter: node => {
      if (node instanceof Element && node.localName === 'web-ui-option') {
        return !node.hasAttribute('hidden') && !node.hasAttribute('data-filtered')
      }
      if (isAdornmentSlotNode(node)) return false
      return undefined
    },
    onBeforeOpen: () => {
      this._hideOverflowPopover()
      this._applyFilter()
    },
    onOpen: isKeyboardNavigation => {
      this._session.nav.markKeyboardNavigation(isKeyboardNavigation)
    },
    onBeforeClose: () => {
      this._session.syncPortalContent()
    },
    onAfterClose: () => {
      this._syncScrollInteractionListeners()
    },
    onAfterOverlayOpen: () => {
      this._syncScrollInteractionListeners()
      this._session.syncActiveOption()
    },
    onAfterOverlayClose: () => {
      this._syncScrollInteractionListeners()
    },
    onAfterReconfigure: () => {
      this._syncScrollInteractionListeners()
    },
    onActiveChange: index => {
      this._activeIndex = index
    },
    onOpenStateChange: open => {
      if (open) this._hideOverflowPopover()
      this._isOpen = open
    },
    onAfterActiveSync: () => {
      if (this._isOpen) this._scrollActiveOptionIntoView()
    }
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

  show(options?: { instant?: boolean }): void {
    this._session.show(options)
  }

  hide(options?: { instant?: boolean }): void {
    this._session.hide(options)
  }

  toggle(options?: { instant?: boolean }): void {
    this._session.toggle(options)
  }

  override focus(options?: FocusOptions): void {
    if (this._isDisabled) return
    this.shadowRoot?.querySelector<HTMLInputElement>('.combobox-input')?.focus(options)
  }

  override blur(): void {
    this.shadowRoot?.querySelector<HTMLInputElement>('.combobox-input')?.blur()
  }

  override formResetCallback(): void {
    super.formResetCallback()
    this.inputValue = ''
    this._highlightedTokenIndex = -1
  }

  override connectedCallback() {
    super.connectedCallback()
    this._session.connect()
    this.addEventListener('keydown', this._onKeydown)
    if (this.hasUpdated) this._layoutMeasure.connect()
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    this._cancelOverflowFocusout?.()
    this._cancelOverflowFocusout = null
    this._releasePendingDeleteEscape()
    this.removeEventListener('keydown', this._onKeydown)
    this._layoutMeasure.disconnect()
    this._session.disconnect()
    this._syncScrollInteractionListeners()
  }

  override firstUpdated() {
    this._session.firstUpdated()
    this._layoutMeasure.connect()
  }

  override willUpdate() {
    if (!this.hasUpdated) this._syncInitialAdornmentSlots()
    this._session.syncDisabled()
    this._session.refreshOptions()
    this._syncSelected()
    this._applyFilter()
    this._session.syncActiveOption()
  }

  override updated(changed: PropertyValues) {
    if (changed.has('portal') || changed.has('overlayContainer')) this._session.scheduleReconfigure()
    if (changed.has('noScrollLock')) this._session.syncScrollLock()
    if (changed.has('placement')) this._session.updatePosition()
    if (changed.has('trigger')) this._session.syncTriggerChange()
    if (changed.has('value') || changed.has('maxTags') || changed.has('clearable') || changed.has('readonly')) {
      this._layoutMeasure.schedule()
    }
    this.toggleAttribute('focused', this._focused)
    this.toggleAttribute('data-has-prefix', this._hasPrefix)
    this._syncOpenAttribute()
    this._session.syncInert()
    this._syncValidity()
    this._session.syncOpenWithContent()
    if (this._highlightedTokenIndex < 0) this._releasePendingDeleteEscape()
  }

  /** 首帧渲染前从 light DOM 同步前后缀槽位存在性，避免在 firstUpdated 写 @state 触发 change-in-update。 */
  private _syncInitialAdornmentSlots() {
    const children = Array.from(this.children)
    this._hasPrefix = children.some(el => el.slot === 'prefix')
    this._hasSuffix = children.some(el => el.slot === 'suffix')
  }

  private _syncValidity() {
    const internals = this._formAssociation.getInternals()
    if (!internals || typeof internals.setValidity !== 'function') return
    if (this._isDisabled || this.readonly || !this.required || this._value.length > 0) internals.setValidity({})
    else internals.setValidity({ valueMissing: true }, 'Select at least one option')
  }

  private _syncOpenAttribute() {
    this.toggleAttribute('open', this._isOpen)
  }

  private _hideOverflowPopover() {
    const popover = this.shadowRoot?.querySelector<WebUiPopover>('.token-overflow-popover')
    popover?.hide({ instant: true })
  }

  private _syncAdornmentSlots = () => {
    const prefixSlot = this.shadowRoot?.querySelector<HTMLSlotElement>('slot[name="prefix"]')
    const suffixSlot = this.shadowRoot?.querySelector<HTMLSlotElement>('slot[name="suffix"]')
    const hasPrefix = (prefixSlot?.assignedNodes({ flatten: true }).length ?? 0) > 0
    const hasSuffix = (suffixSlot?.assignedNodes({ flatten: true }).length ?? 0) > 0
    this._hasPrefix = hasPrefix
    this._hasSuffix = hasSuffix
    this.toggleAttribute('data-has-prefix', hasPrefix)
    this._layoutMeasure.schedule()
  }

  private _syncSelected() {
    const options = this._session.getOptions()
    const selectedSet = new Set(this._value)
    options.forEach(o => {
      const selected = selectedSet.has(o.value)
      o.selected = selected
      o.setAttribute('role', 'option')
      o.setAttribute('aria-selected', String(selected))
      o.setAttribute('aria-disabled', String(o.disabled))
      o.setAttribute('aria-hidden', 'true')
    })
    this._tokenCache.syncFromOptions(options)
  }

  private _applyFilter() {
    const query = this._inputValue.trim().toLowerCase()
    const mode = this._filter
    const selectedSet = new Set(this._value)
    const options = this._session.getOptions()

    options.forEach(o => {
      const label = o.label.trim().toLowerCase()
      const matchesText =
        mode === 'none' || !query || (mode === 'prefix' ? label.startsWith(query) : label.includes(query))
      const matchesSelected = !this.filterSelected || !selectedSet.has(o.value)
      o.toggleAttribute('data-filtered', !(matchesText && matchesSelected))
    })

    const activeIndex = this._session.nav.activeIndex
    const active = options[activeIndex]
    if (activeIndex >= 0 && (!active || active.hasAttribute('data-filtered') || active.disabled)) {
      this._session.nav.clearActive()
    }
  }

  private _getA11yOptionId(option: WebUiOption): string {
    let id = this._a11yOptionIds.get(option)
    if (!id) {
      id = `${this._idPrefix}-a11y-option-${++this._nextA11yOptionId}`
      this._a11yOptionIds.set(option, id)
    }
    return id
  }

  private _isLive(option: WebUiOption): boolean {
    const panel = this.portal ? this._session.getPanel() : null
    return option.isConnected && (this.contains(option) || (!!panel && panel.contains(option)))
  }

  private _announce(message: string) {
    this._liveAnnouncement = ''
    queueMicrotask(() => {
      if (!this.isConnected) return
      this._liveAnnouncement = message
    })
  }

  private _notifyValueChange() {
    this.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    this.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
  }

  private _notifyInputValueChange(value: string) {
    this.dispatchEvent(
      new CustomEvent<{ value: string }>('input-value-change', {
        bubbles: true,
        composed: true,
        detail: { value }
      })
    )
  }

  private _clearInputValueIfNeeded() {
    if (this._inputValue === '') return
    this.inputValue = ''
    this._notifyInputValueChange('')
  }

  private _toggleValue(value: string, clearInput = true) {
    if (this._isDisabled || this.readonly) return
    const exists = this._value.includes(value)
    const label = this._tokenCache.resolveLabel(value, this._session.getOptions())
    const next = exists ? this._value.filter(v => v !== value) : [...this._value, value]
    this.value = next
    this._highlightedTokenIndex = -1
    if (clearInput) this._clearInputValueIfNeeded()
    this._notifyValueChange()
    this._announce(formatTokenAriaLabel(this.ariaLabels, exists ? 'tokenRemoved' : 'tokenAdded', label))
  }

  private _addValue(value: string, label?: string) {
    if (this._isDisabled || this.readonly) return
    this._highlightedTokenIndex = -1
    if (this._value.includes(value)) {
      this._clearInputValueIfNeeded()
      return
    }
    const resolvedLabel = label ?? this._tokenCache.resolveLabel(value, this._session.getOptions())
    this.value = [...this._value, value]
    this._clearInputValueIfNeeded()
    this._notifyValueChange()
    this._announce(formatTokenAriaLabel(this.ariaLabels, 'tokenAdded', resolvedLabel))
  }

  private _removeToken(value: string) {
    if (this._isDisabled || this.readonly) return
    if (!this._value.includes(value)) return
    const label = this._tokenCache.resolveLabel(value, this._session.getOptions())
    this.value = this._value.filter(v => v !== value)
    this._highlightedTokenIndex = -1
    this._notifyValueChange()
    this._announce(formatTokenAriaLabel(this.ariaLabels, 'tokenRemoved', label))
  }

  private _claimPendingDeleteEscape() {
    if (this._pendingDeleteEscapeClaimed) return
    this._pendingDeleteEscapeClaimed = true
    window.addEventListener('keydown', this._onWindowEscapeCapture, true)
  }

  private _releasePendingDeleteEscape() {
    if (!this._pendingDeleteEscapeClaimed) return
    this._pendingDeleteEscapeClaimed = false
    window.removeEventListener('keydown', this._onWindowEscapeCapture, true)
  }

  /**
   * 挂在 window 捕获阶段（位于 open-overlay 的 document 捕获监听上游）：
   * 待删高亮态按 Escape 仅清除高亮，不向 Dialog/Drawer 等外层 overlay 泄漏。
   */
  private _onWindowEscapeCapture = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229) return
    if (this._isOpen || this._highlightedTokenIndex < 0) return
    if (this.shadowRoot?.querySelector<WebUiPopover>('.token-overflow-popover')?.isOpen) return
    if (!e.composedPath().includes(this)) return
    e.preventDefault()
    e.stopPropagation()
    this._highlightedTokenIndex = -1
    this._releasePendingDeleteEscape()
  }

  private _getVisibleValueAt(visibleIndex: number): string | undefined {
    return resolveVisibleTokenValue(this._value, visibleIndex, this._getEffectiveVisibleCount())
  }

  private _highlightToken(index: number) {
    if (index === this._highlightedTokenIndex) return
    this._highlightedTokenIndex = index
    if (index >= 0) {
      this._claimPendingDeleteEscape()
      const value = this._getVisibleValueAt(index)
      if (value !== undefined) {
        const label = this._tokenCache.resolveLabel(value, this._session.getOptions())
        this._announce(formatTokenAriaLabel(this.ariaLabels, 'tokenFocused', label))
      }
    } else {
      this._releasePendingDeleteEscape()
    }
  }

  private _focusIfNeeded(isKeyboard: boolean) {
    if (this._focused || isKeyboard) this.focus()
  }

  private _clearAll(isKeyboard = false) {
    if (this._isDisabled || this.readonly) return
    const hadValue = this._value.length > 0
    const hadInput = this._inputValue.length > 0
    if (!hadValue && !hadInput) return

    this._highlightedTokenIndex = -1
    if (hadValue) {
      this.value = []
      this._notifyValueChange()
      this._announce(formatTokenAriaLabel(this.ariaLabels, 'tokensCleared'))
    }
    if (hadInput) {
      this.inputValue = ''
      this._notifyInputValueChange('')
    }
    this._focusIfNeeded(isKeyboard)
  }

  private _findExactOption(query: string): WebUiOption | undefined {
    const normalized = query.trim().toLowerCase()
    if (!normalized) return undefined
    return this._session
      .getOptions()
      .find(option => !option.disabled && this._isLive(option) && option.label.trim().toLowerCase() === normalized)
  }

  private _findSingleAvailableOption(): WebUiOption | undefined {
    const available = this._session
      .getOptions()
      .filter(option => !option.disabled && !option.hasAttribute('data-filtered') && this._isLive(option))
    return available.length === 1 ? available[0] : undefined
  }

  private _getEffectiveVisibleCount(): number {
    return resolveEffectiveVisibleCount(this._value.length, this._visibleCount, this.maxTags)
  }

  private _handlePanelPointerDown = (e: PointerEvent) => {
    e.preventDefault()
  }

  private _pointerDownOnTokenLabel = false
  private _ignoreNextOverflowFocusout = false

  private _handleControlPointerDown = (e: PointerEvent) => {
    this._pointerDownOnTokenLabel = isTokenLabelEvent(e)
  }

  private _handleControlClick = (e: MouseEvent) => {
    const fromTokenLabel = this._pointerDownOnTokenLabel || isTokenLabelEvent(e)
    this._pointerDownOnTokenLabel = false
    if (isTokenLabelEvent(e) || (fromTokenLabel && hasSelectedTokenLabelText(this.shadowRoot))) return
    if (this._isDisabled) return
    this.focus()
    if (this.readonly) return
    this._session.handleTriggerClick(e)
  }

  private _onOverflowListPointerDown = (e: PointerEvent) => {
    if (isTokenLabelEvent(e)) {
      const list = this._overflowListRef.value
      const panel = list?.closest<HTMLElement>('.popover-panel') ?? list
      const overflowBtn = this.shadowRoot?.querySelector<HTMLElement>('.token-overflow')
      this._ignoreNextOverflowFocusout = Boolean(panel?.matches(':focus-within') || overflowBtn?.matches(':focus'))
      return
    }
    this._ignoreNextOverflowFocusout = false
    e.preventDefault()
  }

  private _handleOptionClick = (e: Event) => {
    if (!(e.currentTarget instanceof HTMLElement)) return
    const option = e.currentTarget as WebUiOption
    if (option.disabled || !this._isLive(option)) return
    this._toggleValue(option.value, true)
    this.focus()
  }

  private _onOptionUpdate = () => {
    this._syncSelected()
    this._applyFilter()
    this._session.syncActiveOption()
    this._layoutMeasure.schedule()
    this.requestUpdate()
  }

  private _handleOptionPointerOver = (e: PointerEvent) => {
    if (!(e.currentTarget instanceof HTMLElement)) return
    this._session.nav.handleOptionPointerOver(e)
  }

  private _handleOptionPointerDown = (e: PointerEvent) => {
    e.preventDefault()
  }

  private _onSlotChange = () => {
    this._session.scheduleRefresh()
    this._layoutMeasure.schedule()
  }

  private _onInteractivePointerDown = (e: PointerEvent) => {
    e.preventDefault()
  }

  private _onTokenRemoveClick = (value: string, e: MouseEvent) => {
    e.stopPropagation()
    this._removeToken(value)
    this._focusIfNeeded(e.detail === 0)
  }

  private _onClearClick = (e: MouseEvent) => {
    e.stopPropagation()
    this._clearAll(e.detail === 0)
  }

  private _onOverflowClick = (e: MouseEvent) => {
    e.stopPropagation()
  }

  private _focusOverflowListWhenReady(attemptsLeft = 4) {
    if (!this._pendingFocusOverflowPopover) return
    if (this.readonly || focusOverflowRemoveButton(this._overflowListRef.value, 0)) {
      this._pendingFocusOverflowPopover = false
      return
    }
    if (attemptsLeft <= 0) {
      this._pendingFocusOverflowPopover = false
      return
    }
    requestAnimationFrame(() => this._focusOverflowListWhenReady(attemptsLeft - 1))
  }

  private _onOverflowPopoverOpenChange = (e: CustomEvent<{ open: boolean }>) => {
    if (e.detail.open) {
      if (this._overflowListRef.value) {
        applyOverlayVariables(this._overflowListRef.value, this, TOKEN_OVERLAY_VARIABLES)
      }
      if (this._pendingFocusOverflowPopover) this._focusOverflowListWhenReady()
    } else {
      this._pendingFocusOverflowPopover = false
      this._ignoreNextOverflowFocusout = false
    }
  }

  private _onOverflowFocusout = (e: FocusEvent) => {
    if (this._ignoreNextOverflowFocusout) {
      this._ignoreNextOverflowFocusout = false
      if (e.relatedTarget === null) return
    }
    this._cancelOverflowFocusout?.()
    this._cancelOverflowFocusout = scheduleOverflowPopoverBlurHide({
      host: this,
      getList: () => this._overflowListRef.value,
      shouldSkip: () => this._managingOverflowFocus
    })
  }

  private _onOverflowKeydown = (e: KeyboardEvent) => {
    if (this._isDisabled) return
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ' || e.key === 'Space' || e.key === 'Spacebar') {
      e.preventDefault()
      e.stopPropagation()
      const popover = this.shadowRoot?.querySelector<WebUiPopover>('.token-overflow-popover')
      if (!this.readonly) this._pendingFocusOverflowPopover = true
      if (popover && !popover.isOpen) popover.show({ instant: true })
      if (!this.readonly) this._focusOverflowListWhenReady()
    }
  }

  private _onOverflowListKeydown = (e: KeyboardEvent) => {
    handleOverflowListKeydown(this._overflowListRef.value, e)
  }

  private _onOverflowTokenRemoveClick = (value: string, index: number, e: MouseEvent) => {
    e.stopPropagation()
    const isKeyboard = e.detail === 0
    this._managingOverflowFocus = true
    this._removeToken(value)
    void this.updateComplete
      .then(() => {
        this._layoutMeasure.measureNow()
        return this.updateComplete
      })
      .then(() => {
        const remainingHidden = this._value.length - this._getEffectiveVisibleCount()
        if (remainingHidden > 0) {
          if (isKeyboard) focusOverflowRemoveButton(this._overflowListRef.value, index)
        } else {
          this._focusIfNeeded(isKeyboard)
        }
      })
      .finally(() => {
        this._managingOverflowFocus = false
      })
  }

  private _onNativeInput = (e: Event) => {
    // 拦截内部 <input> 原生 input 冒泡，避免与多选 value: string[] 的 input 事件混用
    e.stopPropagation()
    if (this._isDisabled || this.readonly) return
    const target = e.currentTarget as HTMLInputElement
    const next = target.value
    if (next === this._inputValue) return
    this.inputValue = next
    this._session.nav.markKeyboardNavigation(false)
    this._session.nav.clearActive()
    this._notifyInputValueChange(next)
    if (!isTriggerNone(this.trigger)) this._session.open()
  }

  private _onNativeChange = (e: Event) => {
    e.stopPropagation()
  }

  private _onInputFocus = () => {
    if (this._isDisabled) return
    this._focused = true
  }

  private _onInputBlur = () => {
    this._focused = false
    this._highlightedTokenIndex = -1
  }

  private _syncScrollInteractionListeners() {
    const next = this._isOpen ? this._session.getPanel()?.querySelector<HTMLElement>('.combobox-scroll') : undefined
    if (next === this._scrollInteractionElement) return

    this._scrollInteractionElement?.removeEventListener('pointermove', this._handleListPointerMove)
    this._scrollInteractionElement?.removeEventListener('wheel', this._handleListWheel)
    this._scrollInteractionElement = next ?? undefined
    this._scrollInteractionElement?.addEventListener('pointermove', this._handleListPointerMove)
    this._scrollInteractionElement?.addEventListener('wheel', this._handleListWheel)
  }

  private _handleListPointerMove = () => {
    if (!this._isOpen) return
    this._session.nav.clearKeyboardNavigation()
  }

  private _handleListWheel = () => {
    if (!this._isOpen) return
    this._session.nav.clearKeyboardNavigation()
  }

  private _scrollActiveOptionIntoView() {
    const activeOption = this._session.getOptions()[this._activeIndex]
    const scroll = this._session.getPanel()?.querySelector<HTMLElement>('.combobox-scroll')
    if (!activeOption || !scroll?.clientHeight) return

    const optionRect = activeOption.getBoundingClientRect()
    const scrollRect = scroll.getBoundingClientRect()
    const scaleY = getLayoutScale(scroll, scrollRect).y
    if (!scaleY) return

    const visibleTop = scrollRect.top + scroll.clientTop * scaleY
    const visibleBottom = visibleTop + scroll.clientHeight * scaleY
    if (optionRect.top < visibleTop) scroll.scrollTop -= (visibleTop - optionRect.top) / scaleY
    else if (optionRect.bottom > visibleBottom) scroll.scrollTop += (optionRect.bottom - visibleBottom) / scaleY
  }

  private _onKeydown = (e: KeyboardEvent) => {
    // 全局入口守卫 IME 组合态与次级交互控件独立焦点
    if (this._isDisabled || this.readonly || e.isComposing || e.keyCode === 229) return
    if (isSecondaryControlKeydown(e)) return

    this._applyFilter()
    this._session.syncOpenWithContent()

    const input = this.shadowRoot?.querySelector<HTMLInputElement>('.combobox-input')
    const atEmptyStart = this._inputValue === '' && input?.selectionStart === 0 && input?.selectionEnd === 0
    const visibleCount = this._getEffectiveVisibleCount()

    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        this._highlightedTokenIndex = -1
        if (!this._isOpen && isTriggerNone(this.trigger)) break
        e.preventDefault()
        if (!this._isOpen) this._session.open({ isKeyboardNavigation: true })
        else this._session.nav.navigate(e.key === 'ArrowDown' ? 1 : -1)
        break
      }
      case 'ArrowLeft': {
        if (!atEmptyStart || visibleCount <= 0) break
        e.preventDefault()
        this._highlightToken(moveTokenCursorLeft(this._highlightedTokenIndex, visibleCount))
        break
      }
      case 'ArrowRight': {
        if (!atEmptyStart || this._highlightedTokenIndex < 0) break
        e.preventDefault()
        this._highlightToken(moveTokenCursorRight(this._highlightedTokenIndex, visibleCount))
        break
      }
      case 'Backspace': {
        if (!atEmptyStart || visibleCount <= 0) break
        e.preventDefault()
        if (this._highlightedTokenIndex >= 0 && this._highlightedTokenIndex < visibleCount) {
          const target = this._getVisibleValueAt(this._highlightedTokenIndex)
          // 二次 Backspace 删除后强制归零为 -1，防止连按误删原折叠项
          if (target !== undefined) this._removeToken(target)
        } else {
          this._highlightToken(visibleCount - 1)
        }
        break
      }
      case 'Delete': {
        if (!atEmptyStart || this._highlightedTokenIndex < 0 || this._highlightedTokenIndex >= visibleCount) break
        e.preventDefault()
        const target = this._getVisibleValueAt(this._highlightedTokenIndex)
        if (target !== undefined) this._removeToken(target)
        break
      }
      case 'Escape': {
        if (!this._isOpen && this._highlightedTokenIndex >= 0) {
          e.preventDefault()
          e.stopPropagation()
          this._highlightedTokenIndex = -1
          this._releasePendingDeleteEscape()
        }
        break
      }
      case 'Tab': {
        if (this._isOpen && !isTriggerNone(this.trigger)) this._session.close()
        break
      }
      case 'Enter': {
        this._highlightedTokenIndex = -1
        const trimmed = this._inputValue.trim()

        if (this._isOpen && this._activeIndex >= 0) {
          const active = this._session.getOptions()[this._activeIndex]
          if (active && !active.disabled && !active.hasAttribute('data-filtered') && this._isLive(active)) {
            e.preventDefault()
            this._toggleValue(active.value, true)
            return
          }
        }

        if (trimmed) {
          const exactOption = this._findExactOption(trimmed)
          if (exactOption) {
            e.preventDefault()
            this._addValue(exactOption.value, exactOption.label || exactOption.value)
            return
          }

          if (this.allowCustomValue) {
            e.preventDefault()
            this._addValue(trimmed, trimmed)
            return
          }

          if (this._isOpen) {
            const singleOption = this._findSingleAvailableOption()
            if (singleOption) {
              e.preventDefault()
              this._toggleValue(singleOption.value, true)
              return
            }
          }
        }
        break
      }
      default: {
        if (!e.ctrlKey && !e.metaKey && !e.altKey && Array.from(e.key).length === 1) {
          this._highlightedTokenIndex = -1
        }
        break
      }
    }
  }

  override render() {
    const listboxId = `${this._idPrefix}-listbox`
    const labelId = `${this._idPrefix}-label`
    const labelledbyText = this._labelledby.getText()
    const options = this._session.getOptions()
    const selectedSet = new Set(this._value)
    const visibleOptions = options.filter(option => !option.hasAttribute('data-filtered'))
    const activeOption = this._isOpen && this._activeIndex >= 0 ? options[this._activeIndex] : undefined
    const activeDescendant = activeOption ? this._getA11yOptionId(activeOption) : nothing

    const resolvedItems = this._tokenCache.resolveItems(this._value, options)
    const total = resolvedItems.length
    const effectiveVisibleCount = this._getEffectiveVisibleCount()
    const { visibleItems, hiddenCount } = sliceVisibleTail(resolvedItems, effectiveVisibleCount)
    const showClear =
      this.clearable && (total > 0 || this._inputValue.length > 0) && !this._isDisabled && !this.readonly

    return html`
      <div class="wui-combobox-inner">
        ${labelledbyText ? html`<span class="token-a11y-only" id=${labelId}>${labelledbyText}</span>` : nothing}
        <div
          class=${classMap({ 'wui-glass': this.variant === 'glass', 'combobox-control': true })}
          @pointerdown=${this._handleControlPointerDown}
          @click=${this._handleControlClick}
        >
          <slot
            name="prefix"
            class=${classMap({ 'adornment-slot': true, empty: !this._hasPrefix })}
            @slotchange=${this._syncAdornmentSlots}
          ></slot>
          <div class="token-area">
            ${
              visibleItems.length > 0
                ? html`<div
                    class="token-list"
                    role="group"
                    aria-label=${formatTokenAriaLabel(this.ariaLabels, 'selectedTokens')}
                  >
                    ${visibleItems.map((item, index) => {
                      const highlighted = index === this._highlightedTokenIndex
                      return html`<span
                        class="token-pill"
                        ?data-has-prefix=${Boolean(item.prefix)}
                        ?data-highlighted=${highlighted}
                        ?data-readonly=${this.readonly}
                      >
                        ${renderTokenPrefix(item.prefix)}
                        <span class="token-label">${item.label}</span>
                        ${
                          !this.readonly
                            ? html`<button
                                type="button"
                                class="token-remove"
                                tabindex="-1"
                                aria-label=${formatTokenAriaLabel(this.ariaLabels, 'removeToken', item.label)}
                                @pointerdown=${this._onInteractivePointerDown}
                                @click=${(e: MouseEvent) => this._onTokenRemoveClick(item.value, e)}
                              >
                                <web-ui-icon .icon=${heroiconsXMark16Solid} size="11" aria-hidden="true"></web-ui-icon>
                              </button>`
                            : nothing
                        }
                      </span>`
                    })}
                  </div>`
                : nothing
            }
            <input
              class="combobox-input"
              type="text"
              autocomplete="off"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded=${this._isOpen}
              aria-haspopup="listbox"
              aria-controls=${listboxId}
              aria-disabled=${String(this._isDisabled)}
              aria-readonly=${this.readonly ? 'true' : nothing}
              aria-activedescendant=${activeDescendant}
              aria-label=${ifDefined(this.ariaLabel)}
              aria-labelledby=${labelledbyText ? labelId : nothing}
              placeholder=${total === 0 ? this.placeholder : ''}
              ?disabled=${this._isDisabled}
              ?readonly=${this.readonly}
              .value=${this._inputValue}
              @input=${this._onNativeInput}
              @change=${this._onNativeChange}
              @focus=${this._onInputFocus}
              @blur=${this._onInputBlur}
            />
            ${
              hiddenCount > 0
                ? html`<web-ui-popover
                    class="token-overflow-popover"
                    trigger="hover,click"
                    placement="top"
                    portal
                    .overlayContainer=${this.overlayContainer}
                    ?disabled=${this._isDisabled}
                    @click=${this._onOverflowClick}
                    @open-change=${this._onOverflowPopoverOpenChange}
                  >
                    <button
                      slot="trigger"
                      type="button"
                      class="token-overflow"
                      tabindex=${this._isDisabled ? '-1' : '0'}
                      aria-label=${formatTokenAriaLabel(this.ariaLabels, 'overflowTokens', { count: hiddenCount })}
                      @pointerdown=${this._onInteractivePointerDown}
                      @keydown=${this._onOverflowKeydown}
                      @focusout=${this._onOverflowFocusout}
                    >
                      +${hiddenCount}
                    </button>
                    <div
                      ${ref(this._overflowListRef)}
                      class="token-overflow-list"
                      data-columns=${resolvedItems.length <= 2 ? 'row' : '2'}
                      role="list"
                      aria-label=${formatTokenAriaLabel(this.ariaLabels, 'selectedTokens')}
                      @pointerdown=${this._onOverflowListPointerDown}
                      @click=${this._onOverflowClick}
                      @keydown=${this._onOverflowListKeydown}
                      @focusout=${this._onOverflowFocusout}
                    >
                      <style>
                        ${tokenStyle}
                      </style>
                      ${resolvedItems.map(
                        (item, index) =>
                          html`<span
                            class="token-pill"
                            role="listitem"
                            ?data-has-prefix=${Boolean(item.prefix)}
                            ?data-readonly=${this.readonly}
                          >
                            ${renderTokenPrefix(item.prefix)}
                            <span class="token-label">${item.label}</span>
                            ${
                              !this.readonly
                                ? html`<button
                                    type="button"
                                    class="token-remove"
                                    tabindex="0"
                                    aria-label=${formatTokenAriaLabel(this.ariaLabels, 'removeToken', item.label)}
                                    @pointerdown=${this._onInteractivePointerDown}
                                    @click=${(e: MouseEvent) => this._onOverflowTokenRemoveClick(item.value, index, e)}
                                  >
                                    <web-ui-icon
                                      .icon=${heroiconsXMark16Solid}
                                      size="11"
                                      aria-hidden="true"
                                    ></web-ui-icon>
                                  </button>`
                                : nothing
                            }
                          </span>`
                      )}
                    </div>
                  </web-ui-popover>`
                : nothing
            }
            <div class="token-measure-track" aria-hidden="true">
              ${resolvedItems.map(
                item =>
                  html`<span
                    class="token-measure-item"
                    ?data-has-prefix=${Boolean(item.prefix)}
                    ?data-readonly=${this.readonly}
                  >
                    ${item.prefix ? html`<span class="token-measure-icon-slot"></span>` : nothing}
                    <span>${item.label}</span>
                    ${!this.readonly ? html`<span class="token-measure-remove-slot"></span>` : nothing}
                  </span>`
              )}
              <span class="token-measure-overflow" data-digits="1">+9</span>
              <span class="token-measure-overflow" data-digits="2">+99</span>
              <span class="token-measure-overflow" data-digits="3">+999</span>
            </div>
          </div>
          ${
            showClear
              ? html`<web-ui-button
                  class="clear-button"
                  icon
                  variant="ghost"
                  size="var(--wui-input-clear-size, 20px)"
                  aria-label=${formatTokenAriaLabel(this.ariaLabels, 'clear')}
                  @pointerdown=${this._onInteractivePointerDown}
                  @click=${this._onClearClick}
                >
                  <web-ui-icon .icon=${jamCloseCircleF} size="14"></web-ui-icon>
                </web-ui-button>`
              : nothing
          }
          <slot
            name="suffix"
            class=${classMap({ 'adornment-slot': true, empty: !this._hasSuffix })}
            @slotchange=${this._syncAdornmentSlots}
          ></slot>
        </div>

        <div
          class="token-a11y-only"
          id=${listboxId}
          role="listbox"
          aria-multiselectable="true"
          ?hidden=${!this._isOpen}
          aria-hidden=${String(!this._isOpen)}
        >
          ${visibleOptions.map(
            option =>
              html`<div
                id=${this._getA11yOptionId(option)}
                role="option"
                aria-selected=${selectedSet.has(option.value) ? 'true' : 'false'}
                aria-disabled=${String(option.disabled)}
              >
                ${option.label}
              </div>`
          )}
        </div>

        <div class="token-a11y-only" role="status" aria-live="polite" aria-atomic="true">${this._liveAnnouncement}</div>

        <div class="combobox-overlay wui-floating-panel wui-glass" hidden aria-hidden="true">
          <div class="combobox-scroll wui-scroll">
            <div class="combobox-content">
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
    'input-value-change': CustomEvent<{ value: string }>
    'open-change': CustomEvent<{ open: boolean }>
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-combobox': WebUiCombobox
  }
}
