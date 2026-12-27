import { decodeHashId } from '@greypan/browser-kit/section-hash'

import { DOC_HEADING_SCROLL_MARGIN } from '../../content/nodes'

export function escapeCssId(id: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(id)
  }
  return id
    .replace(/([^\w-])/g, '\\$1')
    .replace(/^(\d)/, '\\3$1 ')
    .replace(/^-(\d)/, '-\\3$1 ')
    .replace(/^-$/, '\\-')
}

export interface ScrollSpyNavigationGuard {
  track<T>(targetFullPath: string, run: () => Promise<T> | T): Promise<T>
  consume(fullPath: string): boolean
}

export interface RouteLocationLike {
  readonly path: string
  readonly fullPath: string
  readonly hash?: string
  readonly matched?: readonly unknown[]
}

export interface ScrollBehaviorSavedPosition {
  readonly left: number
  readonly top: number
}

export type DocScrollBehaviorResult =
  | false
  | ScrollBehaviorSavedPosition
  | { readonly el: HTMLElement | string; readonly top: number }
  | { readonly top: number }

export interface VueRouterLike<TQuery = Record<string, unknown>> {
  readonly currentRoute: {
    readonly value: {
      readonly path: string
      readonly query: TQuery
    }
  }
  resolve(to: { path: string; query: TQuery; hash: string }): { readonly fullPath: string }
  replace(to: { path: string; query: TQuery; hash: string }): void | Promise<unknown>
}

export interface TanStackRouterLike {
  navigate(options: {
    to: '.'
    params: true
    search: true
    hash: string | undefined
    replace: true
    resetScroll: false
    hashScrollIntoView: false
  }): void | Promise<unknown>
}

/**
 * 供 Vue Router 等带 `scrollBehavior` 的宿主配对使用：仅在单次 scroll-spy `router.replace`
 * 对应的目标 `fullPath` 命中时返回 true 以跳过路由滚动。
 *
 * Vue Router 4 在 `router.replace()` resolve 之后的 `nextTick()` 中才调用 `scrollBehavior`：
 * - 若 `run()` 抛出异常或返回 truthy（Vue Router `NavigationFailure`），立即按单调令牌清零；
 * - 若 `run()` 正常完成，保留令牌至 `scrollBehavior` 消费，并用单次 `setTimeout(..., 0)` 兜底回收，
 *   确保即便宿主未注册 `scrollBehavior` 也不会污染后续导航。
 */
export function createScrollSpyNavigationGuard(): ScrollSpyNavigationGuard {
  let nextToken = 0
  let pending: { token: number; targetFullPath: string } | null = null

  function clearIfCurrent(token: number): void {
    if (pending?.token === token) {
      pending = null
    }
  }

  return {
    async track<T>(targetFullPath: string, run: () => Promise<T> | T): Promise<T> {
      const token = ++nextToken
      pending = { token, targetFullPath }
      try {
        const result = await run()
        if (result) {
          // Vue Router 导航中止/取消/重复时会 resolve 为 NavigationFailure 对象，不会触发 scrollBehavior。
          clearIfCurrent(token)
        } else {
          setTimeout(() => clearIfCurrent(token), 0)
        }
        return result
      } catch (error) {
        clearIfCurrent(token)
        throw error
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

function stripHash(fullPath: string): string {
  const hashIndex = fullPath.indexOf('#')
  return hashIndex >= 0 ? fullPath.slice(0, hashIndex) : fullPath
}

/**
 * 判断 Vue Router 导航是否仅为同路径同查询参数的 hash 变更（用于跳过进度条与数据预载）。
 * 排除 `from.matched.length === 0` 的 `START_LOCATION` 初始加载，避免冷启动 `/#section-a` 被误判。
 */
export function isHashOnlyNavigation(to: RouteLocationLike, from: RouteLocationLike): boolean {
  if (from.matched && from.matched.length === 0) return false
  return to.path === from.path && stripHash(to.fullPath) === stripHash(from.fullPath)
}

/**
 * 创建文档站通用的 Vue Router `scrollBehavior`：
 * 1. scroll-spy 自身发起的 `router.replace` 返回 `false`（不干扰当前阅读位置）；
 * 2. 前进/后退优先恢复 `savedPosition`；
 * 3. 带 hash 跳转安全解码并优先按 `getElementById` 定位，未挂载时回退安全转义选择器，避免 `SyntaxError`；
 * 4. 其余新页面导航回到页首 `{ top: 0 }`。
 */
export function createDocScrollBehavior(guard: ScrollSpyNavigationGuard, scrollMargin = DOC_HEADING_SCROLL_MARGIN) {
  return (
    to: RouteLocationLike,
    _from: RouteLocationLike,
    savedPosition: ScrollBehaviorSavedPosition | null
  ): DocScrollBehaviorResult => {
    if (guard.consume(to.fullPath)) return false
    if (savedPosition) return savedPosition
    if (to.hash) {
      const id = decodeHashId(to.hash)
      if (!id) return { top: 0 }
      const targetEl = typeof document !== 'undefined' ? document.getElementById(id) : null
      if (targetEl) return { el: targetEl, top: scrollMargin }
      return { el: `#${escapeCssId(id)}`, top: scrollMargin }
    }
    return { top: 0 }
  }
}

/** 创建 Vue Router 的 `replaceHash` 适配器：实时读取 `router.currentRoute.value` 并由守卫包裹 `router.replace`。 */
export function createVueRouterSectionHashReplace<TQuery>(
  router: VueRouterLike<TQuery>,
  guard: ScrollSpyNavigationGuard
): (nextHash: string) => Promise<unknown> {
  return nextHash => {
    const current = router.currentRoute.value
    const targetLocation = { path: current.path, query: current.query, hash: nextHash }
    const targetFullPath = router.resolve(targetLocation).fullPath
    return guard.track(targetFullPath, () => router.replace(targetLocation))
  }
}

/** 创建 TanStack Router 的 `replaceHash` 适配器：保持 `params`/`search` 不变，不重置滚动、不新增历史条目。 */
export function createTanStackRouterSectionHashReplace(
  router: TanStackRouterLike
): (nextHash: string) => void | Promise<unknown> {
  return nextHash =>
    router.navigate({
      to: '.',
      params: true,
      search: true,
      hash: decodeHashId(nextHash) || undefined,
      replace: true,
      resetScroll: false,
      hashScrollIntoView: false
    })
}
