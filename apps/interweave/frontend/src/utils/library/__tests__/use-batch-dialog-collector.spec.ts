import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { createBatchDialogCollector } from '../use-batch-dialog-collector'

describe('createBatchDialogCollector', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('在延迟窗口内合并多条事件为单个批次，并按 getKey 去重保留最新项', () => {
    const collector = createBatchDialogCollector<{ id: string; path: string }>({
      delayMs: 400,
      getKey: item => item.id
    })

    collector.push({ id: 'a', path: '/tmp/1' })
    vi.advanceTimersByTime(200)
    collector.push({ id: 'b', path: '/tmp/2' })
    collector.push({ id: 'a', path: '/tmp/1-updated' })

    expect(collector.open.value).toBe(false)
    vi.advanceTimersByTime(399)
    expect(collector.open.value).toBe(false)

    vi.advanceTimersByTime(1)
    expect(collector.open.value).toBe(true)
    expect(collector.activeBatch.value).toEqual([
      { id: 'a', path: '/tmp/1-updated' },
      { id: 'b', path: '/tmp/2' }
    ])
  })

  it('弹窗已打开期间新到达事件不污染当前批次，关闭后自动衔接下一批', () => {
    const collector = createBatchDialogCollector<string>({ delayMs: 300 })

    collector.push('first')
    vi.advanceTimersByTime(300)
    expect(collector.activeBatch.value).toEqual(['first'])

    collector.push('second')
    collector.push('third')
    vi.advanceTimersByTime(1000)
    expect(collector.activeBatch.value).toEqual(['first'])

    collector.complete()
    expect(collector.open.value).toBe(false)

    vi.advanceTimersByTime(300)
    expect(collector.activeBatch.value).toEqual(['second', 'third'])
  })

  it('clear 立即清空当前批次并取消待触发定时器', () => {
    const collector = createBatchDialogCollector<string>({ delayMs: 300 })
    collector.push('a')
    collector.clear()
    vi.advanceTimersByTime(500)
    expect(collector.open.value).toBe(false)
    expect(collector.activeBatch.value).toEqual([])
  })
})
