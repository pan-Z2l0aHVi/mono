import { onScopeDispose, ref } from 'vue'

/**
 * 管理「复制成功提示态」的定时复位状态机：
 * - 连点或切换条目时自动覆盖上一次定时器；
 * - 作用域销毁时自动清理定时器，避免游离回调。
 */
export function useCopiedState(defaultDurationMs = 1200) {
  const copiedKey = ref<string | null>(null)
  let revertTimer: ReturnType<typeof setTimeout> | undefined

  function reset(): void {
    if (revertTimer !== undefined) {
      clearTimeout(revertTimer)
      revertTimer = undefined
    }
    copiedKey.value = null
  }

  function markCopied(key = 'default', durationMs = defaultDurationMs): void {
    copiedKey.value = key
    if (revertTimer !== undefined) clearTimeout(revertTimer)
    revertTimer = setTimeout(() => {
      revertTimer = undefined
      copiedKey.value = null
    }, durationMs)
  }

  function isCopied(key = 'default'): boolean {
    return copiedKey.value === key
  }

  onScopeDispose(reset)

  return {
    copiedKey,
    isCopied,
    markCopied,
    reset
  }
}
