import { vendorCodeSplittingGroups, type VendorCodeSplittingFramework } from './vendor-code-splitting'

/**
 * Rolldown `output.codeSplitting.groups` 条目的内部扩展定义（含 `minSize` / `maxSize`），
 * 避免修改公开包 `@greypan/web-ui` 的导出契约或耦合特定 Rolldown 内部类型路径。
 */
export interface Http2CodeSplittingGroup {
  name: string
  test: RegExp
  priority?: number
  tags?: '$initial'[]
  includeDependenciesRecursively?: boolean
  minShareCount?: number
  minSize?: number
  maxSize?: number
  maxModuleSize?: number
}

export interface Http2CodeSplittingOptions {
  framework: VendorCodeSplittingFramework
  thirdParty: readonly string[]
  /** 独立拆分的路由库包名（如 `@tanstack/react-router`），自动从 `thirdParty` 去重并与其它三方库并行加载。 */
  routerPackages?: readonly string[]
  /** 组件库分包组（通常传入 `webUiCodeSplittingGroups()`，函数内部做不可变浅拷贝）。 */
  webUiGroups: readonly Http2CodeSplittingGroup[]
  /** 位于 `web-ui` 下层的零 UI 基础工具包（默认 `['js-kit', 'browser-kit']`），单独合入 `greypan-core` 保证无环 DAG。 */
  greypanCorePackages?: readonly string[]
  /** 位于 `web-ui` 上层的应用壳工具包（默认 `['doc-demo-kit', 'route-progress', 'app-scrollbars']`），单独合入 `greypan-app-kit`。 */
  greypanAppKitPackages?: readonly string[]
  /** 可选：`web-ui-components` 按字节上限切分（默认 `0` 关闭，避免跨组件副作用循环导致 ESM TDZ）。 */
  componentMaxSize?: number
  /** `web-ui-components` 启用切分后的单块下限（字节，默认 `20_000`）。 */
  componentMinSize?: number
}

export interface Http2CodeSplittingConfig {
  groups: Http2CodeSplittingGroup[]
}

const DEFAULT_GREYPAN_CORE_PACKAGES: readonly string[] = ['js-kit', 'browser-kit']
const DEFAULT_GREYPAN_APP_KIT_PACKAGES: readonly string[] = ['doc-demo-kit', 'route-progress', 'app-scrollbars']

const ROUTER_VENDOR_PRIORITY = 29
const GREYPAN_CORE_PRIORITY = 22
const GREYPAN_APP_KIT_PRIORITY = 14
const DEFAULT_COMPONENT_MAX_SIZE = 0
const DEFAULT_COMPONENT_MIN_SIZE = 20_000

function validatePackageName(entry: string): void {
  if (
    !entry ||
    /\s/.test(entry) ||
    entry.includes('*') ||
    entry.includes('\\') ||
    entry.startsWith('/') ||
    entry.endsWith('/')
  ) {
    throw new Error(`[http2-code-splitting] Invalid package name: "${entry}"`)
  }
}

function escapePattern(entry: string): string {
  validatePackageName(entry)
  return entry.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('/', '[\\\\/]')
}

function createNodeModulesMatcher(packages: readonly string[]): RegExp {
  const alternation = packages.map(escapePattern).join('|')
  return new RegExp(String.raw`^(?!\0).*[\\/]node_modules[\\/](?:${alternation})[\\/].*\.(?:[cm]?js|ts)(?:\?[^#]*)?$`)
}

function createGreypanPackageMatcher(packages: readonly string[]): RegExp {
  const alternation = packages.map(escapePattern).join('|')
  return new RegExp(
    String.raw`^(?!\0).*[\\/](?:packages[\\/](?:${alternation})|@greypan[\\/](?:${alternation}))[\\/]dist[\\/].*\.m?js(?:\?[^#]*)?$`
  )
}

