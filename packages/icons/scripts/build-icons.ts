#!/usr/bin/env node

/**
 * `@greypan/icons` 构建脚本
 *
 * 读取 package.json `devDependencies` 中声明的全部 `@iconify-json/<set>` 数据包，
 * 统一转换为带完整画布尺寸的 `IconifyIcon` ESM 模块与 `.d.ts` 声明，直接输出到 `dist/`：
 *   - `dist/sets/<set>.js` & `dist/sets/<set>.d.ts`（按图标集拆分的子路径入口）
 *   - `dist/index.js` & `dist/index.d.ts`（根入口，纯 `export *` re-export，支持按单图标 tree-shaking）
 *
 * 冲突与 alias 规则：
 *   - 先处理 `icons`（按 UTF-16 code unit 字典序），再处理 `aliases`（按 UTF-16 code unit 字典序），
 *     确保同集冲突时 `icon` 始终优先于 `alias`，同类冲突按规范字典序取首个。
 *   - 多级 alias 逐跳检查 `rotate` / `hFlip` / `vFlip`（任一跳为真值则跳过，且跳过发生在占用去重名之前），
 *     检测循环引用与悬空 parent 并抛错，按 `child > parent > base icon > root` 继承画布尺寸，缺省补 16×16。
 *   - 跨集冲突或非法 JS 标识符立即抛错阻断构建。
 *
 * CLI: node --experimental-strip-types scripts/build-icons.ts [--watch]
 */

import {
  type FSWatcher,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  watch,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Iconify 规范：icon 与 icon 集都未声明 width/height 时，画布按 16×16 计（见 @iconify/types README）。 */
const ICONIFY_DEFAULT_CANVAS = 16
const ICONIFY_PKG_PREFIX = '@iconify-json/'
const JS_IDENTIFIER_RE = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/
const DTS_EXPORTS_PER_LINE = 50

export function toCamelCase(kebab: string): string {
  return kebab.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase())
}

interface IconData {
  body: string
  left?: number
  top?: number
  width?: number
  height?: number
}

interface IconAliasData {
  parent: string
  left?: number
  top?: number
  width?: number
  height?: number
  rotate?: number
  hFlip?: boolean
  vFlip?: boolean
}

interface RawIconSetJson {
  icons?: Record<string, IconData>
  aliases?: Record<string, IconAliasData>
  left?: number
  top?: number
  width?: number
  height?: number
}

interface PackageManifest {
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
}

interface NormalizedIconData {
  body: string
  left?: number
  top?: number
  width: number
  height: number
}

export interface BuildIconsResult {
  setCount: number
  exportCount: number
  skippedTransformAliases: number
  sameSetCollisions: number
}

function hasTransform(alias: IconAliasData): boolean {
  return Boolean(alias.rotate) || Boolean(alias.hFlip) || Boolean(alias.vFlip)
}

/**
 * 递归展开 alias 的 `parent` 链：
 * - 检测循环引用与悬空 parent 并抛错；
 * - 任一跳含有效 `rotate`/`hFlip`/`vFlip` 时返回 `null`（整条 alias 跳过）；
 * - 按 `child alias > parent alias > base icon` 逐跳合并 `left`/`top`/`width`/`height`。
 */
function resolveAliasData(
  set: string,
  name: string,
  icons: Record<string, IconData>,
  aliases: Record<string, IconAliasData>,
  ancestors = new Set<string>([name])
): IconData | null {
  if (!Object.hasOwn(aliases, name)) {
    throw new Error(`Icon alias "${set}:${name}" was not found`)
  }
  const alias = aliases[name]
  if (!alias) {
    throw new Error(`Icon alias "${set}:${name}" was not found`)
  }
  const parentName = alias.parent
  if (typeof parentName !== 'string' || parentName.length === 0) {
    throw new Error(`Icon alias "${set}:${name}" is missing a valid parent`)
  }
  if (ancestors.has(parentName)) {
    throw new Error(`Icon alias "${set}:${name}" creates a parent cycle at "${set}:${parentName}"`)
  }

  let parentData: IconData | null
  if (Object.hasOwn(icons, parentName)) {
    parentData = icons[parentName]
  } else if (Object.hasOwn(aliases, parentName)) {
    const nextAncestors = new Set(ancestors)
    nextAncestors.add(parentName)
    parentData = resolveAliasData(set, parentName, icons, aliases, nextAncestors)
  } else {
    throw new Error(`Icon alias "${set}:${name}" references missing parent "${set}:${parentName}"`)
  }

  // 先完成循环/悬空校验再按变换跳过，确保无效图结构不会被变换静默掩盖。
  if (hasTransform(alias) || parentData === null) {
    return null
  }

  return {
    body: parentData.body,
    left: alias.left ?? parentData.left,
    top: alias.top ?? parentData.top,
    width: alias.width ?? parentData.width,
    height: alias.height ?? parentData.height
  }
}

