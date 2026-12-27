import { html, LitElement, unsafeCSS } from 'lit'
import { property } from 'lit/decorators.js'

import touchStyle from '@/assets/touch.css?inline'
import glass from '@/classes/glass.css?inline'
import { customElement } from '@/shared/custom-element'
import {
  buttonGroupContextKey,
  defineGroupPresentation,
  GroupController,
  type ButtonGroupContext
} from '@/shared/group-management'
import { normalizeLiteral } from '@/shared/normalize'

import type { WebUiButton } from '../button'

import style from './style.css?inline'

const ALLOWED_DIRECTIONS = ['horizontal', 'vertical'] as const

function isEnabledButton(button: WebUiButton): boolean {
  return !button.disabled && !button.loading && !button.matches(':disabled')
}

@customElement('web-ui-button-group')
export class WebUiButtonGroup extends LitElement {
  static override styles = [unsafeCSS(touchStyle), unsafeCSS(glass), unsafeCSS(style)]

  @property({ type: String, reflect: true })
  get direction(): 'horizontal' | 'vertical' {
    return this._direction
  }
  set direction(v: string) {
    const old = this._direction
    this._direction = normalizeLiteral(v, ALLOWED_DIRECTIONS, 'horizontal')
    this.requestUpdate('direction', old)
  }
  private _direction: 'horizontal' | 'vertical' = 'horizontal'

  private _glassHoverButton: WebUiButton | null = null
  private _glassActiveButton: WebUiButton | null = null

  constructor() {
    super()
    new GroupController(
      this,
      defineGroupPresentation<WebUiButton, ButtonGroupContext>({
        host: this,
        context: buttonGroupContextKey,
        getItems: () => [...this.querySelectorAll<WebUiButton>('web-ui-button')],
        getContext: (_, index, buttons) => ({
          direction: this.direction,
          isLast: index === buttons.length - 1
        })
      }).make(),
      {
        observeAttributes: ['disabled', 'loading'],
        afterSync: () => this._syncGlassState()
      }
    )
    this.addEventListener('pointerover', this._handlePointerOver)
    this.addEventListener('pointerdown', this._handlePointerDown)
    this.addEventListener('pointerup', this._handlePointerUp)
    this.addEventListener('pointercancel', this._handlePointerUp)
    this.addEventListener('pointerleave', this._handlePointerLeave)
  }

  private _trackResizeObserver: ResizeObserver | null = null

  override connectedCallback(): void {
    super.connectedCallback()
    void this.updateComplete.then(() => {
      if (!this.isConnected || typeof ResizeObserver === 'undefined') return

      const track = this.renderRoot.querySelector<HTMLElement>('.wui-button-group-inner')
      if (!track) return

      this._trackResizeObserver ??= new ResizeObserver(() => {
        // 读取未变换的布局尺寸，避免 dialog 进退场缩放污染玻璃圆角。
        const { width, height } = getComputedStyle(track)
        const cornerRadius = Math.min(Number.parseFloat(width), Number.parseFloat(height)) / 2
        // max-content 垂直轨道的短边会随成员内容变化，玻璃角点渐变需要同步跟随。
        track.style.setProperty('--wui-glass-corner-radius', `${cornerRadius}px`)
      })
      this._trackResizeObserver.observe(track, { box: 'border-box' })
    })
  }

  override disconnectedCallback(): void {
    this._trackResizeObserver?.disconnect()
    this._glassHoverButton = null
    this._glassActiveButton = null
    this.removeAttribute('data-wui-glass-hover')
    this.removeAttribute('data-wui-glass-active')
    super.disconnectedCallback()
  }

  private _findButton(event: Event): WebUiButton | null {
    for (const node of event.composedPath()) {
      if (!(node instanceof HTMLElement) || !node.matches('web-ui-button')) continue
      return this.contains(node) ? (node as WebUiButton) : null
    }
    return null
  }

  private _syncGlassState() {
    const hovered = this._glassHoverButton
    if (hovered && (!hovered.isConnected || !this.contains(hovered))) this._glassHoverButton = null
    const pressed = this._glassActiveButton
    if (pressed && (!pressed.isConnected || !this.contains(pressed))) this._glassActiveButton = null

    this.toggleAttribute(
      'data-wui-glass-hover',
      Boolean(this._glassHoverButton && isEnabledButton(this._glassHoverButton))
    )
    this.toggleAttribute(
      'data-wui-glass-active',
      Boolean(this._glassActiveButton && isEnabledButton(this._glassActiveButton))
    )
  }

  private _handlePointerOver = (event: PointerEvent) => {
    const button = this._findButton(event)
    this._glassHoverButton = button
    if (this._glassActiveButton && this._glassActiveButton !== button) this._glassActiveButton = null
    this._syncGlassState()
  }

  private _handlePointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    const button = this._findButton(event)
    if (!button || !isEnabledButton(button)) return
    this._glassHoverButton = button
    this._glassActiveButton = button
    this._syncGlassState()
  }

  private _handlePointerUp = () => {
    this._glassActiveButton = null
    this._syncGlassState()
  }

  private _handlePointerLeave = () => {
    this._glassHoverButton = null
    this._glassActiveButton = null
    this._syncGlassState()
  }

  override render() {
    return html`
      <div class="wui-glass wui-button-group-inner">
        <slot></slot>
      </div>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-button-group': WebUiButtonGroup
  }
}
