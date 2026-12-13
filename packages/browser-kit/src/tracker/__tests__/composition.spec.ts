import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { defineTracker } from '../core'
import { defineBatchTrack } from '../plugins/batch-track'
import { defineLastWords } from '../plugins/last-words'
import { defineOfflineRestore } from '../plugins/offline-restore'
import { definePageErrors } from '../plugins/page-errors'

import { afterDispatchTurn, expectAfterDispatch } from './dispatch-turn'

const cleanups: Array<() => void> = []
function using<T extends object>(tracker: T): T {
  const stoppable = tracker as T & { stop?: () => void }
  cleanups.push(() => stoppable.stop?.())
  return tracker
}

/** 记录条目的 fake transport；替代 sendBeacon 桩与 MSW 捕获。 */
function createTransportStub() {
  const items: object[] = []
  const transport = vi.fn<(item: object) => Promise<void>>(async item => {
    items.push(item)
  })
  return { items, transport }
}

const setVisibility = (state: 'hidden' | 'visible') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('tracker 插件组合测试', () => {
  let transport: ReturnType<typeof createTransportStub>['transport']

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllTimers()
    vi.restoreAllMocks()
    localStorage.clear()
    transport = createTransportStub().transport
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    setVisibility('visible')
  })

  afterEach(() => {
    for (const stop of cleanups.splice(0)) stop()
    vi.clearAllTimers()
    vi.restoreAllMocks()
    localStorage.clear()
    vi.useRealTimers()
  })

  it('推荐顺序 batch → offline → last-words：在线时按批上报', async () => {
    const batchDelay = 200
    const tracker = using(
      defineTracker({ url: 'https://example.com', transport })
        .use(defineBatchTrack({ defaultBatchDelay: batchDelay }))
        .use(defineOfflineRestore())
        .use(defineLastWords())
        .make()
    )

    tracker.track({ event: 'click' })
    vi.advanceTimersByTime(batchDelay)
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    expect(transport.mock.calls[0][0]).toEqual([{ event: 'click' }])
  })

  it('推荐顺序：离线时三条路径叠加也不误发', async () => {
    const batchDelay = 200
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const tracker = using(
      defineTracker({ url: 'https://example.com', transport })
        .use(defineBatchTrack({ defaultBatchDelay: batchDelay }))
        .use(defineOfflineRestore())
        .use(defineLastWords())
        .make()
    )

    tracker.track({ event: 'offline' })
    vi.advanceTimersByTime(batchDelay)
    await afterDispatchTurn()

    expect(transport).not.toHaveBeenCalled()
  })

  it('完全反转顺序 last-words → page-errors → offline → batch 仍正确共享批量通道与退出冲刷', async () => {
    const batchDelay = 5000
    const tracker = using(
      defineTracker({ url: 'https://example.com', transport })
        .use(defineLastWords())
        .use(definePageErrors({ metadata: { app: 'demo' } }))
        .use(defineOfflineRestore())
        .use(defineBatchTrack({ defaultBatchDelay: batchDelay }))
        .make()
    )

    tracker.track({ event: 'click' })
    window.dispatchEvent(new ErrorEvent('error', { message: 'boom', error: new Error('boom') }))

    // 仍在批量窗口内，未触发发送
    expect(transport).not.toHaveBeenCalled()

    // last-words 在 batch 之前注册，切后台仍应冲刷 batchEmitter 并合并发送
    setVisibility('hidden')
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    expect(transport.mock.calls[0][0]).toEqual([
      { event: 'click' },
      {
        event: 'page_error',
        timestamp: expect.any(Number),
        payload: {
          app: 'demo',
          error: expect.objectContaining({ category: 'uncaught', message: 'boom' })
        }
      }
    ])
  })

  it('组合插件后仍保留 core 的 stop({ flush: true }) 重载与 Promise 返回值', async () => {
    const tracker = using(
      defineTracker({ url: 'https://example.com', transport })
        .use(defineBatchTrack({ defaultBatchDelay: 5000 }))
        .use(defineLastWords())
        .use(defineOfflineRestore())
        .use(definePageErrors())
        .make()
    )

    tracker.track({ event: 'before-stop-flush' })
    await tracker.stop({ flush: true })

    expect(transport).toHaveBeenCalledTimes(1)
    expect(transport.mock.calls[0][0]).toEqual([{ event: 'before-stop-flush' }])

    // stop 后所有公开操作与事件监听均静默空转
    tracker.track({ event: 'after-stop' })
    window.dispatchEvent(new ErrorEvent('error', { message: 'after-stop', error: new Error('after-stop') }))
    await afterDispatchTurn()
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it('最小组合 core：逐条直发，不套数组', async () => {
    const tracker = using(defineTracker({ url: 'https://example.com', transport }).make())

    tracker.track({ event: 'click' })
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    expect(transport.mock.calls[0][0]).toEqual({ event: 'click' })
  })

  it('无 batch-track 组合：flush 仍可发送，且不报错', async () => {
    const tracker = using(
      defineTracker({ url: 'https://example.com', transport }).use(defineOfflineRestore()).use(defineLastWords()).make()
    )

    tracker.track({ event: 'click' })
    await expectAfterDispatch(() => transport.mock.calls.length === 1)

    await expect(tracker.flush()).resolves.toBeUndefined()
  })
})
