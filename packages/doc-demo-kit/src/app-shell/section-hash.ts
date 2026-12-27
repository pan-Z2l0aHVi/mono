import { getRootScrollTop } from '@greypan/browser-kit'

import { DOC_HEADING_SCROLL_MARGIN } from '../content/nodes'

export const DOC_SECTION_HEADING_SELECTOR = '.mdm-markdown .mdm-heading[id]'

const DEFAULT_ACTIVATION_SLACK = 16
const DEFAULT_RESTORE_WAIT_MS = 5000
const DEFAULT_SETTLE_WINDOW_MS = 1500
const TOP_CLEAR_THRESHOLD_PX = 2
const BOTTOM_MATCH_THRESHOLD_PX = 2
const ALIGN_TOLERANCE_PX = 2
const SETTLE_REALIGN_TOLERANCE_PX = 4
const USER_SCROLL_DRIFT_THRESHOLD_PX = 12
const INTERNAL_LOCATION_TTL_MS = 250

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])
const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

export interface ActiveSectionHeadingInput {
  readonly id: string
  readonly top: number
}

export interface ResolveActiveSectionOptions {
  readonly headings: readonly ActiveSectionHeadingInput[]
  readonly scrollTop: number
  readonly maxScrollTop: number
  readonly activationLine: number
}

export interface DocSectionHashControllerOptions {
  /** 限定扫描标题与监听 DOM/尺寸变化的容器；默认读取 `document`。 */
  getContainer?: () => HTMLElement | null
  /** 标题选择器，默认 `'.mdm-markdown .mdm-heading[id]'`。 */
  headingSelector?: string
  /** 吸顶偏移量（px），默认 `DOC_HEADING_SCROLL_MARGIN`（72）。 */
  scrollMargin?: number
  /** 判定激活章节的容差（px），默认 16。 */
  activationSlack?: number
  /** 异步内容挂载等待目标元素的最长时间（ms），默认 5000。 */
  restoreWaitMs?: number
  /** 首次对齐后补偿异步布局偏移的最长时间（ms），默认 1500。 */
  settleWindowMs?: number
  /**
   * 宿主路由 hash 替换适配器：接收归一化后的 hash（如 `'#section-5'` 或 `''`）。
   * 需保持路由器内部状态与浏览器 URL 同步、不新增历史条目、不触发进度条与滚动重置。
   * 未提供时回退为 `window.history.replaceState(window.history.state, '', nextUrl)`。
   */
  replaceHash?: (nextHash: string) => void | Promise<unknown>
}

export interface SyncRouteOptions {
  /** 显式覆写是否执行 hash 目标定位恢复；省略时按控制器内置 `popstate` 判定（非 popstate 为 true）。 */
  restoreHash?: boolean
  /** 强制重新评估（忽略相同 URL 去重）。 */
  force?: boolean
}

export interface DocSectionHashController {
  start(): void
  stop(): void
  /** 路由路径或 hash 变化时由宿主调用。 */
  syncRoute(options?: SyncRouteOptions): void
}

export interface ScrollSpyNavigationGuard {
  track<T>(targetFullPath: string, run: () => Promise<T> | T): Promise<T>
  consume(fullPath: string): boolean
}

/**
 * 供 Vue Router 等带 `scrollBehavior` 的宿主配对使用：仅在单次 scroll-spy `router.replace`
 * 对应的目标 `fullPath` 命中时返回 true 以跳过路由滚动，并在 `finally` 中按令牌安全复位。
 */
export function createScrollSpyNavigationGuard(): ScrollSpyNavigationGuard {
  let nextToken = 0
  let pending: { token: number; targetFullPath: string } | null = null
  return {
    async track<T>(targetFullPath: string, run: () => Promise<T> | T): Promise<T> {
      const token = ++nextToken
      pending = { token, targetFullPath }
      try {
        return await run()
      } finally {
        if (pending?.token === token) {
          pending = null
        }
      }
    },
    consume(fullPath: string): boolean {
      if (pending !== null && pending.targetFullPath === fullPath) {
        pending = null
        return true
      }
      return false
    }
  }
}

