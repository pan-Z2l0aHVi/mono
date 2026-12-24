import { html, LitElement, nothing, unsafeCSS } from 'lit'
import { property, state } from 'lit/decorators.js'
import { styleMap } from 'lit/directives/style-map.js'

import { customElement } from '@/shared/custom-element'
import { normalizeLiteral } from '@/shared/normalize'
import { defineProgressController } from '@/shared/progress'

import style from './style.css?inline'

export const PROGRESS_CIRCLE_VARIANTS = ['ring', 'pie'] as const
export type ProgressCircleVariant = (typeof PROGRESS_CIRCLE_VARIANTS)[number]

export const PROGRESS_CIRCLE_VALUE_PLACEMENTS = ['center', 'left', 'right', 'top', 'bottom'] as const
export type ProgressCircleValuePlacement = (typeof PROGRESS_CIRCLE_VALUE_PLACEMENTS)[number]

/**
 * 圆形进度指示，支持环状（`ring`）与饼状（`pie`）两种视觉形态。
 * 宿主本身承担 `progressbar` 语义，numeric props 写入后始终按 `0..max` 暴露。
 *
 * @slot - 自定义数值/状态内容；存在非空内容时覆盖内置百分比文本，无需额外设置 `show-value`
 * @csspart base - 图形与可选数值组成的根网格容器
 * @csspart svg - SVG 图形容器
 * @csspart track - 轨道圆（`ring` 描边轨道 / `pie` 底层满圆）
 * @csspart indicator - 已完成进度圆弧或扇形
 * @csspart value - 数值文本或默认插槽的包装容器
 */
@customElement('web-ui-progress-circle')
export class WebUiProgressCircle extends LitElement {
  static override styles = unsafeCSS(style)

  private readonly _progress = defineProgressController().make({ host: this })
  private _variant: ProgressCircleVariant = 'ring'
  private _valuePlacement: ProgressCircleValuePlacement = 'center'
  private _textObserver: MutationObserver | null = null

  @state() private _hasSlottedContent = false

  @property({ type: Number, reflect: true })
  set value(value: number) {
    this._progress.setValue(value)
  }

  get value(): number {
    return this._progress.getValue()
  }

  @property({ type: Number, reflect: true })
  set max(value: number) {
    this._progress.setMax(value)
  }

  get max(): number {
    return this._progress.getMax()
  }

  @property({ type: String, reflect: true })
  set variant(value: ProgressCircleVariant) {
    const normalized = normalizeLiteral(value, PROGRESS_CIRCLE_VARIANTS, 'ring')
    if (normalized === this._variant) {
      if (this.hasAttribute('variant') && this.getAttribute('variant') !== normalized) {
        this.setAttribute('variant', normalized)
      }
      return
    }
    const old = this._variant
    this._variant = normalized
    this.requestUpdate('variant', old)
  }

  get variant(): ProgressCircleVariant {
    return this._variant
  }

  @property({ type: Boolean, reflect: true, attribute: 'show-value' }) showValue = false

  @property({ type: String, reflect: true, attribute: 'value-placement' })
  set valuePlacement(value: ProgressCircleValuePlacement) {
    const normalized = normalizeLiteral(value, PROGRESS_CIRCLE_VALUE_PLACEMENTS, 'center')
    if (normalized === this._valuePlacement) {
      if (this.hasAttribute('value-placement') && this.getAttribute('value-placement') !== normalized) {
        this.setAttribute('value-placement', normalized)
      }
      return
    }
    const old = this._valuePlacement
    this._valuePlacement = normalized
    this.requestUpdate('valuePlacement', old)
  }

  get valuePlacement(): ProgressCircleValuePlacement {
    return this._valuePlacement
  }

  override connectedCallback() {
    super.connectedCallback()
    this._syncSlottedContent()
  }

  override firstUpdated() {
    this._syncSlottedContent()
  }

  override disconnectedCallback() {
    this._disconnectTextObserver()
    super.disconnectedCallback()
  }

  private _disconnectTextObserver(): void {
    this._textObserver?.disconnect()
    this._textObserver = null
  }

  private _computeHasSlottedContent(nodes: Node[]): boolean {
    return nodes.some(
      node =>
        node.nodeType === Node.ELEMENT_NODE ||
        (node.nodeType === Node.TEXT_NODE && (node.textContent?.trim().length ?? 0) > 0)
    )
  }

  private _updateSlottedContentFlag(): void {
    const slot = this.renderRoot.querySelector<HTMLSlotElement>('slot')
    if (!slot) return
    this._hasSlottedContent = this._computeHasSlottedContent(slot.assignedNodes({ flatten: true }))
  }

  private _syncSlottedContent(): void {
    this._disconnectTextObserver()
    const slot = this.renderRoot.querySelector<HTMLSlotElement>('slot')
    if (!slot) return

    const nodes = slot.assignedNodes({ flatten: true })
    this._hasSlottedContent = this._computeHasSlottedContent(nodes)
    if (!this.isConnected) return

    const textNodes = nodes.filter(node => node.nodeType === Node.TEXT_NODE)
    if (textNodes.length > 0 && typeof MutationObserver !== 'undefined') {
      this._textObserver = new MutationObserver(() => {
        this._updateSlottedContentFlag()
      })
      for (const textNode of textNodes) {
        this._textObserver.observe(textNode, { characterData: true })
      }
    }
  }

  private readonly _handleSlotChange = (): void => {
    this._syncSlottedContent()
  }

  override render() {
    const percent = this._progress.getPercent()
    const valueText = this._progress.getValueText()
    const hasVisibleValue = this._hasSlottedContent || this.showValue

    return html`
      <div class="wui-progress-circle" part="base" ?data-empty-value=${!hasVisibleValue}>
        <svg class="wui-progress-circle-svg" part="svg" viewBox="0 0 100 100" aria-hidden="true">
          <g transform="rotate(-90 50 50)">
            <circle class="wui-progress-circle-track" part="track" cx="50" cy="50" r="44"></circle>
            <circle
              class="wui-progress-circle-indicator"
              part="indicator"
              cx="50"
              cy="50"
              r="44"
              pathLength="100"
              ?data-empty=${percent <= 0}
              style=${styleMap({ '--wui-progress-dashoffset': `${100 - percent}` })}
            ></circle>
          </g>
        </svg>
        <div class="wui-progress-circle-value" part="value" ?hidden=${!hasVisibleValue}>
          <slot @slotchange=${this._handleSlotChange}></slot>
          ${
            !this._hasSlottedContent && this.showValue
              ? html`<span class="wui-progress-circle-percent" aria-hidden="true">${valueText}</span>`
              : nothing
          }
        </div>
      </div>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-progress-circle': WebUiProgressCircle
  }
}
