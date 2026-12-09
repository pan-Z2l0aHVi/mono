import { routeExampleDocs } from '@greypan/doc-demo-kit/web-ui-catalog'
import type { Router, RouteLocationRaw } from 'vue-router'

import { ensureExampleDocs } from '@/i18n/locale'

/** 路由跳转前必须就绪的文档示例；任一失败即整体拒绝。 */
export function ensureRouteData(path: string) {
  const docs = routeExampleDocs(path)
  return docs.length ? ensureExampleDocs(docs) : Promise.resolve()
}

const intentSeen = new Set<string>()

/**
 * 意图预取（hover / focus / touchstart）：解析 matched 组件触发 chunk 下载，同时预热文档示例。
 * 同一个目标只做一次；任何失败静默，真正的失败由跳转时的守卫呈现。
 */
export function prefetchRouteIntent(router: Router, to: RouteLocationRaw) {
  const resolved = router.resolve(to)
  if (intentSeen.has(resolved.fullPath)) return
  intentSeen.add(resolved.fullPath)

  for (const record of resolved.matched) {
    const component = record.components?.default
    if (typeof component === 'function' && !('displayName' in component) && !('__vccOpts' in component)) {
      void (component as () => Promise<unknown>)().catch(() => intentSeen.delete(resolved.fullPath))
    }
  }
  const docs = routeExampleDocs(resolved.path)
  if (docs.length) {
    void ensureExampleDocs(docs).catch(() => intentSeen.delete(resolved.fullPath))
  }
}
