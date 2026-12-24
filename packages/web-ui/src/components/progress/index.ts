import { html, LitElement, unsafeCSS } from 'lit'
import { property } from 'lit/decorators.js'
import { styleMap } from 'lit/directives/style-map.js'

import { customElement } from '@/shared/custom-element'
import { defineProgressController } from '@/shared/progress'

import style from './style.css?inline'

/**
 * 线性进度指示。宿主本身承担 `progressbar` 语义，numeric props 写入后始终按 `0..max` 暴露。
 * `sport` 让按百分比定宽的 accent 条沿轨道循环滑过。
 *
 * @csspart base - 轨道与可选数值组成的网格
 * @csspart track - 进度槽
 * @csspart indicator - 已完成部分
 * @csspart value - `show-value` 时的可见百分比文本
 */
@customElement('web-ui-progress')
export class WebUiProgress extends LitElement {
  static override styles = unsafeCSS(style)

  private readonly _progress = defineProgressController().make({ host: this })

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

  /** 循环滑动的进度条：宽度由进度决定，位置由动画决定。 */
  @property({ type: Boolean, reflect: true }) sport = false
  @property({ type: Boolean, reflect: true, attribute: 'show-value' }) showValue = false

  override render() {
    const percent = this._progress.getPercent()
    const valueText = this._progress.getValueText()
    // translateX 的百分比相对条自身宽度；条宽是轨道的 percent%，滑过整条轨道需 10000/percent 个自身宽度。
    // percent 为 0 或极小时比值溢出为 Infinity，CSS 会丢弃整条 transform，此时退回 0%（条本身已不可见）。
    const sportRatio = 10000 / percent
    const sportShift = Number.isFinite(sportRatio) ? `${sportRatio}%` : '0%'

    return html`
      <div class="wui-progress" part="base">
        <div class="wui-progress-track" part="track">
          <div
            class="wui-progress-indicator"
            part="indicator"
            style=${styleMap({
              '--wui-progress-percent': `${percent}%`,
              ...(this.sport ? { '--wui-progress-sport-shift': sportShift } : {})
            })}
          ></div>
        </div>
        <span class="wui-progress-value" part="value" aria-hidden="true" ?hidden=${!this.showValue}>
          ${valueText}
        </span>
      </div>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-progress': WebUiProgress
  }
}
