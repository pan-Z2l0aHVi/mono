import '@/components/button'
import '@/components/icon'
import '@/components/popover'

import type { Placement } from '@floating-ui/dom'
import { heroiconsXMark16Solid } from '@greypan/icons/heroicons'
import { jamCloseCircleF } from '@greypan/icons/jam'
import { lucideChevronDown } from '@greypan/icons/lucide'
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

installPointerFocusSuppression()

const DEFAULT_TRIGGERS = ['click'] as const

const OVERLAY_VARIABLES = [
  '--wui-overlay-min-width',
  '--wui-multi-select-max-width',
  '--wui-multi-select-max-height',
  ...MENU_ITEM_OVERLAY_VARIABLES,
  '--wui-option-height'
] as const

@customElement('web-ui-multi-select')
export class WebUiMultiSelect extends defineOverlayDelayProps(FormAssociated(LitElement)) {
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
  @property({ type: Boolean, reflect: true }) required = false
  @property({ type: Boolean, reflect: true }) clearable = false
  @property({ type: Boolean, reflect: true }) full = false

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
  @property({ type: Number, attribute: 'max-tags' }) maxTags?: number

  @property({ type: String, attribute: 'aria-label' }) override ariaLabel: string | null = null
  @property({ type: String, attribute: 'aria-labelledby' }) ariaLabelledby: string | undefined
  @property({ attribute: false }) ariaLabels?: TokenSelectionAriaLabels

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
  @state() private _visibleCount = 0
  @state() private _highlightedTokenIndex = -1
  @state() private _liveAnnouncement = ''

