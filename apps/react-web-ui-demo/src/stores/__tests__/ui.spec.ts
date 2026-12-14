import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { resetUiStore, useUiStore } from '../ui'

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

beforeEach(() => {
  localStorage.clear()
  resetUiStore()
})

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  resetUiStore()
})

describe('useUiStore (react-web-ui-demo)', () => {
  it('resetUiStore 与初始化时同步读取当前视口断点并原子投影快照', () => {
    installMatchMedia(true)
    resetUiStore()

    const state = useUiStore.getState()
    expect(state.mobile).toBe(true)
    expect(state.sidebarWidth).toBe('min(320px, 80vw)')
    expect(state.navCollapsed).toBe(false)
  })

  it('视口变更单次原子通知，不产生 mobile 与派生字段撕裂', () => {
    const mql = installMatchMedia(false)
    resetUiStore()
    const release = useUiStore.getState().bindViewport()

    const observed: Array<{ mobile: boolean; sidebarWidth: string }> = []
    const unsubscribe = useUiStore.subscribe(state => {
      observed.push({ mobile: state.mobile, sidebarWidth: state.sidebarWidth })
    })

    mql.emit(true)
    expect(observed).toEqual([{ mobile: true, sidebarWidth: 'min(320px, 80vw)' }])

    unsubscribe()
    release()
    expect(mql.addEventListener).toHaveBeenCalledTimes(1)
    expect(mql.removeEventListener).toHaveBeenCalledTimes(1)
  })

  it('resetUiStore 后旧 release 闭包不把引用计数减负，后续 bindViewport 正常工作', () => {
    const mql1 = installMatchMedia(false)
    resetUiStore()
    const staleRelease = useUiStore.getState().bindViewport()
    expect(mql1.addEventListener).toHaveBeenCalledTimes(1)

    resetUiStore()
    expect(mql1.removeEventListener).toHaveBeenCalledTimes(1)

    // 模拟旧组件晚于 resetUiStore 卸载
    staleRelease()

    const mql2 = installMatchMedia(false)
    const release2 = useUiStore.getState().bindViewport()
    expect(mql2.addEventListener).toHaveBeenCalledTimes(1)
    mql2.emit(true)
    expect(useUiStore.getState().mobile).toBe(true)

    release2()
    expect(mql2.removeEventListener).toHaveBeenCalledTimes(1)
  })

  it('模拟 StrictMode 双重 bind/release 与幂等重复释放时监听配对正确', () => {
    const mql = installMatchMedia(false)
    resetUiStore()

    // 首次 mount → StrictMode 卸载 → 二次 mount
    const releaseFirst = useUiStore.getState().bindViewport()
    expect(mql.addEventListener).toHaveBeenCalledTimes(1)
    releaseFirst()
    releaseFirst() // 幂等：重复释放不把计数减负
    expect(mql.removeEventListener).toHaveBeenCalledTimes(1)

    // 并行双绑定（多处订阅）
    const releaseA = useUiStore.getState().bindViewport()
    const releaseB = useUiStore.getState().bindViewport()
    expect(mql.addEventListener).toHaveBeenCalledTimes(2)
    releaseA()
    expect(mql.removeEventListener).toHaveBeenCalledTimes(1)
    mql.emit(true)
    expect(useUiStore.getState().mobile).toBe(true)
    releaseB()
    expect(mql.removeEventListener).toHaveBeenCalledTimes(2)
  })

  it('openSearch / setSearchOpen 驱动跨组件搜索开关状态', () => {
    expect(useUiStore.getState().searchOpen).toBe(false)
    useUiStore.getState().openSearch()
    expect(useUiStore.getState().searchOpen).toBe(true)
    useUiStore.getState().setSearchOpen(false)
    expect(useUiStore.getState().searchOpen).toBe(false)
  })
})
