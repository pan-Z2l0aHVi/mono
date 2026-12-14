import type { WebUiDropdownItem } from '@greypan/web-ui'

/**
 * 从原生或跨 ShadowRoot 冒泡的事件路径中解析目标 `web-ui-dropdown-item`。
 * 面板迁入 `<web-ui-theme>` ShadowRoot 后，`event.target` 可能被重定向，因此优先遍历 `composedPath()`。
 */
export function findDropdownItemFromEvent(event: Event): WebUiDropdownItem | null {
  for (const node of event.composedPath()) {
    if (node instanceof Element && node.tagName.toLowerCase() === 'web-ui-dropdown-item') {
      return node as WebUiDropdownItem
    }
  }
  const target = event.target
  return target instanceof Element ? (target.closest('web-ui-dropdown-item') as WebUiDropdownItem | null) : null
}

/**
 * 为二维网格排列的 `web-ui-dropdown-item` 提供方向键循环导航：
 * 拦截 `ArrowLeft` / `ArrowRight` / `ArrowUp` / `ArrowDown`，清除指针抑制标记并聚焦目标项。
 */
export function navigateDropdownGridKeydown(event: KeyboardEvent, grid: ParentNode | null, columns: number): boolean {
  if (!grid || columns <= 0 || event.altKey || event.ctrlKey || event.metaKey) return false

  let delta = 0
  switch (event.key) {
    case 'ArrowLeft':
      delta = -1
      break
    case 'ArrowRight':
      delta = 1
      break
    case 'ArrowUp':
      delta = -columns
      break
    case 'ArrowDown':
      delta = columns
      break
    default:
      return false
  }

  const items = Array.from(grid.querySelectorAll<WebUiDropdownItem>('web-ui-dropdown-item'))
  if (items.length === 0) return false

  const current = findDropdownItemFromEvent(event)
  const currentIndex = current ? items.indexOf(current) : -1
  const nextIndex = currentIndex < 0 ? 0 : (currentIndex + delta + items.length) % items.length
  const target = items[nextIndex]
  if (!target) return false

  event.preventDefault()
  event.stopPropagation()
  target.removeAttribute('data-wui-menu-focus-suppressed')
  target.focusItem()
  return true
}
