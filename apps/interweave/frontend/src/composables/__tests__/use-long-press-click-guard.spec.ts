import { fromPartial } from '@total-typescript/shoehorn'
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { useLongPressClickGuard } from '../use-long-press-click-guard'

function pointerEvent(overrides: { button?: number; clientX?: number; clientY?: number; timeStamp?: number } = {}) {
  return fromPartial<PointerEvent>({
    button: overrides.button ?? 0,
    clientX: overrides.clientX ?? 100,
    clientY: overrides.clientY ?? 100,
    timeStamp: overrides.timeStamp ?? 0
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useLongPressClickGuard', () => {
  it('优先使用 PointerEvent.timeStamp 计算真实手势时长，主线程卡顿时不误吞短按 click', () => {
    let clock = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => clock)

    const guard = useLongPressClickGuard()
    guard.onPointerDown(pointerEvent({ timeStamp: 1000 }))
    clock = 1450
    guard.onPointerUp(pointerEvent({ timeStamp: 1080 }))

    expect(guard.consumeSuppressedClick()).toBe(false)
  })

  it('真实长按超过阈值时抑制随后派发的 click', () => {
    const guard = useLongPressClickGuard()
    guard.onPointerDown(pointerEvent({ timeStamp: 1000 }))
    guard.onPointerUp(pointerEvent({ timeStamp: 1700 }))

    expect(guard.consumeSuppressedClick()).toBe(true)
    expect(guard.consumeSuppressedClick()).toBe(false)
  })

  it('短按但位移超过拖动阈值时仍抑制随后派发的 click', () => {
    const guard = useLongPressClickGuard()
    guard.onPointerDown(pointerEvent({ clientX: 100, clientY: 100, timeStamp: 1000 }))
    guard.onPointerMove(pointerEvent({ clientX: 112, clientY: 100, timeStamp: 1040 }))
    guard.onPointerUp(pointerEvent({ clientX: 112, clientY: 100, timeStamp: 1060 }))

    expect(guard.consumeSuppressedClick()).toBe(true)
  })

  it('事件缺少有效 timeStamp 时回退到 performance.now() 判定长按', () => {
    let clock = 2000
    vi.spyOn(performance, 'now').mockImplementation(() => clock)

    const guard = useLongPressClickGuard()
    guard.onPointerDown(pointerEvent({ timeStamp: 0 }))
    clock = 2300
    guard.onPointerUp(pointerEvent({ timeStamp: 0 }))

    expect(guard.consumeSuppressedClick()).toBe(true)
  })

  it('pointerup 时间戳倒挂小于 pointerdown 时回退到 performance.now() 判定', () => {
    let clock = 2000
    vi.spyOn(performance, 'now').mockImplementation(() => clock)

    const guard = useLongPressClickGuard()
    guard.onPointerDown(pointerEvent({ timeStamp: 1000 }))
    clock = 2300
    guard.onPointerUp(pointerEvent({ timeStamp: 500 }))

    expect(guard.consumeSuppressedClick()).toBe(true)
  })

  it('仅单侧事件带有有效 timeStamp 时同样回退到 performance.now() 判定', () => {
    let clock = 3000
    vi.spyOn(performance, 'now').mockImplementation(() => clock)

    const guard = useLongPressClickGuard()
    guard.onPointerDown(pointerEvent({ timeStamp: 1000 }))
    clock = 3300
    guard.onPointerUp(pointerEvent({ timeStamp: 0 }))
    expect(guard.consumeSuppressedClick()).toBe(true)

    clock = 4000
    guard.onPointerDown(pointerEvent({ timeStamp: 0 }))
    clock = 4300
    guard.onPointerUp(pointerEvent({ timeStamp: 1080 }))
    expect(guard.consumeSuppressedClick()).toBe(true)
  })
})
