import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

interface SetPrefix {
  set: string
  prefix: string
}

export interface IconsSubpathPlugin {
  name: string
  apply: 'serve'
  enforce: 'pre'
  transform(code: string, id: string): { code: string; map: null } | null
}

const BARE_ICONS_IMPORT_RE = /import\s*\{([^}]+)\}\s*from\s*(['"])@greypan\/icons\2/g

function toCamel(setName: string): string {
  return setName.replace(/-([a-z0-9])/gi, (_, ch: string) => ch.toUpperCase())
}

function resolveIconsSetsDir(): string | null {
  try {
    const req = createRequire(import.meta.url)
    const pkgPath = req.resolve('@greypan/icons/package.json')
    const setsDir = path.join(path.dirname(pkgPath), 'dist', 'sets')
    if (fs.existsSync(setsDir)) return setsDir
  } catch {
    // ignore and return null
  }
  return null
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

export function iconsSubpathPlugin(): IconsSubpathPlugin {
  let initialized = false
  let setsDir: string | null = null
  let prefixes: SetPrefix[] = []
  const exportCache = new Map<string, Set<string>>()

  function ensureInitialized(): void {
    if (initialized) return
    initialized = true
    setsDir = resolveIconsSetsDir()
    if (!setsDir) return
    prefixes = fs
      .readdirSync(setsDir)
      .filter(name => name.endsWith('.js'))
      .map(name => {
        const set = name.slice(0, -3)
        return { set, prefix: toCamel(set) }
      })
      .sort((a, b) => b.prefix.length - a.prefix.length)
  }

  return {
    name: 'greypan:icons-subpath-dev',
    apply: 'serve',
    enforce: 'pre',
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
