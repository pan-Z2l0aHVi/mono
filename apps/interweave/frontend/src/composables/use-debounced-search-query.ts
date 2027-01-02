import { onScopeDispose, ref, watch } from 'vue'

export const DEFAULT_SEARCH_DEBOUNCE_MS = 120

/**
 * 为 10 万级资源列表提供轻量搜索防抖：
 * - 输入框草稿 `searchInput` 立即响应每次击键，避免受控输入卡顿或光标跳动；
 * - 实际写入 store 的 `commit` 延迟 `delayMs`（默认 120ms），清空为 `''` 时立即同步提交；
 * - 外部改写 store（如 resetFilters / MCP 筛选）时取消挂起定时器并立即同步草稿。
 */
export function useDebouncedSearchQuery(
  source: () => string,
  commit: (value: string) => void,
  delayMs = DEFAULT_SEARCH_DEBOUNCE_MS
) {
  const searchInput = ref(source())
  let timer: ReturnType<typeof setTimeout> | null = null

  function cancelPending() {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  watch(source, next => {
    cancelPending()
    if (searchInput.value !== next) {
      searchInput.value = next
    }
  })

  function updateSearchInput(value: string) {
    searchInput.value = value
    cancelPending()
    if (value === '' || delayMs <= 0) {
      commit(value)
      return
    }
    timer = setTimeout(() => {
      timer = null
      commit(searchInput.value)
    }, delayMs)
  }

  onScopeDispose(cancelPending)

  return {
    searchInput,
    updateSearchInput
  }
}
