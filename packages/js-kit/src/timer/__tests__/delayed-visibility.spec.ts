import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { createDelayedVisibility } from '../delayed-visibility'

describe('createDelayedVisibility', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('stays hidden within showDelay and keeps visible for at least minVisible', () => {
    const v = createDelayedVisibility()
    v.start('req-1')
    vi.advanceTimersByTime(249)
    expect(v.getSnapshot().visible).toBe(false)
    v.done('req-1')
    vi.advanceTimersByTime(500)
    expect(v.getSnapshot().visible).toBe(false)

    v.start('req-2')
    vi.advanceTimersByTime(250)
    expect(v.getSnapshot().visible).toBe(true)
    v.done('req-2')
    vi.advanceTimersByTime(299)
    expect(v.getSnapshot().visible).toBe(true)
    vi.advanceTimersByTime(1)
    expect(v.getSnapshot().visible).toBe(false)
    v.dispose()
  })

  it('ignores stale taskId completions and stays visible when re-entering during minVisible', () => {
    const v = createDelayedVisibility({ showDelay: 100, minVisible: 200 })
    v.start(1)
    vi.advanceTimersByTime(100)
    expect(v.getSnapshot()).toEqual({ phase: 'pending', visible: true })

    v.done(1)
    vi.advanceTimersByTime(100)
    expect(v.getSnapshot()).toEqual({ phase: 'done', visible: true })

    v.start(2)
    expect(v.getSnapshot()).toEqual({ phase: 'pending', visible: true })
    v.done(1)
    expect(v.getSnapshot()).toEqual({ phase: 'pending', visible: true })
    v.fail(1)
    expect(v.getSnapshot()).toEqual({ phase: 'pending', visible: true })

    v.fail(2)
    expect(v.getSnapshot()).toEqual({ phase: 'error', visible: false })
    v.dispose()
  })

  it('falls back to defaults for negative or non-finite delays', () => {
    const v = createDelayedVisibility({ showDelay: -1, minVisible: Number.NaN })
    v.start('a')
    vi.advanceTimersByTime(249)
    expect(v.getSnapshot().visible).toBe(false)
    vi.advanceTimersByTime(1)
    expect(v.getSnapshot().visible).toBe(true)
    v.done('a')
    vi.advanceTimersByTime(299)
    expect(v.getSnapshot().visible).toBe(true)
    vi.advanceTimersByTime(1)
    expect(v.getSnapshot().visible).toBe(false)
    v.dispose()
  })

  it('clears pending timers and turns subsequent calls into safe no-ops on dispose', () => {
    const listener = vi.fn<() => void>()
    const v = createDelayedVisibility()
    v.subscribe(listener)
    v.start('t1')
    listener.mockClear()

    v.dispose()
    v.dispose()
    vi.advanceTimersByTime(1000)
    expect(listener).not.toHaveBeenCalled()
    expect(v.getSnapshot().visible).toBe(false)

    const unsubscribe = v.subscribe(listener)
    expect(typeof unsubscribe).toBe('function')
    unsubscribe()
    v.start('t2')
    vi.advanceTimersByTime(1000)
    expect(listener).not.toHaveBeenCalled()
  })

  it('clears pending hideTimer when disposed during minVisible hold', () => {
    const listener = vi.fn<() => void>()
    const v = createDelayedVisibility({ showDelay: 100, minVisible: 300 })
    v.subscribe(listener)
    v.start('h1')
    vi.advanceTimersByTime(100)
    expect(v.getSnapshot()).toEqual({ phase: 'pending', visible: true })

    v.done('h1')
    expect(v.getSnapshot()).toEqual({ phase: 'done', visible: true })
    listener.mockClear()

    v.dispose()
    vi.advanceTimersByTime(1000)
    expect(listener).not.toHaveBeenCalled()
    expect(v.getSnapshot()).toEqual({ phase: 'done', visible: true })
  })
})
