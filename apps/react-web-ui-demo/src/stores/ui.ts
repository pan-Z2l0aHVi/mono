import { createAppShellState, type AppShellState, type AppShellStateSnapshot } from '@greypan/doc-demo-kit'
import { create } from 'zustand'

const MOBILE_MEDIA_QUERY = '(width <= 640px)'

function readInitialMobile(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(MOBILE_MEDIA_QUERY).matches
    : false
}

export interface UiStore extends AppShellStateSnapshot {
  /** 根壳在 `useLayoutEffect` 中调用并返回清理函数。 */
  bindViewport: () => () => void
  setAppearance: (value: unknown) => void
  setMotion: (value: unknown) => void
  setAccent: (value: unknown) => void
  closeSidebar: () => void
  setSearchOpen: (open: boolean) => void
  openSearch: () => void
  applyLayoutEvent: (event: Event) => void
}

let shell: AppShellState = createInitializedShell()
let unsubscribeShell: (() => void) | null = null
let mediaQuery: MediaQueryList | null = null
let viewportBindings = 0
let viewportEpoch = 0

function createInitializedShell(): AppShellState {
  const next = createAppShellState()
  next.setMobile(readInitialMobile())
  return next
}

const onViewportChange = (event: MediaQueryListEvent) => {
  shell.setMobile(event.matches)
}

function subscribeShell(set: (partial: Partial<UiStore>) => void) {
  unsubscribeShell?.()
  unsubscribeShell = shell.subscribe(() => {
    set(shell.getSnapshot())
  })
}

export const useUiStore = create<UiStore>()(set => {
  subscribeShell(set)

  return {
    ...shell.getSnapshot(),

    bindViewport() {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
      const epoch = viewportEpoch
      if (viewportBindings++ === 0) {
        mediaQuery = window.matchMedia(MOBILE_MEDIA_QUERY)
        shell.setMobile(mediaQuery.matches)
        mediaQuery.addEventListener('change', onViewportChange)
      }
      let released = false
      return () => {
        if (released || epoch !== viewportEpoch) return
        released = true
        if (viewportBindings > 0 && --viewportBindings === 0) {
          mediaQuery?.removeEventListener('change', onViewportChange)
          mediaQuery = null
        }
      }
    },

    setAppearance: value => shell.setAppearance(value),
    setMotion: value => shell.setMotion(value),
    setAccent: value => shell.setAccent(value),
    closeSidebar: () => shell.setSidebarOpen(false),
    setSearchOpen: open => shell.setSearchOpen(open),
    openSearch: () => shell.setSearchOpen(true),
    applyLayoutEvent: event => shell.applyLayoutEvent(event)
  }
})

/**
 * 仅供测试重置：递增世代号使旧清理闭包失效、精准卸载监听并基于当前 `localStorage` 与视口重建 `shell`。
 * 须由消费 `useUiStore` / `Root` 的 spec 在 `cleanup()`、`localStorage` 清理及视口归位之后调用；
 * 禁止在全局 `act-setup.ts` / `setup.ts` 顶层静态导入，避免 ESM 提升早于环境 patch 求值与污染无关单测。
 */
export function resetUiStore(): void {
  viewportEpoch++
  mediaQuery?.removeEventListener('change', onViewportChange)
  mediaQuery = null
  viewportBindings = 0
  unsubscribeShell?.()
  unsubscribeShell = null
  shell = createInitializedShell()
  subscribeShell(partial => useUiStore.setState(partial))
  useUiStore.setState(shell.getSnapshot())
}
