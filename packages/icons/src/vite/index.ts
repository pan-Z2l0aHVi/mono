import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

interface SetPrefix {
  set: string
  prefix: string
}

export interface IconsDevPluginOptions {
  /** 显式指定 `@greypan/icons/dist/sets` 目录，跳过包解析。 */
  setsDir?: string
  /** 显式指定消费方包根目录，仅从该目录向上查找 `@greypan/icons`。 */
  root?: string
  /**
   * 额外放行的 `node_modules` 文件匹配规则（接收标准化 POSIX 文件路径）。
   * 仅覆盖默认的 `node_modules` 跳过判定，不会绕过 `\0`、`?raw`/`?url`/`?worker`、
   * 扩展名检查、自身 `dist/` 或 `setsDir` 防护。
   */
  include?: RegExp | ((id: string) => boolean)
}

interface MinimalModuleNode {
  id: string | null
}

interface MinimalModuleGraph {
  idToModuleMap?: Map<string, MinimalModuleNode>
  invalidateModule?: (mod: MinimalModuleNode) => void
}

interface MinimalEnvironment {
  moduleGraph?: MinimalModuleGraph
}

interface HotUpdateContext {
  file: string
  server: {
    environments?: Record<string, MinimalEnvironment>
  }
}

/**
 * 采用结构化窄插件类型而非直接引用 `import('vite').Plugin`，
 * 避免多 Vite 实例并存（pnpm peer / 插件嵌套）时触发 `TS2321` 类型不兼容。
 */
export interface IconsDevPlugin {
  name: string
  apply: 'serve'
  enforce: 'pre'
  configResolved(config: { root: string }): void
  resolveId(source: string): string | null
  load(id: string): { code: string; map: { mappings: '' } } | null
  hotUpdate(ctx: HotUpdateContext): MinimalModuleNode[] | undefined
  transform(code: string, id: string): { code: string; map: null } | null
}

