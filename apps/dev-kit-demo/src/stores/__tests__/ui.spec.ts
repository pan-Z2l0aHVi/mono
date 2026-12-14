import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, disposePinia, setActivePinia, type Pinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { useUiStore } from '../ui'

interface MockMediaQuery {
  matches: boolean
  addEventListener: ReturnType<typeof vi.fn>
  removeEventListener: ReturnType<typeof vi.fn>
  emit: (matches: boolean) => void
}

type MediaListener = (event: MediaQueryListEvent) => void

function installMatchMedia(initialMatches: boolean): MockMediaQuery {
  const listeners = new Set<MediaListener>()
  const mql: MockMediaQuery = {
    matches: initialMatches,
    addEventListener: vi.fn<(_type: string, listener: MediaListener) => void>((_type, listener) => {
      listeners.add(listener)
    }),
    removeEventListener: vi.fn<(_type: string, listener: MediaListener) => void>((_type, listener) => {
      listeners.delete(listener)
    }),
    emit(next: boolean) {
      mql.matches = next
      for (const listener of listeners) {
        listener(fromPartial({ matches: next }))
      }
    }
  }
  vi.stubGlobal(
    'matchMedia',
    vi.fn<() => MockMediaQuery>(() => mql)
  )
  return mql
}

let activePinia: Pinia | null = null

beforeEach(() => {
  localStorage.clear()
  activePinia = createPinia()
  setActivePinia(activePinia)
})

afterEach(() => {
  if (activePinia) {
    disposePinia(activePinia)
    activePinia = null
  }
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('useUiStore (dev-kit-demo)', () => {
  it('初始化时同步读取当前视口断点，并通过单一 shell 快照投影派生状态', () => {
    installMatchMedia(true)
    const ui = useUiStore()
    expect(ui.mobile).toBe(true)
    expect(ui.sidebarWidth).toBe('min(320px, 80vw)')
    expect(ui.navCollapsed).toBe(false)
  })

  it('bindViewport 监听视口变化并在释放或 disposePinia 时与 addEventListener 严格配对清理', () => {
    const mql = installMatchMedia(false)
    const ui = useUiStore()
    const releaseA = ui.bindViewport()
    const releaseB = ui.bindViewport()
    expect(mql.addEventListener).toHaveBeenCalledTimes(1)

    mql.emit(true)
    expect(ui.mobile).toBe(true)

    releaseA()
    releaseA() // 幂等：重复释放不提前解绑
    expect(mql.removeEventListener).toHaveBeenCalledTimes(0)

    releaseB()
    expect(mql.removeEventListener).toHaveBeenCalledTimes(1)
  })

  it('未显式 release 时，disposePinia 兜底清理视口监听器', () => {
    const mql = installMatchMedia(false)
    const ui = useUiStore()
    ui.bindViewport()
    expect(mql.addEventListener).toHaveBeenCalledTimes(1)

    disposePinia(activePinia!)
    activePinia = null
    expect(mql.removeEventListener).toHaveBeenCalledTimes(1)
  })

  it('openSearch / setSearchOpen 驱动跨组件搜索开关状态', () => {
    installMatchMedia(false)
    const ui = useUiStore()
    expect(ui.searchOpen).toBe(false)
    ui.openSearch()
    expect(ui.searchOpen).toBe(true)
    ui.setSearchOpen(false)
    expect(ui.searchOpen).toBe(false)
  })
})
