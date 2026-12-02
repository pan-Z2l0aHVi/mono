import '@/components/button'
import '@/components/icon'

import { html, LitElement, unsafeCSS } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { classMap } from 'lit/directives/class-map.js'
import { ifDefined } from 'lit/directives/if-defined.js'

import glass from '@/classes/glass.css?inline'
import { jamCloseCircleF } from '@/icons'
import { type FieldVariant, normalizeFieldVariant, syncFieldVariantAttribute } from '@/shared/field-variant'
import {
  FormAssociated,
  defineFormAssociation,
  forwardInputValidity,
  FormAssociationController
} from '@/shared/form-association'
import { createFieldId } from '@/shared/form-association/field-id'
import { resolveBuiltinLabel } from '@/shared/locale/builtin-labels'

import style from './style.css?inline'

@customElement('web-ui-input')
export class WebUiInput extends FormAssociated(LitElement) {
  static override styles = [unsafeCSS(glass), unsafeCSS(style)]

  @property({ type: String, reflect: true }) type = 'text'
  @property({ type: String, reflect: true }) placeholder = ''
  @property({ type: String, reflect: true }) autocomplete = ''
  @property({ type: String, reflect: true }) name = ''
  @property({ type: Boolean, reflect: true }) disabled = false
  @property({ type: Boolean, reflect: true }) readonly = false
  @property({ type: Boolean, reflect: true }) required = false
  @property({ type: Boolean, reflect: true }) clearable = false
  @property({ type: Boolean, reflect: true }) full = false
  @property({ type: String, reflect: true })
  get variant(): FieldVariant {
    return this._variant
  }
  set variant(v: string) {
    const normalized = normalizeFieldVariant(v)
    if (this._variant !== normalized) {
      const old = this._variant
      this._variant = normalized
      this.requestUpdate('variant', old)
    }
    syncFieldVariantAttribute(this, v, normalized)
  }
  private _variant: FieldVariant = 'glass'
  @property({ type: String, attribute: 'aria-label' }) override ariaLabel: string | null = null
  /** 清除按钮的无障碍名称；未设置时回退内置英文文案（见 ADR-0003）。 */
  @property({ type: String, attribute: 'aria-clear-label' }) ariaClearLabel = ''

  @state() private _value = ''
  @state() private _focused = false
  @state() private _hasPrefix = false
  @state() private _hasSuffix = false

  private readonly _fieldId = createFieldId('web-ui-input')

  @property({ type: String, reflect: true })
  get value(): string {
    return this._value
  }

  set value(v: string) {
    const old = this._value
    this._value = v
    this._formAssociation.sync()
    this.requestUpdate('value', old)
  }

  private get _isDisabled(): boolean {
    return this.disabled || this._formAssociation.isFormDisabled()
  }

  private readonly _formAssociation = defineFormAssociation<string>({
    host: this,
    getState: () => this._value,
    setState: value => {
      this.value = value
    },
    getFormValue: () => this._value,
    getFormState: () => this._value,
    restoreState: state => {
      if (typeof state === 'string') this.value = state
    },
    syncValidity: () => this._syncValidity()
  }).make()

  private readonly _formAssociationController = new FormAssociationController(this, this._formAssociation)

  override formDisabledCallback(disabled: boolean) {
    super.formDisabledCallback(disabled)
    this.toggleAttribute('data-form-disabled', disabled)
  }

  override updated(changed: Map<string, unknown>) {
    if (changed.has('_value')) {
      const input = this.shadowRoot?.querySelector('input')
      if (input && input.value !== this._value) {
        input.value = this._value
      }
    }
    this._syncValidity()
    this.toggleAttribute('focused', this._focused)
  }

  private _syncValidity() {
    const input = this.shadowRoot?.querySelector('input')
    const internals = this._formAssociation.getInternals()
    if (!internals || !input || typeof internals.setValidity !== 'function') return
    forwardInputValidity(
      internals,
      input,
      ['valueMissing', 'typeMismatch', 'patternMismatch', 'tooLong', 'tooShort'],
      this._isDisabled
    )
  }

