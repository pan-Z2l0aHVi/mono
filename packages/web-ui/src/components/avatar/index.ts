// 注册 web-ui-icon：本组件模板直接渲染该 tag，消费者模板里不会出现它，
// 因此没有别处会引入。产物保留模块（build.rollupOptions.output.preserveModules）
// 并由 package.json 的 sideEffects 保证这段副作用 import 不被 tree-shake 掉。
import '@/components/icon'

import { lucideUser } from '@greypan/icons/lucide'
import { html, LitElement, unsafeCSS } from 'lit'
import { property, state } from 'lit/decorators.js'
import { classMap } from 'lit/directives/class-map.js'
import { ifDefined } from 'lit/directives/if-defined.js'

import glass from '@/classes/glass.css?inline'
import { customElement } from '@/shared/custom-element'
import { normalizeLiteral } from '@/shared/normalize'

import style from './style.css?inline'

const ALLOWED_SHAPES = ['circle', 'square'] as const
const INITIALS_TONES = ['blue', 'violet', 'rose', 'amber', 'emerald', 'cyan'] as const

type InitialsTone = (typeof INITIALS_TONES)[number]

function resolveInitialsTone(name: string): InitialsTone {
  let hash = 0
  for (const char of name) {
    hash = ((hash << 5) - hash + (char.codePointAt(0) ?? 0)) | 0
  }
  return INITIALS_TONES[Math.abs(hash) % INITIALS_TONES.length]!
}

@customElement('web-ui-avatar')
export class WebUiAvatar extends LitElement {
  static override styles = [unsafeCSS(glass), unsafeCSS(style)]

  @property({ type: String, reflect: true })
  set src(value: string) {
    const old = this._src
    this._src = value
    if (old !== value) {
      this._imgError = false
      this.requestUpdate('src', old)
    }
  }

  get src(): string {
    return this._src
  }

  private _src = ''

  @property({ type: String, reflect: true }) alt = ''
  @property({ type: String, reflect: true }) name = ''
  @property({ type: Number, reflect: true }) size = 40

  @property({ type: String, reflect: true })
  set shape(value: string) {
    const normalized = normalizeLiteral(value, ALLOWED_SHAPES, 'circle')
    if (this._shape !== normalized) {
      const old = this._shape
      this._shape = normalized
      this.requestUpdate('shape', old)
    }
    // 外部 setAttribute 非法值后，宿主 attribute 与规范化后的值不同步，立即修正
    if (this.getAttribute('shape') !== normalized) {
      this.setAttribute('shape', normalized)
    }
  }

  get shape(): 'circle' | 'square' {
    return this._shape
  }

  private _shape: 'circle' | 'square' = 'circle'

  @state() private _imgError = false
  @state() private _hasDefaultSlot = false

  private _checkSlot() {
    const slot = this.shadowRoot?.querySelector('slot:not([name])')
    const has = slot instanceof HTMLSlotElement && slot.assignedElements().length > 0
    if (this._hasDefaultSlot !== has) {
      this._hasDefaultSlot = has
    }
  }

  private get _initials(): string {
    const words = this.name.trim().split(/\s+/)
    return words
      .slice(0, 2)
      .map(w => Array.from(w)[0])
      .join('')
      .toUpperCase()
  }

  private get _iconSize(): number {
    return Math.round(this.size * 0.4)
  }

  private get _showImage(): boolean {
    return !!this.src && !this._imgError
  }

  private get _showFallback(): boolean {
    return !this._showImage && !this._hasDefaultSlot
  }

  private _onImgError() {
    this._imgError = true
  }

  private get _ariaLabel(): string | undefined {
    if (this.alt) return this.alt
    if (this.name) return this.name
    return undefined
  }

  override render() {
    const isDecorative = !this._ariaLabel
    const initials = this._initials
    const tone = this._showFallback && initials ? resolveInitialsTone(this.name.trim()) : undefined

    return html`
      <div
        class=${classMap({ 'avatar-inner': true, 'wui-glass': this._showFallback })}
        data-tone=${ifDefined(tone)}
        role=${isDecorative ? 'presentation' : 'img'}
        aria-label=${ifDefined(this._ariaLabel)}
        aria-hidden=${ifDefined(isDecorative ? 'true' : undefined)}
        style="width:${this.size}px;height:${this.size}px;--wui-avatar-size:${this.size}px"
      >
        ${
          this._showImage
            ? html`<img
                class="avatar-img"
                src=${this.src}
                alt=""
                loading="lazy"
                decoding="async"
                @error=${this._onImgError}
              />`
            : ''
        }
        <slot @slotchange=${this._checkSlot}></slot>
        ${
          this._showFallback
            ? initials
              ? html`<span class="avatar-fallback avatar-initials">${initials}</span>`
              : html`<span class="avatar-fallback"
                  ><web-ui-icon .icon=${lucideUser} .size=${this._iconSize}></web-ui-icon
                ></span>`
            : ''
        }
      </div>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-avatar': WebUiAvatar
  }
}
