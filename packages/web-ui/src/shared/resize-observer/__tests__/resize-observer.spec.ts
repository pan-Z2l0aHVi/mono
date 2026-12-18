import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { observeInlineSize, observeResize } from '..'

interface FakeObserverInstance extends ResizeObserver {
  readonly callback: ResizeObserverCallback
  readonly observed: Map<Element, ResizeObserverOptions | undefined>
  readonly unobserved: Element[]
}

function installFakeResizeObserver() {
  const instances: FakeObserverInstance[] = []

  class FakeResizeObserver implements ResizeObserver {
    readonly observed = new Map<Element, ResizeObserverOptions | undefined>()
    readonly unobserved: Element[] = []
    readonly callback: ResizeObserverCallback

    constructor(callback: ResizeObserverCallback) {
      this.callback = callback
      instances.push(this)
    }

    observe(target: Element, options?: ResizeObserverOptions) {
      this.observed.set(target, options)
    }

    unobserve(target: Element) {
      this.observed.delete(target)
      this.unobserved.push(target)
    }

    disconnect() {
      this.observed.clear()
    }
  }

  vi.stubGlobal('ResizeObserver', FakeResizeObserver)

  return {
    instances,
    emit(instance: FakeObserverInstance, target: Element, width: number, height = 0) {
      const entry = fromPartial<ResizeObserverEntry>({
        target,
        contentRect: { width, height, x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, toJSON: () => ({}) },
        borderBoxSize: [],
        contentBoxSize: [],
        devicePixelContentBoxSize: []
      })
      instance.callback([entry], instance)
    }
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('shared/resize-observer', () => {
  it('按 box 分池并共享同一个 ResizeObserver 实例', () => {
    const fake = installFakeResizeObserver()
    const a = document.createElement('div')
    const b = document.createElement('div')

    const stopA = observeResize(a, () => {})
    const stopB = observeResize(b, () => {}, { box: 'content-box' })
    const stopBorder = observeResize(a, () => {}, { box: 'border-box' })

    expect(fake.instances).toHaveLength(2)
    expect(fake.instances[0]!.observed.get(a)).toEqual({ box: 'content-box' })
    expect(fake.instances[0]!.observed.get(b)).toEqual({ box: 'content-box' })
    expect(fake.instances[1]!.observed.get(a)).toEqual({ box: 'border-box' })

    stopA()
    stopB()
    stopBorder()
  })

  it('同元素多订阅方共享观察，迟到订阅方通过 lastEntries 收到首帧且仅末个退订时 unobserve', async () => {
    const fake = installFakeResizeObserver()
    const el = document.createElement('div')
    const firstWidths: number[] = []
    const secondWidths: number[] = []

    const stop1 = observeResize(el, entry => firstWidths.push(entry.contentRect.width))
    const pool = fake.instances[0]!
    fake.emit(pool, el, 180)
    expect(firstWidths).toEqual([180])

    const stop2 = observeResize(el, entry => secondWidths.push(entry.contentRect.width))
    expect(pool.observed.size).toBe(1)

    await Promise.resolve()
    expect(secondWidths).toEqual([180])

    stop1()
    expect(pool.unobserved).toEqual([])

    fake.emit(pool, el, 240)
    expect(firstWidths).toEqual([180])
    expect(secondWidths).toEqual([180, 240])

    stop2()
    expect(pool.unobserved).toEqual([el])
  })

  it('单个订阅方抛错不影响同元素其余订阅方', () => {
    const fake = installFakeResizeObserver()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const el = document.createElement('div')
    const received: number[] = []

    const stopBad = observeResize(el, () => {
      throw new Error('boom')
    })
    const stopGood = observeResize(el, entry => received.push(entry.contentRect.width))

    fake.emit(fake.instances[0]!, el, 320)
    expect(received).toEqual([320])

    stopBad()
    stopGood()
  })

  it('observeInlineSize 对相同宽度去重且首值 0 正常派发', () => {
    const fake = installFakeResizeObserver()
    const el = document.createElement('div')
    const widths: number[] = []

    const stop = observeInlineSize(el, width => widths.push(width))
    const pool = fake.instances[0]!

    fake.emit(pool, el, 0)
    fake.emit(pool, el, 0)
    fake.emit(pool, el, 120)
    fake.emit(pool, el, 120)
    fake.emit(pool, el, 90)

    expect(widths).toEqual([0, 120, 90])
    stop()
  })
})