function normalizeIconData(data: IconData, root: Omit<IconData, 'body'>): NormalizedIconData {
  const left = data.left ?? root.left
  const top = data.top ?? root.top
  const result: NormalizedIconData = {
    body: data.body,
    width: data.width ?? root.width ?? ICONIFY_DEFAULT_CANVAS,
    height: data.height ?? root.height ?? ICONIFY_DEFAULT_CANVAS
  }
  if (left != null) result.left = left
  if (top != null) result.top = top
  return result
}

function readIconSetNames(pkgRoot: string): string[] {
  const pkgPath = resolve(pkgRoot, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as PackageManifest

  if (!pkg.dependencies || !Object.hasOwn(pkg.dependencies, '@iconify/types')) {
    throw new Error('packages/icons/package.json must declare "@iconify/types" in dependencies')
  }

  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies'] as const) {
    const misplaced = Object.keys(pkg[field] ?? {}).filter(name => name.startsWith(ICONIFY_PKG_PREFIX))
    if (misplaced.length > 0) {
      throw new Error(
        `@iconify-json/* packages must only be declared in devDependencies, found in ${field}: ${misplaced.join(', ')}`
      )
    }
  }

  const sets = Object.keys(pkg.devDependencies ?? {})
    .filter(name => name.startsWith(ICONIFY_PKG_PREFIX))
    .map(name => name.slice(ICONIFY_PKG_PREFIX.length))
    .sort()

  if (sets.length === 0) {
    throw new Error('No @iconify-json/* packages found in devDependencies')
  }

  return sets
}

/**
 * 从 `devDependencies` 中的全部 `@iconify-json/*` 构建 `dist/` 产物。
 */
