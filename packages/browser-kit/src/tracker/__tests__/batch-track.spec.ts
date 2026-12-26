import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { defineLocal } from '@/storage'

import { defineTracker } from '../core'
import { defineBatchTrack } from '../plugins/batch-track'

import { afterDispatchTurn, expectAfterDispatch } from './dispatch-turn'

/** 记录条目的 fake transport。批量断言只看 transport 收到什么，不关心怎么发出去。 */
function createTransportStub() {
  const items: object[] = []
  const transport = vi.fn<(item: object) => Promise<void>>(async item => {
    items.push(item)
  })
  return { items, transport }
}

const deliveredCount = (transport: ReturnType<typeof createTransportStub>['transport']) =>
  transport.mock.calls.reduce((total, call) => total + (call[0] as unknown[]).length, 0)

describe('defineBatchTrack 测试', () => {
  let transport: ReturnType<typeof createTransportStub>['transport']

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllTimers()
    vi.restoreAllMocks()
    localStorage.clear()
    transport = createTransportStub().transport
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('窗口内的多次 track 合并成一个数组批次，保持入队顺序', async () => {
    const tracker = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: 200 }))
      .make()

    tracker.track({ event: 'click' })
    tracker.track({ event: 'view' })

    expect(transport).not.toHaveBeenCalled()

    vi.advanceTimersByTime(200)
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    expect(transport.mock.calls[0][0]).toEqual([{ event: 'click' }, { event: 'view' }])
  })

  it('单条数据也包成数组发送，后端格式统一', async () => {
    const tracker = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: 200 }))
      .make()

    tracker.track({ event: 'single' })
    vi.advanceTimersByTime(200)
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    expect(transport.mock.calls[0][0]).toEqual([{ event: 'single' }])
  })

  it('batchDelay <= 0 时逐条直发，不进批量通道', async () => {
    const tracker = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: 200 }))
      .make()

    tracker.track({ event: 'immediate' }, 0)
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    expect(transport.mock.calls[0][0]).toEqual({ event: 'immediate' })
  })

  it('defaultBatchDelay 为 0 时逐条直发', async () => {
    const tracker = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: 0 }))
      .make()

    tracker.track({ event: 'instant-1' })
    expect(transport).toHaveBeenCalledTimes(1)
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    tracker.track({ event: 'instant-2' })
    expect(transport).toHaveBeenCalledTimes(2)
    await expectAfterDispatch(() => transport.mock.calls.length === 2)

    expect(transport).toHaveBeenCalledTimes(2)
  })

  it('flush 立刻结算未到窗口的批次', async () => {
    const tracker = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: 5000 }))
      .make()

    tracker.track({ event: 'queued' })
    await tracker.flush()

    expect(transport.mock.calls[0][0]).toEqual([{ event: 'queued' }])
  })

  it('未超过 maxChunkKB 时整批一次发送', async () => {
    const tracker = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: 200, maxChunkKB: 64 }))
      .make()

    tracker.track({ event: 'a' })
    tracker.track({ event: 'b' })
    tracker.track({ event: 'c' })
    vi.advanceTimersByTime(200)
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    expect(transport.mock.calls[0][0]).toHaveLength(3)
  })

  it('超过 maxChunkKB 时线性分片，且分片后条目一条不少', async () => {
    const tracker = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: 200, maxChunkKB: 4 }))
      .make()

    const totalCount = 20
    const padding = 'x'.repeat(600)
    for (let i = 0; i < totalCount; i++) {
      tracker.track({ event: 'view', i, padding })
    }

    vi.advanceTimersByTime(200)
    await expectAfterDispatch(() => deliveredCount(transport) >= totalCount)

    expect(transport.mock.calls.length).toBeGreaterThan(1)
    expect(deliveredCount(transport)).toBe(totalCount)
    for (const call of transport.mock.calls) {
      expect(Array.isArray(call[0])).toBe(true)
    }
  })

  it('按 maxChunkItems 限制单个分片条数', async () => {
    const tracker = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: 200, maxChunkItems: 3 }))
      .make()

    for (let i = 0; i < 7; i++) {
      tracker.track({ event: 'e', i })
    }

    vi.advanceTimersByTime(200)
    await expectAfterDispatch(() => transport.mock.calls.length === 3)

    expect((transport.mock.calls[0][0] as unknown[]).length).toBe(3)
    expect((transport.mock.calls[1][0] as unknown[]).length).toBe(3)
    expect((transport.mock.calls[2][0] as unknown[]).length).toBe(1)
  })

  it('隔离循环引用与 BigInt 脏条目并触发 onDrop，同批合法事件不受影响', async () => {
    const onDrop = vi.fn<(item: object, reason: string, error?: unknown) => void>()
    const tracker = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: 200, onDrop }))
      .make()

    const circular: Record<string, unknown> = { event: 'bad-circular' }
    circular.self = circular
    const big = { event: 'bad-bigint', value: 1n }

    tracker.track({ event: 'good-1' })
    tracker.track(circular)
    tracker.track(big)
    tracker.track({ event: 'good-2' })

    vi.advanceTimersByTime(200)
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    expect(transport.mock.calls[0][0]).toEqual([{ event: 'good-1' }, { event: 'good-2' }])
    expect(onDrop).toHaveBeenCalledTimes(2)
    expect(onDrop.mock.calls[0][1]).toBe('unserializable')
    expect(onDrop.mock.calls[1][1]).toBe('unserializable')
  })

  it('默认单条超过 maxChunkKB 仍 best-effort 发送；开启 dropOversized 后丢弃并回调 onDrop', async () => {
    const bestEffort = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: 200, maxChunkKB: 0.0001 }))
      .make()

    bestEffort.track({ event: 'oversized', padding: 'x'.repeat(500) })
    vi.advanceTimersByTime(200)
    await expectAfterDispatch(() => transport.mock.calls.length === 1)
    expect(transport.mock.calls[0][0]).toEqual([{ event: 'oversized', padding: 'x'.repeat(500) }])

    transport.mockClear()
    const onDrop = vi.fn<(item: object, reason: string, error?: unknown) => void>()
    const strict = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: 200, maxChunkKB: 0.05, dropOversized: true, onDrop }))
      .make()

    strict.track({ event: 'ok' })
    strict.track({ event: 'too-big', padding: 'x'.repeat(500) })
    vi.advanceTimersByTime(200)
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    expect(transport.mock.calls[0][0]).toEqual([{ event: 'ok' }])
    expect(onDrop).toHaveBeenCalledTimes(1)
    expect(onDrop.mock.calls[0][1]).toBe('oversized')
  })

  it('transform 在批量通道之下生效，且信封超限时自动二分', async () => {
    const transform = vi.fn<(data: object) => object>((data: object) => ({ batch: data, extra: 'e'.repeat(100) }))
    const tracker = defineTracker({
      url: 'https://example.com',
      transport,
      transform
    })
      .use(defineBatchTrack({ defaultBatchDelay: 200, maxChunkKB: 0.2 }))
      .make()

    tracker.track({ event: 'click-1', p: 'a'.repeat(40) })
    tracker.track({ event: 'click-2', p: 'b'.repeat(40) })
    vi.advanceTimersByTime(200)
    await expectAfterDispatch(() => transport.mock.calls.length === 2)

    expect(transport.mock.calls[0][0]).toEqual({
      batch: [{ event: 'click-1', p: 'a'.repeat(40) }],
      extra: 'e'.repeat(100)
    })
    expect(transport.mock.calls[1][0]).toEqual({
      batch: [{ event: 'click-2', p: 'b'.repeat(40) }],
      extra: 'e'.repeat(100)
    })
  })

  it('默认 stop() 同步取消定时器并将批量缓冲落盘至已暂停队列（零网络请求）', async () => {
    const storage = defineLocal('tracker')
    const tracker = defineTracker({
      url: 'https://example.com',
      persistenceKey: 'batch-stop-default',
      transport
    })
      .use(defineBatchTrack({ defaultBatchDelay: 5000 }))
      .make()

    tracker.track({ event: 'buffered-1' })
    tracker.track({ event: 'buffered-2' })

    const result = tracker.stop()
    expect(result).toBeUndefined()

    vi.advanceTimersByTime(10_000)
    await afterDispatchTurn()

    expect(transport).not.toHaveBeenCalled()
    expect(storage.get('queue:batch-stop-default')).toEqual([[{ event: 'buffered-1' }, { event: 'buffered-2' }]])
  })

  it('stop({ flush: true }) 冲刷批量缓冲并等待网络发送完成', async () => {
    const storage = defineLocal('tracker')
    const tracker = defineTracker({
      url: 'https://example.com',
      persistenceKey: 'batch-stop-flush',
      transport
    })
      .use(defineBatchTrack({ defaultBatchDelay: 5000 }))
      .make()

    tracker.track({ event: 'flush-me' })
    await tracker.stop({ flush: true })

    expect(transport).toHaveBeenCalledTimes(1)
    expect(transport.mock.calls[0][0]).toEqual([{ event: 'flush-me' }])
    expect(storage.get('queue:batch-stop-flush')).toBeNull()
  })

  it('超过 100 条时不在批量队列层按默认阈值提前切分', async () => {
    const tracker = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: 200 }))
      .make()

    for (let i = 0; i < 150; i += 1) {
      tracker.track({ event: 'bulk', i })
    }

    vi.advanceTimersByTime(200)
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    expect(transport.mock.calls[0][0]).toHaveLength(150)
  })

  it('多 chunk stop() 同步全部落盘到已暂停队列，保持二维数组形状', async () => {
    const storage = defineLocal('tracker')
    const tracker = defineTracker({
      url: 'https://example.com',
      persistenceKey: 'batch-stop-multi-chunk',
      transport
    })
      .use(defineBatchTrack({ defaultBatchDelay: 5000, maxChunkItems: 2 }))
      .make()

    for (let i = 1; i <= 5; i += 1) {
      tracker.track({ event: 'buffered', i })
    }

    tracker.stop()
    expect(storage.get('queue:batch-stop-multi-chunk')).toEqual([
      [
        { event: 'buffered', i: 1 },
        { event: 'buffered', i: 2 }
      ],
      [
        { event: 'buffered', i: 3 },
        { event: 'buffered', i: 4 }
      ],
      [{ event: 'buffered', i: 5 }]
    ])

    vi.advanceTimersByTime(10_000)
    await afterDispatchTurn()

    expect(transport).not.toHaveBeenCalled()
  })

  it('单次非法 batchDelay 回落默认延迟，而不是直发或悬挂', async () => {
    const tracker = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: 200 }))
      .make()

    tracker.track({ event: 'nan' }, Number.NaN)
    tracker.track({ event: 'infinity' }, Number.POSITIVE_INFINITY)
    tracker.track({ event: 'wrong-type' }, 'bad' as unknown as number)

    expect(transport).not.toHaveBeenCalled()
    vi.advanceTimersByTime(199)
    await afterDispatchTurn()
    expect(transport).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    await expectAfterDispatch(() => transport.mock.calls.length === 1)
    expect(transport.mock.calls[0][0]).toEqual([{ event: 'nan' }, { event: 'infinity' }, { event: 'wrong-type' }])
  })

  it('非法 defaultBatchDelay 回落到 500ms 默认值', async () => {
    const tracker = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: Number.NaN }))
      .make()

    tracker.track({ event: 'fallback' })
    vi.advanceTimersByTime(499)
    await afterDispatchTurn()
    expect(transport).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    await expectAfterDispatch(() => transport.mock.calls.length === 1)
    expect(transport.mock.calls[0][0]).toEqual([{ event: 'fallback' }])
  })

  it('超大有限延迟会 clamp 到宿主 timer 上限', async () => {
    const tracker = defineTracker({ url: 'https://example.com', transport })
      .use(defineBatchTrack({ defaultBatchDelay: 200 }))
      .make()

    tracker.track({ event: 'huge-delay' }, 10_000_000_000)
    vi.advanceTimersByTime(2_147_483_646)
    await afterDispatchTurn()
    expect(transport).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    await expectAfterDispatch(() => transport.mock.calls.length === 1)
    expect(transport.mock.calls[0][0]).toEqual([{ event: 'huge-delay' }])
  })
})
