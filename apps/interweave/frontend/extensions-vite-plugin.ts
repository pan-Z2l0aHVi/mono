import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'

import { HOST_SHARED_RUNTIME_MODULES } from '@greypan/interweave-extension-sdk'
import type { Plugin } from 'vite-plus'

const VIRTUAL_PREFIX = '\0interweave-runtime:'
const DEV_RUNTIME_URL_PREFIX = '/__interweave-runtime/'

interface ExtensionManifestLite {
  id?: string
  logo?: string
  frontend?: Record<string, { entry?: string }>
  backend?: { entry?: string } | null
}

function hasValidBackendEntry(manifest: ExtensionManifestLite): boolean {
  return typeof manifest.backend?.entry === 'string' && manifest.backend.entry.trim().length > 0
}

interface BuiltinExtensionLogo {
  id: string
  cleanPath: string
  urlPath: string
  sourceAbs: string
  contentType: string
}

interface BuiltinExtensionDistRoot {
  id: string
  distRealPath: string
}

function logoContentType(filePath: string): string | null {
  switch (path.posix.extname(filePath).toLowerCase()) {
    case '.svg':
      return 'image/svg+xml; charset=utf-8'
    case '.png':
      return 'image/png'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.webp':
      return 'image/webp'
    default:
      return null
  }
}

function distAssetContentType(filePath: string): string | null {
  switch (path.posix.extname(filePath).toLowerCase()) {
    case '.js':
    case '.mjs':
      return 'text/javascript; charset=utf-8'
    case '.css':
      return 'text/css; charset=utf-8'
    default:
      return null
  }
}

function discoverBuiltinLogos(extensionsRoot: string, excludeBackendExtensions: boolean): BuiltinExtensionLogo[] {
  const logos: BuiltinExtensionLogo[] = []
  if (!existsSync(extensionsRoot)) return logos
  for (const dirEntry of readdirSync(extensionsRoot, { withFileTypes: true })) {
    if (!dirEntry.isDirectory()) continue
    const dirName = dirEntry.name
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(dirName)) continue
    const extRoot = path.join(extensionsRoot, dirName)
    const manifestPath = path.join(extRoot, 'manifest.json')
    if (!existsSync(manifestPath)) continue

    let manifest: ExtensionManifestLite
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ExtensionManifestLite
    } catch {
      continue
    }

    if (excludeBackendExtensions && hasValidBackendEntry(manifest)) continue

    const id =
      typeof manifest.id === 'string' && /^[a-z0-9][a-z0-9._-]*$/.test(manifest.id.trim())
        ? manifest.id.trim()
        : dirName
    const rawLogo = typeof manifest.logo === 'string' ? manifest.logo.trim() : ''
    if (!rawLogo || /^(?:https?:|data:|\/)/i.test(rawLogo)) continue

    const cleanPath = path.posix.normalize(rawLogo.replace(/^\.\/+/, ''))
    const contentType = logoContentType(cleanPath)
    if (
      !contentType ||
      !cleanPath ||
      cleanPath.startsWith('/') ||
      cleanPath.startsWith('..') ||
      cleanPath.includes('/../')
    ) {
      continue
    }

    const sourceAbs = path.join(extRoot, cleanPath)
    if (!existsSync(sourceAbs)) continue
    logos.push({
      id,
      cleanPath,
      urlPath: `/extensions-assets/${id}/${cleanPath}`,
      sourceAbs,
      contentType
    })
  }
  return logos
}

