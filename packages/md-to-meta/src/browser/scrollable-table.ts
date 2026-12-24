const scrollableWrapObservers = new WeakMap<HTMLElement, ResizeObserver>()
const DEFAULT_TABLE_REGION_LABEL = 'Scrollable table'

/**
 * 同步横向滚动表格容器的键盘可聚焦性与无障碍语义：仅当内容横向溢出时设置
 * `tabindex="0"`、`role="region"` 与可访问名称；无溢出时移除，避免桌面端
 * 引入多余的 Tab 停靠点或多余 landmark。
 */
export function syncScrollableTabIndex(element: HTMLElement): void {
  if (element.scrollWidth > element.clientWidth + 1) {
    if (element.getAttribute('tabindex') !== '0') {
      element.setAttribute('tabindex', '0')
    }
    if (!element.hasAttribute('role')) {
      element.setAttribute('role', 'region')
    }
    if (!element.hasAttribute('aria-label') && !element.hasAttribute('aria-labelledby')) {
      element.setAttribute('aria-label', DEFAULT_TABLE_REGION_LABEL)
    }
    return
  }

  if (element.hasAttribute('tabindex')) {
    element.removeAttribute('tabindex')
  }
  if (element.getAttribute('role') === 'region' && element.getAttribute('aria-label') === DEFAULT_TABLE_REGION_LABEL) {
    element.removeAttribute('role')
    element.removeAttribute('aria-label')
  }
}

/**
 * 绑定 `.mdm-table-wrap` 容器 ref（兼容 React / Vue ref 回调）：
 * 初次渲染与后续容器/表格尺寸变化时自动同步 `tabindex` 与区域语义。
 */
export function bindScrollableWrap(target: unknown): void {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return
  syncScrollableTabIndex(target)
  if (scrollableWrapObservers.has(target) || typeof ResizeObserver === 'undefined') return
  const observer = new ResizeObserver(() => syncScrollableTabIndex(target))
  observer.observe(target)
  if (target.firstElementChild instanceof HTMLElement) {
    observer.observe(target.firstElementChild)
  }
  scrollableWrapObservers.set(target, observer)
}
