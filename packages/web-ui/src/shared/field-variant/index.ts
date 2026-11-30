import { normalizeLiteral } from '@/shared/normalize'

export const FIELD_VARIANTS = ['glass', 'secondary', 'ghost'] as const

export type FieldVariant = (typeof FIELD_VARIANTS)[number]

export function normalizeFieldVariant(value: unknown): FieldVariant {
  return normalizeLiteral(value, FIELD_VARIANTS, 'glass')
}

/**
 * 同步修正宿主 `variant` attribute：
 * Lit `@property({ reflect: true })` 在 `attributeChangedCallback` 路径收到非法值（或归一化结果与旧值相同时）
 * 会跳过自动反射，导致 DOM 上残留非法属性。仅在规范化改写了入参时立即写回，合法属性赋值交由 Lit 批量反射。
 */
export function syncFieldVariantAttribute(host: HTMLElement, rawValue: unknown, normalized: FieldVariant): void {
  if (rawValue !== normalized && host.hasAttribute('variant') && host.getAttribute('variant') !== normalized) {
    host.setAttribute('variant', normalized)
  }
}