function discoverBuiltinDistRoots(
  extensionsRoot: string,
  excludeBackendExtensions: boolean
): Map<string, BuiltinExtensionDistRoot> {
  const result = new Map<string, BuiltinExtensionDistRoot>()
  if (!existsSync(extensionsRoot)) return result
  for (const dirEntry of readdirSync(extensionsRoot, { withFileTypes: true })) {
    if (!dirEntry.isDirectory()) continue
    const extRoot = path.join(extensionsRoot, dirEntry.name)
    const manifestPath = path.join(extRoot, 'manifest.json')
    if (!existsSync(manifestPath)) continue

    let manifest: ExtensionManifestLite
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ExtensionManifestLite
    } catch {
      continue
    }

    if (excludeBackendExtensions && hasValidBackendEntry(manifest)) continue

    const id = typeof manifest.id === 'string' ? manifest.id.trim() : ''
    if (!id || !/^[a-z0-9][a-z0-9._-]*$/.test(id)) continue

    const distDir = path.join(extRoot, 'dist')
    if (!existsSync(distDir)) continue
    try {
      result.set(id, { id, distRealPath: realpathSync(distDir) })
    } catch {
      continue
    }
  }
  return result
}

function resolveSafeDistAsset(
  distRoot: BuiltinExtensionDistRoot,
  rawSubpath: string
): {
  fileAbs: string
  contentType: string
} | null {
  if (!rawSubpath || rawSubpath.includes('\0') || rawSubpath.includes('\\') || rawSubpath.startsWith('/')) {
    return null
  }
  let decoded: string
  try {
    decoded = decodeURIComponent(rawSubpath)
  } catch {
    return null
  }
  if (!decoded || decoded.includes('\0') || decoded.includes('\\') || decoded.startsWith('/')) {
    return null
  }
  const segments = decoded.split('/')
  if (segments.some(seg => !seg || seg === '.' || seg === '..')) {
    return null
  }
  const normalized = path.posix.normalize(decoded)
  if (!normalized || normalized.startsWith('/') || normalized.startsWith('..') || normalized.includes('/../')) {
    return null
  }
  const contentType = distAssetContentType(normalized)
  if (!contentType) return null

  const candidate = path.resolve(distRoot.distRealPath, normalized)
  const relToRoot = path.relative(distRoot.distRealPath, candidate)
  if (!relToRoot || relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) {
    return null
  }
  if (!existsSync(candidate)) return null

  try {
    const stat = lstatSync(candidate)
    if (stat.isSymbolicLink() || !stat.isFile()) return null
    const realCandidate = realpathSync(candidate)
    const relReal = path.relative(distRoot.distRealPath, realCandidate)
    if (!relReal || relReal.startsWith('..') || path.isAbsolute(relReal)) {
      return null
    }
    return { fileAbs: realCandidate, contentType }
  } catch {
    return null
  }
}

function normalizeRuntimeBase(base: string): string {
  if (!base || base === '/') return '/'
  if (base === './') return './'
  return base.endsWith('/') ? base : `${base}/`
}

function virtualIdFor(specifier: string): string {
  return `${VIRTUAL_PREFIX}${specifier}`
}

function copyDistAssetsRecursive(srcDir: string, destDir: string): void {
  if (!existsSync(srcDir)) return
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name)
    const destPath = path.join(destDir, entry.name)
    if (entry.isDirectory()) {
      copyDistAssetsRecursive(srcPath, destPath)
      continue
    }
    if (!entry.isFile()) continue
    const ext = path.extname(entry.name).toLowerCase()
    if (ext !== '.js' && ext !== '.mjs' && ext !== '.css') continue
    mkdirSync(destDir, { recursive: true })
    copyFileSync(srcPath, destPath)
  }
}

