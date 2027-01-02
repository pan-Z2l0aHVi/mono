import { getCurrentInstance, onDeactivated, onScopeDispose, readonly, ref, watch } from 'vue'

export const DEFAULT_SEARCH_DEBOUNCE_MS = 120

export interface DebouncedSearchQueryOptions {
  delayMs?: number
  /** 外部重置/同步信号（如 store 的 filterSyncVersion）：即使 source 同值（'' → ''）也会取消挂起定时器并同步草稿。 */
  resetSignal?: () => unknown
}

/**
 * 为 10 万级资源列表提供轻量搜索防抖：
 * - 输入框草稿 `searchInput` 立即响应每次击键，避免受控输入卡顿或光标跳动；
 * - 实际写入 store 的 `commit` 延迟 `delayMs`（默认 120ms），清空为 `''` 时立即同步提交；
 * - 外部改写 store 或触发 `resetSignal`（含同值重置）及 KeepAlive 失活时取消挂起定时器并回同步草稿。
 */
export function useDebouncedSearchQuery(
  source: () => string,
  commit: (value: string) => void,
  options: number | DebouncedSearchQueryOptions = DEFAULT_SEARCH_DEBOUNCE_MS
) {
  const delayMs = typeof options === 'number' ? options : (options.delayMs ?? DEFAULT_SEARCH_DEBOUNCE_MS)
  const resetSignal = typeof options === 'number' ? undefined : options.resetSignal

  const searchInput = ref(source())
  let timer: ReturnType<typeof setTimeout> | null = null

  function cancelPending() {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  function syncFromSource() {
    cancelPending()
    const current = source()
    if (searchInput.value !== current) {
      searchInput.value = current
    }
  }

  watch(source, next => {
    cancelPending()
    if (searchInput.value !== next) {
      searchInput.value = next
    }
  })

  if (resetSignal) {
    watch(resetSignal, syncFromSource)
  }

  function updateSearchInput(value: string) {
    searchInput.value = value
    cancelPending()
    if (value === '' || delayMs <= 0) {
      commit(value)
      return
    }
    timer = setTimeout(() => {
      timer = null
      commit(value)
    }, delayMs)
  }

  if (getCurrentInstance()) {
    onDeactivated(syncFromSource)
  }
  onScopeDispose(cancelPending)

  return {
    searchInput: readonly(searchInput),
    updateSearchInput,
    cancel: syncFromSource
  }
}
