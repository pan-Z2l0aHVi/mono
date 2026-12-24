import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { HOST_SHARED_RUNTIME_MODULES } from '@greypan/interweave-extension-sdk'
import type { Plugin } from 'vite-plus'

const VIRTUAL_PREFIX = '\0interweave-runtime:'
const DEV_RUNTIME_URL_PREFIX = '/__interweave-runtime/'

interface ExtensionManifestLite {
  id?: string
  frontend?: Record<string, { entry?: string }>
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

function copyBuiltinPrebuiltAssets(extensionsRoot: string, outDir: string): void {
  if (!existsSync(extensionsRoot)) return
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
  /** 可选：指向 `apps/interweave/extensions` 目录，构建完成后同步预编译 ESM 资产 */
  extensionsRoot?: string
}

/**
 * Interweave 扩展共享运行时插件（供 `interweave-frontend` 与 `interweave-demo` 共用）：
 * 1. 构建期通过 Rolldown `emitFile` 生成与宿主共享底层单例 chunk 的 ESM facade（`runtime/*.js`）；
 * 2. 通过 `transformIndexHtml` 在首个 `<script type="module">` 之前注入 base-aware `<script type="importmap">`；
 * 3. 开发期通过 dev middleware 代理同白名单模块，保持 dev/build 一致；
 * 4. 构建完成后按 `manifest.id` 将各独立扩展包的 `dist/*.{js,mjs,css}` 同步至 `extensions-assets/<manifest.id>/dist/`。
 */
export function interweaveExtensionsRuntimePlugin(options: InterweaveExtensionsRuntimePluginOptions = {}): Plugin {
  const { extensionsRoot } = options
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
    transformIndexHtml() {
      const imports: Record<string, string> = {}
      for (const item of HOST_SHARED_RUNTIME_MODULES) {
        imports[item.specifier] = isBuild
          ? `${resolvedBase}${item.runtimePath}`
          : `${DEV_RUNTIME_URL_PREFIX}${path.posix.basename(item.runtimePath)}`
      }
      return [
        {
          tag: 'script',
          attrs: { type: 'importmap' },
          children: JSON.stringify({ imports }),
          injectTo: 'head-prepend'
        }
      ]
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = (req.url ?? '').split('?')[0] ?? ''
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
      copyBuiltinPrebuiltAssets(extensionsRoot, outDir)
    }
  }
}

/** @deprecated 请使用 `interweaveExtensionsRuntimePlugin({ extensionsRoot })` */
export function interweaveBuiltinExtensionsPlugin(extensionsRoot: string): Plugin {
  return interweaveExtensionsRuntimePlugin({ extensionsRoot })
}