/**
 * 为 Vite 8+（Rolldown）文档与演示应用构造面向 HTTP/2 多路复用的无环首屏分包配置：
 * - 全部自定义分组严格限定 `tags: ['$initial']`，不设置全局顶层 `minSize`，保证异步路由、
 *   wuchale 语种包与文档示例 chunk 100% 原生隔离；
 * - 严格分层 DAG 优先级偏序（消除跨 chunk 循环依赖与 ESM TDZ）：
 *   `35 (framework-vendor) > 30 (lit) > 29 (router-vendor) > 28 (third-party-vendor) > 25 (web-ui-icons) > 22 (greypan-core) > 20 (web-ui-shared) > 15 (web-ui-components) > 14 (greypan-app-kit)`；
 * - 将底层 `js-kit`/`browser-kit` 收拢至 `greypan-core`，上层壳包收拢至 `greypan-app-kit`，
 *   独立拆分路由库与三方库并行加载，消除首屏细碎微包瀑布流并保证静态依赖图严格无环。
 */
export function createHttp2CodeSplitting(options: Http2CodeSplittingOptions): Http2CodeSplittingConfig {
  const routerPackages = options.routerPackages ?? []
  const routerSet = new Set(routerPackages)
  const dedupedThirdParty = options.thirdParty.filter(pkg => !routerSet.has(pkg))
  const corePackages = options.greypanCorePackages ?? DEFAULT_GREYPAN_CORE_PACKAGES
  const appKitPackages = options.greypanAppKitPackages ?? DEFAULT_GREYPAN_APP_KIT_PACKAGES
  const componentMaxSize = options.componentMaxSize ?? DEFAULT_COMPONENT_MAX_SIZE
  const componentMinSize = options.componentMinSize ?? DEFAULT_COMPONENT_MIN_SIZE
  if (!Number.isFinite(componentMaxSize) || componentMaxSize < 0) {
    throw new Error(
      `[http2-code-splitting] componentMaxSize must be a non-negative finite number, got ${componentMaxSize}`
    )
  }
  if (!Number.isFinite(componentMinSize) || componentMinSize < 0) {
    throw new Error(
      `[http2-code-splitting] componentMinSize must be a non-negative finite number, got ${componentMinSize}`
    )
  }
  if (componentMaxSize > 0 && componentMinSize > componentMaxSize) {
    throw new Error(
      `[http2-code-splitting] componentMinSize (${componentMinSize}) must not exceed componentMaxSize (${componentMaxSize})`
    )
  }

  const enhancedWebUiGroups: Http2CodeSplittingGroup[] = options.webUiGroups.map(group => {
    if (group.name === 'web-ui-components' && componentMaxSize > 0 && Number.isFinite(componentMaxSize)) {
      return {
        ...group,
        maxSize: componentMaxSize,
        minSize: componentMinSize
      }
    }
    return { ...group }
  })

  const groups: Http2CodeSplittingGroup[] = [
    ...vendorCodeSplittingGroups({
      framework: options.framework,
      thirdParty: dedupedThirdParty
    }),
    ...enhancedWebUiGroups
  ]

  if (routerPackages.length > 0) {
    groups.push({
      name: `${options.framework}-router-vendor`,
      test: createNodeModulesMatcher(routerPackages),
      priority: ROUTER_VENDOR_PRIORITY,
      tags: ['$initial']
    })
  }

  if (corePackages.length > 0) {
    groups.push({
      name: 'greypan-core',
      test: createGreypanPackageMatcher(corePackages),
      priority: GREYPAN_CORE_PRIORITY,
      tags: ['$initial'],
      includeDependenciesRecursively: false
    })
  }

  if (appKitPackages.length > 0) {
    groups.push({
      name: 'greypan-app-kit',
      test: createGreypanPackageMatcher(appKitPackages),
      priority: GREYPAN_APP_KIT_PRIORITY,
      tags: ['$initial'],
      includeDependenciesRecursively: false
    })
  }

  groups.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))

  return { groups }
}