export function buildIcons(pkgRoot: string): BuildIconsResult {
  const sets = readIconSetNames(pkgRoot)
  const requireFromPkg = createRequire(resolve(pkgRoot, 'package.json'))

  const distDir = resolve(pkgRoot, 'dist')
  const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const stagingDir = resolve(pkgRoot, `.dist-tmp-${suffix}`)
  const backupDir = resolve(pkgRoot, `.dist-bak-${suffix}`)
  const stagingSetsDir = resolve(stagingDir, 'sets')

  mkdirSync(stagingSetsDir, { recursive: true })

  const globalExports = new Map<string, string>()
  const indexJsLines: string[] = []
  const indexDtsLines: string[] = []
  let exportCount = 0
  let skippedTransformAliases = 0
  let sameSetCollisions = 0

  try {
    for (const set of sets) {
      const jsonPath = requireFromPkg.resolve(`${ICONIFY_PKG_PREFIX}${set}/icons.json`)
      const raw = JSON.parse(readFileSync(jsonPath, 'utf8')) as RawIconSetJson
      const icons = raw.icons ?? {}
      const aliases = raw.aliases ?? {}
      const root: Omit<IconData, 'body'> = {
        left: raw.left,
        top: raw.top,
        width: raw.width,
        height: raw.height
      }

      const setExports = new Map<string, string>()
      const jsLines: string[] = []
      const dtsLines: string[] = ["import type { IconifyIcon as I } from '@iconify/types'"]
      const dtsBatch: string[] = []

      const flushDtsBatch = () => {
        if (dtsBatch.length === 0) return
        dtsLines.push(`export declare const ${dtsBatch.join(', ')}`)
        dtsBatch.length = 0
      }

      const register = (sourceName: string, kind: 'icon' | 'alias', data: IconData) => {
        const camelName = toCamelCase(`${set}-${sourceName}`)
        if (!JS_IDENTIFIER_RE.test(camelName)) {
          throw new Error(`Invalid JS export identifier "${camelName}" derived from "${set}:${sourceName}"`)
        }
        if (setExports.has(camelName)) {
          sameSetCollisions += 1
          return
        }
        const crossSetOwner = globalExports.get(camelName)
        if (crossSetOwner) {
          throw new Error(
            `Cross-set export name collision "${camelName}": "${crossSetOwner}" vs "${set}:${sourceName} (${kind})"`
          )
        }
        const owner = `${set}:${sourceName} (${kind})`
        setExports.set(camelName, owner)
        globalExports.set(camelName, owner)

        const normalized = normalizeIconData(data, root)
        jsLines.push(`export const ${camelName} = ${JSON.stringify(normalized)}`)
        dtsBatch.push(`${camelName}: I`)
        if (dtsBatch.length >= DTS_EXPORTS_PER_LINE) flushDtsBatch()
        exportCount += 1
      }

      for (const name of Object.keys(icons).sort()) {
        register(name, 'icon', icons[name])
      }

      for (const name of Object.keys(aliases).sort()) {
        const resolved = resolveAliasData(set, name, icons, aliases)
        if (resolved === null) {
          skippedTransformAliases += 1
          continue
        }
        register(name, 'alias', resolved)
      }

      flushDtsBatch()

      writeFileSync(resolve(stagingSetsDir, `${set}.js`), `${jsLines.join('\n')}\n`, 'utf8')
      writeFileSync(resolve(stagingSetsDir, `${set}.d.ts`), `${dtsLines.join('\n')}\n`, 'utf8')

      indexJsLines.push(`export * from './sets/${set}.js'`)
      indexDtsLines.push(`export * from './sets/${set}.js'`)
    }

    writeFileSync(resolve(stagingDir, 'index.js'), `${indexJsLines.join('\n')}\n`, 'utf8')
    writeFileSync(resolve(stagingDir, 'index.d.ts'), `${indexDtsLines.join('\n')}\n`, 'utf8')

    // 保留既有的 dist/vite/ 子入口产物；CI 模式下过滤 *.map，避免本地非 CI 构建切换 CI=true 时残留 map 击穿 check-pack。
    const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
    const existingViteDir = resolve(distDir, 'vite')
    if (existsSync(existingViteDir)) {
      cpSync(existingViteDir, resolve(stagingDir, 'vite'), {
        recursive: true,
        filter: src => !isCI || !/\.map$/i.test(src)
      })
    }

    // POSIX 安全两阶段目录切换：避免 renameSync 覆盖非空 dist 目录抛 ENOTEMPTY
    const hadExistingDist = existsSync(distDir)
    if (hadExistingDist) {
      renameSync(distDir, backupDir)
    }
    try {
      renameSync(stagingDir, distDir)
    } catch (swapError) {
      if (hadExistingDist && existsSync(backupDir) && !existsSync(distDir)) {
        renameSync(backupDir, distDir)
      }
      throw swapError
    }
    if (hadExistingDist) {
      rmSync(backupDir, { recursive: true, force: true })
    }
  } finally {
    rmSync(stagingDir, { recursive: true, force: true })
  }

  return {
    setCount: sets.length,
    exportCount,
    skippedTransformAliases,
    sameSetCollisions
  }
}

export interface WatchIconsOptions {
  debounceMs?: number
  onBuild?: (result: BuildIconsResult) => void
  onError?: (error: unknown) => void
}

export interface IconsWatcher {
  initialResult: BuildIconsResult
  close: () => void
}

function resolveIconSetDirs(pkgRoot: string): string[] {
  const sets = readIconSetNames(pkgRoot)
  const requireFromPkg = createRequire(resolve(pkgRoot, 'package.json'))
  const dirs = new Set<string>()
  for (const set of sets) {
    const jsonPath = requireFromPkg.resolve(`${ICONIFY_PKG_PREFIX}${set}/icons.json`)
    dirs.add(dirname(jsonPath))
  }
  return [...dirs]
}

function formatBuildSummary(result: BuildIconsResult): string {
  return `📦 Built ${result.exportCount} icons across ${result.setCount} sets (deduped ${result.sameSetCollisions} same-set collisions, skipped ${result.skippedTransformAliases} transformed aliases)`
}

/**
 * 监听 `package.json` 与已解析的 `@iconify-json/*` 目录，在变更时自动重建 `dist/`。
 */
