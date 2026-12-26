import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { defineBatchQueue } from '..'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('defineBatchQueue', () => {
  it('result 模式合并同一 microtask 条目并按输入顺序回填结果', async () => {
    const onBatch = vi.fn<(items: readonly number[]) => readonly number[]>(items => items.map(item => item * 2))
    const queue = defineBatchQueue<number, number>({ mode: 'result', onBatch }).make()

    const results = Promise.all([queue.enqueue(1), queue.enqueue(2), queue.enqueue(3)])

    expect(onBatch).not.toHaveBeenCalled()
    expect(await results).toEqual([2, 4, 6])
    expect(onBatch).toHaveBeenCalledTimes(1)
    expect(onBatch).toHaveBeenCalledWith([1, 2, 3])
  })

  it('达到 maxBatchSize 时提前触发，不等待调度窗口', async () => {
    const onBatch = vi.fn<(items: readonly number[]) => readonly number[]>(items => items.map(item => item + 1))
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      schedule: { kind: 'microtask' },
      maxBatchSize: 2,
      onBatch
    }).make()

    const first = queue.enqueue(1)
    expect(onBatch).not.toHaveBeenCalled()
    const second = queue.enqueue(2)

    expect(onBatch).toHaveBeenCalledTimes(1)
    expect(onBatch).toHaveBeenCalledWith([1, 2])
    expect(await Promise.all([first, second])).toEqual([2, 3])

    const third = queue.enqueue(3)
    expect(await third).toBe(4)
    expect(onBatch.mock.calls.map(call => call[0])).toEqual([[1, 2], [3]])
  })

  it('maxBatchSize 为 null 时不在队列层按数量切分', async () => {
    vi.useFakeTimers()
    const onBatch = vi.fn<(items: readonly number[]) => readonly number[]>(items => items.map(item => item))
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      schedule: { kind: 'delay', ms: 50 },
      maxBatchSize: null,
      onBatch
    }).make()

    const results = Promise.all(Array.from({ length: 150 }, (_, index) => queue.enqueue(index)))
    vi.advanceTimersByTime(50)

    expect(await results).toHaveLength(150)
    expect(onBatch).toHaveBeenCalledTimes(1)
    expect(onBatch.mock.calls[0]![0]).toHaveLength(150)
  })

  it('默认 maxBatchSize 为 100', async () => {
    vi.useFakeTimers()
    const onBatch = vi.fn<(items: readonly number[]) => readonly number[]>(items => items.map(item => item))
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      schedule: { kind: 'delay', ms: 50 },
      onBatch
    }).make()

    const results = Promise.all(Array.from({ length: 150 }, (_, index) => queue.enqueue(index)))
    vi.advanceTimersByTime(50)
    await results

    expect(onBatch.mock.calls.map(call => call[0].length)).toEqual([100, 50])
  })

  it('delay 窗口从首条入队开始计时，后续入队不重置窗口', async () => {
    vi.useFakeTimers()
    const onBatch = vi.fn<(items: readonly string[]) => readonly string[]>(items => items.map(item => item))
    const queue = defineBatchQueue<string, string>({
      mode: 'result',
      schedule: { kind: 'delay', ms: 100 },
      onBatch
    }).make()

    const first = queue.enqueue('a')
    vi.advanceTimersByTime(60)
    const second = queue.enqueue('b')
    vi.advanceTimersByTime(39)
    expect(onBatch).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(await Promise.all([first, second])).toEqual(['a', 'b'])
    expect(onBatch).toHaveBeenCalledWith(['a', 'b'])
  })

  it('macrotask 合并同一轮宏任务内的微任务入队', async () => {
    vi.useFakeTimers()
    const onBatch = vi.fn<(items: readonly number[]) => readonly number[]>(items => items.map(item => item))
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      schedule: { kind: 'macrotask' },
      onBatch
    }).make()

    const first = queue.enqueue(1)
    let second!: Promise<number>
    await Promise.resolve().then(() => {
      second = queue.enqueue(2)
    })
    expect(onBatch).not.toHaveBeenCalled()

    vi.advanceTimersByTime(0)
    expect(await Promise.all([first, second])).toEqual([1, 2])
    expect(onBatch).toHaveBeenCalledWith([1, 2])
  })

  it('delay(0) 允许同一调用栈内的条目合并后再触发', async () => {
    vi.useFakeTimers()
    const onBatch = vi.fn<(items: readonly number[]) => readonly number[]>(items => items.map(item => item))
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      schedule: { kind: 'delay', ms: 0 },
      onBatch
    }).make()

    const results = Promise.all([queue.enqueue(1), queue.enqueue(2)])
    expect(onBatch).not.toHaveBeenCalled()

    vi.advanceTimersByTime(0)
    expect(await results).toEqual([1, 2])
    expect(onBatch).toHaveBeenCalledWith([1, 2])
  })

  it('不同 delay 窗口冻结出的 due 组不会在槽位不足时混入同一批', async () => {
    vi.useFakeTimers()
    const batches: string[][] = []
    let releaseFirst!: () => void
    const firstBlocked = new Promise<void>(resolve => {
      releaseFirst = resolve
    })
    const queue = defineBatchQueue<string, string>({
      mode: 'result',
      schedule: { kind: 'delay', ms: 10 },
      maxBatchSize: 3,
      maxInFlight: 1,
      onBatch: async items => {
        batches.push([...items])
        if (items[0] === 'block') await firstBlocked
        return items
      }
    }).make()

    const block = queue.enqueue('block')
    vi.advanceTimersByTime(10)
    await Promise.resolve()

    vi.advanceTimersByTime(10)
    const a = queue.enqueue('a')
    vi.advanceTimersByTime(10)
    const b = queue.enqueue('b')
    vi.advanceTimersByTime(10)

    releaseFirst()
    expect(await Promise.all([block, a, b])).toEqual(['block', 'a', 'b'])
    expect(batches).toEqual([['block'], ['a'], ['b']])
  })

  it('maxInFlight 限制并发批次数，槽位释放后继续派发', async () => {
    const batches: number[][] = []
    const releases: Array<() => void> = []
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      schedule: { kind: 'immediate' },
      maxInFlight: 2,
      onBatch: items => {
        batches.push([...items])
        return new Promise<number[]>(resolve => {
          releases.push(() => resolve([...items]))
        })
      }
    }).make()

    const first = queue.enqueue(1)
    const second = queue.enqueue(2)
    const third = queue.enqueue(3)
    const fourth = queue.enqueue(4)
    expect(batches).toEqual([[1], [2]])

    releases.shift()!()
    await first
    expect(batches).toEqual([[1], [2], [3, 4]])

    releases.shift()!()
    await second
    releases.shift()!()
    await Promise.all([third, fourth])
  })

  it('pause 保留 delay 剩余时间，resume 不会重置 deadline', async () => {
    vi.useFakeTimers()
    const onBatch = vi.fn<(items: readonly number[]) => readonly number[]>(items => items.map(item => item))
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      schedule: { kind: 'delay', ms: 100 },
      onBatch
    }).make()

    const result = queue.enqueue(1)
    vi.advanceTimersByTime(40)
    queue.pause()
    vi.advanceTimersByTime(20)
    queue.resume()

    vi.advanceTimersByTime(39)
    expect(onBatch).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(await result).toBe(1)
  })

  it('pause 后 deadline 已过，resume 立即冻结并派发', () => {
    vi.useFakeTimers()
    const onBatch = vi.fn<(items: readonly number[]) => readonly number[]>(items => items.map(item => item))
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      schedule: { kind: 'delay', ms: 100 },
      onBatch
    }).make()

    void queue.enqueue(1)
    vi.advanceTimersByTime(40)
    queue.pause()
    vi.advanceTimersByTime(200)
    queue.resume()

    expect(onBatch).toHaveBeenCalledWith([1])
  })

  it('flush 忽略 pause 但不会解除 pause，后续条目仍需 resume', async () => {
    vi.useFakeTimers()
    const onBatch = vi.fn<(items: readonly string[]) => void>()
    const queue = defineBatchQueue<string>({
      mode: 'void',
      schedule: { kind: 'delay', ms: 100 },
      onBatch
    }).make()

    queue.pause()
    queue.enqueue('before')
    await queue.flush()
    expect(onBatch).toHaveBeenCalledWith(['before'])

    queue.enqueue('after')
    vi.advanceTimersByTime(100)
    expect(onBatch).toHaveBeenCalledTimes(1)

    queue.resume()
    vi.advanceTimersByTime(100)
    expect(onBatch).toHaveBeenCalledTimes(2)
    expect(onBatch).toHaveBeenLastCalledWith(['after'])
  })

  it('flush 同步快路径在同一调用栈排空全部冻结批次', async () => {
    const onBatch = vi.fn<(items: readonly number[]) => void>()
    const queue = defineBatchQueue<number>({
      mode: 'void',
      schedule: { kind: 'delay', ms: 1000 },
      maxBatchSize: 2,
      onBatch
    }).make()

    queue.pause()
    queue.enqueue(1)
    queue.enqueue(2)
    queue.enqueue(3)
    queue.enqueue(4)
    queue.enqueue(5)

    const flushed = queue.flush()
    expect(onBatch.mock.calls.map(call => call[0])).toEqual([[1, 2], [3, 4], [5]])
    await flushed
  })

  it('flush 等待调用时已接受的异步在途批次', async () => {
    let release!: () => void
    const blocked = new Promise<void>(resolve => {
      release = resolve
    })
    const queue = defineBatchQueue<string, string>({
      mode: 'result',
      schedule: { kind: 'immediate' },
      onBatch: async items => {
        if (items[0] === 'in-flight') await blocked
        return items
      }
    }).make()

    const first = queue.enqueue('in-flight')
    let flushed = false
    const flushPromise = queue.flush().then(() => {
      flushed = true
    })
    await Promise.resolve()
    expect(flushed).toBe(false)

    release()
    await Promise.all([first, flushPromise])
    expect(flushed).toBe(true)
  })

  it('后续 flush 保留既有冻结批次边界，不把新条目并入旧快照', async () => {
    vi.useFakeTimers()
    const batches: string[][] = []
    let releaseFirst!: () => void
    const firstBlocked = new Promise<void>(resolve => {
      releaseFirst = resolve
    })
    const queue = defineBatchQueue<string, string>({
      mode: 'result',
      schedule: { kind: 'delay', ms: 10 },
      maxInFlight: 1,
      onBatch: async items => {
        batches.push([...items])
        if (items[0] === 'block') await firstBlocked
        return items
      }
    }).make()

    const block = queue.enqueue('block')
    vi.advanceTimersByTime(10)
    await Promise.resolve()

    const a = queue.enqueue('a')
    const firstFlush = queue.flush()
    const b = queue.enqueue('b')
    const secondFlush = queue.flush()

    releaseFirst()
    await Promise.all([block, a, b, firstFlush, secondFlush])
    expect(batches).toEqual([['block'], ['a'], ['b']])
  })

  it('onBatchError 中 pause 会阻止非 flush 后继批次', async () => {
    const batches: string[][] = []
    const queue = defineBatchQueue<string>({
      mode: 'void',
      schedule: { kind: 'immediate' },
      maxBatchSize: 1,
      onBatch: items => {
        batches.push([...items])
        throw new Error('boom')
      },
      onBatchError: () => {
        queue.pause()
      }
    }).make()

    queue.pause()
    queue.enqueue('a')
    queue.enqueue('b')
    queue.resume()
    expect(batches).toEqual([['a']])

    queue.resume()
    expect(batches).toEqual([['a'], ['b']])
  })

  it('flushOwned 边界忽略 onBatchError 中的 pause', async () => {
    const batches: string[][] = []
    const queue = defineBatchQueue<string>({
      mode: 'void',
      schedule: { kind: 'delay', ms: 100 },
      maxBatchSize: 1,
      onBatch: items => {
        batches.push([...items])
        throw new Error('boom')
      },
      onBatchError: () => {
        queue.pause()
      }
    }).make()

    queue.pause()
    queue.enqueue('a')
    queue.enqueue('b')
    await queue.flush()
    expect(batches).toEqual([['a'], ['b']])
  })

  it('void 模式吸收同步 onBatchError 抛错与异步 rejection', async () => {
    const observed: unknown[] = []
    const queue = defineBatchQueue<string>({
      mode: 'void',
      schedule: { kind: 'immediate' },
      onBatch: () => Promise.reject(new Error('batch failed')),
      onBatchError: error => {
        observed.push(error)
        throw new Error('observer sync failed')
      }
    }).make()

    queue.enqueue('a')
    await queue.flush()
    await Promise.resolve()
    expect(observed).toHaveLength(1)
  })

  it('void 模式异步 onBatchError rejection 不会变成未处理拒绝', async () => {
    const onBatchError = vi.fn<(error: unknown, items: readonly string[]) => Promise<void>>(() =>
      Promise.reject(new Error('observer background failure'))
    )
    const queue = defineBatchQueue<string>({
      mode: 'void',
      onBatch: () => {
        throw new Error('batch failure')
      },
      onBatchError
    }).make()

    queue.enqueue('a')
    await queue.flush()
    await Promise.resolve()
    expect(onBatchError).toHaveBeenCalledTimes(1)
  })

  it('result 模式整批失败会 reject 每个条目并通知观察器', async () => {
    const error = new Error('sync failure')
    const observed = vi.fn<(error: unknown, items: readonly number[]) => void>()
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      onBatch: () => {
        throw error
      },
      onBatchError: observed
    }).make()

    const first = queue.enqueue(1)
    const second = queue.enqueue(2)
    await expect(first).rejects.toBe(error)
    await expect(second).rejects.toBe(error)
    expect(observed).toHaveBeenCalledWith(error, [1, 2])
  })

  it('result 模式结果长度不匹配时整批 reject', async () => {
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      onBatch: () => [1]
    }).make()

    const first = queue.enqueue(1)
    const second = queue.enqueue(2)
    await expect(first).rejects.toThrow('批量结果数量不匹配')
    await expect(second).rejects.toThrow('批量结果数量不匹配')
  })

  it('result 模式非数组结果整批 reject', async () => {
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      // @ts-expect-error 验证运行时也拒绝错误结果类型
      onBatch: () => 1
    }).make()

    await expect(queue.enqueue(1)).rejects.toThrow('批量结果必须是数组')
  })

  it('onBatch 同步调用同一队列 flush 会被拒绝并作为批次错误结算', async () => {
    const errors: unknown[] = []
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      schedule: { kind: 'immediate' },
      onBatch: items => {
        void queue.flush()
        return items
      },
      onBatchError: error => errors.push(error)
    }).make()

    await expect(queue.enqueue(1)).rejects.toThrow('onBatch 不能在同步执行期间调用同一队列的 flush()')
    expect(errors).toHaveLength(1)
    await expect(queue.flush()).resolves.toBeUndefined()
  })

  it('onBatch 内同步 enqueue 进入后续批次，不污染当前批次', async () => {
    const batches: number[][] = []
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      schedule: { kind: 'microtask' },
      onBatch: items => {
        batches.push([...items])
        if (items.includes(1)) {
          void queue.enqueue(2)
        }
        return items.map(item => item * 10)
      }
    }).make()

    expect(await queue.enqueue(1)).toBe(10)
    await queue.flush()
    expect(batches).toEqual([[1], [2]])
  })

  it('构造时同步校验 mode、批量上限、并发上限与调度参数', () => {
    expect(() =>
      defineBatchQueue({
        // @ts-expect-error 运行时校验非法 mode
        mode: 'unknown',
        onBatch: () => {}
      }).make()
    ).toThrow(TypeError)

    for (const maxBatchSize of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        defineBatchQueue({
          mode: 'void',
          maxBatchSize,
          onBatch: () => {}
        }).make()
      ).toThrow(TypeError)
    }

    for (const maxInFlight of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        defineBatchQueue({
          mode: 'void',
          maxInFlight,
          onBatch: () => {}
        }).make()
      ).toThrow(TypeError)
    }

    expect(() =>
      defineBatchQueue({
        mode: 'void',
        // @ts-expect-error 运行时校验非法 schedule
        schedule: { kind: 'later' },
        onBatch: () => {}
      }).make()
    ).toThrow(new TypeError('未知的批量调度 kind'))

    expect(() =>
      defineBatchQueue({
        mode: 'void',
        // @ts-expect-error schedule 使用 kind 而非 mode
        schedule: { mode: 'microtask' },
        onBatch: () => {}
      }).make()
    ).toThrow(new TypeError('未知的批量调度 kind'))

    for (const ms of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        defineBatchQueue({
          mode: 'void',
          schedule: { kind: 'delay', ms },
          onBatch: () => {}
        }).make()
      ).toThrow(TypeError)
    }
  })

  it('enqueue 的 schedule 覆写在修改缓冲前同步校验', async () => {
    const onBatch = vi.fn<(items: readonly number[]) => readonly number[]>(items => items.map(item => item))
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      schedule: { kind: 'delay', ms: 100 },
      onBatch
    }).make()

    expect(() =>
      queue.enqueue(1, {
        schedule: { kind: 'delay', ms: Number.NaN }
      })
    ).toThrow(TypeError)

    vi.useFakeTimers()
    const result = queue.enqueue(2)
    vi.advanceTimersByTime(100)
    expect(await result).toBe(2)
    expect(onBatch).toHaveBeenCalledWith([2])
  })

  it('空队列 flush 立即 resolve', async () => {
    const queue = defineBatchQueue<number>({ mode: 'void', onBatch: () => {} }).make()
    await expect(queue.flush()).resolves.toBeUndefined()
  })

  it('delay(0) 暂停后跨轮 resume 不会把新旧条目并入旧窗口', async () => {
    vi.useFakeTimers()
    const batches: number[][] = []
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      schedule: { kind: 'delay', ms: 0 },
      onBatch: items => {
        batches.push([...items])
        return items
      }
    }).make()

    queue.pause()
    const first = queue.enqueue(1)
    await Promise.resolve()
    queue.resume()
    const second = queue.enqueue(2)

    vi.advanceTimersByTime(0)
    expect(await Promise.all([first, second])).toEqual([1, 2])
    expect(batches).toEqual([[1], [2]])
  })

  it('delay(0) 暂停期间跨轮入队会冻结旧窗口并开启新窗口', async () => {
    vi.useFakeTimers()
    const batches: number[][] = []
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      schedule: { kind: 'delay', ms: 0 },
      onBatch: items => {
        batches.push([...items])
        return items
      }
    }).make()

    queue.pause()
    const first = queue.enqueue(1)
    await Promise.resolve()
    const second = queue.enqueue(2)
    queue.resume()

    vi.advanceTimersByTime(0)
    expect(await Promise.all([first, second])).toEqual([1, 2])
    expect(batches).toEqual([[1], [2]])
  })

  it('result 模式返回含抛错 getter 的数组时整批 reject 且 flush 不悬挂', async () => {
    const readError = new Error('结果读取失败')
    const observed = vi.fn<(error: unknown, items: readonly number[]) => void>()
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      onBatch: () => {
        const values = [0, 0]
        Object.defineProperty(values, 0, {
          enumerable: true,
          get() {
            throw readError
          }
        })
        return values
      },
      onBatchError: observed
    }).make()

    const first = queue.enqueue(1)
    const second = queue.enqueue(2)
    const flushed = queue.flush()
    await expect(first).rejects.toBe(readError)
    await expect(second).rejects.toBe(readError)
    await expect(flushed).resolves.toBeUndefined()
    expect(observed).toHaveBeenCalledWith(readError, [1, 2])
  })

  it('result 模式返回二次读取 then 抛错的 thenable 时整批 reject 且 flush 不悬挂', async () => {
    const thenError = new Error('then 读取失败')
    const thenKey = ['t', 'h', 'e', 'n'].join('')
    let thenReads = 0
    const observed = vi.fn<(error: unknown, items: readonly number[]) => void>()
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      onBatch: () => {
        const payload = Promise.resolve([1, 2])
        void Object.defineProperty(payload, thenKey, {
          get() {
            thenReads += 1
            if (thenReads === 1) return () => {}
            throw thenError
          }
        })
        return payload as unknown as readonly number[]
      },
      onBatchError: observed
    }).make()

    const first = queue.enqueue(1)
    const second = queue.enqueue(2)
    const flushed = queue.flush()
    await expect(first).rejects.toBe(thenError)
    await expect(second).rejects.toBe(thenError)
    await expect(flushed).resolves.toBeUndefined()
    expect(observed).toHaveBeenCalledWith(thenError, [1, 2])
  })

  it('result 模式结果读取过程中 length 变化时整批 reject 且不会回填 undefined', async () => {
    const createUnstableLength = () => {
      const values = ['a', 'b']
      let lengthReads = 0
      return new Proxy(values, {
        get(target, property, receiver) {
          if (property === 'length') {
            lengthReads += 1
            return lengthReads === 1 ? 2 : 1
          }
          return Reflect.get(target, property, receiver) as unknown
        }
      })
    }
    const createTruncatingGetter = () => {
      const values: string[] = ['a', 'b']
      Object.defineProperty(values, 0, {
        enumerable: true,
        get() {
          values.length = 1
          return 'a'
        }
      })
      return values
    }

    for (const createResult of [createUnstableLength, createTruncatingGetter]) {
      const observed = vi.fn<(error: unknown, items: readonly number[]) => void>()
      const queue = defineBatchQueue<number, number>({
        mode: 'result',
        onBatch: () => createResult() as unknown as readonly number[],
        onBatchError: observed
      }).make()

      const first = queue.enqueue(1)
      const second = queue.enqueue(2)
      const flushed = queue.flush()
      await expect(first).rejects.toThrow('批量结果数量不匹配')
      await expect(second).rejects.toThrow('批量结果数量不匹配')
      await expect(flushed).resolves.toBeUndefined()
      expect(observed).toHaveBeenCalledWith(expect.any(Error), [1, 2])
    }
  })

  it('未暂停时 resume 不会提前触发 delay(0) 窗口', async () => {
    vi.useFakeTimers()
    const onBatch = vi.fn<(items: readonly number[]) => readonly number[]>(items => items)
    const queue = defineBatchQueue<number, number>({
      mode: 'result',
      schedule: { kind: 'delay', ms: 0 },
      onBatch
    }).make()

    const first = queue.enqueue(1)
    await Promise.resolve()
    queue.resume()
    expect(onBatch).not.toHaveBeenCalled()

    vi.advanceTimersByTime(0)
    await expect(first).resolves.toBe(1)
    expect(onBatch).toHaveBeenCalledWith([1])
  })
})