  private _onSlotChange(e: Event) {
    if (!(e.target instanceof HTMLSlotElement)) return
    const slot = e.target
    const hasContent = slot.assignedElements({ flatten: true }).length > 0
    if (slot.name === 'prefix') this._hasPrefix = hasContent
    if (slot.name === 'suffix') this._hasSuffix = hasContent
  }

  private handleInput(e: Event) {
    if (this._isDisabled || this.readonly) return
    if (!(e.target instanceof HTMLInputElement)) return
    this._value = e.target.value
    this._formAssociation.sync()
  }

  // 原生 change 不 composed，被 shadow root 挡住；这里补发 composed 事件，
  // 兑现 $events/README 声明的公共 change 契约。
  private handleNativeChange(e: Event) {
    if (this._isDisabled || this.readonly) return
    if (!(e.target instanceof HTMLInputElement)) return
    this._value = e.target.value
    this._formAssociation.sync()
    this.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
  }

  private handleFocus() {
    if (!this._isDisabled) this._focused = true
  }

  private handleBlur() {
    this._focused = false
  }

  private handleClear() {
    if (this._isDisabled || this.readonly) return
    this._value = ''
    this._formAssociation.sync()
    this.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    // 清除是离散的已提交变更（不是连续输入）：只派 input 会让 v-model.lazy
    // 等只监听 change 的消费者永远收不到清空，故与 input 一并派发。
    this.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
  }

  private preventMouseDownBlur(e: Event) {
    e.preventDefault()
  }

  private focusInput() {
    if (this._isDisabled) return
    this.shadowRoot?.querySelector('input')?.focus()
  }

  // 公共 focus/blur 与 textarea 对齐：宿主自身没有 tab 位（不可聚焦），
  // 不重定向到内部原生控件的话，调用方拿到的是一次空操作
  override focus(options?: FocusOptions) {
    if (this._isDisabled) return
    this.shadowRoot?.querySelector('input')?.focus(options)
  }

  override blur() {
    this.shadowRoot?.querySelector('input')?.blur()
  }

  /**
   * 公共 API：全选当前值。
   *
   * `disabled` 时与 `focus()` 一致不产生效果；原生控件未渲染时安全 no-op。
   */
  select() {
    if (this._isDisabled) return
    this.shadowRoot?.querySelector('input')?.select()
  }

  override render() {
    // disabled / readonly 时隐藏清除 button，避免暴露不可执行的值修改操作
    const showClear = this.clearable && this._value && !this._isDisabled && !this.readonly

    return html`
      <div
        class=${classMap({ 'wui-glass': this.variant === 'glass', 'wui-input-inner': true })}
        @click=${this.focusInput}
      >
        <slot name="prefix" class=${classMap({ empty: !this._hasPrefix })} @slotchange=${this._onSlotChange}></slot>
        <input
          id=${this._fieldId}
          type=${this.type}
          placeholder=${this.placeholder}
          autocomplete=${ifDefined(this.autocomplete || undefined)}
          name=${this.name}
          aria-label=${ifDefined(this.ariaLabel)}
          ?disabled=${this._isDisabled}
          ?readonly=${this.readonly}
          ?required=${this.required}
          .value=${this._value}
          @input=${this.handleInput}
          @change=${this.handleNativeChange}
          @focus=${this.handleFocus}
          @blur=${this.handleBlur}
        />
        ${
          showClear
            ? html`<web-ui-button
                icon
                variant="ghost"
                size="var(--wui-input-clear-size, 20px)"
                aria-label=${resolveBuiltinLabel('clear', this.ariaClearLabel)}
                @pointerdown=${this.preventMouseDownBlur}
                @click=${this.handleClear}
              >
                <web-ui-icon .icon=${jamCloseCircleF} size="14"></web-ui-icon>
              </web-ui-button>`
            : ''
        }
        <slot name="suffix" class=${classMap({ empty: !this._hasSuffix })} @slotchange=${this._onSlotChange}></slot>
      </div>
    `
  }

  declare readonly $events: {
    input: Event
    change: Event
    focus: FocusEvent
    blur: FocusEvent
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-input': WebUiInput
  }
}