function copyBuiltinPrebuiltAssets(
  extensionsRoot: string,
  outDir: string,
  copyPrebuiltDist: boolean,
  excludeBackendExtensions: boolean
): void {
  if (!existsSync(extensionsRoot)) return
  for (const logo of discoverBuiltinLogos(extensionsRoot, excludeBackendExtensions)) {
    const targetAbs = path.resolve(outDir, 'extensions-assets', logo.id, logo.cleanPath)
    mkdirSync(path.dirname(targetAbs), { recursive: true })
    copyFileSync(logo.sourceAbs, targetAbs)
  }
  if (!copyPrebuiltDist) return
  for (const dirEntry of readdirSync(extensionsRoot, { withFileTypes: true })) {
    if (!dirEntry.isDirectory()) continue
    const extRoot = path.join(extensionsRoot, dirEntry.name)
    const manifestPath = path.join(extRoot, 'manifest.json')
    if (!existsSync(manifestPath)) continue

    let manifest: ExtensionManifestLite
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ExtensionManifestLite
    } catch {
      continue
    }

    if (excludeBackendExtensions && hasValidBackendEntry(manifest)) continue

    const id = typeof manifest.id === 'string' ? manifest.id.trim() : ''
    if (!id || !/^[a-z0-9][a-z0-9._-]*$/.test(id)) continue

    const distDir = path.join(extRoot, 'dist')
    if (!existsSync(distDir)) continue

    // 复制 .js/.mjs/.css 产物到 extensions-assets/<manifest.id>/dist/，排除 .map 与 package.json。
    const targetDistDir = path.resolve(outDir, 'extensions-assets', id, 'dist')
    copyDistAssetsRecursive(distDir, targetDistDir)
  }
}

export interface InterweaveExtensionsRuntimePluginOptions {
  /** 可选：指向 `apps/interweave/extensions` 目录，构建完成后同步预编译 ESM 资产与 logo */
  extensionsRoot?: string
  /** 是否在构建完成后拷贝各扩展 `dist/*.{js,mjs,css}` 至 `extensions-assets/<id>/dist/`（默认 `false`） */
  copyPrebuiltDist?: boolean
  /** 是否跳过声明了有效 `backend.entry` 的扩展（如纯前端 demo 环境，默认 `false`） */
  excludeBackendExtensions?: boolean
}

/**
 * Interweave 扩展共享运行时插件（供 `interweave-frontend` 与 `interweave-demo` 共用）：
 * 1. 构建期通过 Rolldown `emitFile` 生成与宿主共享底层单例 chunk 的 ESM facade（`runtime/*.js`）；
 * 2. 通过 `transformIndexHtml` 在首个 `<script type="module">` 之前注入 base-aware `<script type="importmap">`；
 * 3. 开发期通过 dev middleware 代理同白名单模块、相对路径 `manifest.logo` 图标与 `/extensions-assets/<id>/dist/<subpath>`；
 * 4. 构建完成后按 `manifest.id` 拷贝相对路径 `logo`，并按 `copyPrebuiltDist` 同步 `dist/*.{js,mjs,css}` 至 `extensions-assets/<manifest.id>/`。
 */
