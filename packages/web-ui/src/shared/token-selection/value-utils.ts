import { formatBuiltinLabel, resolveBuiltinLabelSet } from '@/shared/locale/builtin-labels'

import type { TokenSelectionAriaLabelKey, TokenSelectionAriaLabels } from './types'

/**
 * 规范化多选值数组：非数组防御为空数组，仅保留字符串并保序去重。
 */
export function normalizeStringArray(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of input) {
    if (typeof item !== 'string' || seen.has(item)) continue
    seen.add(item)
    result.push(item)
  }
  return result
}

/**
 * 顺序敏感的字符串数组等值比较，用于受控 setter 短路无效更新。
 */
export function valuesEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}

/**
 * 表单状态恢复校验：仅接受 JSON 序列化后的字符串数组，其余安全忽略。
 */
export function parseRestoredStringArray(state: unknown): string[] | null {
  if (typeof state !== 'string') return null
  try {
    const parsed: unknown = JSON.parse(state)
    if (!Array.isArray(parsed) || !parsed.every(item => typeof item === 'string')) return null
    return normalizeStringArray(parsed)
  } catch {
    return null
  }
}

/**
 * 解析 Token 多选无障碍文案；当 `removeToken` 自定义模板缺少 `{label}` 占位时，
 * 自动在末尾追加空格与 label，确保读屏能够区分被移除的目标项。
 */
export function formatTokenAriaLabel(
  labels: TokenSelectionAriaLabels | undefined,
  key: TokenSelectionAriaLabelKey,
  labelOrParams?: string | Record<string, string | number>
): string {
  const template = resolveBuiltinLabelSet(labels, key)
  if (labelOrParams === undefined) return template
  if (typeof labelOrParams === 'string') {
    if (key === 'removeToken' && !template.includes('{label}')) {
      return labelOrParams ? `${template} ${labelOrParams}` : template
    }
    return formatBuiltinLabel(template, { label: labelOrParams })
  }
  return formatBuiltinLabel(template, labelOrParams)
}

/**
 * 解析当前生效的可见胶囊数量（受 `maxTags` 硬上限与测量值约束）。
 */
export function resolveEffectiveVisibleCount(
  total: number,
  measuredVisibleCount: number,
  maxTags: number | undefined
): number {
  if (total <= 0) return 0
  const cap = typeof maxTags === 'number' && Number.isFinite(maxTags) ? Math.max(0, Math.floor(maxTags)) : total
  if (cap === 0) return 0
  if (measuredVisibleCount > 0) return Math.min(measuredVisibleCount, total, cap)
  return Math.min(total, cap)
}

/**
 * 截取末尾（最新选中）的可见胶囊切片并返回左侧折叠数量。
 */
export function sliceVisibleTail<T>(
  items: readonly T[],
  visibleCount: number
): {
  visibleItems: T[]
  hiddenCount: number
} {
  const hiddenCount = Math.max(0, items.length - visibleCount)
  return {
    visibleItems: items.slice(hiddenCount),
    hiddenCount
  }
}

/**
 * 将可见区索引映射到尾部切片对应的原始值。
 */
export function resolveVisibleTokenValue(
  values: readonly string[],
  visibleIndex: number,
  visibleCount: number
): string | undefined {
  if (visibleIndex < 0 || visibleIndex >= visibleCount) return undefined
  const hiddenCount = Math.max(0, values.length - visibleCount)
  return values[hiddenCount + visibleIndex]
}