/** 安全解码 URL hash 为目标元素 id（不含 `#`），非法百分号编码回退原始子串。 */
export function decodeHashId(hash: string): string {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  if (!raw) return ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/**
 * 纯函数判定当前视口对应的活跃文档章节 id：
 * - 返回 `undefined`：无可见文档标题（非文档页），调用方不得修改 URL hash。
 * - 返回 `null`：位于页首或尚未到达首个标题激活线，应清除文档章节 hash。
 * - 返回 `string`：当前活跃章节 id。
 */
export function resolveActiveSectionId({
  headings,
  scrollTop,
  maxScrollTop,
  activationLine
}: ResolveActiveSectionOptions): string | null | undefined {
  if (headings.length === 0) return undefined
  if (scrollTop <= TOP_CLEAR_THRESHOLD_PX) return null
  if (maxScrollTop > BOTTOM_MATCH_THRESHOLD_PX && scrollTop >= maxScrollTop - BOTTOM_MATCH_THRESHOLD_PX) {
    return headings[headings.length - 1]!.id
  }

  let activeId: string | null = null
  for (const heading of headings) {
    if (heading.top <= activationLine) {
      activeId = heading.id
    } else {
      break
    }
  }
  return activeId
}

function formatLocationKey(pathname: string, search: string, decodedHashId: string): string {
  return `${pathname}${search}${decodedHashId ? `#${decodedHashId}` : ''}`
}

function getCurrentLocationKey(): string {
  return formatLocationKey(window.location.pathname, window.location.search, decodeHashId(window.location.hash))
}

function getMaxScrollTop(): number {
  const doc = document.documentElement
  if (!doc) return 0
  return Math.max(0, doc.scrollHeight - window.innerHeight)
}

function isVisibleElement(el: HTMLElement): boolean {
  return el.isConnected && el.getClientRects().length > 0
}

function isEditableTarget(event: KeyboardEvent): boolean {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target]
  for (const node of path) {
    if (!(node instanceof HTMLElement)) continue
    if (EDITABLE_TAGS.has(node.tagName)) return true
    if (node.isContentEditable) return true
    if (node.getAttribute('role') === 'textbox' || node.getAttribute('role') === 'combobox') return true
  }
  return false
}

function isOverlayScrollbarPointerEvent(event: PointerEvent): boolean {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target]
  for (const node of path) {
    if (node instanceof Element && node.classList.contains('os-scrollbar')) return true
  }
  return false
}

function encodeHashFragment(id: string): string {
  return `#${encodeURIComponent(id)}`
}

/**
 * 文档站共享的滚动章节 hash 同步与刷新定位恢复控制器。
 *
 * 契约要点：
 * - 滚动文档页时通过 `replaceHash`（或保 state 的 `history.replaceState`）同步更新 URL hash，不污染后退栈。
 * - 刷新、直达、跨页带 hash 跳转或点击标题 permalink 时，对齐目标章节并支持异步内容/布局偏移补偿。
 * - 浏览器前进/后退（`popstate`）不强行覆写既有 `scrollRestoration` / `scrollBehavior` 保存的精确阅读位置。
 */
