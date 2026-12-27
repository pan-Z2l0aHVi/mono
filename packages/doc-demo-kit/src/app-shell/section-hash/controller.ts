import { getRootScrollTop } from '@greypan/browser-kit'

import { DOC_HEADING_SCROLL_MARGIN } from '../../content/nodes'

import { createHeadingTracker } from './headings'
import {
  createHashRecoveryManager,
  getMaxScrollTop,
  isEditableTarget,
  isOverlayScrollbarPointerEvent,
  SCROLL_KEYS
} from './recovery'
import {
  decodeHashId,
  DOC_SECTION_HEADING_SELECTOR,
  encodeHashFragment,
  formatLocationKey,
  resolveActiveSectionId
} from './resolve'

const DEFAULT_ACTIVATION_SLACK = 16
const DEFAULT_RESTORE_WAIT_MS = 5000
const DEFAULT_SETTLE_WINDOW_MS = 1500
const DEFAULT_SCROLL_COMMIT_DEBOUNCE_MS = 150
const INTERNAL_LOCATION_TTL_MS = 250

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
  /** 滚动停顿提交 URL hash 的防抖时间（ms），默认 150。 */
  scrollCommitDebounceMs?: number
  /**
   * 宿主路由 hash 替换适配器：接收归一化后的 hash（如 `'#section-5'` 或 `''`）。
   * 需保持路由器内部状态与浏览器 URL 同步、不新增历史条目、不触发进度条与滚动重置。
   * 未提供时回退为 `window.history.replaceState(window.history.state, '', nextUrl)`。
   */
  replaceHash?: (nextHash: string) => void | Promise<unknown>
  /** 每次确认提交活跃章节（或回到页首清空章节）时回调，便于未来扩展目录同步或埋点。 */
  onSectionCommit?: (sectionId: string | null) => void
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
  /** 立即提交挂起的滚动章节（若无挂起或处于恢复锁中则空操作）。 */
  flush(): void
  /** 纯 O(1) 读取最近一次已提交或初始恢复对齐的章节 id（不触发 DOM 查询或布局读取）。 */
  getActiveSectionId(): string | null
}

interface CommitPlan {
  readonly activeId: string | null
  readonly nextHash: string
  readonly nextUrl: string
  readonly nextLocationKey: string
}

function getCurrentLocationKey(): string {
  return formatLocationKey(window.location.pathname, window.location.search, decodeHashId(window.location.hash))
}

