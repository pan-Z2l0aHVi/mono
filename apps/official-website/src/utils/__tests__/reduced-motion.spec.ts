import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { isReducedMotionPreferred, subscribeReducedMotion } from '../reduced-motion'

interface MockMatchMedia {
  matches: boolean
  setMatches: (next: boolean) => void
  listenerCount: () => number
}

function installMockMatchMedia(initialMatches = false): MockMatchMedia {
  let matches = initialMatches
  const listeners = new Set<() => void>()

  const mql = {
    get matches() {
      return matches
    },
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: vi.fn<(type: string, cb: () => void) => void>((type, cb) => {
      if (type === 'change') listeners.add(cb)
    }),
    removeEventListener: vi.fn<(type: string, cb: () => void) => void>((type, cb) => {
      if (type === 'change') listeners.delete(cb)
    })
  }

  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => mql)
  )

  return {
    get matches() {
      return matches
    },
    setMatches(next: boolean) {
      matches = next
      for (const cb of listeners) cb()
    },
    listenerCount() {
      return listeners.size
    }
  }
}

describe('reduced-motion helpers', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('defaults to true when matchMedia is unavailable', () => {
    vi.stubGlobal('matchMedia', undefined)
    expect(isReducedMotionPreferred()).toBe(true)
  })

  it('returns true when matchMedia reports reduced motion and notifies on changes', () => {
    const mock = installMockMatchMedia(false)
    const onChange = vi.fn<(reduced: boolean) => void>()
    const unsubscribe = subscribeReducedMotion(onChange)

    expect(isReducedMotionPreferred()).toBe(false)

    mock.setMatches(true)
    expect(isReducedMotionPreferred()).toBe(true)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenLastCalledWith(true)

    // Duplicate state should not re-notify
    mock.setMatches(true)
    expect(onChange).toHaveBeenCalledTimes(1)

    mock.setMatches(false)
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenLastCalledWith(false)

    unsubscribe()
    expect(mock.listenerCount()).toBe(0)
  })

  it('prefers the nearest <web-ui-theme> ancestor over document fallback', () => {
    installMockMatchMedia(false)

    const outer = document.createElement('web-ui-theme')
    outer.setAttribute('motion', 'reduced')
    const inner = document.createElement('web-ui-theme')
    inner.setAttribute('motion', 'full')
    const child = document.createElement('div')
    inner.appendChild(child)
    outer.appendChild(inner)
    document.body.appendChild(outer)

    expect(isReducedMotionPreferred(child)).toBe(false)
    expect(isReducedMotionPreferred(outer)).toBe(true)
    // Without a target element, falls back to document-wide query
    expect(isReducedMotionPreferred()).toBe(true)
  })

  it('fires onChange dynamically when web-ui-theme motion attribute toggles via MutationObserver', async () => {
    installMockMatchMedia(false)

    const host = document.createElement('web-ui-theme')
    const target = document.createElement('div')
    host.appendChild(target)
    document.body.appendChild(host)

    const onChange = vi.fn<(reduced: boolean) => void>()
    const unsubscribe = subscribeReducedMotion(onChange, target)

    host.setAttribute('motion', 'reduced')
    await Promise.resolve()
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenLastCalledWith(true)

    // Setting an unrelated value or same reduced state should not duplicate
    host.setAttribute('motion', 'reduced')
    await Promise.resolve()
    expect(onChange).toHaveBeenCalledTimes(1)

    host.removeAttribute('motion')
    await Promise.resolve()
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenLastCalledWith(false)

    unsubscribe()
    host.setAttribute('motion', 'reduced')
    await Promise.resolve()
    expect(onChange).toHaveBeenCalledTimes(2)
  })
})
