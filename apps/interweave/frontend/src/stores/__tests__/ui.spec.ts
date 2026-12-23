// @vitest-environment jsdom
import { defineLocal } from '@greypan/browser-kit'
import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, disposePinia, setActivePinia, type Pinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  clampSidebarWidth,
  LAYOUT_STORAGE_NAMESPACE,
  MOBILE_SIDEBAR_WIDTH,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  useUiStore
} from '../ui'

const storage = defineLocal(LAYOUT_STORAGE_NAMESPACE)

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
        listener(fromPartial<MediaQueryListEvent>({ matches: next }))
      }
    }
  }
  vi.stubGlobal(
    'matchMedia',
    vi.fn<() => MockMediaQuery>(() => mql)
  )
  return mql
}

describe('useUiStore', () => {
  let activePinia: Pinia | null = null

  function resetPinia() {
    if (activePinia) disposePinia(activePinia)
    activePinia = createPinia()
    setActivePinia(activePinia)
  }

  beforeEach(() => {
    localStorage.clear()
    resetPinia()
  })

  afterEach(() => {
    if (activePinia) {
      disposePinia(activePinia)
      activePinia = null
    }
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('首次启动无持久化数据时使用默认值', () => {
    const ui = useUiStore()

    expect(ui.mobile).toBe(false)
    expect(ui.sidebarCollapsed).toBe(false)
    expect(ui.sidebarOpen).toBe(false)
    expect(ui.sidebarWidth).toBe(`${SIDEBAR_DEFAULT_WIDTH}px`)
    expect(ui.navCollapsed).toBe(false)
    expect(ui.libraryFilterOpen).toBe(false)
    expect(ui.galleryFilterOpen).toBe(false)
  })

  it('四项持久化布局状态变更后写入独立 key，重新初始化 store 时完整恢复', () => {
    const first = useUiStore()
    first.setSidebarCollapsed(true)
    first.setSidebarWidth('288px')
    first.setLibraryFilterOpen(true)
    first.setGalleryFilterOpen(true)

    expect(storage.get('sidebarCollapsed')).toBe(true)
    expect(storage.get('sidebarWidth')).toBe(288)
    expect(storage.get('libraryFilterOpen')).toBe(true)
    expect(storage.get('galleryFilterOpen')).toBe(true)

    // 模拟应用重启：新建 Pinia 实例重新读取 localStorage。
    resetPinia()
    const restored = useUiStore()
    expect(restored.sidebarCollapsed).toBe(true)
    expect(restored.sidebarWidth).toBe('288px')
    expect(restored.libraryFilterOpen).toBe(true)
    expect(restored.galleryFilterOpen).toBe(true)
  })

  it('命令式 toggle action 同步翻转并持久化状态', () => {
    const ui = useUiStore()

    ui.toggleSidebarCollapsed()
    ui.toggleLibraryFilterOpen()
    ui.toggleGalleryFilterOpen()
    expect(ui.sidebarCollapsed).toBe(true)
    expect(ui.libraryFilterOpen).toBe(true)
    expect(ui.galleryFilterOpen).toBe(true)
    expect(storage.get('sidebarCollapsed')).toBe(true)
    expect(storage.get('libraryFilterOpen')).toBe(true)
    expect(storage.get('galleryFilterOpen')).toBe(true)

    ui.toggleSidebarCollapsed()
    ui.toggleLibraryFilterOpen()
    ui.toggleGalleryFilterOpen()
    expect(ui.sidebarCollapsed).toBe(false)
    expect(ui.libraryFilterOpen).toBe(false)
    expect(ui.galleryFilterOpen).toBe(false)
    expect(storage.get('sidebarCollapsed')).toBe(false)
    expect(storage.get('libraryFilterOpen')).toBe(false)
    expect(storage.get('galleryFilterOpen')).toBe(false)
  })

  it('侧边栏宽度按整数收敛并钳位到合法区间', () => {
    expect(clampSidebarWidth(120)).toBe(SIDEBAR_MIN_WIDTH)
    expect(clampSidebarWidth(480)).toBe(SIDEBAR_MAX_WIDTH)
    expect(clampSidebarWidth('275.6px')).toBe(276)
    expect(clampSidebarWidth(0)).toBe(SIDEBAR_DEFAULT_WIDTH)
    expect(clampSidebarWidth(-20)).toBe(SIDEBAR_DEFAULT_WIDTH)
    expect(clampSidebarWidth('not-a-number')).toBe(SIDEBAR_DEFAULT_WIDTH)

    const ui = useUiStore()
    ui.setSidebarWidth(999)
    expect(ui.sidebarWidth).toBe(`${SIDEBAR_MAX_WIDTH}px`)
    expect(storage.get('sidebarWidth')).toBe(SIDEBAR_MAX_WIDTH)

    ui.setSidebarWidth(80)
    expect(ui.sidebarWidth).toBe(`${SIDEBAR_MIN_WIDTH}px`)
    expect(storage.get('sidebarWidth')).toBe(SIDEBAR_MIN_WIDTH)
  })

  it('存储内容损坏或类型不合法时单字段安全回落默认值，不影响其余字段', () => {
    localStorage.setItem(`${LAYOUT_STORAGE_NAMESPACE}:sidebarCollapsed`, 'not-json')
    localStorage.setItem(`${LAYOUT_STORAGE_NAMESPACE}:sidebarWidth`, JSON.stringify({ m: '_pkg', v: 'bad' }))
    storage.set('libraryFilterOpen', true)

    const ui = useUiStore()
    expect(ui.sidebarCollapsed).toBe(false)
    expect(ui.sidebarWidth).toBe(`${SIDEBAR_DEFAULT_WIDTH}px`)
    expect(ui.libraryFilterOpen).toBe(true)
  })

  it('存储的侧边栏宽度越界时在初始化阶段自动钳位', () => {
    storage.set('sidebarWidth', 500)
    resetPinia()
    expect(useUiStore().sidebarWidth).toBe(`${SIDEBAR_MAX_WIDTH}px`)

    storage.set('sidebarWidth', 90)
    resetPinia()
    expect(useUiStore().sidebarWidth).toBe(`${SIDEBAR_MIN_WIDTH}px`)
  })

  it('bindViewport 同步视口断点、派生移动端宽度与 navCollapsed，并按视口分支 toggleSidebar', () => {
    const mql = installMatchMedia(false)
    resetPinia()
    const ui = useUiStore()
    const release = ui.bindViewport()
    expect(mql.addEventListener).toHaveBeenCalledTimes(1)

    // 桌面端 toggleSidebar 切折叠态
    ui.toggleSidebar()
    expect(ui.sidebarCollapsed).toBe(true)
    expect(ui.navCollapsed).toBe(true)
    expect(ui.sidebarOpen).toBe(false)

    // 切到移动端：drawer 宽度生效且 navCollapsed 恒为 false，toggleSidebar 切抽屉开关
    mql.emit(true)
    expect(ui.mobile).toBe(true)
    expect(ui.sidebarWidth).toBe(MOBILE_SIDEBAR_WIDTH)
    expect(ui.navCollapsed).toBe(false)

    ui.toggleSidebar()
    expect(ui.sidebarOpen).toBe(true)
    ui.closeSidebar()
    expect(ui.sidebarOpen).toBe(false)

    release()
    expect(mql.removeEventListener).toHaveBeenCalledTimes(1)
  })

  it('未显式 release 时，disposePinia 兜底清理视口监听器', () => {
    const mql = installMatchMedia(false)
    resetPinia()
    const ui = useUiStore()
    ui.bindViewport()
    expect(mql.addEventListener).toHaveBeenCalledTimes(1)

    disposePinia(activePinia!)
    activePinia = null
    expect(mql.removeEventListener).toHaveBeenCalledTimes(1)
  })
})
