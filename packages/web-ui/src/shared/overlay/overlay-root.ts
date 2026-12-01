import menuPortalStyle from '@/assets/menu-portal.css?inline'
import overlayMotion from '@/assets/overlay-motion.css?inline'
import scrollbarStyle from '@/assets/scrollbar.css?inline'
import toastContainerStyle from '@/assets/toast-containers.css?inline'
import glass from '@/classes/glass.css?inline'

import { findNearestTheme, findRootTheme } from './theme-overlay-scope'

/**
 * Theme-owned overlay root plumbing: applies shared overlay styles to a theme
 * root and lazily creates the document-level fallback overlay root.
 */
const FALLBACK_ROOT_ATTRIBUTE = 'data-wui-overlay-root'

const overlayStyle = `${glass}\n${toastContainerStyle}\n${menuPortalStyle}\n${overlayMotion}\n${scrollbarStyle}`

export interface OverlayRootOptions {
  /** 显式容器优先于 theme 与文档回退根。 */
  container?: HTMLElement | null
  /** 提供目标元素时按最近 theme 解析；省略时优先取根 theme。 */
  target?: Element | null
}

export function applyOverlayRootStyles(root: ShadowRoot) {
  const style = document.createElement('style')
  style.textContent = overlayStyle
  root.prepend(style)
}

export function getFallbackOverlayRoot(): HTMLElement {
  const existing = document.querySelector<HTMLElement>(`[${FALLBACK_ROOT_ATTRIBUTE}]`)
  if (existing?.shadowRoot) return getOverlayContainer(existing.shadowRoot)

  const host = document.createElement('div')
  host.setAttribute(FALLBACK_ROOT_ATTRIBUTE, '')
  const root = host.attachShadow({ mode: 'open' })
  applyOverlayRootStyles(root)
  document.body.appendChild(host)
  return getOverlayContainer(root)
}

export function getOverlayContainer(root: ShadowRoot): HTMLElement {
  const existing = root.querySelector<HTMLElement>('[data-wui-overlay-container]')
  if (existing) return existing

  const container = document.createElement('div')
  container.setAttribute('data-wui-overlay-container', '')
  root.appendChild(container)
  return container
}

/**
 * 按统一优先级解析 overlay 挂载容器：
 * 显式 `container` → 最近 `web-ui-theme`（传入 `target` 时）或根 `web-ui-theme` → 文档回退 overlay root。
 */
export function resolveOverlayRoot(options: OverlayRootOptions = {}): HTMLElement {
  if (options.container) return options.container
  const theme = options.target ? findNearestTheme(options.target) : findRootTheme()
  return theme?.getOverlayRoot() ?? getFallbackOverlayRoot()
}
