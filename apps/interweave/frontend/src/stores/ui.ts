/**
 * 应用壳级 UI 状态与持久化视图记忆。
 *
 * - 持久化视图记忆（侧边栏桌面折叠态、桌面宽度、资源库筛选排序面板展开态）沿用
 *   `interweave:layout` 命名空间经 `@greypan/browser-kit` 同步落盘，与 Go 侧
 *   `backend/settings`（显式应用设置）分治，保持首帧零闪烁；
 * - 壳级瞬态 UI 状态（视口 `mobile` 断点、移动端抽屉 `sidebarOpen` 及派生 `sidebarWidth` /
 *   `navCollapsed`）统一由此 store 持有，所有状态只读暴露，外部仅通过 actions 修改；
 * - `libraryFilterOpen` 因持久化与顶部原生菜单命令式切换而作为历史例外保留在此处，
 *   其余页面级筛选面板与单组件局部弹窗（如 `settingsOpen`、`fileMovedOpen`）不写入本 store。
 */
import { defineLocal } from '@greypan/browser-kit'
import { defineStore } from 'pinia'
import { computed, onScopeDispose, readonly, ref } from 'vue'

export const SIDEBAR_MIN_WIDTH = 160
export const SIDEBAR_MAX_WIDTH = 320
export const SIDEBAR_DEFAULT_WIDTH = 240
export const SIDEBAR_COLLAPSED_WIDTH = 60
export const MOBILE_SIDEBAR_WIDTH = 'min(320px, 80vw)'

export const LAYOUT_STORAGE_NAMESPACE = 'interweave:layout'
const KEY_SIDEBAR_COLLAPSED = 'sidebarCollapsed'
const KEY_SIDEBAR_WIDTH = 'sidebarWidth'
const KEY_LIBRARY_FILTER_OPEN = 'libraryFilterOpen'
const KEY_GALLERY_FILTER_OPEN = 'galleryFilterOpen'
const MOBILE_MEDIA_QUERY = '(width <= 640px)'

const layoutStorage = defineLocal(LAYOUT_STORAGE_NAMESPACE)

/**
 * 将宽度输入（数字或带 px 单位的字符串）归一为整数像素，并钳位到合法区间。
 * 缺失、非有限数或 `<= 0` 回落默认宽度，其余越界值钳位到 `[SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH]`。
 */
export function clampSidebarWidth(value: number | string): number {
  const numeric = typeof value === 'number' ? value : Number.parseFloat(value)
  if (!Number.isFinite(numeric) || numeric <= 0) return SIDEBAR_DEFAULT_WIDTH
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(numeric)))
}

function readBoolean(key: string, fallback: boolean): boolean {
  const value = layoutStorage.get<unknown>(key)
  return typeof value === 'boolean' ? value : fallback
}

function readSidebarWidth(): number {
  const value = layoutStorage.get<unknown>(KEY_SIDEBAR_WIDTH)
  if (typeof value !== 'number') return SIDEBAR_DEFAULT_WIDTH
  return clampSidebarWidth(value)
}

function readInitialMobile(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(MOBILE_MEDIA_QUERY).matches
    : false
}