  private static _nextInstanceId = 0
  private readonly _idPrefix = `web-ui-multi-select-${++WebUiMultiSelect._nextInstanceId}`
  private readonly _labelledby = new LabelledbyController(this, {
    getIdRefs: () => this.ariaLabelledby
  })
  private readonly _a11yOptionIds = new WeakMap<WebUiOption, string>()
  private _nextA11yOptionId = 0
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
    getReservedWidth: () => 0,
    isConnected: () => this.isConnected,
    onVisibleCountChange: count => {
      this._visibleCount = count
      this._highlightedTokenIndex = clampTokenCursor(this._highlightedTokenIndex, count)
    }
  })

  private readonly _session: ComboboxSessionApi = defineComboboxSession().make({
    element: this,
    idPrefix: `${this._idPrefix}-option`,
    getAnchor: () => this.shadowRoot?.querySelector<HTMLElement>('.multi-select-control') ?? null,
    getLocalPanel: () => this.shadowRoot?.querySelector<HTMLElement>('.multi-select-overlay') ?? null,
    getTrigger: () => this.trigger,
    getPlacement: () => this.placement,
    isPortal: () => this.portal,
    isNoScrollLock: () => this.noScrollLock,
    isDisabled: () => this._isDisabled,
    isEventInsideExtra: event => isEventInsideOverflowPopover(this._overflowListRef.value, event),
    canOpen: () => !this._isDisabled,
    hasUpdated: () => this.hasUpdated,
    requestUpdate: () => this.requestUpdate(),
    portal: {
      getContainer: () => this.overlayContainer,
      style: `${glass}\n${overlayMotion}\n${scrollbarStyle}\n${style}`,
      className: 'wui-glass multi-select-overlay portal wui-floating-panel',
      overlayVariables: OVERLAY_VARIABLES,
      scrollClassName: 'multi-select-scroll wui-scroll',
      contentClassName: 'multi-select-content',
      setupPanel: panel => {
        panel.setAttribute('aria-hidden', 'true')
        panel.addEventListener('pointerdown', this._handlePanelPointerDown)
      },
      moveInitialContent: (portal, content) => {
        portal.moveContent(Array.from(this.children), content)
      },
      getMigratableNodes: () => Array.from(this.children)
    },
    navigation: {
      isEnabled: option => !option.disabled && this._isLive(option),
      getInitialAnchor: enabled => {
        const firstSelected = enabled.findIndex(option => this._value.includes(option.value))
        return firstSelected >= 0 ? firstSelected : enabled.length ? 0 : -1
      },
      getFallbackAnchor: enabled => {
        const selected = this._session
          .getOptions()
          .find(option => this._value.includes(option.value) && !option.disabled && this._isLive(option))
        return selected ? enabled.indexOf(selected) : -1
      },
      canPointerTakeOver: nav => nav.activeIndex >= 0
    },
    optionListeners: {
      onClick: event => this._handleOptionClick(event),
      onPointerOver: event => this._handleOptionPointerOver(event),
      onPointerDown: event => this._handleOptionPointerDown(event),
      onUpdate: () => this._onOptionUpdate()
    },
    onBeforeOpen: () => {
      this._hideOverflowPopover()
      this._highlightedTokenIndex = -1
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
    onAfterOverlayOpen: () => {
      this._session.syncActiveOption()
    },
    onOpenStateChange: open => {
      if (open) this._hideOverflowPopover()
      this._isOpen = open
    },
    onAfterActiveSync: () => {
      if (this._isOpen) this._scrollActiveOptionIntoView()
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
    this.shadowRoot?.querySelector<HTMLElement>('.multi-select-trigger')?.focus(options)
  }

  override blur(): void {
    this.shadowRoot?.querySelector<HTMLElement>('.multi-select-trigger')?.blur()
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
  }

  override firstUpdated() {
    this._session.firstUpdated()
    this._layoutMeasure.connect()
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
    if (changed.has('value') || changed.has('maxTags') || changed.has('clearable')) {
      this._layoutMeasure.schedule()
    }
    this._syncOpenAttribute()
    this._session.syncInert()
    this._syncValidity()
    this._session.syncOpenWithContent()
    if (this._highlightedTokenIndex < 0) this._releasePendingDeleteEscape()
  }

  private _syncValidity() {
    const internals = this._formAssociation.getInternals()
    if (!internals || typeof internals.setValidity !== 'function') return
    if (this._isDisabled || !this.required || this._value.length > 0) internals.setValidity({})
    else internals.setValidity({ valueMissing: true }, 'Select at least one option')
  }

  private _syncOpenAttribute() {
    this.toggleAttribute('open', this._isOpen)
  }

  private _hideOverflowPopover() {
    const popover = this.shadowRoot?.querySelector<WebUiPopover>('.token-overflow-popover')
    popover?.hide({ instant: true })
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

  private _toggleValue(value: string) {
    const exists = this._value.includes(value)
    const label = this._tokenCache.resolveLabel(value, this._session.getOptions())
    const next = exists ? this._value.filter(v => v !== value) : [...this._value, value]
    this.value = next
    this._notifyValueChange()
    this._announce(formatTokenAriaLabel(this.ariaLabels, exists ? 'tokenRemoved' : 'tokenAdded', label))
  }

  private _removeToken(value: string) {
    if (this._isDisabled) return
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

  private _clearAll() {
    if (this._isDisabled || this._value.length === 0) return
    this.value = []
    this._highlightedTokenIndex = -1
    this._notifyValueChange()
    this._announce(formatTokenAriaLabel(this.ariaLabels, 'tokensCleared'))
    this.focus()
  }

  private _getEffectiveVisibleCount(): number {
    return resolveEffectiveVisibleCount(this._value.length, this._visibleCount, this.maxTags)
  }

  private _scrollActiveOptionIntoView() {
    const activeOption = this._session.getOptions()[this._activeIndex]
    const scroll = this._session.getPanel()?.querySelector<HTMLElement>('.multi-select-scroll')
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
    // 多选模式点击选项切换选中态且不关闭面板
    this._toggleValue(option.value)
  }

  private _onOptionUpdate = () => {
    this._syncSelected()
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
  }

  private _onClearClick = (e: MouseEvent) => {
    e.stopPropagation()
    this._clearAll()
  }

  private _onTriggerBlur = () => {
    this._highlightedTokenIndex = -1
  }

  private _onOverflowClick = (e: MouseEvent) => {
    e.stopPropagation()
  }

  private _focusOverflowListWhenReady(attemptsLeft = 4) {
    if (!this._pendingFocusOverflowPopover) return
    if (focusOverflowRemoveButton(this._overflowListRef.value, 0)) {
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
      this._pendingFocusOverflowPopover = true
      if (popover && !popover.isOpen) popover.show({ instant: true })
      this._focusOverflowListWhenReady()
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
          this.focus()
        }
      })
      .finally(() => {
        this._managingOverflowFocus = false
      })
  }

  private _onKeydown = (e: KeyboardEvent) => {
    if (this._isDisabled || e.isComposing || e.keyCode === 229) return
    if (isSecondaryControlKeydown(e)) return
    const canOpen = !isTriggerNone(this.trigger)
    const visibleCount = this._getEffectiveVisibleCount()

    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        this._highlightedTokenIndex = -1
        if (!this._isOpen && !canOpen) return
        e.preventDefault()
        if (!this._isOpen) this._session.open({ isKeyboardNavigation: true })
        else this._session.nav.navigate(e.key === 'ArrowDown' ? 1 : -1)
        break
      case 'ArrowLeft': {
        if (this._isOpen || visibleCount <= 0) break
        e.preventDefault()
        this._highlightToken(moveTokenCursorLeft(this._highlightedTokenIndex, visibleCount))
        break
      }
      case 'ArrowRight': {
        if (this._isOpen || this._highlightedTokenIndex < 0) break
        e.preventDefault()
        this._highlightToken(moveTokenCursorRight(this._highlightedTokenIndex, visibleCount))
        break
      }
      case 'Backspace': {
        if (this._isOpen || visibleCount <= 0) break
        e.preventDefault()
        if (this._highlightedTokenIndex >= 0 && this._highlightedTokenIndex < visibleCount) {
          const target = this._getVisibleValueAt(this._highlightedTokenIndex)
          if (target !== undefined) this._removeToken(target)
        } else {
          this._highlightToken(visibleCount - 1)
        }
        break
      }
      case 'Delete': {
        if (this._highlightedTokenIndex >= 0 && this._highlightedTokenIndex < visibleCount) {
          e.preventDefault()
          const target = this._getVisibleValueAt(this._highlightedTokenIndex)
          if (target !== undefined) this._removeToken(target)
        }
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
      case 'Tab':
        if (this._isOpen && canOpen) this._session.close()
        break
      case 'Enter':
      case ' ':
      case 'Space':
      case 'Spacebar': {
        this._highlightedTokenIndex = -1
        if (!this._isOpen && !canOpen) return
        e.preventDefault()
        if (e.repeat) break
        if (!this._isOpen) this._session.open({ isKeyboardNavigation: true })
        else if (this._activeIndex >= 0) this._toggleActiveOption()
        break
      }
      default:
        this._highlightedTokenIndex = -1
        if (this._isOpen && !e.ctrlKey && !e.metaKey && !e.altKey && Array.from(e.key).length === 1) {
          e.preventDefault()
          this._session.nav.typeahead(e.key)
        }
        break
    }
  }

  private _toggleActiveOption() {
    const option = this._session.getOptions()[this._activeIndex]
    if (option && this._isLive(option) && !option.disabled) {
      this._toggleValue(option.value)
    }
  }

  override render() {
    const listboxId = `${this._idPrefix}-listbox`
    const labelId = `${this._idPrefix}-label`
    const labelledbyText = this._labelledby.getText()
    const options = this._session.getOptions()
    const selectedSet = new Set(this._value)
    const activeOption = this._isOpen && this._activeIndex >= 0 ? options[this._activeIndex] : undefined
    const activeDescendant = activeOption ? this._getA11yOptionId(activeOption) : nothing

    const resolvedItems = this._tokenCache.resolveItems(this._value, options)
    const total = resolvedItems.length
    const effectiveVisibleCount = this._getEffectiveVisibleCount()
    const { visibleItems, hiddenCount } = sliceVisibleTail(resolvedItems, effectiveVisibleCount)
    const showClear = this.clearable && total > 0 && !this._isDisabled

    return html`
      <div class="wui-multi-select-inner">
        ${labelledbyText ? html`<span class="token-a11y-only" id=${labelId}>${labelledbyText}</span>` : nothing}
        <div
          class=${classMap({ 'wui-glass': this.variant === 'glass', 'multi-select-control': true })}
          @pointerdown=${this._handleControlPointerDown}
          @click=${this._handleControlClick}
        >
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
                      >
                        ${renderTokenPrefix(item.prefix)}
                        <span class="token-label">${item.label}</span>
                        <button
                          type="button"
                          class="token-remove"
                          tabindex="-1"
                          aria-label=${formatTokenAriaLabel(this.ariaLabels, 'removeToken', item.label)}
                          @pointerdown=${this._onInteractivePointerDown}
                          @click=${(e: MouseEvent) => this._onTokenRemoveClick(item.value, e)}
                        >
                          <web-ui-icon .icon=${heroiconsXMark16Solid} size="11" aria-hidden="true"></web-ui-icon>
                        </button>
                      </span>`
                    })}
                  </div>`
                : nothing
            }
            <div
              class="multi-select-trigger"
              tabindex=${this._isDisabled ? '-1' : '0'}
              role="combobox"
              aria-expanded=${this._isOpen}
              aria-haspopup="listbox"
              aria-controls=${listboxId}
              aria-disabled=${String(this._isDisabled)}
              aria-activedescendant=${activeDescendant}
              aria-label=${ifDefined(this.ariaLabel)}
              aria-labelledby=${labelledbyText ? labelId : nothing}
              @blur=${this._onTriggerBlur}
            >
              ${total === 0 ? html`<span class="placeholder">${this.placeholder}</span>` : nothing}
            </div>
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
                          html`<span class="token-pill" role="listitem" ?data-has-prefix=${Boolean(item.prefix)}>
                            ${renderTokenPrefix(item.prefix)}
                            <span class="token-label">${item.label}</span>
                            <button
                              type="button"
                              class="token-remove"
                              tabindex="0"
                              aria-label=${formatTokenAriaLabel(this.ariaLabels, 'removeToken', item.label)}
                              @pointerdown=${this._onInteractivePointerDown}
                              @click=${(e: MouseEvent) => this._onOverflowTokenRemoveClick(item.value, index, e)}
                            >
                              <web-ui-icon .icon=${heroiconsXMark16Solid} size="11" aria-hidden="true"></web-ui-icon>
                            </button>
                          </span>`
                      )}
                    </div>
                  </web-ui-popover>`
                : nothing
            }
            <div class="token-measure-track" aria-hidden="true">
              ${resolvedItems.map(
                item =>
                  html`<span class="token-measure-item" ?data-has-prefix=${Boolean(item.prefix)}>
                    ${item.prefix ? html`<span class="token-measure-icon-slot"></span>` : nothing}
                    <span>${item.label}</span>
                    <span class="token-measure-remove-slot"></span>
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
          <web-ui-icon class="arrow" .icon=${lucideChevronDown} aria-hidden="true"></web-ui-icon>
        </div>

        <div
          class="token-a11y-only"
          id=${listboxId}
          role="listbox"
          aria-multiselectable="true"
          ?hidden=${!this._isOpen}
          aria-hidden=${String(!this._isOpen)}
        >
          ${options.map(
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

        <div class="multi-select-overlay wui-floating-panel wui-glass" hidden aria-hidden="true">
          <div class="multi-select-scroll wui-scroll">
            <div class="multi-select-content">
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
    'web-ui-multi-select': WebUiMultiSelect
  }
}
