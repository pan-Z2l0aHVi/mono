export const DEFAULT_SANDBOX_FLAG = 'sandbox'
export const SANDBOX_THEME_ELEMENT_ID = 'codeblock-sandbox-theme'
export const SANDBOX_ROOT_ELEMENT_ID = 'codeblock-sandbox-root'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 判断围栏 `meta` 字符串中是否包含独立标记（默认 `sandbox`）。 */
export function hasSandboxFlag(meta: string | undefined, flag: string = DEFAULT_SANDBOX_FLAG): boolean {
  if (!meta) return false
  const normalizedFlag = flag.trim()
  if (!normalizedFlag) return false
  const pattern = new RegExp(`(?:^|\\s)${escapeRegExp(normalizedFlag)}(?:\\s|$)`)
  return pattern.test(meta)
}

/**
 * 由命名空间（相对 `generatedDir` 的目录名，如 `js-kit`）与 `MetaNode.path`（如 `./codeblock/abc.ts`）
 * 派生唯一沙箱模块 ID（如 `js-kit/abc`）。
 */
export function resolveSandboxId(namespace: string, nodePath: string | undefined): string | undefined {
  if (!nodePath) return undefined
  const normalized = nodePath.replace(/^\.\//, '')
  const file = normalized.split('/').at(-1)
  if (!file) return undefined
  const dot = file.lastIndexOf('.')
  const stem = dot > 0 ? file.slice(0, dot) : file
  if (!stem) return undefined
  const ns = namespace.replace(/^\/+|\/+$/g, '')
  return ns ? `${ns}/${stem}` : stem
}
