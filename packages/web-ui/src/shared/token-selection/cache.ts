import { definePlugin } from '@greypan/js-kit'

import type { WebUiOption } from '@/components/option'

import { extractOptionPrefix } from './prefix-icon'
import type { ResolvedTokenItem, TokenPrefixIconDescriptor } from './types'

interface CachedTokenMeta {
  readonly label: string
  readonly prefix?: TokenPrefixIconDescriptor
}

export interface TokenCacheApi {
  syncFromOptions(options: readonly WebUiOption[]): void
  resolveItems(values: readonly string[], options: readonly WebUiOption[]): ResolvedTokenItem[]
  resolveLabel(value: string, options: readonly WebUiOption[]): string
  clear(): void
}

/**
 * 维护 `value -> { label, prefix }` 快照缓存：
 * 异步搜索卸载旧 option 或启用 `allow-custom-value` 时不剪枝已选值，优先回退缓存 label，再回退原 value。
 */
export function defineTokenCache() {
  return definePlugin<TokenCacheApi, Record<string, never>>(() => {
    const cache = new Map<string, CachedTokenMeta>()

    const cacheOptionMeta = (value: string, option: WebUiOption): CachedTokenMeta => {
      const meta: CachedTokenMeta = {
        label: option.label || option.value,
        prefix: extractOptionPrefix(option)
      }
      cache.set(value, meta)
      return meta
    }

    const syncFromOptions = (options: readonly WebUiOption[]) => {
      for (const option of options) {
        if (!option.value) continue
        cacheOptionMeta(option.value, option)
      }
    }

    const resolveLabel = (value: string, options: readonly WebUiOption[]): string => {
      const live = options.find(option => option.value === value)
      if (live) return cacheOptionMeta(value, live).label
      return cache.get(value)?.label ?? value
    }

    const resolveItems = (values: readonly string[], options: readonly WebUiOption[]): ResolvedTokenItem[] => {
      const liveByValue = new Map<string, WebUiOption>()
      for (const option of options) {
        if (option.value && !liveByValue.has(option.value)) {
          liveByValue.set(option.value, option)
        }
      }

      return values.map(value => {
        const live = liveByValue.get(value)
        if (live) {
          const meta = cacheOptionMeta(value, live)
          return { value, label: meta.label, prefix: meta.prefix }
        }
        const cached = cache.get(value)
        if (cached) return { value, label: cached.label, prefix: cached.prefix }
        return { value, label: value }
      })
    }

    const clear = () => {
      cache.clear()
    }

    return {
      syncFromOptions,
      resolveItems,
      resolveLabel,
      clear
    }
  })
}
