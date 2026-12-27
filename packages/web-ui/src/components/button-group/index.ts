import { html, LitElement, unsafeCSS } from 'lit'
import { property } from 'lit/decorators.js'

import touchStyle from '@/assets/touch.css?inline'
import glass from '@/classes/glass.css?inline'
import { customElement } from '@/shared/custom-element'
import { defineGlassStateSync } from '@/shared/glass-state-sync'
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

  private readonly _glassState = defineGlassStateSync<WebUiButton>({
    findTarget: event => this._findButton(event),
    isEligible: button => isEnabledButton(button)
  }).make({ host: this })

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
        afterSync: () => this._glassState.sync(),
        onRemovedNodes: removed => this._glassState.invalidateRemoved(removed)
      }
    )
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
    super.disconnectedCallback()
  }

  private _findButton(event: Event): WebUiButton | null {
    for (const node of event.composedPath()) {
      if (!(node instanceof HTMLElement) || !node.matches('web-ui-button')) continue
      return this.contains(node) ? (node as WebUiButton) : null
    }
    return null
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
