import type { NavItem, NavSection, SearchItem } from '@greypan/doc-demo-kit'
import type { RouteMeta, RouteRecordNormalized, RouteRecordRaw } from 'vue-router'

export type DevKitPkg = 'js-kit' | 'browser-kit' | 'deps-reload' | 'unplugin-web-components' | 'codeblock-sandbox'

export const DEV_KIT_PKGS: readonly DevKitPkg[] = Object.freeze([
  'js-kit',
  'browser-kit',
  'deps-reload',
  'unplugin-web-components',
  'codeblock-sandbox'
])

export interface RouteNavMeta {
  /** 侧边栏所属包分组 */
  section: DevKitPkg
  /** 同分组内的展示顺序 */
  order: number
  /** 侧边栏展示名（模块 slug，中英文不译） */
  label: string
}

export interface RouteSearchMeta {
  /** 搜索结果展示名：外壳页填双语；模块页可省略，默认复用 nav.label */
  zh?: string
  en?: string
  /** 额外检索关键词（中文别名、API 名、英文词等） */
  keywords?: string
  /** 外壳页搜索排序权重（缺省时模块页按包顺序 + nav.order 排在后面） */
  order?: number
}

declare module 'vue-router' {
  interface RouteMeta {
    keepAlive?: boolean
    /** 文档键（如 'js-kit/README'、'browser-kit/storage'），供路由预取消费 */
    doc?: string
    /** 侧边栏导航元数据（仅模块页声明） */
    nav?: RouteNavMeta
    /** 站内搜索索引元数据 */
    search?: RouteSearchMeta
  }
}

interface FlatRouteEntry {
  path: string
  meta: RouteMeta
}

function joinRoutePath(parent: string, segment: string): string {
  if (segment.startsWith('/')) return segment
  if (!parent || parent === '/') return `/${segment}`
  if (!segment) return parent
  return `${parent.replace(/\/+$/, '')}/${segment}`
}

function collectRouteEntries(
  routes: readonly (RouteRecordRaw | RouteRecordNormalized)[],
  parentPath = '',
  seen = new Set<string>(),
  out: FlatRouteEntry[] = []
): FlatRouteEntry[] {
  for (const route of routes) {
    const path = joinRoutePath(parentPath, route.path)
    if (route.meta && Object.keys(route.meta).length > 0 && !seen.has(path)) {
      seen.add(path)
      out.push({ path, meta: route.meta })
    }
    if (route.children?.length) {
      collectRouteEntries(route.children, path, seen, out)
    }
  }
  return out
}

/** 从路由表按包分组并按 nav.order 排序生成侧边栏导航段落。 */
export function getNavSectionsFromRoutes(
  routes: readonly (RouteRecordRaw | RouteRecordNormalized)[]
): Record<DevKitPkg, NavSection<DevKitPkg>> {
  const buckets: Record<DevKitPkg, Array<{ order: number; item: NavItem }>> = {
    'js-kit': [],
    'browser-kit': [],
    'deps-reload': [],
    'unplugin-web-components': [],
    'codeblock-sandbox': []
  }

  for (const { path, meta } of collectRouteEntries(routes)) {
    if (!meta.nav) continue
    const { section, order, label } = meta.nav
    buckets[section].push({
      order,
      item: Object.freeze({
        path,
        label,
        zhName: meta.search?.keywords ?? ''
      })
    })
  }

  const result = {} as Record<DevKitPkg, NavSection<DevKitPkg>>
  for (const pkg of DEV_KIT_PKGS) {
    const items = buckets[pkg].sort((a, b) => a.order - b.order).map(entry => entry.item)
    result[pkg] = Object.freeze({
      id: pkg,
      items: Object.freeze(items)
    })
  }
  return result
}

/** 从路由表提取站内搜索索引（外壳页按 search.order 在前，模块页按包顺序 + nav.order 在后）。 */
export function getSearchItemsFromRoutes(
  routes: readonly (RouteRecordRaw | RouteRecordNormalized)[]
): readonly SearchItem[] {
  const entries = collectRouteEntries(routes)
  const shellItems: Array<{ order: number; item: SearchItem }> = []
  const moduleItems: Array<{ pkgIndex: number; order: number; item: SearchItem }> = []

  for (const { path, meta } of entries) {
    if (!meta.search) continue
    if (meta.nav) {
      moduleItems.push({
        pkgIndex: DEV_KIT_PKGS.indexOf(meta.nav.section),
        order: meta.nav.order,
        item: {
          path,
          zh: meta.search.zh ?? meta.nav.label,
          en: meta.search.en ?? meta.nav.label,
          keywords: meta.search.keywords
        }
      })
    } else if (meta.search.zh && meta.search.en) {
      shellItems.push({
        order: meta.search.order ?? Number.MAX_SAFE_INTEGER,
        item: {
          path,
          zh: meta.search.zh,
          en: meta.search.en,
          keywords: meta.search.keywords
        }
      })
    }
  }

  shellItems.sort((a, b) => a.order - b.order)
  moduleItems.sort((a, b) => a.pkgIndex - b.pkgIndex || a.order - b.order)

  return Object.freeze([...shellItems.map(entry => entry.item), ...moduleItems.map(entry => entry.item)])
}