function getCurrentUrl(): string {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`
}

/**
 * 文档站共享的滚动章节 hash 同步与刷新定位恢复控制器。
 *
 * 契约要点：
 * - 活跃滚动期间零 `querySelectorAll`、零 `getBoundingClientRect`、零 `replaceHash`；停顿后由尾部防抖（默认 150ms）单次提交（避免离散滚轮事件频繁触发原生 `scrollend` 击穿节流）。
 * - `visibilitychange(hidden)` 走常规 `flush()` 保持路由器同步；`pagehide` 对未落盘或异步在途的提交同步 `history.replaceState` 兜底，确保滚动后瞬时刷新也能恢复章节位置。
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
  const scrollCommitDebounceMs = options.scrollCommitDebounceMs ?? DEFAULT_SCROLL_COMMIT_DEBOUNCE_MS
  const activationLine = scrollMargin + activationSlack

  let running = false
  let activeSectionId: string | null = null
  let lastHandledLocation = ''

  let pendingScrollCommit = false
  let scrollDebounceTimer: ReturnType<typeof setTimeout> | null = null
  let inFlightCommitUrl: string | null = null
  let commitToken = 0
  let bypassedRouterOnPageHide = false

  let popstateActive = false
  let popstateLocation: string | null = null
  let popstateTimer: ReturnType<typeof setTimeout> | null = null
  const recentInternalLocations = new Set<string>()
  const internalLocationTimers = new Set<ReturnType<typeof setTimeout>>()

  const headingTracker = createHeadingTracker({
    getContainer: options.getContainer,
    headingSelector
  })

  function updateActiveSection(nextId: string | null): void {
    if (activeSectionId === nextId) return
    activeSectionId = nextId
    options.onSectionCommit?.(nextId)
  }

  const recovery = createHashRecoveryManager({
    headingTracker,
    getContainer: options.getContainer,
    scrollMargin,
    restoreWaitMs,
    settleWindowMs,
    isRunning: () => running,
    onAligned: targetId => {
      updateActiveSection(targetId)
    }
  })

  function clearDebounceTimer(): void {
    if (scrollDebounceTimer !== null) {
      clearTimeout(scrollDebounceTimer)
      scrollDebounceTimer = null
    }
  }

  /**
   * 统一失效所有挂起与在途滚动提交，防止跨路由、`popstate`、`hashchange` 或 `stop()` 后
   * `pagehide` 误将旧页面在途 URL 写入新路由历史栈。
   */
  function invalidatePendingScrollCommit(): void {
    clearDebounceTimer()
    pendingScrollCommit = false
    inFlightCommitUrl = null
    commitToken += 1
  }

  function scheduleInternalLocationCleanup(locationKey: string): void {
    const timer = setTimeout(() => {
      internalLocationTimers.delete(timer)
      recentInternalLocations.delete(locationKey)
    }, INTERNAL_LOCATION_TTL_MS)
    internalLocationTimers.add(timer)
  }

  function resolveCommitPlan(): CommitPlan | null {
    const headingElements = headingTracker.getHeadings()
    const activeId = resolveActiveSectionId({
      headings: headingElements.map(el => ({ id: el.id, top: el.getBoundingClientRect().top })),
      scrollTop: getRootScrollTop(),
      maxScrollTop: getMaxScrollTop(),
      activationLine
    })
    if (activeId === undefined) return null

    updateActiveSection(activeId)

    const currentHash = window.location.hash
    const currentId = decodeHashId(currentHash)
    const targetId = activeId ?? ''
    if (currentId === targetId) return null

    // 仅覆写空 hash、当前文档追踪的 section id 或标准 `#section-*` 锚点，避免误清除外部自定义 hash。
    if (currentHash) {
      const isTrackedId = currentId.startsWith('section-') || headingElements.some(heading => heading.id === currentId)
      if (!isTrackedId) return null
    }

    const nextHash = targetId ? encodeHashFragment(targetId) : ''
    const nextUrl = `${window.location.pathname}${window.location.search}${nextHash}`
    const nextLocationKey = formatLocationKey(window.location.pathname, window.location.search, targetId)
    return { activeId, nextHash, nextUrl, nextLocationKey }
  }

  function commitCurrentSection(): void {
    clearDebounceTimer()
    pendingScrollCommit = false
    if (!running || recovery.isLocked()) return

    const plan = resolveCommitPlan()
    if (!plan) return

    const token = ++commitToken
    const prevHandledLocation = lastHandledLocation
    lastHandledLocation = plan.nextLocationKey
    recentInternalLocations.add(plan.nextLocationKey)

    const rollbackOnFailure = () => {
      if (commitToken === token) {
        inFlightCommitUrl = null
      }
      recentInternalLocations.delete(plan.nextLocationKey)
      if (lastHandledLocation === plan.nextLocationKey) {
        lastHandledLocation = prevHandledLocation
      }
    }

    if (options.replaceHash) {
      inFlightCommitUrl = plan.nextUrl
      try {
        const result = options.replaceHash(plan.nextHash)
        void Promise.resolve(result).then(
          () => {
            if (commitToken === token) {
              inFlightCommitUrl = null
            }
            scheduleInternalLocationCleanup(plan.nextLocationKey)
          },
          () => {
            rollbackOnFailure()
          }
        )
      } catch {
        rollbackOnFailure()
      }
    } else {
      window.history.replaceState(window.history.state, '', plan.nextUrl)
      scheduleInternalLocationCleanup(plan.nextLocationKey)
    }
  }

  function scheduleScrollCommit(): void {
    pendingScrollCommit = true
    clearDebounceTimer()
    scrollDebounceTimer = setTimeout(commitCurrentSection, scrollCommitDebounceMs)
  }

  function flush(): void {
    if (!running || recovery.isLocked() || !pendingScrollCommit) return
    commitCurrentSection()
  }

  function onScroll(): void {
    if (!running) return
    if (recovery.isLocked()) {
      if (!recovery.checkUserScrollDrift()) return
    }
    scheduleScrollCommit()
  }

  function onVisibilityChange(): void {
    if (!running || document.visibilityState !== 'hidden') return
    flush()
  }

  function onPageHide(): void {
    if (!running || recovery.isLocked()) return
    if (!pendingScrollCommit && inFlightCommitUrl === null) return

    let targetUrl: string | null = null
    let targetLocationKey: string | null = null

    if (pendingScrollCommit) {
      const plan = resolveCommitPlan()
      if (plan) {
        targetUrl = plan.nextUrl
        targetLocationKey = plan.nextLocationKey
      }
    } else if (inFlightCommitUrl !== null && getCurrentUrl() !== inFlightCommitUrl) {
      const parsed = new URL(inFlightCommitUrl, window.location.origin)
      if (parsed.pathname === window.location.pathname && parsed.search === window.location.search) {
        targetUrl = inFlightCommitUrl
        targetLocationKey = formatLocationKey(parsed.pathname, parsed.search, decodeHashId(parsed.hash))
      }
    }

    invalidatePendingScrollCommit()

    if (targetUrl !== null && targetLocationKey !== null) {
      lastHandledLocation = targetLocationKey
      recentInternalLocations.add(targetLocationKey)
      window.history.replaceState(window.history.state, '', targetUrl)
      bypassedRouterOnPageHide = true
      scheduleInternalLocationCleanup(targetLocationKey)
    }
  }

  function onPageShow(event: PageTransitionEvent): void {
    if (!running || !event.persisted || !bypassedRouterOnPageHide) return
    bypassedRouterOnPageHide = false
    if (!options.replaceHash) return

    const currentLocationKey = getCurrentLocationKey()
    lastHandledLocation = currentLocationKey
    recentInternalLocations.add(currentLocationKey)
    try {
      const result = options.replaceHash(window.location.hash)
      void Promise.resolve(result).then(
        () => scheduleInternalLocationCleanup(currentLocationKey),
        () => recentInternalLocations.delete(currentLocationKey)
      )
    } catch {
      recentInternalLocations.delete(currentLocationKey)
    }
  }

  function onUserScrollGesture(): void {
    if (!running || !recovery.isLocked()) return
    recovery.cancel()
  }

  function onPointerDown(event: PointerEvent): void {
    if (!running || !recovery.isLocked()) return
    if (isOverlayScrollbarPointerEvent(event)) {
      recovery.cancel()
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (!running || !recovery.isLocked()) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (!SCROLL_KEYS.has(event.key)) return
    if (isEditableTarget(event)) return
    recovery.cancel()
  }

  function onPopState(): void {
    if (!running) return
    invalidatePendingScrollCommit()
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
    const currentLocation = getCurrentLocationKey()
    if (!popstateActive && (currentLocation === lastHandledLocation || recentInternalLocations.has(currentLocation))) {
      return
    }
    invalidatePendingScrollCommit()
    const isPopstate = popstateActive || (popstateLocation !== null && currentLocation === popstateLocation)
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
    invalidatePendingScrollCommit()
    headingTracker.invalidate()

    const matchedPopstate = popstateActive || (popstateLocation !== null && currentLocation === popstateLocation)
    popstateLocation = null

    const shouldRestore = syncOptions.restoreHash ?? !matchedPopstate
    const targetId = decodeHashId(window.location.hash)
    if (!targetId || !shouldRestore) {
      recovery.cancel()
      if (!targetId) {
        updateActiveSection(null)
      }
      return
    }
    recovery.begin(targetId)
  }

  function start(): void {
    if (running || typeof window === 'undefined') return
    running = true
    headingTracker.syncContainer()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('wheel', onUserScrollGesture, { passive: true })
    window.addEventListener('touchmove', onUserScrollGesture, { passive: true })
    window.addEventListener('pointerdown', onPointerDown, { passive: true })
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('popstate', onPopState)
    window.addEventListener('hashchange', onHashChange)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    document.addEventListener('visibilitychange', onVisibilityChange)
    syncRoute({ restoreHash: true, force: true })
  }

  function stop(): void {
    if (!running) return
    running = false
    invalidatePendingScrollCommit()
    recovery.cancel()
    headingTracker.dispose()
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
    bypassedRouterOnPageHide = false
    lastHandledLocation = ''
    activeSectionId = null
    if (typeof window !== 'undefined') {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('wheel', onUserScrollGesture)
      window.removeEventListener('touchmove', onUserScrollGesture)
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('popstate', onPopState)
      window.removeEventListener('hashchange', onHashChange)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }

  function getActiveSectionId(): string | null {
    return activeSectionId
  }

  return { start, stop, syncRoute, flush, getActiveSectionId }
}
