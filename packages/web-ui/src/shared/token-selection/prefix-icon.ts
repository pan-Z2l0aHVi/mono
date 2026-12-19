import { html, nothing, type TemplateResult } from 'lit'

import type { WebUiIcon } from '@/components/icon'
import type { WebUiOption } from '@/components/option'

import type { TokenPrefixIconDescriptor } from './types'

function getPrefixElements(option: WebUiOption): Element[] {
  const slot = option.shadowRoot?.querySelector<HTMLSlotElement>('slot[name="prefix"]')
  const assigned = slot?.assignedElements()
  if (assigned && assigned.length > 0) return assigned
  return Array.from(option.children).filter(child => child.getAttribute('slot') === 'prefix')
}

function stripIds(root: Element): void {
  root.removeAttribute('id')
  for (const el of root.querySelectorAll('[id]')) {
    el.removeAttribute('id')
  }
}

/**
 * 从 `<web-ui-option>` 的 `slot="prefix"` 提取可安全跨 Shadow 渲染的图标快照：
 * - `<web-ui-icon>`：显式读取 `.icon` 与 `.spin` JS property（避免 DOM clone 丢失非 attribute 属性）；
 * - 普通内联 `<svg>` 或轻量展示元素：深克隆并剥离 `id` 与 `slot` 属性。
 */
export function extractOptionPrefix(option: WebUiOption): TokenPrefixIconDescriptor | undefined {
  const first = getPrefixElements(option)[0]
  if (!first) return undefined

  if (first.localName === 'web-ui-icon') {
    const iconEl = first as WebUiIcon
    if (!iconEl.icon) return undefined
    return {
      kind: 'web-ui-icon',
      icon: iconEl.icon,
      spin: Boolean(iconEl.spin)
    }
  }

  const clone = first.cloneNode(true)
  if (!(clone instanceof Element)) return undefined
  stripIds(clone)
  clone.removeAttribute('slot')
  clone.setAttribute('aria-hidden', 'true')
  return {
    kind: 'element',
    node: clone
  }
}

export function renderTokenPrefix(prefix?: TokenPrefixIconDescriptor): TemplateResult | typeof nothing {
  if (!prefix) return nothing
  if (prefix.kind === 'web-ui-icon') {
    return html`<web-ui-icon
      class="token-prefix-icon"
      .icon=${prefix.icon}
      ?spin=${prefix.spin}
      size="12"
      aria-hidden="true"
    ></web-ui-icon>`
  }
  return html`<span class="token-prefix-custom" aria-hidden="true">${prefix.node.cloneNode(true)}</span>`
}
