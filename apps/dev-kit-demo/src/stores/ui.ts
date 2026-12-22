import { createAppShellState } from '@greypan/doc-demo-kit'
import { defineStore } from 'pinia'
import { computed, onScopeDispose, shallowRef } from 'vue'

const MOBILE_MEDIA_QUERY = '(width <= 640px)'

function readInitialMobile(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(MOBILE_MEDIA_QUERY).matches
    : false
}

export const useUiStore = defineStore('ui', () => {
  const shell = createAppShellState({ defaultSidebarWidthPx: '260px' })
  shell.setMobile(readInitialMobile())

  const snapshot = shallowRef(shell.getSnapshot())
  const stopShell = shell.subscribe(() => {
    snapshot.value = shell.getSnapshot()
  })

  let mediaQuery: MediaQueryList | null = null
  let viewportBindings = 0
  const onViewportChange = (event: MediaQueryListEvent) => {
    shell.setMobile(event.matches)
  }

  /**
   * 绑定视口断点监听（主释放路径由根壳 `onScopeDispose(ui.bindViewport())` 持有）。
   * 若运行环境无 `matchMedia`，直接返回空清理函数且不递增计数。
   */
  function bindViewport(): () => void {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
    if (viewportBindings++ === 0) {
      mediaQuery = window.matchMedia(MOBILE_MEDIA_QUERY)
      shell.setMobile(mediaQuery.matches)
      mediaQuery.addEventListener('change', onViewportChange)
    }
    let released = false
    return () => {
      if (released) return
      released = true
      if (viewportBindings > 0 && --viewportBindings === 0) {
        mediaQuery?.removeEventListener('change', onViewportChange)
        mediaQuery = null
      }
    }
  }

  // 兜底清理：仅在显式调用 `disposePinia(pinia)` / `store.$dispose()` 时触发；
  // 常规组件卸载依赖根壳的 `onScopeDispose(ui.bindViewport())`。
  onScopeDispose(() => {
    stopShell()
    mediaQuery?.removeEventListener('change', onViewportChange)
    mediaQuery = null
    viewportBindings = 0
  })

  return {
    mobile: computed(() => snapshot.value.mobile),
    appearance: computed(() => snapshot.value.appearance),
    accent: computed(() => snapshot.value.accent),
    onAccent: computed(() => snapshot.value.onAccent),
    motion: computed(() => snapshot.value.motion),
    sidebarCollapsed: computed(() => snapshot.value.sidebarCollapsed),
    sidebarOpen: computed(() => snapshot.value.sidebarOpen),
    sidebarWidth: computed(() => snapshot.value.sidebarWidth),
    navCollapsed: computed(() => snapshot.value.navCollapsed),
    searchOpen: computed(() => snapshot.value.searchOpen),
    bindViewport,
    setAppearance: (value: unknown) => shell.setAppearance(value),
    setAccent: (value: unknown) => shell.setAccent(value),
    setMotion: (value: unknown) => shell.setMotion(value),
    closeSidebar: () => shell.setSidebarOpen(false),
    setSearchOpen: (open: boolean) => shell.setSearchOpen(open),
    openSearch: () => shell.setSearchOpen(true),
    applyLayoutEvent: (event: Event) => shell.applyLayoutEvent(event)
  }
})
