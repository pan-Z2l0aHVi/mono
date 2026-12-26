import '@/components/button'
import '@/components/icon'

import { jamCloseCircleF } from '@greypan/icons/jam'
import { pajamasResize } from '@greypan/icons/pajamas'
import { html, LitElement, nothing, unsafeCSS } from 'lit'
import { property, state } from 'lit/decorators.js'
import { classMap } from 'lit/directives/class-map.js'
import { ifDefined } from 'lit/directives/if-defined.js'
import { styleMap } from 'lit/directives/style-map.js'

import touchStyle from '@/assets/touch.css?inline'
import glass from '@/classes/glass.css?inline'
import { customElement } from '@/shared/custom-element'
import { type FieldVariant, setFieldVariant } from '@/shared/field-variant'
import { FormAssociated, FormAssociationController, forwardInputValidity } from '@/shared/form-association'
import { createFieldId } from '@/shared/form-association/field-id'
import { LabelledbyController } from '@/shared/labelledby-bridge'
import { resolveBuiltinLabel } from '@/shared/locale/builtin-labels'
import { observeResize } from '@/shared/resize-observer'
import { scrollbarStyle } from '@/shared/scrollbar'

import style from './style.css?inline'

@customElement('web-ui-textarea')
export class WebUiTextarea extends FormAssociated(LitElement) {
  static override styles = [unsafeCSS(touchStyle), unsafeCSS(glass), unsafeCSS(scrollbarStyle), unsafeCSS(style)]

  @property({ type: String, reflect: true }) placeholder = ''
  @property({ type: String, reflect: true }) name = ''
  @property({ type: Boolean, reflect: true }) disabled = false
  @property({ type: Boolean, reflect: true }) readonly = false
  @property({ type: Boolean, reflect: true }) required = false
  @property({ type: Boolean, reflect: true }) full = false
  @property({ type: Boolean, reflect: true }) clearable = false
  /** 清除按钮的无障碍名称；未设置时回退内置英文文案（见 ADR-0003）。 */
  @property({ type: String, attribute: 'aria-clear-label' }) ariaClearLabel = ''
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
  @property({ type: Number, reflect: true }) rows = 3
  @property({ type: Number, reflect: true }) minlength: number | undefined
  @property({ type: Number, reflect: true }) maxlength: number | undefined
  @property({ type: Boolean, reflect: true }) autosize = false
  @property({ type: Boolean, reflect: true, attribute: 'no-resizable' }) noResizable = false
  // 自动高度上限（px）；0 表示不限制，随内容无限增高
  @property({ type: Number, reflect: true, attribute: 'max-height' }) maxHeight = 0
  @property({ type: String, attribute: 'aria-label' }) override ariaLabel: string | null = null
  @property({ type: String, attribute: 'aria-labelledby' }) ariaLabelledby: string | undefined

  @state() private _value = ''
  @state() private _focused = false
  @state() private _hasPrefix = false
  @state() private _hasSuffix = false

  private _textarea: HTMLTextAreaElement | null = null
  private _unobserveResize: (() => void) | null = null
  private _resizeDrag: {
    pointerId: number
    startY: number
    startHeight: number
    minHeight: number
    handle: HTMLElement
  } | null = null
  private readonly _fieldId = createFieldId('web-ui-textarea')
  private readonly _labelledby = new LabelledbyController(this, {
    getIdRefs: () => this.ariaLabelledby,
    getTarget: () => this._getTextarea()
  })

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

  private readonly _formAssociation = new FormAssociationController<string>(this, {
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
    reflectFormDisabled: true
  })

  override connectedCallback() {
    super.connectedCallback()
    if (this.autosize && this._textarea) {
      this._setupAutosize()
    }
  }

  override disconnectedCallback() {
    super.disconnectedCallback()
    this._endResizeDrag()
    this._teardownAutosize()
  }

  override firstUpdated() {
    this._textarea = this.shadowRoot?.querySelector('textarea') ?? null
  }

