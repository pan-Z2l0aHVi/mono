import type { RouteLocationNormalizedLoadedGeneric, RouteLocationRaw, Router } from 'vue-router'

import { ensureExampleDocs } from '@/i18n/locale'

function docsForRoute(route: Pick<RouteLocationNormalizedLoadedGeneric, 'matched'>): readonly string[] {
  const docs: string[] = []
  for (const record of route.matched) {
    if (record.meta.doc) docs.push(record.meta.doc)
  }
  return docs
}

export function ensureRouteData(route: Pick<RouteLocationNormalizedLoadedGeneric, 'matched'>) {
  const docs = docsForRoute(route)
  return docs.length ? ensureExampleDocs(docs) : Promise.resolve()
}

const intentSeen = new Set<string>()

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
  const docs = docsForRoute(resolved)
  if (docs.length) {
    void ensureExampleDocs(docs).catch(() => intentSeen.delete(resolved.fullPath))
  }
}
