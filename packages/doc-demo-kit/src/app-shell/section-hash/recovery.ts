import { getRootScrollTop } from '@greypan/browser-kit'

import { HEADING_OBSERVE_ATTRIBUTES, type HeadingTracker } from './headings'

const ALIGN_TOLERANCE_PX = 2
const SETTLE_REALIGN_TOLERANCE_PX = 4
const USER_SCROLL_DRIFT_THRESHOLD_PX = 12

export const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])
const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

export interface HashRecoveryManagerOptions {
  readonly headingTracker: HeadingTracker
  readonly getContainer?: () => HTMLElement | null
  readonly scrollMargin: number
  readonly restoreWaitMs: number
  readonly settleWindowMs: number
  readonly isRunning: () => boolean
  readonly onAligned?: (targetId: string) => void
}

export interface HashRecoveryManager {
  begin(targetId: string): void
  cancel(): void
  isLocked(): boolean
  checkUserScrollDrift(): boolean
}

export function getMaxScrollTop(): number {
  const doc = document.documentElement
  if (!doc) return 0
  return Math.max(0, doc.scrollHeight - window.innerHeight)
}

export function isEditableTarget(event: KeyboardEvent): boolean {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target]
  for (const node of path) {
    if (!(node instanceof HTMLElement)) continue
    if (EDITABLE_TAGS.has(node.tagName)) return true
    if (node.isContentEditable) return true
    if (node.getAttribute('role') === 'textbox' || node.getAttribute('role') === 'combobox') return true
  }
  return false
}

export function isOverlayScrollbarPointerEvent(event: PointerEvent): boolean {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target]
  for (const node of path) {
    if (node instanceof Element && node.classList.contains('os-scrollbar')) return true
  }
  return false
}

/**
 * 锚点定位恢复状态机：
 * - 立即尝试对齐目标标题（避开吸顶偏移）；若目标尚未挂载，限时监听 DOM 挂载后对齐。
 * - 首次对齐后启动限时 `ResizeObserver` 补偿异步图片/代码块引起的布局偏移。
 * - 用户主动滚动/按键/拖拽滚动条或实际滚动漂移超阈值时立即释放恢复锁。
 */
export function createHashRecoveryManager(options: HashRecoveryManagerOptions): HashRecoveryManager {
  const { headingTracker, getContainer, scrollMargin, restoreWaitMs, settleWindowMs, isRunning, onAligned } = options

  let lockedHashId: string | null = null
  let lastProgrammaticScrollTop: number | null = null
  let waitObserver: MutationObserver | null = null
  let settleObserver: ResizeObserver | null = null
  let waitTimer: ReturnType<typeof setTimeout> | null = null
  let settleTimer: ReturnType<typeof setTimeout> | null = null

  function clearWaitObserver(): void {
    if (waitObserver) {
      waitObserver.disconnect()
      waitObserver = null
    }
    if (waitTimer !== null) {
      clearTimeout(waitTimer)
      waitTimer = null
    }
  }

  function clearSettleObserver(): void {
    if (settleObserver) {
      settleObserver.disconnect()
      settleObserver = null
    }
    if (settleTimer !== null) {
      clearTimeout(settleTimer)
      settleTimer = null
    }
  }

  function cancel(): void {
    clearWaitObserver()
    clearSettleObserver()
    lockedHashId = null
    lastProgrammaticScrollTop = null
  }

  function alignToTarget(targetId: string, tolerancePx: number): boolean {
    const el = headingTracker.findTargetHeading(targetId)
    if (!el) return false
    const currentScrollTop = getRootScrollTop()
    const maxScrollTop = getMaxScrollTop()
    const rawTargetTop = currentScrollTop + el.getBoundingClientRect().top - scrollMargin
    const clampedTargetTop = Math.min(maxScrollTop, Math.max(0, rawTargetTop))
    if (Math.abs(currentScrollTop - clampedTargetTop) > tolerancePx) {
      lastProgrammaticScrollTop = clampedTargetTop
      window.scrollTo({ top: clampedTargetTop, behavior: 'instant' })
    } else {
      lastProgrammaticScrollTop = currentScrollTop
    }
    return true
  }

  function startSettleCompensation(targetId: string): void {
    clearSettleObserver()
    if (typeof ResizeObserver !== 'undefined') {
      settleObserver = new ResizeObserver(() => {
        if (!isRunning() || lockedHashId !== targetId) return
        alignToTarget(targetId, SETTLE_REALIGN_TOLERANCE_PX)
      })
      const container = getContainer?.()
      if (container) settleObserver.observe(container)
      if (document.documentElement && document.documentElement !== container) {
        settleObserver.observe(document.documentElement)
      }
    }
    settleTimer = setTimeout(() => {
      clearSettleObserver()
      if (lockedHashId === targetId) {
        lockedHashId = null
        lastProgrammaticScrollTop = null
      }
    }, settleWindowMs)
  }

  function begin(targetId: string): void {
    cancel()
    lockedHashId = targetId

    if (alignToTarget(targetId, ALIGN_TOLERANCE_PX)) {
      onAligned?.(targetId)
      startSettleCompensation(targetId)
      return
    }

    lastProgrammaticScrollTop = getRootScrollTop()

    const observeRoot = getContainer?.() ?? document.body ?? document.documentElement
    if (observeRoot && typeof MutationObserver !== 'undefined') {
      waitObserver = new MutationObserver(() => {
        if (!isRunning() || lockedHashId !== targetId) return
        headingTracker.invalidate()
        if (alignToTarget(targetId, ALIGN_TOLERANCE_PX)) {
          clearWaitObserver()
          onAligned?.(targetId)
          startSettleCompensation(targetId)
        }
      })
      waitObserver.observe(observeRoot, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: HEADING_OBSERVE_ATTRIBUTES
      })
    }

    waitTimer = setTimeout(() => {
      clearWaitObserver()
      if (lockedHashId === targetId) {
        lockedHashId = null
        lastProgrammaticScrollTop = null
      }
    }, restoreWaitMs)
  }

  function isLocked(): boolean {
    return lockedHashId !== null
  }

  function checkUserScrollDrift(): boolean {
    if (lockedHashId === null) return false
    if (
      lastProgrammaticScrollTop !== null &&
      Math.abs(getRootScrollTop() - lastProgrammaticScrollTop) > USER_SCROLL_DRIFT_THRESHOLD_PX
    ) {
      cancel()
      return true
    }
    return false
  }

  return {
    begin,
    cancel,
    isLocked,
    checkUserScrollDrift
  }
}
