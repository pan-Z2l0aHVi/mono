export type SidebarScrollBlock = 'center' | 'nearest'

export interface OverlayScrollbarsElementsLike {
  readonly viewport?: HTMLElement | null
}

export interface OverlayScrollbarsInstanceLike {
  elements(): OverlayScrollbarsElementsLike
}

export interface SidebarScrollContainer {
  osInstance?: () => OverlayScrollbarsInstanceLike | null | undefined
  getElement?: () => HTMLElement | null | undefined
}

export interface ScrollActiveSidebarLinkOptions {
  block?: SidebarScrollBlock
  selector?: string
}

const DEFAULT_ACTIVE_SELECTOR = '[data-active="true"]'

function resolveScrollport(container: SidebarScrollContainer | null | undefined): HTMLElement | null {
  if (!container) return null
  const viewport = container.osInstance?.()?.elements().viewport
  if (viewport) return viewport
  const root = container.getElement?.()
  if (!root) return null
  return root.querySelector<HTMLElement>('[data-overlayscrollbars-viewport]') ?? root
}

/**
 * 在不触发 `scrollIntoView` 祖先冒泡的前提下，将侧栏激活项滚入 OverlayScrollbars 视口。
 * - `center`：首屏挂载时尽量将激活项置于侧栏可视区垂直中央（钳制到 `[0, maxScrollTop]`）。
 * - `nearest`：后续路由切换时仅当激活项超出侧栏可视区才做最小幅度的对齐滚动。
 */
export function scrollActiveSidebarLink(
  container: SidebarScrollContainer | null | undefined,
  options: ScrollActiveSidebarLinkOptions = {}
): boolean {
  const viewport = resolveScrollport(container)
  if (!viewport) return false

  const selector = options.selector ?? DEFAULT_ACTIVE_SELECTOR
  const root = container?.getElement?.() ?? viewport
  const activeLink = viewport.querySelector<HTMLElement>(selector) ?? root.querySelector<HTMLElement>(selector)
  if (!activeLink) return false

  const maxScrollTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight)
  const viewportRect = viewport.getBoundingClientRect()
  const linkRect = activeLink.getBoundingClientRect()
  const linkTopInContent = viewport.scrollTop + (linkRect.top - viewportRect.top)
  const linkBottomInContent = linkTopInContent + linkRect.height
  const block = options.block ?? 'nearest'

  let targetScrollTop = viewport.scrollTop
  if (block === 'center') {
    targetScrollTop = linkTopInContent - (viewport.clientHeight - linkRect.height) / 2
  } else if (linkTopInContent < viewport.scrollTop) {
    targetScrollTop = linkTopInContent
  } else if (linkBottomInContent > viewport.scrollTop + viewport.clientHeight) {
    targetScrollTop =
      linkRect.height > viewport.clientHeight ? linkTopInContent : linkBottomInContent - viewport.clientHeight
  } else {
    return false
  }

  const clamped = Math.min(maxScrollTop, Math.max(0, targetScrollTop))
  if (clamped === viewport.scrollTop) return false
  viewport.scrollTop = clamped
  return true
}
