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
 * 判定事件是否落在宿主附属的 +N 溢出胶囊 Popover 面板（含外围 padding）内，
 * 用于阻止外部下拉面板的 outside-click 误关。须在事件派发期间同步调用。
 */
export function isEventInsideOverflowPopover(list: HTMLElement | undefined, event: Event): boolean {
  if (!list) return false
  const panel = list.closest<HTMLElement>('.popover-panel') ?? list
  return event.composedPath().includes(panel)
}

/**
 * 下一帧检查焦点是否已离开 +N 溢出按钮与其 Portal 面板；若均不在焦点内且面板仍打开，则收起 Popover。
 * 返回取消函数，供连续 focusout 去重与 disconnectedCallback 清理。
 */
export function scheduleOverflowPopoverBlurHide(options: {
  host: { isConnected: boolean; shadowRoot: ShadowRoot | null }
  getList: () => HTMLElement | undefined
  shouldSkip: () => boolean
}): () => void {
  let frameId: number | null = requestAnimationFrame(() => {
    frameId = null
    if (!options.host.isConnected || options.shouldSkip()) return
    const popover = options.host.shadowRoot?.querySelector<HTMLElement & { isOpen?: boolean; hide?: () => void }>(
      '.token-overflow-popover'
    )
    if (!popover?.isOpen) return
    const list = options.getList()
    const panel = list?.closest<HTMLElement>('.popover-panel') ?? list
    const overflowBtn = options.host.shadowRoot?.querySelector<HTMLElement>('.token-overflow')
    if (panel?.matches(':focus-within') || overflowBtn?.matches(':focus')) return
    popover.hide?.()
  })
  return () => {
    if (frameId !== null) {
      cancelAnimationFrame(frameId)
      frameId = null
    }
  }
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

/**
 * 判断事件是否源自多选胶囊的文案节点 `.token-label`。
 */
export function isTokenLabelEvent(e: Event): boolean {
  return e.composedPath().some(node => node instanceof Element && node.classList.contains('token-label'))
}

function isNodeInsideTokenLabel(node: Node | null | undefined, allowedRoots: Set<Node>): boolean {
  if (!node) return false
  if (allowedRoots.size > 0 && !allowedRoots.has(node.getRootNode())) return false
  const el = node instanceof Element ? node : node.parentElement
  return Boolean(el?.closest('.token-label'))
}

type ShadowSelectionHost = ShadowRoot & { getSelection?: () => Selection | null }
type ComposedRangeSelection = Selection & {
  getComposedRanges?: (options?: { shadowRoots?: ShadowRoot[] }) => Array<{
    startContainer: Node
    startOffset: number
    endContainer: Node
    endOffset: number
    collapsed?: boolean
  }>
}

/**
 * 检查给定 ShadowRoot（支持同时传入宿主与 Portal 独立 ShadowRoot）内的 `.token-label` 是否存在非空文本选区。
 */
export function hasSelectedTokenLabelText(...roots: Array<Node | null | undefined>): boolean {
  const allowedRoots = new Set<Node>()
  const shadowRoots: ShadowRoot[] = []
  for (const root of roots) {
    if (!root) continue
    const resolved = root.getRootNode()
    allowedRoots.add(resolved)
    if (resolved instanceof ShadowRoot && !shadowRoots.includes(resolved)) {
      shadowRoots.push(resolved)
    }
  }

  for (const shadowRoot of shadowRoots) {
    const shadowSelection = (shadowRoot as ShadowSelectionHost).getSelection?.()
    if (shadowSelection && !shadowSelection.isCollapsed && shadowSelection.toString().length > 0) {
      if (
        isNodeInsideTokenLabel(shadowSelection.anchorNode, allowedRoots) ||
        isNodeInsideTokenLabel(shadowSelection.focusNode, allowedRoots)
      ) {
        return true
      }
    }
  }

  const docSelection = (document.getSelection?.() ?? window.getSelection?.()) as ComposedRangeSelection | null
  if (!docSelection) return false

  if (typeof docSelection.getComposedRanges === 'function' && shadowRoots.length > 0) {
    const ranges = docSelection.getComposedRanges({ shadowRoots })
    for (const range of ranges) {
      const collapsed =
        typeof range.collapsed === 'boolean'
          ? range.collapsed
          : range.startContainer === range.endContainer && range.startOffset === range.endOffset
      if (collapsed) continue
      if (
        isNodeInsideTokenLabel(range.startContainer, allowedRoots) ||
        isNodeInsideTokenLabel(range.endContainer, allowedRoots)
      ) {
        return true
      }
    }
  }

  if (!docSelection.isCollapsed && docSelection.toString().length > 0) {
    return (
      isNodeInsideTokenLabel(docSelection.anchorNode, allowedRoots) ||
      isNodeInsideTokenLabel(docSelection.focusNode, allowedRoots)
    )
  }

  return false
}

export interface TokenLabelGuard {
  onControlPointerDown: (e: PointerEvent) => void
  shouldIgnoreControlClick: (e: MouseEvent, shadowRoot: ShadowRoot | null) => boolean
  onOverflowListPointerDown: (
    e: PointerEvent,
    host: { shadowRoot: ShadowRoot | null },
    list: HTMLElement | undefined
  ) => void
  consumeIgnoreOverflowFocusout: (e: FocusEvent) => boolean
  resetOverflow: () => void
}

/**
 * 统一封装多选 `.token-label` 文本选择时的指针与溢出弹窗失焦守卫状态机，
 * 供 `web-ui-combobox` 与 `web-ui-multi-select` 共享，避免两处重复维护。
 */
export function createTokenLabelGuard(): TokenLabelGuard {
  let pointerDownOnTokenLabel = false
  let ignoreNextOverflowFocusout = false

  return {
    onControlPointerDown(e) {
      pointerDownOnTokenLabel = isTokenLabelEvent(e)
    },
    shouldIgnoreControlClick(e, shadowRoot) {
      const fromTokenLabel = pointerDownOnTokenLabel || isTokenLabelEvent(e)
      pointerDownOnTokenLabel = false
      return isTokenLabelEvent(e) || (fromTokenLabel && hasSelectedTokenLabelText(shadowRoot))
    },
    onOverflowListPointerDown(e, host, list) {
      if (isTokenLabelEvent(e)) {
        const panel = list?.closest<HTMLElement>('.popover-panel') ?? list
        const overflowBtn = host.shadowRoot?.querySelector<HTMLElement>('.token-overflow')
        ignoreNextOverflowFocusout = Boolean(panel?.matches(':focus-within') || overflowBtn?.matches(':focus'))
        return
      }
      ignoreNextOverflowFocusout = false
      e.preventDefault()
    },
    consumeIgnoreOverflowFocusout(e) {
      if (!ignoreNextOverflowFocusout) return false
      ignoreNextOverflowFocusout = false
      return e.relatedTarget === null
    },
    resetOverflow() {
      ignoreNextOverflowFocusout = false
    }
  }
}
