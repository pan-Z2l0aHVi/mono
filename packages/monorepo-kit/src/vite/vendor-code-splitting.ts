/**
 * Rolldown `output.codeSplitting.groups` 条目的最小结构定义，避免下游消费方耦合特定
 * `vite-plus` / Rolldown 内部类型路径。
 */
export interface VendorCodeSplittingGroup {
  name: string
  test: RegExp
  priority: number
  tags: '$initial'[]
}

export type VendorCodeSplittingFramework = 'vue' | 'react'

export interface VendorCodeSplittingOptions {
  framework: VendorCodeSplittingFramework
  thirdParty: readonly string[]
}

const FRAMEWORK_CORE_PACKAGES: Record<VendorCodeSplittingFramework, readonly string[]> = {
  vue: ['vue', '@vue', 'vue-router', 'pinia'],
  react: ['react', 'react-dom']
}

const FRAMEWORK_VENDOR_PRIORITY = 35
const THIRD_PARTY_VENDOR_PRIORITY = 28

function validatePackageEntry(entry: string): void {
  if (entry.length === 0 || entry.trim() !== entry) {
    throw new Error(`Invalid vendor package entry "${entry}": must be a non-empty trimmed package name or scope.`)
  }
  if (entry.includes('*')) {
    throw new Error(
      `Invalid vendor package entry "${entry}": wildcards ("*") are not allowed; pass a package name or scope prefix instead.`
    )
  }
  if (entry.startsWith('/') || entry.endsWith('/') || entry.includes('\\')) {
    throw new Error(
      `Invalid vendor package entry "${entry}": must not contain backslashes or leading/trailing slashes.`
    )
  }
}

function escapePackagePattern(entry: string): string {
  validatePackageEntry(entry)
  return entry.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('/', '[\\\\/]')
}

function createVendorModuleMatcher(packages: readonly string[]): RegExp {
  const alternation = packages.map(escapePackagePattern).join('|')
  return new RegExp(String.raw`^(?!\0).*[\\/]node_modules[\\/](?:${alternation})[\\/].*\.(?:[cm]?js|ts)(?:\?[^#]*)?$`)
}

/**
 * 为 Vite 8+（Rolldown）前端应用生成统一的双层框架 vendor 分包配置：
 * - `${framework}-vendor`（`priority: 35`）：框架官方核心栈
 * - `${framework}-third-party-vendor`（`priority: 28`）：社区三方生态包（`thirdParty` 为空时省略）
 *
 * 所有分组均限定 `tags: ['$initial']`、锚定 JS/TS 模块后缀（排除 `.css` 等非 JS 资产），
 * 且故意省略 `includeDependenciesRecursively` 以使用 Rolldown 默认的 `true`，自动收纳
 * 底层三方包的内部传递依赖（如 `scheduler`、`nostics`、`@tanstack/query-core`）。
 *
 * 优先级设计位于 `@greypan/web-ui/vite` 的 `webUiCodeSplittingGroups()`（`30 / 25 / 20 / 15`）上下两侧：
 * `35 (framework) > 30 (lit) > 28 (third-party) > 25 (web-ui-icons) > 20 (web-ui-shared) > 15 (web-ui-components)`。
 */
export function vendorCodeSplittingGroups(options: VendorCodeSplittingOptions): VendorCodeSplittingGroup[] {
  const corePackages = FRAMEWORK_CORE_PACKAGES[options.framework]
  const groups: VendorCodeSplittingGroup[] = [
    {
      name: `${options.framework}-vendor`,
      test: createVendorModuleMatcher(corePackages),
      priority: FRAMEWORK_VENDOR_PRIORITY,
      tags: ['$initial']
    }
  ]

  if (options.thirdParty.length > 0) {
    groups.push({
      name: `${options.framework}-third-party-vendor`,
      test: createVendorModuleMatcher(options.thirdParty),
      priority: THIRD_PARTY_VENDOR_PRIORITY,
      tags: ['$initial']
    })
  }

  return groups
}