export function interweaveExtensionsRuntimePlugin(options: InterweaveExtensionsRuntimePluginOptions = {}): Plugin {
  const { extensionsRoot, copyPrebuiltDist = false, excludeBackendExtensions = false } = options
  const byVirtualId = new Map(HOST_SHARED_RUNTIME_MODULES.map(item => [virtualIdFor(item.specifier), item]))
  const byDevUrl = new Map(
    HOST_SHARED_RUNTIME_MODULES.map(item => [`${DEV_RUNTIME_URL_PREFIX}${path.posix.basename(item.runtimePath)}`, item])
  )

  let outDir = 'dist'
  let resolvedBase = '/'
  let isBuild = false

  return {
    name: 'interweave-extensions-runtime',
    config() {
      return {
        resolve: {
          dedupe: ['vue']
        }
      }
    },
    configResolved(config) {
      outDir = config.build.outDir
      resolvedBase = normalizeRuntimeBase(config.base)
      isBuild = config.command === 'build'
    },
    buildStart() {
      if (!isBuild) return
      for (const item of HOST_SHARED_RUNTIME_MODULES) {
        this.emitFile({
          type: 'chunk',
          id: virtualIdFor(item.specifier),
          fileName: item.runtimePath,
          preserveSignature: 'exports-only'
        })
      }
    },
    resolveId(source) {
      if (byVirtualId.has(source)) return source
      return null
    },
    load(id) {
      const item = byVirtualId.get(id)
      if (!item) return null
      return `export * from ${JSON.stringify(item.specifier)}\n`
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const imports: Record<string, string> = {}
        for (const item of HOST_SHARED_RUNTIME_MODULES) {
          imports[item.specifier] = isBuild
            ? `${resolvedBase}${item.runtimePath}`
            : `${DEV_RUNTIME_URL_PREFIX}${path.posix.basename(item.runtimePath)}`
        }
        const tag = `<script type="importmap">${JSON.stringify({ imports })}</script>`
        // 使用 order: 'post' 避免 Vite HTML 插件误匹配注释里的 `<script type="module">` 字面量并挪动 importmap。
        return html.replace(/(<head\b[^>]*>)/i, `$1\n    ${tag}`)
      }
    },
    configureServer(server) {
      const logosByUrl = new Map(
        (extensionsRoot ? discoverBuiltinLogos(extensionsRoot, excludeBackendExtensions) : []).map(item => [
          item.urlPath,
          item
        ])
      )
      const distRootsById = extensionsRoot
        ? discoverBuiltinDistRoots(extensionsRoot, excludeBackendExtensions)
        : new Map<string, BuiltinExtensionDistRoot>()
      const distAssetPrefix = '/extensions-assets/'
      server.middlewares.use((req, res, next) => {
        const rawUrl = (req.url ?? '').split('?')[0] ?? ''
        const logoMatch = logosByUrl.get(rawUrl)
        if (logoMatch) {
          res.setHeader('Content-Type', logoMatch.contentType)
          res.setHeader('X-Content-Type-Options', 'nosniff')
          if (logoMatch.contentType.startsWith('image/svg+xml')) {
            res.setHeader('Content-Security-Policy', 'sandbox')
          }
          res.setHeader('Cache-Control', 'no-store')
          res.end(readFileSync(logoMatch.sourceAbs))
          return
        }
        if (rawUrl.startsWith(distAssetPrefix)) {
          const rest = rawUrl.slice(distAssetPrefix.length)
          const firstSlash = rest.indexOf('/')
          if (firstSlash > 0) {
            const rawId = rest.slice(0, firstSlash)
            const afterId = rest.slice(firstSlash + 1)
            if (afterId.startsWith('dist/')) {
              const distRoot = distRootsById.get(rawId)
              const resolved = distRoot ? resolveSafeDistAsset(distRoot, afterId.slice('dist/'.length)) : null
              if (!resolved) {
                res.statusCode = 404
                res.setHeader('X-Content-Type-Options', 'nosniff')
                res.setHeader('Cache-Control', 'no-store')
                res.end('Extension dist asset not found')
                return
              }
              res.setHeader('Content-Type', resolved.contentType)
              res.setHeader('X-Content-Type-Options', 'nosniff')
              res.setHeader('Cache-Control', 'no-store')
              res.end(readFileSync(resolved.fileAbs))
              return
            }
          }
        }
        const item = byDevUrl.get(rawUrl)
        if (!item) {
          next()
          return
        }
        void server
          .transformRequest(virtualIdFor(item.specifier))
          .then(transformed => {
            if (!transformed) {
              res.statusCode = 404
              res.end('Extension runtime facade not found')
              return
            }
            res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
            res.setHeader('X-Content-Type-Options', 'nosniff')
            res.setHeader('Cache-Control', 'no-store')
            res.end(transformed.code)
          })
          .catch(error => {
            next(error)
          })
      })
    },
    closeBundle() {
      if (!isBuild || !extensionsRoot) return
      copyBuiltinPrebuiltAssets(extensionsRoot, outDir, copyPrebuiltDist, excludeBackendExtensions)
    }
  }
}

/** @deprecated 请使用 `interweaveExtensionsRuntimePlugin({ extensionsRoot })` */
export function interweaveBuiltinExtensionsPlugin(extensionsRoot: string): Plugin {
  return interweaveExtensionsRuntimePlugin({ extensionsRoot })
}
