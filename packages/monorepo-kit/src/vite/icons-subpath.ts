import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

interface SetPrefix {
  set: string
  prefix: string
}

export interface IconsSubpathPluginOptions {
  /** 显式指定 `@greypan/icons/dist/sets` 目录，跳过包解析。 */
  setsDir?: string
  /** 显式指定消费方包根目录，用于通过 Node 模块解析定位 `@greypan/icons`。 */
  root?: string
}

export interface IconsSubpathPlugin {
  name: string
  apply: 'serve'
  enforce: 'pre'
  configResolved(config: { root: string }): void
  transform(code: string, id: string): { code: string; map: null } | null
}

const BARE_ICONS_IMPORT_RE = /import\s*\{([^}]+)\}\s*from\s*(['"])@greypan\/icons\2/g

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

function resolveIconsSetsDir(options: IconsSubpathPluginOptions, resolvedRoot: string | null): string {
  if (options.setsDir) {
    if (!fs.existsSync(options.setsDir)) {
      throw new Error(`[greypan:icons-subpath-dev] Configured setsDir does not exist: ${options.setsDir}`)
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

  if (!pkgPath && !options.root) {
    try {
      pkgPath = createRequire(import.meta.url).resolve('@greypan/icons/package.json')
    } catch {
      // ignore and throw unified message below
    }
  }

  if (!pkgPath) {
    throw new Error(
      `[greypan:icons-subpath-dev] Failed to resolve "@greypan/icons/package.json" from ${searchRoots.join(', ')}. ` +
        `Declare "@greypan/icons" in the consuming package or pass { setsDir } explicitly.`
    )
  }

  const setsDir = path.join(path.dirname(pkgPath), 'dist', 'sets')
  if (!fs.existsSync(setsDir)) {
    throw new Error(
      `[greypan:icons-subpath-dev] Resolved "@greypan/icons" at ${path.dirname(pkgPath)}, ` +
        `but "${setsDir}" does not exist. Build "@greypan/icons" first.`
    )
  }

  return setsDir
}

function loadSetExports(setsDir: string, setName: string, cache: Map<string, Set<string>>): Set<string> {
  let cached = cache.get(setName)
  if (cached) return cached
  cached = new Set<string>()
  const dtsPath = path.join(setsDir, `${setName}.d.ts`)
  if (fs.existsSync(dtsPath)) {
    const content = fs.readFileSync(dtsPath, 'utf8')
    for (const match of content.matchAll(/^export declare const (\w+):/gm)) {
      cached.add(match[1])
    }
  }
  cache.set(setName, cached)
  return cached
}

/**
 * 将 dev / Vitest 期间的根入口导入 `import { lucideSearch } from '@greypan/icons'`
 * 改写为按集子路径导入 `import { lucideSearch } from '@greypan/icons/lucide'`，
 * 避免未打包 ESM 模式下把全量 40 个图标集（~145 MB）一次性拉入每个 Vite/Vitest worker。
 *
 * 仅在 `serve`（dev 与 test）生效；生产构建由 Rolldown 原生 tree-shaking 裁剪。
 */
export function rewriteBareIconsImports(
  code: string,
  setsDir: string | null,
  prefixes: readonly SetPrefix[],
  exportCache: Map<string, Set<string>>
): string | null {
  if (!code.includes('@greypan/icons') || prefixes.length === 0) return null

  let changed = false
  const next = code.replace(BARE_ICONS_IMPORT_RE, (full, body: string, quote: string) => {
    const specs = body
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
    if (specs.length === 0) return full

    const byTarget = new Map<string, string[]>()
    let localChanged = false

    for (const spec of specs) {
      if (spec.startsWith('type ')) {
        const list = byTarget.get('@greypan/icons') ?? []
        list.push(spec)
        byTarget.set('@greypan/icons', list)
        continue
      }

      const orig = spec.split(/\s+as\s+/)[0]!.trim()
      const candidates = prefixes.filter(
        p => orig.startsWith(p.prefix) && orig.length > p.prefix.length && /[A-Z0-9]/.test(orig[p.prefix.length]!)
      )

      let resolvedSet: string | null = null
      if (candidates.length === 1) {
        resolvedSet = candidates[0]!.set
      } else if (candidates.length > 1 && setsDir) {
        for (const candidate of candidates) {
          if (loadSetExports(setsDir, candidate.set, exportCache).has(orig)) {
            resolvedSet = candidate.set
            break
          }
        }
      }

      const target = resolvedSet ? `@greypan/icons/${resolvedSet}` : '@greypan/icons'
      if (resolvedSet) localChanged = true
      const list = byTarget.get(target) ?? []
      list.push(spec)
      byTarget.set(target, list)
    }

    if (!localChanged) return full
    changed = true
    return [...byTarget.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([target, list]) => `import { ${list.join(', ')} } from ${quote}${target}${quote}`)
      .join('\n')
  })

  return changed ? next : null
}

export function iconsSubpathPlugin(options: IconsSubpathPluginOptions = {}): IconsSubpathPlugin {
  let initialized = false
  let resolvedRoot: string | null = null
  let setsDir: string | null = null
  let prefixes: SetPrefix[] = []
  const exportCache = new Map<string, Set<string>>()

  function ensureInitialized(): void {
    if (initialized) return
    const nextSetsDir = resolveIconsSetsDir(options, resolvedRoot)
    const nextPrefixes = fs
      .readdirSync(nextSetsDir)
      .filter(name => name.endsWith('.js'))
      .map(name => {
        const set = name.slice(0, -3)
        return { set, prefix: toCamel(set) }
      })
      .sort((a, b) => b.prefix.length - a.prefix.length)

    if (nextPrefixes.length === 0) {
      throw new Error(
        `[greypan:icons-subpath-dev] No icon set modules (*.js) found in "${nextSetsDir}". Build "@greypan/icons" first.`
      )
    }

    setsDir = nextSetsDir
    prefixes = nextPrefixes
    initialized = true
  }

  return {
    name: 'greypan:icons-subpath-dev',
    apply: 'serve',
    enforce: 'pre',
    configResolved(config) {
      resolvedRoot = config.root
      if (!options.setsDir && !options.root) {
        initialized = false
        setsDir = null
        prefixes = []
        exportCache.clear()
      }
    },
    transform(code, id) {
      if (id.includes('/node_modules/') || id.includes('\\node_modules\\')) return null
      if (!code.includes('@greypan/icons')) return null
      ensureInitialized()
      const rewritten = rewriteBareIconsImports(code, setsDir, prefixes, exportCache)
      if (!rewritten) return null
      return { code: rewritten, map: null }
    }
  }
}
