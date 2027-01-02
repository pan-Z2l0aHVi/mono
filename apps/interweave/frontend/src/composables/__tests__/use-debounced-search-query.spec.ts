import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope, nextTick, ref } from 'vue'

import { DEFAULT_SEARCH_DEBOUNCE_MS, useDebouncedSearchQuery } from '../use-debounced-search-query'

describe('useDebouncedSearchQuery', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('连续击键时仅在防抖窗口结束后提交最新值，草稿保持即时同步', () => {
    vi.useFakeTimers()
    const storeQuery = ref('')
    const commits: string[] = []
    const scope = effectScope()

    try {
      const api = scope.run(() =>
        useDebouncedSearchQuery(
          () => storeQuery.value,
          value => {
            commits.push(value)
            storeQuery.value = value
          },
          DEFAULT_SEARCH_DEBOUNCE_MS
        )
      )!

      api.updateSearchInput('d')
      vi.advanceTimersByTime(60)
      api.updateSearchInput('de')
      vi.advanceTimersByTime(60)
      api.updateSearchInput('design')

      expect(api.searchInput.value).toBe('design')
      expect(commits).toEqual([])
      expect(storeQuery.value).toBe('')

      vi.advanceTimersByTime(DEFAULT_SEARCH_DEBOUNCE_MS - 1)
      expect(commits).toEqual([])

      vi.advanceTimersByTime(1)
      expect(commits).toEqual(['design'])
      expect(storeQuery.value).toBe('design')
    } finally {
      scope.stop()
    }
  })

  it('清空为空串或 delayMs <= 0 时立即同步提交并取消挂起的防抖定时器', () => {
    vi.useFakeTimers()
    const storeQuery = ref('old')
    const commits: string[] = []
    const scope = effectScope()

    try {
      const api = scope.run(() =>
        useDebouncedSearchQuery(
          () => storeQuery.value,
          value => {
            commits.push(value)
            storeQuery.value = value
          },
          120
        )
      )!

      api.updateSearchInput('new')
      expect(commits).toEqual([])

      api.updateSearchInput('')
      expect(api.searchInput.value).toBe('')
      expect(commits).toEqual([''])
      expect(storeQuery.value).toBe('')

      vi.advanceTimersByTime(500)
      expect(commits).toEqual([''])

      const immediateCommits: string[] = []
      const immediateApi = scope.run(() =>
        useDebouncedSearchQuery(
          () => storeQuery.value,
          value => immediateCommits.push(value),
          0
        )
      )!
      immediateApi.updateSearchInput('instant')
      expect(immediateCommits).toEqual(['instant'])
    } finally {
      scope.stop()
    }
  })

  it('外部同值重置（resetSignal 变化而 source 仍为 ""）时取消挂起定时器并清空草稿，避免旧草稿反写', async () => {
    vi.useFakeTimers()
    const storeQuery = ref('')
    const resetVersion = ref(0)
    const commits: string[] = []
    const scope = effectScope()

    try {
      const api = scope.run(() =>
        useDebouncedSearchQuery(
          () => storeQuery.value,
          value => {
            commits.push(value)
            storeQuery.value = value
          },
          { delayMs: 120, resetSignal: () => resetVersion.value }
        )
      )!

      api.updateSearchInput('abc')
      expect(api.searchInput.value).toBe('abc')

      // 模拟 resetFilters() / MCP 推送 searchQuery: ''（与 store 当前值 '' 相同）
      resetVersion.value += 1
      await nextTick()

      expect(api.searchInput.value).toBe('')
      vi.advanceTimersByTime(300)
      expect(commits).toEqual([])
      expect(storeQuery.value).toBe('')
    } finally {
      scope.stop()
    }
  })

  it('外部改写 store 时取消挂起定时器并立即同步草稿，销毁作用域后不再触发延迟提交', async () => {
    vi.useFakeTimers()
    const storeQuery = ref('')
    const commits: string[] = []
    const scope = effectScope()

    const api = scope.run(() =>
      useDebouncedSearchQuery(
        () => storeQuery.value,
        value => {
          commits.push(value)
          storeQuery.value = value
        },
        120
      )
    )!

    api.updateSearchInput('pending')
    storeQuery.value = 'mcp-query'
    await nextTick()

    expect(api.searchInput.value).toBe('mcp-query')
    vi.advanceTimersByTime(300)
    expect(commits).toEqual([])

    // 卸载前再次触发防抖，验证 scope.stop() 清理定时器
    api.updateSearchInput('after-unmount')
    scope.stop()
    vi.advanceTimersByTime(300)
    expect(commits).toEqual([])
  })
})
