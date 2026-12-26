import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vite-plus/test'

import {
  defineConsumeQueue,
  type SingleQueueConsumeResult,
  type SingleQueueController,
  type SingleQueueOptions
} from '..'

// fixture 的 drain 只派生 microtask；在持有 consumer gate 时，跨 task 观察本轮调度。
// 此边界不表示 consumer fulfilled，后者必须释放并等待对应的 deferred 或 flush Promise。
const afterDispatchTurn = () => new Promise<void>(resolve => setImmediate(resolve))

describe('defineConsumeQueue', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('公开入口导出单条队列类型', () => {
    const options: SingleQueueOptions<number> = { onConsume: () => {} }
    const result: SingleQueueConsumeResult = Promise.resolve()
    const queue: SingleQueueController<number> = defineConsumeQueue(options).make()

    expectTypeOf(result).toExtend<SingleQueueConsumeResult>()
    expectTypeOf(queue).toEqualTypeOf<SingleQueueController<number>>()
  })

  it('enqueue 同步交给消费者，且不会重复投递', async () => {
    const onConsume = vi.fn<(item: { id: number }) => void>()
    const queue = defineConsumeQueue({ onConsume }).make()

    queue.enqueue({ id: 1 })

    // 入队即同步交付：埋点类消费者靠这一点保证 track() 返回前已经发出
    expect(onConsume).toHaveBeenCalledWith({ id: 1 })
    await queue.flush()
    expect(onConsume).toHaveBeenCalledTimes(1)
  })

  it('initialItems 会在一个 microtask 后开始消费', async () => {
    const items = [{ id: 1 }, { id: 2 }]
    const onConsume = vi.fn<(item: { id: number }) => void>()

    defineConsumeQueue({ initialItems: items, onConsume }).make()

    expect(onConsume).not.toHaveBeenCalled()
    await new Promise<void>(resolve => queueMicrotask(resolve))
    expect(onConsume).toHaveBeenNthCalledWith(1, items[0])
    await afterDispatchTurn()
    expect(onConsume).toHaveBeenNthCalledWith(1, items[0])
    expect(onConsume).toHaveBeenNthCalledWith(2, items[1])
  })

  it('初始化 microtask 前 enqueue 不会绕过初始消费调度', async () => {
    const consumed: number[] = []
    const queue = defineConsumeQueue<number>({
      initialItems: [1, 2],
      onConsume: item => {
        consumed.push(item)
      }
    }).make()

    queue.enqueue(3)

    expect(consumed).toEqual([])
    await afterDispatchTurn()
    expect(consumed).toEqual([1, 2, 3])
  })

  it('pause 会暂停新消费，resume 会恢复', async () => {
    const consumed: number[] = []
    const queue = defineConsumeQueue<number>({
      onConsume: item => {
        consumed.push(item)
      }
    }).make()

    queue.pause()
    queue.enqueue(1)
    queue.enqueue(2)
    expect(consumed).toEqual([])

    queue.resume()
    await afterDispatchTurn()
    expect(consumed).toEqual([1, 2])
  })

  it('flush 忽略 pause，但不会解除 pause', async () => {
    const consumed: number[] = []
    const queue = defineConsumeQueue<number>({
      onConsume: item => {
        consumed.push(item)
      }
    }).make()

    queue.pause()
    queue.enqueue(1)
    queue.enqueue(2)

    await queue.flush()
    expect(consumed).toEqual([1, 2])

    queue.enqueue(3)
    await afterDispatchTurn()
    expect(consumed).toEqual([1, 2])

    queue.resume()
    await afterDispatchTurn()
    expect(consumed).toEqual([1, 2, 3])
  })

  it('flush 不等待消费者返回的 Promise', async () => {
    let release!: () => void
    const pending = new Promise<void>(resolve => {
      release = resolve
    })
    let consumerSettled = false
    // 只是给 pending 挂一个观测点，链上的值没有消费者：显式 void，不当浮空 promise。
    void pending.then(() => {
      consumerSettled = true
    })
    const queue = defineConsumeQueue({
      onConsume: () => pending
    }).make()

    queue.pause()
    queue.enqueue('item')

    // flush 若真的等了消费者，这里会挂到 release() 之后；断言的是「flush 已完成而消费仍未结算」。
    await queue.flush()
    await Promise.resolve()
    expect(consumerSettled).toBe(false)

    release()
    await pending
  })

  it('同步异常与异步 rejection 只通知错误观察器，不阻塞后续条目', async () => {
    const errors: Array<{ error: unknown; item: number }> = []
    const consumed: number[] = []
    defineConsumeQueue({
      initialItems: [1, 2, 3],
      onConsume: item => {
        if (item === 1) throw new Error('sync failure')
        if (item === 2) return Promise.reject(new Error('async failure'))
        consumed.push(item)
      },
      onConsumeError: (error, item) => errors.push({ error, item })
    }).make()

    await afterDispatchTurn()
    expect(consumed).toEqual([3])
    expect(errors.map(({ item }) => item)).toEqual([1, 2])
  })

  it('onConsumeError 自身抛错不会阻塞队列', async () => {
    const consumed: number[] = []
    const queue = defineConsumeQueue({
      initialItems: [1, 2],
      onConsume: item => {
        if (item === 1) throw new Error('consume failure')
        consumed.push(item)
      },
      onConsumeError: () => {
        throw new Error('observer failure')
      }
    }).make()

    await afterDispatchTurn()
    expect(consumed).toEqual([2])
    await queue.flush()
  })

  it('onPersist 在成员关系改变前收到新的快照', async () => {
    const snapshots: Array<readonly number[]> = []
    const queue = defineConsumeQueue<number>({
      onPersist: items => snapshots.push(items),
      onConsume: () => {}
    }).make()

    queue.pause()
    queue.enqueue(1)
    queue.enqueue(2)
    await queue.flush()

    expect(snapshots).toEqual([[1], [1, 2], [2], []])
    expect(snapshots[0]).not.toBe(snapshots[1])
  })

  it('消费同步失败时即使删除持久化失败也会通知 onConsumeError', async () => {
    const consumeError = new Error('consume failed')
    const persistError = new Error('persist failed')
    const errors: unknown[] = []
    const queue = defineConsumeQueue({
      initialItems: ['item'],
      onConsume: () => {
        throw consumeError
      },
      onConsumeError: error => errors.push(error),
      onPersist: items => {
        if (items.length === 0) throw persistError
      }
    }).make()

    queue.pause()

    await expect(queue.flush()).rejects.toBe(persistError)
    expect(errors).toEqual([consumeError])
  })

  it('持久化失败时 enqueue 同步抛错且不接受条目', () => {
    const error = new Error('persist failed')
    const onPersist = vi.fn<() => void>(() => {
      throw error
    })
    const onConsume = vi.fn<() => void>()
    const queue = defineConsumeQueue({ onPersist, onConsume }).make()

    expect(() => queue.enqueue('item')).toThrow(error)
    expect(onConsume).not.toHaveBeenCalled()
  })

  it('拒绝异步 onPersist，避免破坏 persist-before-commit', async () => {
    const queue = defineConsumeQueue({
      // 故意传 async：这里验证的是运行时拒绝，类型层已由 defineConsumeQueue 的签名挡住。
      // eslint-disable-next-line @typescript-eslint/no-misused-promises
      onPersist: async () => {},
      onConsume: vi.fn<() => void>()
    }).make()

    expect(() => queue.enqueue('item')).toThrow(TypeError)
    await expect(queue.flush()).rejects.toThrow(TypeError)
  })

  it('检测 onPersist 重入，避免外部回调与成员提交交错', async () => {
    const holder: { instance?: SingleQueueController<number> } = {}
    const onPersist = () => {
      holder.instance?.enqueue(2)
    }

    const instance = defineConsumeQueue<number>({ onPersist, onConsume: () => {} }).make()
    holder.instance = instance

    expect(() => instance.enqueue(1)).toThrow('onPersist 必须是不可重入的同步提交函数')
    await expect(instance.flush()).rejects.toThrow('onPersist 必须是不可重入的同步提交函数')
  })

  it('onConsume 同步调用自身 flush 时会被明确拒绝且不会死锁', async () => {
    const errors: unknown[] = []
    const holder: { instance?: SingleQueueController<number> } = {}
    const instance = defineConsumeQueue<number>({
      initialItems: [1],
      onConsume: () => holder.instance!.flush(),
      onConsumeError: error => errors.push(error)
    }).make()
    holder.instance = instance

    await afterDispatchTurn()

    expect(errors).toHaveLength(1)
    expect(errors[0]).toEqual(
      expect.objectContaining({
        message: 'onConsume 不能在同步执行期间调用同一队列的 flush()；请在消费者外部触发 flush()。'
      })
    )

    await expect(instance.flush()).resolves.toBeUndefined()
    expect(errors).toHaveLength(1)
  })

  it('onPersist 内调用 flush 会同步失败', () => {
    const holder: { instance?: SingleQueueController<number> } = {}
    const onPersist = () => {
      void holder.instance?.flush()
    }

    const instance = defineConsumeQueue<number>({ onPersist, onConsume: () => {} }).make()
    holder.instance = instance

    expect(() => instance.enqueue(1)).toThrow('onPersist 必须是不可重入的同步提交函数')
  })

  it('onConsume 同步 enqueue 不会在 flush 期间于当前回调返回前重入消费', async () => {
    const events: string[] = []
    const holder: { instance?: SingleQueueController<number> } = {}
    // pause -> enqueue(1) -> resume() 后在同一 tick 调用 flush()：
    // 此时 isInitialDrainPending=false、paused=false、isDraining=false，直接命中 consumerInvocationDepth 守卫。
    const instance = defineConsumeQueue<number>({
      onConsume: item => {
        events.push(`start:${item}`)
        if (item === 1) {
          holder.instance?.enqueue(2)
        }
        events.push(`end:${item}`)
      }
    }).make()
    holder.instance = instance

    instance.pause()
    instance.enqueue(1)
    instance.resume()
    await instance.flush()
    await afterDispatchTurn()

    expect(events).toEqual(['start:1', 'end:1', 'start:2', 'end:2'])
  })
})
