/**
 * 纯索引游标算子：仅管理可见 Token 索引，不持有键位或 IME 守卫逻辑。
 * `-1` 表示未激活 Token 游标（焦点回到输入区）。
 */
export function moveTokenCursorLeft(current: number, visibleCount: number): number {
  if (visibleCount <= 0) return -1
  if (current < 0) return visibleCount - 1
  return Math.max(0, current - 1)
}

export function moveTokenCursorRight(current: number, visibleCount: number): number {
  if (visibleCount <= 0 || current < 0) return -1
  if (current >= visibleCount - 1) return -1
  return current + 1
}

export function clampTokenCursor(current: number, visibleCount: number): number {
  if (current < 0 || visibleCount <= 0) return -1
  return Math.min(current, visibleCount - 1)
}

/**
 * 判断键盘事件是否源自宿主内的次级交互控件（+N 溢出按钮、清空按钮或溢出弹窗列表），
 * 避免宿主 `_onKeydown` 拦截这些控件自身的 Enter / Space / 方向键行为。
 */
export function isSecondaryControlKeydown(e: KeyboardEvent): boolean {
  return e
    .composedPath()
    .some(
      node =>
        node instanceof HTMLElement &&
        (node.classList.contains('token-overflow') ||
          node.classList.contains('clear-button') ||
          node.classList.contains('token-overflow-list'))
    )
}

/**
 * 将焦点移动到溢出胶囊弹窗内指定索引的删除按钮；若面板仍处于隐藏态则返回 false。
 */
export function focusOverflowRemoveButton(list: HTMLElement | undefined, index = 0): boolean {
  if (!list || list.closest('[hidden]')) return false
  const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>('.token-remove:not(:disabled)'))
  if (buttons.length === 0) return false
  const clamped = Math.max(0, Math.min(index, buttons.length - 1))
  const target = buttons[clamped]
  if (!target) return false
  target.focus()
  const root = list.getRootNode() as Document | ShadowRoot
  return root.activeElement === target
}

/**
 * 溢出胶囊弹窗内部的方向键 / Home / End 焦点漫游。
 */
export function handleOverflowListKeydown(list: HTMLElement | undefined, e: KeyboardEvent): void {
  if (!list) return
  const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>('.token-remove:not(:disabled)'))
  if (buttons.length === 0) return

  const root = list.getRootNode() as Document | ShadowRoot
  const active = root.activeElement instanceof HTMLButtonElement ? root.activeElement : null
  const currentIndex = active ? buttons.indexOf(active) : -1

  let nextIndex = -1
  switch (e.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % buttons.length
      break
    case 'ArrowLeft':
    case 'ArrowUp':
      nextIndex = currentIndex < 0 ? buttons.length - 1 : (currentIndex - 1 + buttons.length) % buttons.length
      break
    case 'Home':
      nextIndex = 0
      break
    case 'End':
      nextIndex = buttons.length - 1
      break
    default:
      return
  }

  e.preventDefault()
  e.stopPropagation()
  buttons[nextIndex]?.focus()
}
