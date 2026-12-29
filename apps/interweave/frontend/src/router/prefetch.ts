import type { FetchQueryOptions, QueryClient } from '@tanstack/vue-query'
import type { LocationQuery, Router, RouteLocationRaw } from 'vue-router'

export type RoutePrefetcher = (
  query: LocationQuery
) => Array<FetchQueryOptions<unknown, Error, unknown, readonly unknown[]>>

// 集中式路由数据预取注册表：后续页面需要路由级预取数据时按路径登记即可。
const prefetchers: Record<string, RoutePrefetcher> = {}

function normalize(path: string) {
  return path.length > 1 ? path.replace(/\/$/, '') : path
}

/** 注册指定路径的路由预取器，返回注销函数以便模块卸载或测试清理。 */
export function registerRoutePrefetcher(path: string, prefetcher: RoutePrefetcher): () => void {
  const key = normalize(path)
  prefetchers[key] = prefetcher
  return () => {
    if (prefetchers[key] === prefetcher) {
      delete prefetchers[key]
    }
  }
}

/** 路由跳转前必须就绪的数据；真 SWR：首次无缓存阻塞等待，已有缓存（哪怕过期）立即切页并在后台静默 revalidate。 */
export function ensureRouteData(queryClient: QueryClient, path: string, query: LocationQuery) {
  const options = prefetchers[normalize(path)]?.(query) ?? []
  return Promise.all(
    options.map(item =>
      queryClient.ensureQueryData({
        ...item,
        retry: item.retry ?? false,
        revalidateIfStale: true
      })
    )
  )
}

const intentSeen = new Set<string>()

/** 清除意图预取去重记录（主要用于测试隔离）。 */
export function clearPrefetchIntentCache() {
  intentSeen.clear()
}

/**
 * 意图预取（hover / focus / touchstart）：解析 matched 组件触发 chunk 下载，同时预热数据。
 * 同一个目标只做一次；任何失败静默且不触发重试，真正的失败由跳转时的守卫呈现。
 */
export function prefetchRouteIntent(router: Router, queryClient: QueryClient, to: RouteLocationRaw) {
  const resolved = router.resolve(to)
  if (intentSeen.has(resolved.fullPath)) return
  intentSeen.add(resolved.fullPath)

  for (const record of resolved.matched) {
    const component = record.components?.default
    if (typeof component === 'function' && !('displayName' in component) && !('__vccOpts' in component)) {
      void (component as () => Promise<unknown>)().catch(() => intentSeen.delete(resolved.fullPath))
    }
  }
  const options = prefetchers[normalize(resolved.path)]?.(resolved.query) ?? []
  for (const item of options) {
    void queryClient.prefetchQuery({
      ...item,
      retry: item.retry ?? false,
      meta: {
        ...item.meta,
        silentError: item.meta?.silentError ?? true
      }
    })
  }
}
