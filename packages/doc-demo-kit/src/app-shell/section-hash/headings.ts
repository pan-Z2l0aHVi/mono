import { DOC_SECTION_HEADING_SELECTOR, type ActiveSectionHeadingInput } from './resolve'

export const HEADING_OBSERVE_ATTRIBUTES = ['id', 'hidden', 'style', 'class', 'aria-hidden', 'open']

export interface HeadingTrackerOptions {
  /** 限定扫描标题与监听 DOM 变化的容器；省略时默认观察 `document.body ?? document.documentElement`。 */
  getContainer?: () => HTMLElement | null
  /** 标题选择器，默认 `'.mdm-markdown .mdm-heading[id]'`。 */
  headingSelector?: string
}

export interface HeadingTracker {
  /** 同步容器引用并在容器变化时安全解绑/重绑 MutationObserver。 */
  syncContainer(): void
  /** 标记缓存失效（O(1)，不立即查询 DOM）。 */
  invalidate(): void
  /** 返回当前可见文档标题列表（命中缓存时不执行 querySelectorAll）。 */
  getHeadings(): readonly HTMLElement[]
  /** 按 id 查找当前容器内的可见目标标题。 */
  findTargetHeading(targetId: string): HTMLElement | null
  /** 读取当前可见标题的视口 top 坐标。 */
  measureHeadings(): readonly ActiveSectionHeadingInput[]
  /** 断开观察器并释放缓存引用。 */
  dispose(): void
}

function isVisibleElement(el: HTMLElement): boolean {
  return el.isConnected && el.getClientRects().length > 0
}

/**
 * 懒失效文档标题追踪器：
 * - 仅在容器实际变化或 DOM 发生相关变动时置位 `dirty = true`（O(1)），绝不在高频事件中重复 `querySelectorAll`。
 * - 宿主传入 `getContainer` 且当前返回 `null` 时不回退观察 `document.body`，避免非文档区域 DOM 抖动击穿缓存。
 */
export function createHeadingTracker(options: HeadingTrackerOptions = {}): HeadingTracker {
  const headingSelector = options.headingSelector ?? DOC_SECTION_HEADING_SELECTOR
  const hasExplicitContainer = typeof options.getContainer === 'function'

  let dirty = true
  let cachedHeadings: HTMLElement[] = []
  let observedContainer: HTMLElement | null = null
  let observer: MutationObserver | null = null

  function resolveSearchRoot(): ParentNode | null {
    if (typeof document === 'undefined') return null
    return hasExplicitContainer ? options.getContainer!() : document
  }

  function resolveObserveTarget(): HTMLElement | null {
    if (typeof document === 'undefined') return null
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
    cachedHeadings = []
    dirty = true

    if (nextContainer && typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        dirty = true
      })
      observer.observe(nextContainer, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: HEADING_OBSERVE_ATTRIBUTES
      })
      observedContainer = nextContainer
    }
  }

  function invalidate(): void {
    dirty = true
    syncContainer()
  }

  function hasDisconnectedHeading(): boolean {
    for (const el of cachedHeadings) {
      if (!el.isConnected) return true
    }
    return false
  }

  function getHeadings(): readonly HTMLElement[] {
    syncContainer()
    const root = resolveSearchRoot()
    if (!root) {
      cachedHeadings = []
      dirty = true
      return cachedHeadings
    }

    if (!dirty && !hasDisconnectedHeading()) {
      return cachedHeadings
    }

    const next: HTMLElement[] = []
    for (const el of root.querySelectorAll<HTMLElement>(headingSelector)) {
      if (el.id && isVisibleElement(el)) {
        next.push(el)
      }
    }
    cachedHeadings = next
    dirty = false
    return cachedHeadings
  }

  function findTargetHeading(targetId: string): HTMLElement | null {
    if (!targetId) return null
    for (const el of getHeadings()) {
      if (el.id === targetId) return el
    }
    if (typeof document === 'undefined') return null
    const root = resolveSearchRoot()
    const candidate = document.getElementById(targetId)
    if (!candidate || !isVisibleElement(candidate)) return null
    if (root && root !== document && root instanceof HTMLElement) {
      return root.contains(candidate) ? candidate : null
    }
    return candidate
  }

  function measureHeadings(): readonly ActiveSectionHeadingInput[] {
    const headings = getHeadings()
    return headings.map(el => ({ id: el.id, top: el.getBoundingClientRect().top }))
  }

  function dispose(): void {
    disconnectObserver()
    cachedHeadings = []
    dirty = true
  }

  return {
    syncContainer,
    invalidate,
    getHeadings,
    findTargetHeading,
    measureHeadings,
    dispose
  }
}
