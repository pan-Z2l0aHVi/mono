import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope } from 'vue'

import { useSettingsStore } from '@/stores/settings'

import { useReducedMotion } from '../use-reduced-motion'

function createMockMediaQuery(initialMatches: boolean) {
  let matches = initialMatches
  const listeners = new Set<(event: MediaQueryListEvent) => void>()
  const addEventListener = vi.fn<(type: string, listener: EventListenerOrEventListenerObject) => void>(
    (type, listener) => {
      if (type === 'change' && typeof listener === 'function') {
        listeners.add(listener as (event: MediaQueryListEvent) => void)
      }
    }
  )
  const removeEventListener = vi.fn<(type: string, listener: EventListenerOrEventListenerObject) => void>(
    (type, listener) => {
      if (type === 'change' && typeof listener === 'function') {
        listeners.delete(listener as (event: MediaQueryListEvent) => void)
      }
    }
  )
  const mql = fromAny<MediaQueryList, unknown>({
    get matches() {
      return matches
    },
    media: '(prefers-reduced-motion: reduce)',
    addEventListener,
    removeEventListener
  })

  function emit(next: boolean) {
    matches = next
    const event = fromPartial<MediaQueryListEvent>({ matches: next, media: mql.media })
    for (const listener of listeners) listener(event)
  }

  return { mql, emit, addEventListener, removeEventListener }
}

describe('useReducedMotion', () => {
  const originalMatchMedia = window.matchMedia

  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: originalMatchMedia
    })
  })

  it('合并应用内 reducedMotion 与系统 prefers-reduced-motion 偏好并实时响应变更', () => {
    const mock = createMockMediaQuery(false)
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn<() => MediaQueryList>(() => mock.mql)
    })

    const settings = useSettingsStore()
    const scope = effectScope()
    try {
      const reduced = scope.run(() => useReducedMotion())!

      expect(reduced.value).toBe(false)

      settings.applySnapshot({ ...settings.snapshot, reducedMotion: true })
      expect(reduced.value).toBe(true)

      settings.applySnapshot({ ...settings.snapshot, reducedMotion: false })
      expect(reduced.value).toBe(false)

      mock.emit(true)
      expect(reduced.value).toBe(true)

      mock.emit(false)
      expect(reduced.value).toBe(false)
    } finally {
      scope.stop()
    }
    expect(mock.removeEventListener).toHaveBeenCalledTimes(1)
  })

  it('挂载时系统已启用 prefers-reduced-motion 时初始返回 true', () => {
    const mock = createMockMediaQuery(true)
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn<() => MediaQueryList>(() => mock.mql)
    })

    const scope = effectScope()
    try {
      const reduced = scope.run(() => useReducedMotion())!
      expect(reduced.value).toBe(true)
    } finally {
      scope.stop()
    }
  })
})
