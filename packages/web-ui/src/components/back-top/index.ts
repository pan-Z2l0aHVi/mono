import '@/components/button'
import '@/components/icon'

import { getRootScrollTop } from '@greypan/browser-kit'
import { lucideArrowUpToLine } from '@greypan/icons/lucide'
import { html, LitElement, nothing, type PropertyValues, unsafeCSS } from 'lit'
import { property, state } from 'lit/decorators.js'

import touchStyle from '@/assets/touch.css?inline'
import { customElement } from '@/shared/custom-element'
import { resolveBuiltinLabel } from '@/shared/locale/builtin-labels'
import { normalizeLiteral, normalizeNumber } from '@/shared/normalize'
import { prefersReducedMotion } from '@/shared/theme/reduced-motion'

import style from './style.css?inline'

@customElement('web-ui-back-top')
export class WebUiBackTop extends LitElement {
  static override styles = [unsafeCSS(touchStyle), unsafeCSS(style)]

  @property({ reflect: true, attribute: 'scroll-behavior', useDefault: true })
  get scrollBehavior(): 'smooth' | 'auto' {
    return this._scrollBehavior
  }
  set scrollBehavior(value: string) {
    const old = this._scrollBehavior
    this._scrollBehavior = normalizeLiteral(value, ['smooth', 'auto'] as const, 'smooth')
    this.requestUpdate('scrollBehavior', old)
  }
  private _scrollBehavior: 'smooth' | 'auto' = 'smooth'
  @property({ type: Boolean, reflect: true }) visible = false
  @property({ attribute: false }) scrollTarget: HTMLElement | Window = window
  @property({ type: String, attribute: 'aria-label' }) override ariaLabel: string | null = null

  @property({ type: Number, reflect: true })
  get threshold(): number {
    return this._threshold
  }
  set threshold(v: number) {
    const old = this._threshold
    this._threshold = normalizeNumber(v, 0, 10000, 200)
    this.requestUpdate('threshold', old)
  }
  private _threshold = 200

  @state() private eventController?: AbortController
  // `slotchange` 不覆盖同一个 Text 节点的内容变化，需要同步重新计算 fallback name。
  private readonly slottedTextObserver = new MutationObserver(() => this.requestUpdate())
  private readonly onSlotChange = () => this.requestUpdate()

  override connectedCallback() {
    super.connectedCallback()
    this.slottedTextObserver.observe(this, { characterData: true, subtree: true })
    this.computeVisible()
    this.onScrollTarget()
  }

  override disconnectedCallback() {
    this.slottedTextObserver.disconnect()
    super.disconnectedCallback()
    this.eventController?.abort()
  }

  protected override willUpdate(props: PropertyValues) {
    super.willUpdate(props)

    if (props.has('threshold') || props.has('scrollTarget')) {
      this.computeVisible()
    }
    // 不设 hasUpdated 门控：scrollTarget 可能在首次更新完成前赋值（如框架 onMounted 中），
    // 此时 connectedCallback 已按 window 绑定，必须重绑到新容器；onScrollTarget 幂等，重复调用安全
    if (props.has('scrollTarget')) {
      // 容器模式：scrollTarget 为元素时 button 通过 sticky 悬浮于容器底部，而非固定视口角落
      this.toggleAttribute('container-mode', this.target !== window)
      this.onScrollTarget()
    }
  }

  private get target() {
    if (!this.scrollTarget) return window
    const isRoot =
      this.scrollTarget === window ||
      this.scrollTarget === document.documentElement ||
      this.scrollTarget === document.body
    return isRoot ? window : this.scrollTarget
  }

  private onScrollTarget() {
    this.eventController?.abort()
    this.eventController = new AbortController()

    this.target.addEventListener(
      'scroll',
      () => {
        this.computeVisible()
      },
      { signal: this.eventController.signal, passive: true }
    )
  }

  private computeVisible() {
    const target = this.target
    if (target === window) {
      this.visible = getRootScrollTop() >= this.threshold
    } else if (target instanceof HTMLElement) {
      this.visible = target.scrollTop >= this.threshold
    } else {
      throw new Error('Prop scrollTarget must be HTMLElement or Window.')
    }
  }

  toTop() {
    const target = this.target
    if (!prefersReducedMotion(this)) {
      target.scrollTo({ top: 0, behavior: this.scrollBehavior })
      return
    }

    // `auto` 会跟随 CSS scroll-behavior，因此仅在启动减少动效的滚动时临时覆盖目标元素。
    const scrollElement = target instanceof HTMLElement ? target : document.documentElement
    const previousBehavior = scrollElement.style.getPropertyValue('scroll-behavior')
    const previousPriority = scrollElement.style.getPropertyPriority('scroll-behavior')
    scrollElement.style.setProperty('scroll-behavior', 'auto', 'important')
    try {
      target.scrollTo({ top: 0, behavior: 'auto' })
    } finally {
      if (previousBehavior) scrollElement.style.setProperty('scroll-behavior', previousBehavior, previousPriority)
      else scrollElement.style.removeProperty('scroll-behavior')
    }
  }

  // ARIA button 契约要求 Enter 与 Space 均能激活
  private onEnter(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      this.toTop()
    }
  }

  private hasDefaultSlotContent() {
    return [...this.childNodes].some(node => {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const element = node as Element
        return !element.hasAttribute('slot') || element.getAttribute('slot') === ''
      }
      return node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim())
    })
  }

  override render() {
    const ariaLabel =
      this.ariaLabel?.trim() || (this.hasDefaultSlotContent() ? nothing : resolveBuiltinLabel('backToTop'))

    return html`
      <div
        class="back-top-inner"
        role="button"
        aria-label=${ariaLabel}
        tabindex="0"
        @click=${this.toTop}
        @keydown=${this.onEnter}
      >
        <slot @slotchange=${this.onSlotChange}>
          <web-ui-button variant="glass" tabindex="-1" icon>
            <web-ui-icon .icon=${lucideArrowUpToLine}></web-ui-icon>
          </web-ui-button>
        </slot>
      </div>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-back-top': WebUiBackTop
  }
}
