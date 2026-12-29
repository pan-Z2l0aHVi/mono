import '@/components/icon'

import type { IconifyIcon } from '@iconify/types'
import { html, LitElement, unsafeCSS } from 'lit'
import { property, state } from 'lit/decorators.js'
import { classMap } from 'lit/directives/class-map.js'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'

import { customElement } from '@/shared/custom-element'

import style from './style.css?inline'

// Derived from @iconify-json/andrsrxn (MIT): inbox
const EMPTY_INBOX_ICON: IconifyIcon = {
  body: '<g fill="none"><path fill="currentColor" d="M4.3 6.04c.48-1.25.72-1.87 1.23-2.23s1.18-.35 2.51-.35h8.08c1.36 0 2.04 0 2.56.36c.51.37.74 1.01 1.2 2.3l1.45 4.03c.43 1.22.65 1.83.35 2.25c-.3.43-.94.43-2.23.43h-.73c-.78 0-1.17 0-1.52.14s-.64.4-1.21.93l-.27.25c-.57.53-.85.8-1.2.94c-.36.14-.75.14-1.53.14H11c-.77 0-1.16 0-1.52-.14c-.35-.14-.63-.4-1.2-.94L8 13.9c-.57-.53-.85-.8-1.2-.93c-.36-.14-.75-.14-1.53-.14h-.66c-1.32 0-1.98 0-2.28-.44c-.3-.43-.06-1.04.4-2.28z" opacity=".2"/><path stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="m22.02 11.78l-.65-2.28c-.8-2.8-1.2-4.19-2.27-5s-2.52-.8-5.42-.8h-3.35c-2.9 0-4.35 0-5.42.8c-1.07.81-1.47 2.2-2.27 5l-.66 2.27l-.2.78l-.04.32c-.02.2-.02.4-.02.8c0 2.69 0 4.03.61 5a4 4 0 0 0 1.25 1.25c.98.62 2.32.62 5 .62h6.83c2.69 0 4.03 0 5.01-.62a4 4 0 0 0 1.25-1.24c.61-.98.61-2.32.61-5.01c0-.4 0-.6-.02-.8l-.04-.32c-.04-.2-.09-.39-.2-.77"/><path stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M1.95 12.83h3.02c.67 0 1 0 1.32.05a4 4 0 0 1 1.2.4c.3.15.56.35 1.1.75l.14.11c.39.29.58.43.78.55a4 4 0 0 0 1.54.51c.23.03.47.03.95.03c.51 0 .77 0 1.01-.03a4 4 0 0 0 1.51-.51c.22-.13.42-.28.83-.59l.1-.07c.5-.38.75-.57 1.02-.72a4 4 0 0 1 1.3-.44c.3-.04.61-.04 1.24-.04h3.04"/></g>',
  width: 24,
  height: 24
}

/**
 * Iconify 规范里画布缺省按 16 计（见 @iconify/types README）。生成资产自带尺寸，
 * 这条兜底服务的是把默认图形换成手写 IconifyIcon 对象的场景。
 */
const ICONIFY_DEFAULT_CANVAS = 16

/**
 * SVG 的 width/height 属性值，与 CSS 里 `--wui-empty-icon-size` 的默认值一致。
 * 只负责首帧与 CSS 未生效时的高度，实际边长由 CSS 变量决定。
 */
const FALLBACK_ICON_SIZE = 48

/**
 * 空态图形区。
 *
 * 默认图形直接渲染成 `svg`，不包 `web-ui-icon`：`web-ui-icon` 的边长是 JS 属性
 * （`.size`），CSS 变量驱动不了它，而空态的默认图形是固定资产，没有必要为了几个像素
 * 去读 computed style 再回写属性。样式因此全部落在 CSS 上，调用方换尺寸只写变量。
 *
 * 副作用导入 `@/components/icon` 保留：`icon` 插槽的既有写法只 import 图标数据
 * （`@greypan/icons`），组件注册由这里提供。
 */
@customElement('web-ui-empty')
export class WebUiEmpty extends LitElement {
  static override styles = [unsafeCSS(style)]

  @property({ type: String, reflect: true }) override title = ''

  @property({ type: String, reflect: true }) description = ''

  @state() private _hasTitleSlot = false
  @state() private _hasDescriptionSlot = false
  @state() private _hasActionSlot = false

  override connectedCallback() {
    super.connectedCallback()
    this._syncSlotContent()
  }

  private _syncSlotContent = () => {
    this._hasTitleSlot = this._hasAssignedContent()
    this._hasDescriptionSlot = this._hasAssignedContent('description')
    this._hasActionSlot = this._hasAssignedContent('action')
  }

  private _hasAssignedContent(slotName?: string): boolean {
    return [...this.childNodes].some(node => {
      if (node instanceof HTMLElement && (node.getAttribute('slot') ?? '') === (slotName ?? '')) return true
      return !slotName && node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim())
    })
  }

  override render() {
    const showTitle = this._hasTitleSlot || Boolean(this.title)
    const showDescription = this._hasDescriptionSlot || Boolean(this.description)

    // 生成物只写下有值的字段，`left` / `top` 缺省即 0（Iconify 规范），所以按 IconifyIcon 读。
    const glyph: IconifyIcon = EMPTY_INBOX_ICON
    const viewBox = `${glyph.left ?? 0} ${glyph.top ?? 0} ${glyph.width ?? ICONIFY_DEFAULT_CANVAS} ${
      glyph.height ?? ICONIFY_DEFAULT_CANVAS
    }`

    return html`
      <section class="empty">
        <div class="empty-icon" aria-hidden="true">
          <slot name="icon">
            <svg
              class="empty-glyph"
              viewBox="${viewBox}"
              width="${FALLBACK_ICON_SIZE}"
              height="${FALLBACK_ICON_SIZE}"
              aria-hidden="true"
            >
              ${unsafeSVG(EMPTY_INBOX_ICON.body)}
            </svg>
          </slot>
        </div>
        <div class=${classMap({ 'empty-title': true, 'is-hidden': !showTitle })}>
          <slot @slotchange=${this._syncSlotContent}>${this.title}</slot>
        </div>
        <div
          class=${classMap({
            'empty-description': true,
            'is-hidden': !showDescription,
            // 无标题时描述升为「图形区下的第一段」，间距与 icon→标题保持同一段（见 style.css）。
            'is-lead': !showTitle
          })}
        >
          <slot name="description" @slotchange=${this._syncSlotContent}>${this.description}</slot>
        </div>
        <div class=${classMap({ 'empty-action': true, 'is-hidden': !this._hasActionSlot })}>
          <slot name="action" @slotchange=${this._syncSlotContent}></slot>
        </div>
      </section>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'web-ui-empty': WebUiEmpty
  }
}
