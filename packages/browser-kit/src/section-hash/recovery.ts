import { getRootScrollTop } from '../dom'
import { canUseDOM } from '../env'

import { SECTION_OBSERVE_ATTRIBUTES, type SectionTracker } from './tracker'

const ALIGN_TOLERANCE_PX = 2
const SETTLE_REALIGN_TOLERANCE_PX = 4
const USER_SCROLL_DRIFT_THRESHOLD_PX = 12

export const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])
const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

/** 静态偏移（px）或按目标元素动态解析偏移；传入 `undefined` 时返回用于 scroll-spy 激活线的基准偏移。 */
export type ScrollMarginOption = number | ((target?: HTMLElement) => number)

export interface HashRecoveryManagerOptions {
  readonly sectionTracker: SectionTracker
  readonly getContainer?: () => HTMLElement | null
  readonly scrollMargin: ScrollMarginOption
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

export function resolveScrollMargin(option: ScrollMarginOption, target?: HTMLElement): number {
  return typeof option === 'function' ? option(target) : option
}

export function getMaxScrollTop(): number {
  if (!canUseDOM()) return 0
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

/**
 * 锚点定位恢复状态机：
 * - 立即尝试对齐目标元素（避开吸顶偏移）；若目标尚未挂载，限时通过 MutationObserver 监听 DOM 挂载并立即对齐。
 * - 首次对齐后启动限时 `ResizeObserver` 补偿异步内容展开/加载引起的布局偏移。
 * - 用户主动滚动/按键/拖拽滚动条或实际滚动漂移超阈值时立即释放恢复锁。
 */
export function createHashRecoveryManager(options: HashRecoveryManagerOptions): HashRecoveryManager {
  const { sectionTracker, getContainer, scrollMargin, restoreWaitMs, settleWindowMs, isRunning, onAligned } = options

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
    const el = sectionTracker.findTargetSection(targetId)
    if (!el) return false
    const currentScrollTop = getRootScrollTop()
    const maxScrollTop = getMaxScrollTop()
    const margin = resolveScrollMargin(scrollMargin, el)
    const rawTargetTop = currentScrollTop + el.getBoundingClientRect().top - margin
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
        if (checkUserScrollDrift()) return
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
    if (!canUseDOM()) return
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
        sectionTracker.invalidate()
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
        attributeFilter: SECTION_OBSERVE_ATTRIBUTES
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