  override updated(changed: Map<string, unknown>) {
    if (changed.has('_value')) {
      const textarea = this._getTextarea()
      if (textarea && textarea.value !== this._value) {
        textarea.value = this._value
      }
    }
    /*
     * 高度只在这里算，autosize 的两条改值路径（用户输入、外部改写）都汇到
     * changed.has('_value')，不必各自调一次。
     *
     * 不能等 ResizeObserver：autosize 把高度写成内联 px，换值时盒子尺寸没变，
     * 不会触发回调，于是旧高度会一直留着（例如同一个 textarea 随 drawer 切换资源，
     * 从长备注切到短备注仍占着长备注的高度）。
     *
     * rows 同理：它决定 height:auto 时的自然高度，但 inline px 会盖掉它，
     * 改 rows 不会让盒子尺寸变化，ResizeObserver 同样看不到。
     *
     * 上面的 textarea.value 兜底在正常路径上是 no-op——render() 里的 .value 绑定
     * 已经先一步把新值写进 DOM 了；它留给 binding 未生效的场景。
     */
    if (this.autosize && (changed.has('_value') || changed.has('rows'))) this._autosize()
    if (changed.has('autosize')) {
      if (this.autosize) {
        this._endResizeDrag()
        this._setupAutosize()
      } else {
        this._teardownAutosize(true)
      }
    }
    if (changed.has('noResizable') && this.noResizable) {
      this._endResizeDrag()
    }
    if (!this.autosize && changed.has('rows')) {
      const textarea = this._getTextarea()
      if (textarea && textarea.style.height) {
        const currentHeight = textarea.getBoundingClientRect().height
        const naturalHeight = this._measureRowsNaturalHeight(textarea)
        if (currentHeight < naturalHeight) {
          textarea.style.removeProperty('height')
        }
      }
    }
    this._syncValidity()
    this.toggleAttribute('focused', this._focused)
  }

  private _getTextarea(): HTMLTextAreaElement | null {
    this._textarea ??= this.shadowRoot?.querySelector('textarea') ?? null
    return this._textarea
  }

  private _measureRowsNaturalHeight(textarea: HTMLTextAreaElement): number {
    const prevHeight = textarea.style.height
    textarea.style.height = ''
    const naturalHeight = textarea.getBoundingClientRect().height
    textarea.style.height = prevHeight
    return naturalHeight
  }