export function createDocSectionHashController(
  options: DocSectionHashControllerOptions = {}
): DocSectionHashController {
  const headingSelector = options.headingSelector ?? DOC_SECTION_HEADING_SELECTOR
  const scrollMargin = options.scrollMargin ?? DOC_HEADING_SCROLL_MARGIN
  const activationSlack = options.activationSlack ?? DEFAULT_ACTIVATION_SLACK
  const restoreWaitMs = options.restoreWaitMs ?? DEFAULT_RESTORE_WAIT_MS
  const settleWindowMs = options.settleWindowMs ?? DEFAULT_SETTLE_WINDOW_MS
  const activationLine = scrollMargin + activationSlack

  let running = false
  let scrollRafId = 0
  let lockedHashId: string | null = null
  let lastHandledLocation = ''
  let lastProgrammaticScrollTop: number | null = null

  let mutationObserver: MutationObserver | null = null
  let resizeObserver: ResizeObserver | null = null
  let waitTimer: ReturnType<typeof setTimeout> | null = null
  let settleTimer: ReturnType<typeof setTimeout> | null = null

  let popstateActive = false
  let popstateLocation: string | null = null
  let popstateTimer: ReturnType<typeof setTimeout> | null = null
  const recentInternalLocations = new Set<string>()
  const internalLocationTimers = new Set<ReturnType<typeof setTimeout>>()

  function resolveRoot(): ParentNode | null {
    if (typeof document === 'undefined') return null
    return options.getContainer ? options.getContainer() : document
  }

  function queryVisibleHeadings(): HTMLElement[] {
    const root = resolveRoot()
    if (!root) return []
    const result: HTMLElement[] = []
    for (const el of root.querySelectorAll<HTMLElement>(headingSelector)) {
      if (el.id && isVisibleElement(el)) {
        result.push(el)
      }
    }
    return result
  }

  function findTargetHeading(targetId: string): HTMLElement | null {
    if (!targetId) return null
    for (const el of queryVisibleHeadings()) {
      if (el.id === targetId) return el
    }
    const root = resolveRoot()
    if (root && root !== document && root instanceof HTMLElement) {
      const candidate = document.getElementById(targetId)
      if (candidate && root.contains(candidate) && isVisibleElement(candidate)) {
        return candidate
      }
      return null
    }
    const fallback = document.getElementById(targetId)
    return fallback && isVisibleElement(fallback) ? fallback : null
  }

  function clearWaitObserver(): void {
    if (mutationObserver) {
      mutationObserver.disconnect()
      mutationObserver = null
    }
    if (waitTimer !== null) {
      clearTimeout(waitTimer)
      waitTimer = null
    }
  }

  function clearSettleObserver(): void {
    if (resizeObserver) {
      resizeObserver.disconnect()
      resizeObserver = null
    }
    if (settleTimer !== null) {
      clearTimeout(settleTimer)
      settleTimer = null
    }
  }

  function cancelPendingScrollRaf(): void {
    if (scrollRafId !== 0) {
      cancelAnimationFrame(scrollRafId)
      scrollRafId = 0
    }
  }

  function cancelRecovery(): void {
    clearWaitObserver()
    clearSettleObserver()
    cancelPendingScrollRaf()
    lockedHashId = null
    lastProgrammaticScrollTop = null
  }

  function alignToTarget(targetId: string, tolerancePx: number): boolean {
    const el = findTargetHeading(targetId)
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
      resizeObserver = new ResizeObserver(() => {
        if (!running || lockedHashId !== targetId) return
        alignToTarget(targetId, SETTLE_REALIGN_TOLERANCE_PX)
      })
      const container = options.getContainer?.()
      if (container) resizeObserver.observe(container)
      if (document.documentElement && document.documentElement !== container) {
        resizeObserver.observe(document.documentElement)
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

  function beginHashRecovery(targetId: string): void {
    cancelRecovery()
    lockedHashId = targetId

    if (alignToTarget(targetId, ALIGN_TOLERANCE_PX)) {
      startSettleCompensation(targetId)
      return
    }

    const observeRoot = options.getContainer?.() ?? document.body ?? document.documentElement
    if (observeRoot && typeof MutationObserver !== 'undefined') {
      mutationObserver = new MutationObserver(() => {
        if (!running || lockedHashId !== targetId) return
        if (alignToTarget(targetId, ALIGN_TOLERANCE_PX)) {
          clearWaitObserver()
          startSettleCompensation(targetId)
        }
      })
      mutationObserver.observe(observeRoot, { childList: true, subtree: true })
    }

    waitTimer = setTimeout(() => {
      clearWaitObserver()
      if (lockedHashId === targetId) {
        lockedHashId = null
        lastProgrammaticScrollTop = null
      }
    }, restoreWaitMs)
  }

  function scheduleInternalLocationCleanup(locationKey: string): void {
    const timer = setTimeout(() => {
      internalLocationTimers.delete(timer)
      recentInternalLocations.delete(locationKey)
    }, INTERNAL_LOCATION_TTL_MS)
    internalLocationTimers.add(timer)
  }

  function updateHashFromScroll(): void {
    scrollRafId = 0
    if (!running || lockedHashId !== null) return

    const headingElements = queryVisibleHeadings()
    const activeId = resolveActiveSectionId({
      headings: headingElements.map(el => ({ id: el.id, top: el.getBoundingClientRect().top })),
      scrollTop: getRootScrollTop(),
      maxScrollTop: getMaxScrollTop(),
      activationLine
    })
    if (activeId === undefined) return

    const currentHash = window.location.hash
    const currentId = decodeHashId(currentHash)
    const targetId = activeId ?? ''
    if (currentId === targetId) return

    // 仅覆写空 hash、当前文档追踪的 section id 或标准 `#section-*` 锚点，避免误清除外部自定义 hash。
    if (currentHash) {
      const isTrackedId = currentId.startsWith('section-') || headingElements.some(heading => heading.id === currentId)
      if (!isTrackedId) return
    }

    const nextHash = targetId ? encodeHashFragment(targetId) : ''
    const nextUrl = `${window.location.pathname}${window.location.search}${nextHash}`
    const nextLocationKey = formatLocationKey(window.location.pathname, window.location.search, targetId)
    const prevHandledLocation = lastHandledLocation
    lastHandledLocation = nextLocationKey
    recentInternalLocations.add(nextLocationKey)

    const rollbackOnFailure = () => {
      recentInternalLocations.delete(nextLocationKey)
      if (lastHandledLocation === nextLocationKey) {
        lastHandledLocation = prevHandledLocation
      }
    }

    if (options.replaceHash) {
      try {
        const result = options.replaceHash(nextHash)
        void Promise.resolve(result).then(
          () => {
            scheduleInternalLocationCleanup(nextLocationKey)
          },
          () => {
            rollbackOnFailure()
          }
        )
      } catch {
        rollbackOnFailure()
      }
    } else {
      window.history.replaceState(window.history.state, '', nextUrl)
      scheduleInternalLocationCleanup(nextLocationKey)
    }
  }

  function onScroll(): void {
    if (!running) return
    if (lockedHashId !== null) {
      if (
        lastProgrammaticScrollTop !== null &&
        Math.abs(getRootScrollTop() - lastProgrammaticScrollTop) > USER_SCROLL_DRIFT_THRESHOLD_PX
      ) {
        cancelRecovery()
      } else {
        return
      }
    }
    if (scrollRafId !== 0) return
    scrollRafId = requestAnimationFrame(updateHashFromScroll)
  }

  function onUserScrollGesture(): void {
    if (!running || lockedHashId === null) return
    cancelRecovery()
  }

  function onPointerDown(event: PointerEvent): void {
    if (!running || lockedHashId === null) return
    if (isOverlayScrollbarPointerEvent(event)) {
      cancelRecovery()
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (!running || lockedHashId === null) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (!SCROLL_KEYS.has(event.key)) return
    if (isEditableTarget(event)) return
    cancelRecovery()
  }

  function onPopState(): void {
    if (!running) return
    popstateActive = true
    popstateLocation = getCurrentLocationKey()
    if (popstateTimer !== null) {
      clearTimeout(popstateTimer)
    }
    popstateTimer = setTimeout(() => {
      popstateActive = false
      popstateTimer = null
    }, 0)
  }

  function onHashChange(): void {
    if (!running) return
    const isPopstate = popstateActive || (popstateLocation !== null && getCurrentLocationKey() === popstateLocation)
    syncRoute({ restoreHash: !isPopstate, force: true })
  }

  function syncRoute(syncOptions: SyncRouteOptions = {}): void {
    if (!running || typeof window === 'undefined') return
    const currentLocation = getCurrentLocationKey()
    if (
      !syncOptions.force &&
      (currentLocation === lastHandledLocation || recentInternalLocations.has(currentLocation))
    ) {
      return
    }
    lastHandledLocation = currentLocation

    const matchedPopstate = popstateActive || (popstateLocation !== null && currentLocation === popstateLocation)
    popstateLocation = null

    const shouldRestore = syncOptions.restoreHash ?? !matchedPopstate
    const targetId = decodeHashId(window.location.hash)
    if (!targetId || !shouldRestore) {
      cancelRecovery()
      return
    }
    beginHashRecovery(targetId)
  }

  function start(): void {
    if (running || typeof window === 'undefined') return
    running = true
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('wheel', onUserScrollGesture, { passive: true })
    window.addEventListener('touchmove', onUserScrollGesture, { passive: true })
    window.addEventListener('pointerdown', onPointerDown, { passive: true })
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('popstate', onPopState)
    window.addEventListener('hashchange', onHashChange)
    syncRoute({ restoreHash: true, force: true })
  }

  function stop(): void {
    if (!running) return
    running = false
    cancelRecovery()
    if (popstateTimer !== null) {
      clearTimeout(popstateTimer)
      popstateTimer = null
    }
    for (const timer of internalLocationTimers) {
      clearTimeout(timer)
    }
    internalLocationTimers.clear()
    recentInternalLocations.clear()
    popstateActive = false
    popstateLocation = null
    lastHandledLocation = ''
    if (typeof window !== 'undefined') {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('wheel', onUserScrollGesture)
      window.removeEventListener('touchmove', onUserScrollGesture)
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('popstate', onPopState)
      window.removeEventListener('hashchange', onHashChange)
    }
  }

  return { start, stop, syncRoute }
}