export const useUiStore = defineStore('ui', () => {
  /** 桌面端侧边栏折叠偏好（移动端抽屉保持临时态，不落盘）。 */
  const sidebarCollapsed = ref(readBoolean(KEY_SIDEBAR_COLLAPSED, false))
  /** 桌面端侧边栏展开宽度（内部像素数值，收敛在 `[SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH]`）。 */
  const desktopSidebarWidthPx = ref(readSidebarWidth())
  /** 资源库筛选与排序面板的展开状态（桌面端与移动端共用）。 */
  const libraryFilterOpen = ref(readBoolean(KEY_LIBRARY_FILTER_OPEN, false))
  /** 画廊筛选与排序面板的展开状态（桌面端与移动端共用）。 */
  const galleryFilterOpen = ref(readBoolean(KEY_GALLERY_FILTER_OPEN, false))
  /** 移动端抽屉开关状态（会话瞬态，不落盘）。 */
  const sidebarOpen = ref(false)
  /** 当前视口是否处于移动端断点（会话瞬态，不落盘）。 */
  const mobile = ref(readInitialMobile())

  let mediaQuery: MediaQueryList | null = null
  let viewportBindings = 0
  const onViewportChange = (event: MediaQueryListEvent) => {
    mobile.value = event.matches
  }

  /**
   * 绑定视口断点监听（主释放路径由根壳 `onScopeDispose(ui.bindViewport())` 持有）。
   * 若运行环境无 `matchMedia`，直接返回空清理函数且不递增计数。
   */
  function bindViewport(): () => void {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
    if (viewportBindings++ === 0) {
      mediaQuery = window.matchMedia(MOBILE_MEDIA_QUERY)
      mobile.value = mediaQuery.matches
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

  onScopeDispose(() => {
    mediaQuery?.removeEventListener('change', onViewportChange)
    mediaQuery = null
    viewportBindings = 0
  })

  /** 与其余 apps 同义的派生 CSS 宽度：移动端为 drawer 宽，桌面端为持久化展开宽。 */
  const sidebarWidth = computed(() => (mobile.value ? MOBILE_SIDEBAR_WIDTH : `${desktopSidebarWidthPx.value}px`))
  /** 折叠是桌面端的密度偏好：移动端 drawer 恒以展开态呈现同一份导航。 */
  const navCollapsed = computed(() => sidebarCollapsed.value && !mobile.value)

  function setSidebarCollapsed(collapsed: boolean) {
    const next = Boolean(collapsed)
    sidebarCollapsed.value = next
    layoutStorage.set(KEY_SIDEBAR_COLLAPSED, next)
  }

  function toggleSidebarCollapsed() {
    setSidebarCollapsed(!sidebarCollapsed.value)
  }

  function setSidebarWidth(width: number | string) {
    const next = clampSidebarWidth(width)
    desktopSidebarWidthPx.value = next
    layoutStorage.set(KEY_SIDEBAR_WIDTH, next)
  }

  function setSidebarOpen(open: boolean) {
    sidebarOpen.value = Boolean(open)
  }

  function closeSidebar() {
    sidebarOpen.value = false
  }

  /** 菜单单向切换命令：移动端翻 drawer，桌面端翻 collapse。 */
  function toggleSidebar() {
    if (mobile.value) sidebarOpen.value = !sidebarOpen.value
    else toggleSidebarCollapsed()
  }

  function setLibraryFilterOpen(open: boolean) {
    const next = Boolean(open)
    libraryFilterOpen.value = next
    layoutStorage.set(KEY_LIBRARY_FILTER_OPEN, next)
  }

  function toggleLibraryFilterOpen() {
    setLibraryFilterOpen(!libraryFilterOpen.value)
  }

  function setGalleryFilterOpen(open: boolean) {
    const next = Boolean(open)
    galleryFilterOpen.value = next
    layoutStorage.set(KEY_GALLERY_FILTER_OPEN, next)
  }

  function toggleGalleryFilterOpen() {
    setGalleryFilterOpen(!galleryFilterOpen.value)
  }

  return {
    mobile: readonly(mobile),
    sidebarCollapsed: readonly(sidebarCollapsed),
    sidebarOpen: readonly(sidebarOpen),
    sidebarWidth,
    desktopSidebarWidthPx: readonly(desktopSidebarWidthPx),
    navCollapsed,
    libraryFilterOpen: readonly(libraryFilterOpen),
    galleryFilterOpen: readonly(galleryFilterOpen),
    bindViewport,
    setSidebarCollapsed,
    toggleSidebarCollapsed,
    setSidebarWidth,
    setSidebarOpen,
    closeSidebar,
    toggleSidebar,
    setLibraryFilterOpen,
    toggleLibraryFilterOpen,
    setGalleryFilterOpen,
    toggleGalleryFilterOpen
  }
})