export function watchIcons(pkgRoot: string, options: WatchIconsOptions = {}): IconsWatcher {
  const debounceMs = options.debounceMs ?? 100
  const pkgJsonPath = resolve(pkgRoot, 'package.json')
  const readPkgJsonRaw = (): string | null => {
    try {
      return readFileSync(pkgJsonPath, 'utf8')
    } catch {
      return null
    }
  }

  let lastPkgJsonRaw = readPkgJsonRaw()
  const initialResult = buildIcons(pkgRoot)
  options.onBuild?.(initialResult)

  let closed = false
  let timer: ReturnType<typeof setTimeout> | null = null
  const setWatchers = new Map<string, FSWatcher>()
  let scopeWatcher: FSWatcher | null = null
  let rootWatcher: FSWatcher | null = null

  const scheduleRebuild = () => {
    if (closed) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(runRebuild, debounceMs)
  }

  const syncScopeWatcher = () => {
    if (closed || scopeWatcher) return
    const scopeDir = resolve(pkgRoot, 'node_modules', '@iconify-json')
    if (!existsSync(scopeDir)) return
    try {
      scopeWatcher = watch(scopeDir, () => {
        scheduleRebuild()
      })
      scopeWatcher.on('error', error => {
        options.onError?.(error)
      })
    } catch (error) {
      options.onError?.(error)
    }
  }

  const syncSetWatchers = () => {
    if (closed) return
    syncScopeWatcher()

    let nextDirs: Set<string>
    try {
      nextDirs = new Set(resolveIconSetDirs(pkgRoot))
    } catch {
      return
    }

    for (const [dir, watcher] of setWatchers) {
      if (!nextDirs.has(dir)) {
        watcher.close()
        setWatchers.delete(dir)
      }
    }

    for (const dir of nextDirs) {
      if (setWatchers.has(dir) || !existsSync(dir)) continue
      try {
        const watcher = watch(dir, (_eventType, filename) => {
          if (!filename || filename === 'icons.json') {
            scheduleRebuild()
          }
        })
        watcher.on('error', error => {
          options.onError?.(error)
        })
        setWatchers.set(dir, watcher)
      } catch (error) {
        options.onError?.(error)
      }
    }
  }

  // buildIcons 为纯同步构建，timer 回调不会重入。
  const runRebuild = () => {
    timer = null
    if (closed) return
    try {
      const result = buildIcons(pkgRoot)
      options.onBuild?.(result)
    } catch (error) {
      options.onError?.(error)
    } finally {
      syncSetWatchers()
    }
  }

  const close = () => {
    if (closed) return
    closed = true
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    rootWatcher?.close()
    rootWatcher = null
    scopeWatcher?.close()
    scopeWatcher = null
    for (const watcher of setWatchers.values()) {
      watcher.close()
    }
    setWatchers.clear()
  }

  try {
    syncSetWatchers()

    rootWatcher = watch(pkgRoot, (_eventType, filename) => {
      if (filename) {
        if (filename === 'dist' || filename.startsWith('.dist-')) return
        if (filename !== 'package.json') return
      }
      const nextRaw = readPkgJsonRaw()
      if (!filename && nextRaw === lastPkgJsonRaw) return
      lastPkgJsonRaw = nextRaw
      scheduleRebuild()
    })
    rootWatcher.on('error', error => {
      options.onError?.(error)
    })
  } catch (error) {
    close()
    throw error
  }

  return {
    initialResult,
    close
  }
}

const isCLI = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (isCLI) {
  const pkgRoot = resolve(import.meta.dirname, '..')
  const watchMode = process.argv.slice(2).some(arg => arg === '--watch' || arg === '-w')
  if (watchMode) {
    const watcher = watchIcons(pkgRoot, {
      onBuild(result) {
        console.log(formatBuildSummary(result))
      },
      onError(error) {
        console.error(`❌ Failed to rebuild @greypan/icons:`, error)
      }
    })
    console.log('👀 Watching @greypan/icons inputs for changes...')
    const shutdown = () => {
      watcher.close()
      process.exit(0)
    }
    process.on('SIGINT', shutdown)
    process.on('SIGTERM', shutdown)
  } else {
    const result = buildIcons(pkgRoot)
    console.log(formatBuildSummary(result))
  }
}