export const VIRTUAL_ICON_PREFIX = 'virtual:greypan-icon/'
const RESOLVED_ICON_PREFIX = '\0greypan-icon:'
const SET_NAME_RE = /^[a-z0-9-]+$/
const IDENT_RE = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/
const ICON_IMPORT_RE = /\bimport\s*\{([^}]+)\}\s*from\s*(['"])@greypan\/icons(?:\/([a-z0-9-]+))?\2/g
const RESERVED_SUBPATHS = new Set(['vite'])
const NON_SCRIPT_QUERY_RE = /(?:^|&)(?:raw|url|worker|sharedworker)(?:=|&|$)/
const TRANSFORM_EXT_RE = /\.(?:[cm]?js|[cm]?ts|tsx|jsx|vue)$/
const EXPORT_LINE_RE = /^export const ([a-zA-Z_$][a-zA-Z0-9_$]*) = /

function normalizePosixPath(value: string): string {
  const normalized = value.replaceAll('\\', '/')
  return normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized
}

function tryRealpath(targetPath: string): string | null {
  try {
    return fs.realpathSync(targetPath)
  } catch {
    return null
  }
}

function isPathInsideDir(filePath: string, dirPath: string): boolean {
  const normalizedFile = normalizePosixPath(filePath)
  const normalizedDir = normalizePosixPath(dirPath)
  return normalizedFile === normalizedDir || normalizedFile.startsWith(`${normalizedDir}/`)
}

function stripHashAndQuery(id: string): { filePath: string; query: string } {
  const noHash = id.split('#', 1)[0] ?? id
  const queryIdx = noHash.indexOf('?')
  if (queryIdx === -1) return { filePath: noHash, query: '' }
  return {
    filePath: noHash.slice(0, queryIdx),
    query: noHash.slice(queryIdx + 1)
  }
}

function isExternalNodeModule(normalizedPath: string): boolean {
  const marker = '/node_modules/'
  const idx = normalizedPath.lastIndexOf(marker)
  if (idx === -1) return false
  const rest = normalizedPath.slice(idx + marker.length)
  // 放行 pnpm 虚拟 store 或未 realpath 的 workspace `@greypan/*` 包（排除 `@greypan/icons` 自身）。
  if (rest.startsWith('@greypan/') && !rest.startsWith('@greypan/icons/')) {
    return false
  }
  return true
}

function shouldIncludeId(normalizedPath: string, include: IconsDevPluginOptions['include']): boolean {
  if (!include) return false
  if (typeof include === 'function') return include(normalizedPath)
  if (include.global || include.sticky) {
    return new RegExp(include.source, include.flags.replace(/[gy]/g, '')).test(normalizedPath)
  }
  return include.test(normalizedPath)
}

function toCamel(setName: string): string {
  return setName.replace(/-([a-z0-9])/gi, (_, ch: string) => ch.toUpperCase())
}

function findIconsPackageFromRoot(startDir: string): string | null {
  let current = path.resolve(startDir)
  while (true) {
    const candidate = path.join(current, 'node_modules', '@greypan', 'icons', 'package.json')
    if (fs.existsSync(candidate)) return candidate
    const parent = path.dirname(current)
    if (parent === current) return null
    current = parent
  }
}

function resolveIconsSetsDir(options: IconsDevPluginOptions, resolvedRoot: string | null): string {
  if (options.setsDir) {
    if (!fs.existsSync(options.setsDir)) {
      throw new Error(`[greypan:icons-dev] Configured setsDir does not exist: ${options.setsDir}`)
    }
    return options.setsDir
  }

  const searchRoots = options.root
    ? [options.root]
    : [...new Set([resolvedRoot, process.cwd()].filter((v): v is string => Boolean(v)))]

  let pkgPath: string | null = null
  for (const root of searchRoots) {
    pkgPath = findIconsPackageFromRoot(root)
    if (pkgPath) break
  }

  // 未显式指定 options.root 时，回退到同包 `dist/sets`（零配置外部 npm 消费者兜底）再尝试 createRequire。
  if (!pkgPath && !options.root) {
    const siblingSetsDir = path.resolve(import.meta.dirname, '../sets')
    if (fs.existsSync(siblingSetsDir)) {
      return siblingSetsDir
    }
    try {
      pkgPath = createRequire(import.meta.url).resolve('@greypan/icons/package.json')
    } catch {
      // ignore and throw unified message below
    }
  }

  if (!pkgPath) {
    throw new Error(
      `[greypan:icons-dev] Failed to resolve "@greypan/icons/package.json" from ${searchRoots.join(', ')}. ` +
        `Declare "@greypan/icons" in the consuming package or pass { setsDir } explicitly.`
    )
  }

  const setsDir = path.join(path.dirname(pkgPath), 'dist', 'sets')
  if (!fs.existsSync(setsDir)) {
    throw new Error(
      `[greypan:icons-dev] Resolved "@greypan/icons" at ${path.dirname(pkgPath)}, ` +
        `but "${setsDir}" does not exist. Build "@greypan/icons" first.`
    )
  }

  return setsDir
}

function loadSetExportsFromDts(setsDir: string, setName: string, cache: Map<string, Set<string>>): Set<string> {
  let cached = cache.get(setName)
  if (cached) return cached
  cached = new Set<string>()
  const dtsPath = path.join(setsDir, `${setName}.d.ts`)
  if (fs.existsSync(dtsPath)) {
    const content = fs.readFileSync(dtsPath, 'utf8')
    for (const match of content.matchAll(/^export declare const ([a-zA-Z_$][a-zA-Z0-9_$]*):/gm)) {
      cached.add(match[1])
    }
  }
  cache.set(setName, cached)
  return cached
}

function loadSetModuleLines(realSetsDir: string, setName: string): Map<string, string> {
  const filePath = path.join(realSetsDir, `${setName}.js`)
  const content = fs.readFileSync(filePath, 'utf8')
  const map = new Map<string, string>()
  for (const line of content.split('\n')) {
    const match = EXPORT_LINE_RE.exec(line)
    if (match) {
      map.set(match[1], line)
    }
  }
  return map
}

function parseVirtualIconTarget(raw: string, prefix: string, sep: string): { set: string; exportName: string } | null {
  const { filePath } = stripHashAndQuery(raw)
  if (!filePath.startsWith(prefix)) return null
  const rest = filePath.slice(prefix.length)
  const sepIdx = rest.indexOf(sep)
  if (sepIdx === -1 || rest.indexOf(sep, sepIdx + 1) !== -1) {
    throw new Error(`[greypan:icons-dev] Invalid virtual icon module id: "${raw}"`)
  }
  const set = rest.slice(0, sepIdx)
  const exportName = rest.slice(sepIdx + 1)
  if (!SET_NAME_RE.test(set) || !IDENT_RE.test(exportName)) {
    throw new Error(`[greypan:icons-dev] Invalid virtual icon set or export name in "${raw}"`)
  }
  return { set, exportName }
}

function isMatchInsideLineCommentOrMember(code: string, matchIndex: number): boolean {
  const lineStart = code.lastIndexOf('\n', matchIndex - 1) + 1
  const beforeOnLine = code.slice(lineStart, matchIndex)
  if (beforeOnLine.includes('//')) return true
  const trimmedBefore = code.slice(0, matchIndex).trimEnd()
  if (trimmedBefore.endsWith('.')) return true
  return false
}

/**
 * 从 `optimizeDeps.include` 列表中剔除指向 `@greypan/icons` 或 `@greypan/icons/*` 的条目。
 *
 * 接入 `iconsDevPlugin()` 后应同时用本 helper 过滤包含图标条目的 `optimizeDeps.include`
 * （如 `@greypan/web-ui/vite` 的 `webUiOptimizeDeps`），避免 Vite 预打包整集图标。
 */
export function withoutIconOptimizeDeps(entries: readonly string[]): string[] {
  return entries.filter(entry => {
    const segments = entry.split('>')
    const leaf = segments[segments.length - 1]?.trim() ?? ''
    return leaf !== '@greypan/icons' && !leaf.startsWith('@greypan/icons/')
  })
}

/**
 * 将 dev / Vitest 期间的 `@greypan/icons`（根入口）与 `@greypan/icons/<set>`（子路径）静态命名导入
 * 改写为单图标虚拟模块 `virtual:greypan-icon/<set>/<exportName>`，避免未打包 ESM 模式下向浏览器下发
 * 10–15 MB 的整集模块及 Vite 8 兜底内联 SourceMap（实测放大 5–6.5×）。
 *
 * 仅在 `serve`（dev 与 test）生效；生产构建由 Rolldown 原生 tree-shaking 裁剪。
 */
export function rewriteIconsToVirtualModules(
  code: string,
  setsDir: string | null,
  prefixes: readonly SetPrefix[],
  exportCache: Map<string, Set<string>>,
  onUnresolved?: (spec: string) => void
): string | null {
  if (!code.includes('@greypan/icons')) return null

  let changed = false
  const next = code.replace(
    ICON_IMPORT_RE,
    (full, body: string, quote: string, explicitSet: string | undefined, offset: number) => {
      if (explicitSet && RESERVED_SUBPATHS.has(explicitSet)) return full
      if (isMatchInsideLineCommentOrMember(code, offset)) return full
      if (body.includes('/*') || body.includes('//')) return full

      const rawSpecs = body
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
      if (rawSpecs.length === 0) return full

      const outLines: string[] = []
      const preservedSpecs: string[] = []
      const preservedTarget = explicitSet ? `@greypan/icons/${explicitSet}` : '@greypan/icons'

      for (const spec of rawSpecs) {
        // 保留 inline type specifier，但避免误判 `import { type as x }`。
        if (/^type\s+/.test(spec) && !/^type\s+as\s+/.test(spec)) {
          preservedSpecs.push(spec)
          continue
        }

        const aliasParts = spec.split(/\s+as\s+/)
        if (aliasParts.length > 2) return full
        const orig = aliasParts[0]!.trim()
        const local = aliasParts[1]?.trim()
        if (!IDENT_RE.test(orig) || (local !== undefined && !IDENT_RE.test(local))) {
          return full
        }

        let resolvedSet: string | null = explicitSet ?? null
        if (!resolvedSet && prefixes.length > 0) {
          const candidates = prefixes.filter(
            p => orig.startsWith(p.prefix) && orig.length > p.prefix.length && /[A-Z0-9]/.test(orig[p.prefix.length]!)
          )
          if (candidates.length === 1) {
            resolvedSet = candidates[0]!.set
          } else if (candidates.length > 1 && setsDir) {
            for (const candidate of candidates) {
              if (loadSetExportsFromDts(setsDir, candidate.set, exportCache).has(orig)) {
                resolvedSet = candidate.set
                break
              }
            }
          }
        }

        if (!resolvedSet) {
          onUnresolved?.(orig)
          preservedSpecs.push(spec)
          continue
        }

        outLines.push(`import { ${spec} } from ${quote}${VIRTUAL_ICON_PREFIX}${resolvedSet}/${orig}${quote}`)
      }

      if (outLines.length === 0) return full
      changed = true
      if (preservedSpecs.length > 0) {
        outLines.unshift(`import { ${preservedSpecs.join(', ')} } from ${quote}${preservedTarget}${quote}`)
      }
      return outLines.join('\n')
    }
  )

  return changed ? next : null
}

function readSetPrefixes(setsDir: string): SetPrefix[] {
  return fs
    .readdirSync(setsDir)
    .filter(name => name.endsWith('.js'))
    .map(name => {
      const set = name.slice(0, -3)
      return { set, prefix: toCamel(set) }
    })
    .sort((a, b) => b.prefix.length - a.prefix.length)
}

/**
 * Vite dev 按需单图标虚拟模块插件。
 *
 * 将 `@greypan/icons` / `@greypan/icons/<set>` 的静态命名导入改写为按单图标加载的虚拟模块，
 * 并显式返回空 sourcemap（`{ mappings: '' }`）以短路 Vite 8 兜底 `MagicString.generateMap()`。
 */
export function iconsDevPlugin(options: IconsDevPluginOptions = {}): IconsDevPlugin {
  let initialized = false
  let resolvedRoot: string | null = null
  let setsDir: string | null = null
  let realSetsDir: string | null = null
  let prefixes: SetPrefix[] = []
  const exportCache = new Map<string, Set<string>>()
  const setCache = new Map<string, Map<string, string>>()
  const warnedUnresolved = new Set<string>()

  function ensureInitialized(): void {
    if (initialized) return
    const nextSetsDir = resolveIconsSetsDir(options, resolvedRoot)
    const nextRealSetsDir = tryRealpath(nextSetsDir) ?? nextSetsDir
    const nextPrefixes = readSetPrefixes(nextRealSetsDir)

    if (nextPrefixes.length === 0) {
      throw new Error(
        `[greypan:icons-dev] No icon set modules (*.js) found in "${nextSetsDir}". Build "@greypan/icons" first.`
      )
    }

    setsDir = nextSetsDir
    realSetsDir = nextRealSetsDir
    prefixes = nextPrefixes
    initialized = true
  }

  function isInsideSetsDir(filePath: string): boolean {
    if (!setsDir || !realSetsDir) return false
    if (isPathInsideDir(filePath, setsDir) || isPathInsideDir(filePath, realSetsDir)) return true
    const realFile = tryRealpath(filePath)
    if (realFile) {
      return isPathInsideDir(realFile, setsDir) || isPathInsideDir(realFile, realSetsDir)
    }
    // 文件已被 unlink（如原子目录切换瞬间）时，回退对父目录做 realpath（兼容 macOS /var -> /private/var）。
    const realParent = tryRealpath(path.dirname(filePath))
    if (!realParent) return false
    const resolvedFromParent = path.join(realParent, path.basename(filePath))
    return isPathInsideDir(resolvedFromParent, setsDir) || isPathInsideDir(resolvedFromParent, realSetsDir)
  }

  return {
    name: 'greypan:icons-dev',
    apply: 'serve',
    enforce: 'pre',
    configResolved(config) {
      resolvedRoot = config.root
      if (!options.setsDir && !options.root) {
        initialized = false
        setsDir = null
        realSetsDir = null
        prefixes = []
        exportCache.clear()
        setCache.clear()
        warnedUnresolved.clear()
      }
    },
    resolveId(source) {
      const target = parseVirtualIconTarget(source, VIRTUAL_ICON_PREFIX, '/')
      if (!target) return null
      return `${RESOLVED_ICON_PREFIX}${target.set}:${target.exportName}`
    },
    load(id) {
      const target = parseVirtualIconTarget(id, RESOLVED_ICON_PREFIX, ':')
      if (!target) return null
      ensureInitialized()
      const activeSetsDir = realSetsDir!

      let exportsMap = setCache.get(target.set)
      if (!exportsMap) {
        exportsMap = loadSetModuleLines(activeSetsDir, target.set)
        setCache.set(target.set, exportsMap)
      }

      const line = exportsMap.get(target.exportName)
      if (!line) {
        throw new Error(`[greypan:icons-dev] Export "${target.exportName}" not found in icon set "${target.set}".`)
      }
      // 显式返回空 mappings，短路 Vite 8 send() 的 MagicString.generateMap() 兜底。
      return { code: `${line}\n`, map: { mappings: '' } }
    },
    hotUpdate(ctx) {
      if (!initialized || !realSetsDir) return
      const { filePath } = stripHashAndQuery(ctx.file)
      if (!filePath.endsWith('.js') || !isInsideSetsDir(filePath)) return

      const setName = path.basename(filePath, '.js')
      if (!SET_NAME_RE.test(setName)) return

      // 原子目录切换会先 unlink 再 add；仅在目标文件当前可读并成功刷新缓存后再失效模块图。
      let refreshed = false
      if (tryRealpath(filePath)) {
        try {
          const nextMap = loadSetModuleLines(realSetsDir, setName)
          const nextPrefixes = readSetPrefixes(realSetsDir)
          setCache.set(setName, nextMap)
          exportCache.delete(setName)
          if (nextPrefixes.length > 0) prefixes = nextPrefixes
          refreshed = true
        } catch {
          // 瞬态切换失败时保留旧缓存
        }
      }
      if (!refreshed) return []

      const idPrefix = `${RESOLVED_ICON_PREFIX}${setName}:`
      const invalidated: MinimalModuleNode[] = []
      for (const environment of Object.values(ctx.server.environments ?? {})) {
        const graph = environment.moduleGraph
        if (!graph?.idToModuleMap || !graph.invalidateModule) continue
        for (const [modId, mod] of graph.idToModuleMap) {
          if (modId.startsWith(idPrefix)) {
            graph.invalidateModule(mod)
            invalidated.push(mod)
          }
        }
      }
      return invalidated
    },
    transform(code, id) {
      if (!code.includes('@greypan/icons')) return null
      if (id.startsWith('\0')) return null

      const { filePath, query } = stripHashAndQuery(id)
      if (query && NON_SCRIPT_QUERY_RE.test(query)) return null

      const normalizedPath = normalizePosixPath(filePath)
      if (!TRANSFORM_EXT_RE.test(normalizedPath)) return null
      if (isExternalNodeModule(normalizedPath) && !shouldIncludeId(normalizedPath, options.include)) return null
      if (
        normalizedPath.includes('/@greypan/icons/dist/') ||
        normalizedPath.includes('/packages/icons/dist/') ||
        normalizedPath.includes('/packages/monorepo-kit/dist/')
      ) {
        return null
      }

      ensureInitialized()
      if (isInsideSetsDir(filePath)) return null

      const rewritten = rewriteIconsToVirtualModules(code, realSetsDir, prefixes, exportCache, unresolved => {
        if (warnedUnresolved.has(unresolved)) return
        warnedUnresolved.add(unresolved)
        console.warn(
          `[greypan:icons-dev] Unable to resolve icon "${unresolved}" from "@greypan/icons" in ${filePath}; leaving bare import intact.`
        )
      })
      if (!rewritten) return null
      return { code: rewritten, map: null }
    }
  }
}

export default iconsDevPlugin
