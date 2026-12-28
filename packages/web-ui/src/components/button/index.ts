import '@/components/icon'

import { lucideLoaderCircle } from '@greypan/icons/lucide'
import { html, LitElement, nothing, unsafeCSS } from 'lit'
import { property, state } from 'lit/decorators.js'
import { classMap } from 'lit/directives/class-map.js'
import { ifDefined } from 'lit/directives/if-defined.js'
import { styleMap } from 'lit/directives/style-map.js'

import touchStyle from '@/assets/touch.css?inline'
import glass from '@/classes/glass.css?inline'
import { customElement } from '@/shared/custom-element'
import { installPointerFocusSuppression } from '@/shared/focus/pointer-focus'
import { clearPressedPointerOutside, markPressedPointerOutside } from '@/shared/focus/pointer-hover'
import { FormAssociated, FormAssociationController } from '@/shared/form-association'
import {
  buttonGroupContextKey,
  defineGroupManaged,
  GROUP_MEMBER_DISABLED_CHANGE_EVENT,
  type ButtonGroupContext
} from '@/shared/group-management'
import { normalizeLiteral } from '@/shared/normalize'

import style from './style.css?inline'

const ALLOWED_VARIANTS = ['primary', 'secondary', 'ghost', 'danger', 'glass'] as const
const ALLOWED_TYPES = ['button', 'submit', 'reset'] as const

installPointerFocusSuppression()

@customElement('web-ui-button')
export class WebUiButton extends FormAssociated(LitElement) {
  static override styles = [unsafeCSS(touchStyle), unsafeCSS(glass), unsafeCSS(style)]

  @property({ type: String, reflect: true })
  get variant(): 'primary' | 'secondary' | 'ghost' | 'danger' | 'glass' {
    return this._variant
  }
  set variant(v: string) {
    const old = this._variant
    this._variant = normalizeLiteral(v, ALLOWED_VARIANTS, 'glass')
    this.requestUpdate('variant', old)
  }
  private _variant: 'primary' | 'secondary' | 'ghost' | 'danger' | 'glass' = 'glass'

  @property({ type: Boolean, reflect: true }) disabled = false
  @property({ type: Boolean, reflect: true }) loading = false
  @property({ type: Boolean, reflect: true }) full = false
  @property({ type: Boolean, reflect: true }) icon = false
  @property({ type: String, reflect: true }) size = ''

  @property({ type: String, reflect: true })
  get type(): (typeof ALLOWED_TYPES)[number] {
    return this._type
  }
  set type(value: unknown) {
    const old = this._type
    this._type = normalizeLiteral(value, ALLOWED_TYPES, 'button')
    this.requestUpdate('type', old)
  }
  private _type: (typeof ALLOWED_TYPES)[number] = 'button'

  /*
   * Explicitly delegated ARIA attributes.
   *
   * `aria-disabled` 不在其中：禁用只有 `disabled` 一条路径，它把内部原生 button 真的置为
   * disabled（不可点、不进 tab 序列）。`aria-disabled` 那套「看起来禁用但仍可聚焦」的
   * 语义不提供，因此既不读取也不转发——写上去只留在宿主，对行为零影响。
   */
  @property({ type: String, attribute: 'aria-label' }) override ariaLabel: string | null = null
  @property({ type: String, attribute: 'aria-expanded' }) override ariaExpanded: string | null = null
  @property({ type: String, attribute: 'aria-pressed' }) override ariaPressed: string | null = null

  /*
   * 同步宿主 `tabindex` 到内部原生 button，使外层通过 `tabindex="-1"` 将按钮移出 Tab 序时
   * Shadow DOM 内的 `<button>` 一并生效；直接观测属性而不覆写原生 `HTMLElement.tabIndex` 访问器，
   * 保证 `setAttribute('tabindex', ...)` 与 `el.tabIndex = ...` 均可触发同步。
   */
  @state() private _tabindex: string | null = null

  static override get observedAttributes() {
    return [...super.observedAttributes, 'tabindex']
  }

  override attributeChangedCallback(name: string, old: string | null, value: string | null) {
    super.attributeChangedCallback(name, old, value)
    if (name === 'tabindex') {
      this._tabindex = value
    }
  }

  private readonly _groupManagement = defineGroupManaged<ButtonGroupContext>(this, {
    context: buttonGroupContextKey,
    requestUpdate: () => this.requestUpdate(),
    equals: (a, b) => a?.direction === b?.direction && a?.isLast === b?.isLast
  }).make()

