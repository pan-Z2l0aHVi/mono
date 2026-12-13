import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { defineTracker } from '../core'
import { defineBatchTrack } from '../plugins/batch-track'
import { definePageErrors } from '../plugins/page-errors'
import type { PageErrorEvent, PageErrorsOptions } from '../plugins/page-errors'

import { expectAfterDispatch, afterDispatchTurn } from './dispatch-turn'

/** 记录条目的 fake transport；替代 sendBeacon 桩与 MSW 捕获。 */
function createTransportStub() {
  const items: object[] = []
  const transport = vi.fn<(item: object) => Promise<void>>(async item => {
    items.push(item)
  })
  return { items, transport }
}

describe('definePageErrors 测试', () => {
  let transport: ReturnType<typeof createTransportStub>['transport']
  const trackers: Array<{ stop(): void }> = []

  function makeTracker<T extends { stop(): void }>(tracker: { make(): T }) {
    const made = tracker.make()
    trackers.push(made)
    return made
  }

  const dispatchUncaught = (detail: {
    message: string
    error: Error
    filename?: string
    lineno?: number
    colno?: number
  }) => window.dispatchEvent(new ErrorEvent('error', detail))

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllTimers()
    vi.restoreAllMocks()
    localStorage.clear()
    transport = createTransportStub().transport
  })

  afterEach(() => {
    // 不 stop 会让监听器活到下一个用例，把两个用例的错误混进同一条记录
    for (const tracker of trackers) tracker.stop()
    trackers.length = 0
    vi.useRealTimers()
  })

  it('uncaught error 生成符合 ADR-0016 的 page_error 事件（metadata 扁平合入 payload）', async () => {
    makeTracker(
      defineTracker({ url: 'https://example.com', transport }).use(definePageErrors({ metadata: { app: 'demo' } }))
    )

    dispatchUncaught({
      message: 'boom',
      filename: '/assets/app.js',
      lineno: 12,
      colno: 34,
      error: new Error('boom')
    })

    await expectAfterDispatch(() => transport.mock.calls.length === 1)
    const event = transport.mock.calls[0][0] as PageErrorEvent

    // 定位崩溃需要 filename/lineno/colno，且 payload.app 与 payload.error 对齐 ADR-0016
    expect(event).toMatchObject({
      event: 'page_error',
      timestamp: expect.any(Number),
      payload: {
        app: 'demo',
        error: {
          category: 'uncaught',
          message: 'boom',
          filename: '/assets/app.js',
          lineno: 12,
          colno: 34
        }
      }
    })
    expect(event.payload.error).toHaveProperty('stack')
  })

  it('unhandled rejection 归入独立 category，且不带源码位置', async () => {
    makeTracker(defineTracker({ url: 'https://example.com', transport }).use(definePageErrors()))

    window.dispatchEvent(
      new PromiseRejectionEvent('unhandledrejection', { promise: Promise.resolve(), reason: new Error('rejected') })
    )

    await expectAfterDispatch(() => transport.mock.calls.length === 1)
    const event = transport.mock.calls[0][0] as PageErrorEvent

    // 两类错误要能被后端分开统计，否则无法判断该修哪条链路
    expect(event).toMatchObject({
      event: 'page_error',
      payload: {
        error: { category: 'unhandled_rejection', message: 'rejected' }
      }
    })
    expect(event.payload.error).not.toHaveProperty('filename')
    expect(event.payload.error).not.toHaveProperty('lineno')
  })

  it('相同签名在窗口内去重，窗口过期后重新上报', async () => {
    // 窗口显式给定：本用例判的是「窗口前/窗口边沿」的去重语义，不是默认值本身。
    const dedupeWindowMs = 800
    makeTracker(defineTracker({ url: 'https://example.com', transport }).use(definePageErrors({ dedupeWindowMs })))

    const dispatchSame = () =>
      dispatchUncaught({ message: 'same', filename: '/assets/app.js', lineno: 1, colno: 2, error: new Error('same') })

    dispatchSame()
    dispatchSame()
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    expect(transport.mock.calls.length).toBe(1)

    vi.advanceTimersByTime(dedupeWindowMs - 1)
    dispatchSame()
    await afterDispatchTurn()
    expect(transport.mock.calls.length, '窗口内不应重新上报').toBe(1)

    vi.advanceTimersByTime(1)
    dispatchSame()
    await expectAfterDispatch(() => transport.mock.calls.length === 2)
  })

  it('达到 maxErrors 后丢弃新错误', async () => {
    makeTracker(
      defineTracker({ url: 'https://example.com', transport }).use(
        definePageErrors({ maxErrors: 1, dedupeWindowMs: 0 })
      )
    )

    dispatchUncaught({ message: 'first', error: new Error('first') })
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    dispatchUncaught({ message: 'second', error: new Error('second') })
    await afterDispatchTurn()

    expect(transport.mock.calls.length).toBe(1)
  })

  it('按配置截断 message 与 stack', async () => {
    makeTracker(
      defineTracker({ url: 'https://example.com', transport }).use(
        definePageErrors({ dedupeWindowMs: 0, maxMessageLength: 10, maxStackLength: 20 })
      )
    )

    const error = new Error('x'.repeat(30))
    error.stack = 's'.repeat(30)
    dispatchUncaught({ message: error.message, error })

    await expectAfterDispatch(() => transport.mock.calls.length === 1)
    const event = transport.mock.calls[0][0] as PageErrorEvent

    expect(event.payload.error.message).toHaveLength(10)
    expect(event.payload.error.stack).toHaveLength(20)
  })

  it('metadata 求值抛错时仍上报错误本体', async () => {
    makeTracker(
      defineTracker({ url: 'https://example.com', transport }).use(
        definePageErrors({
          metadata() {
            throw new Error('metadata failed')
          }
        })
      )
    )

    dispatchUncaught({ message: 'boom', error: new Error('boom') })
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    const event = transport.mock.calls[0][0] as PageErrorEvent
    expect(event.event).toBe('page_error')
    expect(Object.keys(event.payload)).toEqual(['error'])
  })

  it('metadata 是 throwing getter 时，构造插件与派发事件都不抛错', async () => {
    const options: PageErrorsOptions = {}
    Object.defineProperty(options, 'metadata', {
      enumerable: true,
      get() {
        throw new Error('metadata getter failed')
      }
    })

    expect(() =>
      makeTracker(defineTracker({ url: 'https://example.com', transport }).use(definePageErrors(options)))
    ).not.toThrow()

    dispatchUncaught({ message: 'boom', error: new Error('boom') })
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    const event = transport.mock.calls[0][0] as PageErrorEvent
    expect(event.event).toBe('page_error')
    expect(Object.keys(event.payload)).toEqual(['error'])
  })

  it('metadata 不能覆盖事件的标准字段或 payload.error', async () => {
    makeTracker(
      defineTracker({ url: 'https://example.com', transport }).use(
        definePageErrors({
          metadata: () => ({ event: 'hijack', timestamp: 0, error: null, app: 'demo' })
        })
      )
    )

    dispatchUncaught({ message: 'boom', error: new Error('boom') })
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    const event = transport.mock.calls[0][0] as PageErrorEvent

    expect(event.event).toBe('page_error')
    expect(event.timestamp).not.toBe(0)
    expect(event.payload.app).toBe('demo')
    expect(event.payload.error).toMatchObject({ category: 'uncaught', message: 'boom' })
  })

  it('reason 无法字符串化时上报占位文案，且不产生二次异常', async () => {
    makeTracker(defineTracker({ url: 'https://example.com', transport }).use(definePageErrors()))

    const hostileReason = {
      toString() {
        throw new Error('cannot stringify')
      }
    }
    expect(() =>
      window.dispatchEvent(
        new PromiseRejectionEvent('unhandledrejection', { promise: Promise.resolve(), reason: hostileReason })
      )
    ).not.toThrow()

    await expectAfterDispatch(() => transport.mock.calls.length === 1)
    const event = transport.mock.calls[0][0] as PageErrorEvent
    expect(event.payload.error.message).toBe('Unknown unhandled rejection')

    await afterDispatchTurn()
    expect(transport.mock.calls.length).toBe(1)
  })

  it('同步重入时被 isReporting 保护，避免递归错误风暴', async () => {
    let reentered = false
    const track = vi.fn<() => void>(() => {
      if (!reentered) {
        reentered = true
        dispatchUncaught({ message: 'reentrant', error: new Error('reentrant') })
      }
    })
    const reentrantTracker = definePageErrors({ dedupeWindowMs: 0 }).make({ track })
    trackers.push(reentrantTracker)

    dispatchUncaught({ message: 'initial', error: new Error('initial') })
    expect(reentered).toBe(true)
    // 重入期间的第二次错误被 isReporting 拦截，track 仅被调用 1 次
    expect(track).toHaveBeenCalledTimes(1)
  })

  it('stop 后不再收集 uncaught error', async () => {
    const tracker = makeTracker(defineTracker({ url: 'https://example.com', transport }).use(definePageErrors()))

    dispatchUncaught({ message: 'first', error: new Error('first') })
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    tracker.stop()
    dispatchUncaught({ message: 'second', error: new Error('second') })
    await afterDispatchTurn()

    expect(transport.mock.calls.length).toBe(1)
  })

  it('stop 后不再收集 unhandled rejection', async () => {
    const tracker = makeTracker(defineTracker({ url: 'https://example.com', transport }).use(definePageErrors()))

    const dispatchRejection = (reason: string) =>
      window.dispatchEvent(
        new PromiseRejectionEvent('unhandledrejection', { promise: Promise.resolve(), reason: new Error(reason) })
      )

    dispatchRejection('before stop')
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    tracker.stop()
    dispatchRejection('after stop')
    await afterDispatchTurn()

    expect(transport.mock.calls.length).toBe(1)
  })

  it('page error 进入 batch-track 的批量通道（不论 .use() 顺序）', async () => {
    const batchDelay = 200
    makeTracker(
      defineTracker({ url: 'https://example.com', transport })
        .use(definePageErrors())
        .use(defineBatchTrack({ defaultBatchDelay: batchDelay }))
    )

    dispatchUncaught({ message: 'batched', error: new Error('batched') })
    vi.advanceTimersByTime(batchDelay)

    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    expect(transport.mock.calls[0][0]).toEqual([
      {
        event: 'page_error',
        timestamp: expect.any(Number),
        payload: {
          error: expect.objectContaining({ category: 'uncaught', message: 'batched' })
        }
      }
    ])
  })
})