  private _handleResizePointerDown(e: PointerEvent) {
    if (this.autosize || this.noResizable) return
    if (e.button !== 0) return
    const textarea = this._getTextarea()
    const handle = e.currentTarget instanceof HTMLElement ? e.currentTarget : null
    if (!textarea || !handle) return

    e.preventDefault()
    e.stopPropagation()

    const startHeight = textarea.getBoundingClientRect().height
    const minHeight = this._measureRowsNaturalHeight(textarea)

    this._resizeDrag = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startHeight,
      minHeight,
      handle
    }
    handle.setPointerCapture?.(e.pointerId)
  }

  private _handleResizePointerMove(e: PointerEvent) {
    const drag = this._resizeDrag
    if (!drag || e.pointerId !== drag.pointerId) return
    const textarea = this._getTextarea()
    if (!textarea) return

    const nextHeight = Math.max(drag.minHeight, drag.startHeight + (e.clientY - drag.startY))
    if (nextHeight <= drag.minHeight) {
      textarea.style.removeProperty('height')
    } else {
      textarea.style.height = `${nextHeight}px`
    }
  }

  private _handleResizePointerEnd(e: PointerEvent) {
    const drag = this._resizeDrag
    if (!drag || e.pointerId !== drag.pointerId) return
    this._endResizeDrag()
  }

  private _endResizeDrag() {
    const drag = this._resizeDrag
    if (!drag) return
    this._resizeDrag = null
    if (drag.handle.hasPointerCapture?.(drag.pointerId)) {
      drag.handle.releasePointerCapture(drag.pointerId)
    }
  }

  private _stopResizeClick(e: Event) {
    e.stopPropagation()
  }

  private _syncValidity() {
    const internals = this._formAssociation.getInternals()
    const textarea = this._getTextarea()
    if (!internals || !textarea || typeof internals.setValidity !== 'function') return

    forwardInputValidity(internals, textarea, ['valueMissing', 'tooShort', 'tooLong'], this._isDisabled)
  }

  private _setupAutosize() {
    this._teardownAutosize()
    if (this._textarea) {
      this._unobserveResize = observeResize(this._textarea, () => {
        this._autosize()
      })
    }
    this._autosize()
  }

  private _teardownAutosize(resetHeight = false) {
    this._unobserveResize?.()
    this._unobserveResize = null
    if (resetHeight) this._textarea?.style.removeProperty('height')
  }

  private _autosize() {
    if (!this._textarea || !this.autosize) return
    this._textarea.style.height = 'auto'
    // 隐藏容器（如未打开的 dialog/drawer）内 scrollHeight 为 0：保留 height:auto，
    // 避免写死 0px 导致容器展开后文本框塌陷、placeholder 不可见。
    const scrollHeight = this._textarea.scrollHeight
    if (scrollHeight > 0) {
      this._textarea.style.height = `${scrollHeight}px`
    }
  }

  private handleInput(e: Event) {
    if (this._isDisabled || this.readonly) return
    if (!(e.target instanceof HTMLTextAreaElement)) return
    this._value = e.target.value
    this._formAssociation.sync()
    this._syncValidity()
  }

  private handleFocus() {
    if (!this._isDisabled) this._focused = true
  }

  private handleBlur() {
    this._focused = false
  }

  // 原生 change 不 composed，被 shadow root 挡住；这里补发 composed 事件，
  // 兑现 $events/README 声明的公共 change 契约。
  private handleNativeChange(e: Event) {
    if (this._isDisabled || this.readonly) return
    if (!(e.target instanceof HTMLTextAreaElement)) return
    this._value = e.target.value
    this._formAssociation.sync()
    this._syncValidity()
    this.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
  }

  override focus(options?: FocusOptions) {
    if (this._isDisabled) return
    this.shadowRoot?.querySelector('textarea')?.focus(options)
  }

  override blur() {
    this.shadowRoot?.querySelector('textarea')?.blur()
  }

  /**
   * 公共 API：全选当前值。
   *
   * `disabled` 时与 `focus()` 一致不产生效果；原生控件未渲染时安全 no-op。
   */
  select() {
    if (this._isDisabled) return
    this.shadowRoot?.querySelector('textarea')?.select()
  }

  private focusTextarea() {
    if (this._isDisabled) return
    this.shadowRoot?.querySelector('textarea')?.focus()
  }

  private _onSlotChange(e: Event) {
    if (!(e.target instanceof HTMLSlotElement)) return
    const slot = e.target
    const hasContent = slot.assignedElements().length > 0
    if (slot.name === 'prefix') this._hasPrefix = hasContent
    if (slot.name === 'suffix') this._hasSuffix = hasContent
  }

  private handleClear() {
    if (this._isDisabled || this.readonly) return
    this._value = ''
    this._formAssociation.sync()
    this.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
  }

  private preventMouseDownBlur(e: Event) {
    e.preventDefault()
  }

  override render() {
    // disabled / readonly 时隐藏清除 button，避免暴露不可执行的值修改操作
    const showClear = this.clearable && this._value && !this._isDisabled && !this.readonly
    // autosize 独占高度、no-resizable 显式关闭拖拽时隐藏自绘 resize handle；
    // disabled 与 readonly 均保留展示并允许拖拽。
    const showResizeHandle = !this.autosize && !this.noResizable

    return html`
      <div
        class=${classMap({ 'wui-glass': this.variant === 'glass', 'wui-textarea-inner': true })}
        @click=${this.focusTextarea}
      >
        <slot name="prefix" class=${classMap({ empty: !this._hasPrefix })} @slotchange=${this._onSlotChange}></slot>
        <textarea
          id=${this._fieldId}
          class="wui-scroll"
          placeholder=${this.placeholder}
          name=${this.name}
          aria-label=${ifDefined(this._labelledby.getText() || this.ariaLabel)}
          aria-labelledby=${ifDefined(this.ariaLabelledby)}
          .rows=${this.rows}
          minlength=${ifDefined(this.minlength)}
          maxlength=${ifDefined(this.maxlength)}
          ?disabled=${this._isDisabled}
          ?readonly=${this.readonly}
          ?required=${this.required}
          .value=${this._value}
          style=${this.autosize && this.maxHeight > 0 ? styleMap({ 'max-height': `${this.maxHeight}px` }) : nothing}
          @input=${this.handleInput}
          @change=${this.handleNativeChange}
          @focus=${this.handleFocus}
          @blur=${this.handleBlur}
        ></textarea>
        ${
          showClear
            ? html`<web-ui-button
                icon
                variant="ghost"
                size="var(--wui-textarea-clear-size, 20px)"
                aria-label=${resolveBuiltinLabel('clear', this.ariaClearLabel)}
                @pointerdown=${this.preventMouseDownBlur}
                @click=${this.handleClear}
              >
                <web-ui-icon .icon=${jamCloseCircleF} size="14"></web-ui-icon>
              </web-ui-button>`
            : ''
        }
        <slot name="suffix" class=${classMap({ empty: !this._hasSuffix })} @slotchange=${this._onSlotChange}></slot>
        ${
          showResizeHandle
            ? html`<span
                class="wui-textarea-resize"
                aria-hidden="true"
                @pointerdown=${this._handleResizePointerDown}
                @pointermove=${this._handleResizePointerMove}
                @pointerup=${this._handleResizePointerEnd}
                @pointercancel=${this._handleResizePointerEnd}
                @lostpointercapture=${this._handleResizePointerEnd}
                @click=${this._stopResizeClick}
              >
                <web-ui-icon .icon=${pajamasResize} size="11"></web-ui-icon>
              </span>`
            : ''
        }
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
    'web-ui-textarea': WebUiTextarea
  }
}