  private get _groupContext(): ButtonGroupContext | undefined {
    return this._groupManagement.getContext()
  }

  /*
   * button 不贡献表单值，接 shared form-association 只为拿 ElementInternals 与原生禁用回调：
   * 禁用态由浏览器在宿主 disabled 反射时同步回报，自己镜像一份会漏掉更新时机。
   */
  private readonly _formAssociation = new FormAssociationController(this)

  private get _isDisabled(): boolean {
    return this.disabled || this.loading || this._formAssociation.isFormDisabled()
  }

  private _renderedDisabled: boolean | undefined

  constructor() {
    super()
    this.addEventListener('click', this._handleHostClick)
  }

  override updated(): void {
    const isManagedByGroup = this._groupContext !== undefined
    const isDisabled = this._isDisabled
    if (isManagedByGroup && this._renderedDisabled !== undefined && this._renderedDisabled !== isDisabled) {
      queueMicrotask(() => {
        if (this.isConnected && this._groupContext !== undefined) {
          this.dispatchEvent(new Event(GROUP_MEMBER_DISABLED_CHANGE_EVENT))
        }
      })
    }
    this._renderedDisabled = isDisabled
  }

  private get _sizeStyle(): Record<string, string> {
    // size 仅控制 button 高度；icon 模式下 min-width 同步为相同值，天然保持正方形。
    if (this._groupContext) {
      return { '--wui-control-size': 'var(--wui-internal-button-group-button-size, 30px)' }
    }

    const sizeValue: unknown = this.size
    if (typeof sizeValue !== 'string' && typeof sizeValue !== 'number') return {}

    const size = `${sizeValue}`.trim()
    if (!size) return {}

    // 裸数字按 px 解释；带单位的 CSS 长度原样使用。
    const isBareNumber = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(size)
    const cssSize = isBareNumber ? `${Number(size)}px` : size
    return { '--wui-control-size': cssSize }
  }

  private handleClick(e: Event) {
    if (this._isDisabled) {
      e.preventDefault()
      e.stopPropagation()
      return
    }

    const action = this.type
    if (action === 'button') return

    /*
     * Shadow 内 button 没有 form owner；等 composed click 的同步监听器全部完成后，
     * 再读取宿主的 live form owner 并转发，调用方仍可用 preventDefault 取消这次原生 activation。
     */
    setTimeout(() => {
      if (e.defaultPrevented) return
      const form = this._formAssociation.getInternals()?.form
      if (!form) return
      if (action === 'submit') form.requestSubmit()
      else form.reset()
    })
  }

  private readonly _handleHostClick = (event: Event) => {
    if (event.composedPath()[0] !== this || !this._isDisabled) return
    event.preventDefault()
    event.stopPropagation()
  }

  override render() {
    const groupContext = this._groupContext
    const btnClass = {
      'wui-glass': this.variant === 'glass' && !groupContext,
      'is-grouped': Boolean(groupContext)
    }
    const dividerClass = {
      'group-divider': true,
      vertical: groupContext?.direction === 'vertical'
    }

    return html`
      <button
        type=${this.type}
        tabindex=${this._tabindex ?? nothing}
        aria-label=${ifDefined(this.ariaLabel)}
        aria-expanded=${ifDefined(this.ariaExpanded)}
        aria-pressed=${ifDefined(this.ariaPressed ?? undefined)}
        class=${classMap(btnClass)}
        part="button"
        style=${Object.keys(this._sizeStyle).length > 0 ? styleMap(this._sizeStyle) : nothing}
        ?disabled=${this._isDisabled}
        @click=${this.handleClick}
        @pointerleave=${markPressedPointerOutside}
        @pointerenter=${clearPressedPointerOutside}
        @keydown=${clearPressedPointerOutside}
      >
        ${
          this.icon
            ? // loading 优先于 icon 内容：icon 模式下只展示 spinner，不投影默认 slot，避免双 icon 叠加
              this.loading
              ? html`<web-ui-icon .icon=${lucideLoaderCircle} spin></web-ui-icon>`
              : html`<slot></slot>`
            : html`
                ${
                  this.loading
                    ? html`<web-ui-icon .icon=${lucideLoaderCircle} spin></web-ui-icon>`
                    : html`<slot name="prefix"></slot>`
                }
                <span class="label"><slot></slot></span>
                <slot name="suffix"></slot>
              `
        }
      </button>
      ${
        groupContext && !groupContext.isLast
          ? html`<span class=${classMap(dividerClass)} aria-hidden="true"></span>`
          : ''
      }
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-button': WebUiButton
  }
}
