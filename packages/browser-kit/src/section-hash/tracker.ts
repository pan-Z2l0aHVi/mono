import { canUseDOM } from '../env'

import { DEFAULT_SECTION_SELECTOR, type SectionSnapshot } from './resolve'

export const SECTION_OBSERVE_ATTRIBUTES = ['id', 'hidden', 'style', 'class', 'aria-hidden', 'open']

export interface SectionTrackerOptions {
  /** 限定扫描章节元素与监听 DOM 变化的容器；省略时默认观察 `document.body ?? document.documentElement`。 */
  getContainer?: () => HTMLElement | null
  /** 章节元素选择器，默认 `'h1[id], h2[id], h3[id]'`。 */
  selector?: string
}

export interface SectionTracker {
  syncContainer(): void
  invalidate(): void
  getSections(): readonly HTMLElement[]
  findTargetSection(targetId: string): HTMLElement | null
  measureSections(): readonly SectionSnapshot[]
  dispose(): void
}

function isVisibleElement(el: HTMLElement): boolean {
  return el.isConnected && el.getClientRects().length > 0
}

/**
 * 懒失效章节元素追踪器：
 * - 仅在容器实际变化或 DOM 发生相关变动时置位 `dirty = true`（O(1)），不在高频事件中重复 `querySelectorAll`。
 * - `findTargetSection` 优先走 `document.getElementById` O(1) 快路径，避免等待期全量扫描。
 * - 宿主传入 `getContainer` 且当前返回 `null` 时不回退观察 `document.body`，避免非目标区域 DOM 抖动击穿缓存。
 */
export function createSectionTracker(options: SectionTrackerOptions = {}): SectionTracker {
  const selector = options.selector ?? DEFAULT_SECTION_SELECTOR
  const hasExplicitContainer = typeof options.getContainer === 'function'

  let dirty = true
  let cachedSections: HTMLElement[] = []
  let observedContainer: HTMLElement | null = null
  let observer: MutationObserver | null = null

  function resolveSearchRoot(): ParentNode | null {
    if (!canUseDOM()) return null
    return hasExplicitContainer ? options.getContainer!() : document
  }

  function resolveObserveTarget(): HTMLElement | null {
    if (!canUseDOM()) return null
    if (hasExplicitContainer) return options.getContainer!()
    return document.body ?? document.documentElement
  }

  function disconnectObserver(): void {
    if (observer) {
      observer.disconnect()
      observer = null
    }
    observedContainer = null
  }

  function syncContainer(): void {
    const nextContainer = resolveObserveTarget()
    if (nextContainer === observedContainer) return

    disconnectObserver()
    cachedSections = []
    dirty = true

    if (nextContainer && typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        dirty = true
      })
      observer.observe(nextContainer, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: SECTION_OBSERVE_ATTRIBUTES
      })
      observedContainer = nextContainer
    }
  }

  function invalidate(): void {
    dirty = true
    syncContainer()
  }

  function hasDisconnectedSection(): boolean {
    for (const el of cachedSections) {
      if (!el.isConnected) return true
    }
    return false
  }

  function getSections(): readonly HTMLElement[] {
    syncContainer()
    const root = resolveSearchRoot()
    if (!root) {
      cachedSections = []
      dirty = true
      return cachedSections
    }

    if (!dirty && !hasDisconnectedSection()) {
      return cachedSections
    }

    const next: HTMLElement[] = []
    for (const el of root.querySelectorAll<HTMLElement>(selector)) {
      if (el.id && isVisibleElement(el)) {
        next.push(el)
      }
    }
    cachedSections = next
    dirty = false
    return cachedSections
  }

  function findTargetSection(targetId: string): HTMLElement | null {
    if (!targetId || !canUseDOM()) return null
    const root = resolveSearchRoot()
    if (!root) return null

    const candidate = document.getElementById(targetId)
    if (candidate && isVisibleElement(candidate)) {
      if (root === document || (root instanceof HTMLElement && root.contains(candidate))) {
        return candidate
      }
    }

    for (const el of getSections()) {
      if (el.id === targetId) return el
    }
    return null
  }

  function measureSections(): readonly SectionSnapshot[] {
    return getSections().map(el => ({ id: el.id, top: el.getBoundingClientRect().top }))
  }

  function dispose(): void {
    disconnectObserver()
    cachedSections = []
    dirty = true
  }

  return {
    syncContainer,
    invalidate,
    getSections,
    findTargetSection,
    measureSections,
    dispose
  }
}
