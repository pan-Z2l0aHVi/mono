import { readFileSync } from 'node:fs'
import path from 'node:path'

import { normalizeBasePath } from '@greypan/monorepo-kit/vite'
import type { Plugin } from 'vite-plus'

export interface DemoUpstreamPublicAssetsOptions {
  readonly upstreamPublicDir: string
}

interface UpstreamPublicAssetSpec {
  readonly fileName: string
  readonly contentType: string
}

const UPSTREAM_PUBLIC_ASSETS: readonly UpstreamPublicAssetSpec[] = [
  {
    fileName: 'fonts/interweave-digits.woff2',
    contentType: 'font/woff2'
  },
  {
    fileName: 'licenses/GeistMono-OFL.txt',
    contentType: 'text/plain; charset=utf-8'
  }
]

const DIGIT_FONT_URL_RE = /url\(\s*(['"]?)\/fonts\/interweave-digits\.woff2\1\s*\)/g

function isRelativeBase(base: string): boolean {
  const trimmed = base.trim()
  return !trimmed || trimmed === '.' || trimmed === './'
}

/**
 * 根据构建期 `config.base` 与 CSS 产物在 `dist` 中的相对位置，计算 `interweave-digits.woff2` 的有效 CSS URL。
 */
export function resolveDigitFontCssUrl(base: string, cssFileName: string): string {
  if (isRelativeBase(base)) {
    const normalizedCss = cssFileName.replaceAll('\\', '/').replace(/^\/+/, '')
    const dir = path.posix.dirname(normalizedCss)
    if (dir === '.' || dir === '') {
      return './fonts/interweave-digits.woff2'
    }
    const depth = dir.split('/').filter(Boolean).length
    return `${'../'.repeat(depth)}fonts/interweave-digits.woff2`
  }
  return `${normalizeBasePath(base.trim())}fonts/interweave-digits.woff2`
}

/**
 * 将上游全局样式中的裸 `/fonts/interweave-digits.woff2` 重写为适配子路径或相对路径部署的 URL。
 */
export function rewriteDigitFontCssUrls(css: string, base: string, cssFileName: string): string {
  const targetUrl = resolveDigitFontCssUrl(base, cssFileName)
  return css.replace(DIGIT_FONT_URL_RE, (_match, quote: string) => `url(${quote}${targetUrl}${quote})`)
}

function readUpstreamAssets(upstreamPublicDir: string): Array<UpstreamPublicAssetSpec & { readonly content: Buffer }> {
  return UPSTREAM_PUBLIC_ASSETS.map(spec => ({
    ...spec,
    content: readFileSync(path.resolve(upstreamPublicDir, spec.fileName))
  }))
}

/**
 * 从上游桌面端 `apps/interweave/frontend/public` 桥接数字子集字体与许可文件到 `interweave-demo`，
 * 避免在 demo 仓库复制二进制副本，同时按 `config.base` 重写最终 CSS 中的字体路径。
 */
export function demoUpstreamPublicAssetsPlugin(options: DemoUpstreamPublicAssetsOptions): Plugin {
  let resolvedBase = './'
  let isBuild = false

  return {
    name: 'interweave-demo-upstream-public-assets',
    configResolved(config) {
      resolvedBase = config.base
      isBuild = config.command === 'build'
    },
    transform: {
      order: 'pre',
      handler(code, id) {
        // 绝对子路径构建期提前在 CSS 哈希计算前重写，确保最终资产文件名内容哈希随之更新，
        // 避免带 immutable 强缓存的反代继续命中旧哈希的 CSS 产物。
        if (!isBuild || isRelativeBase(resolvedBase)) return null
        const cleanId = id.split('?')[0]
        if (!cleanId.endsWith('.css')) return null
        const rewritten = rewriteDigitFontCssUrls(code, resolvedBase, '')
        if (rewritten === code) return null
        return { code: rewritten, map: null }
      }
    },
    configureServer(server) {
      const assets = readUpstreamAssets(options.upstreamPublicDir)
      const devBase = isRelativeBase(resolvedBase) ? '/' : normalizeBasePath(resolvedBase.trim())
      const assetMap = new Map<string, { readonly contentType: string; readonly content: Buffer }>()
      for (const asset of assets) {
        assetMap.set(`/${asset.fileName}`, { contentType: asset.contentType, content: asset.content })
        assetMap.set(`${devBase}${asset.fileName}`, { contentType: asset.contentType, content: asset.content })
      }

      server.middlewares.use((req, res, next) => {
        const method = (req.method ?? 'GET').toUpperCase()
        if (method !== 'GET' && method !== 'HEAD') {
          next()
          return
        }
        const pathname = (req.url ?? '').split('?')[0]
        const matched = assetMap.get(pathname)
        if (!matched) {
          next()
          return
        }
        res.statusCode = 200
        res.setHeader('Content-Type', matched.contentType)
        res.setHeader('Content-Length', String(matched.content.byteLength))
        if (method === 'HEAD') {
          res.end()
          return
        }
        res.end(matched.content)
      })
    },
    generateBundle: {
      order: 'post',
      handler(_outputOptions, bundle) {
        const assets = readUpstreamAssets(options.upstreamPublicDir)
        for (const asset of assets) {
          this.emitFile({
            type: 'asset',
            fileName: asset.fileName,
            source: asset.content
          })
        }

        for (const item of Object.values(bundle)) {
          if (item.type !== 'asset' || !item.fileName.endsWith('.css')) continue
          const rawCss = typeof item.source === 'string' ? item.source : Buffer.from(item.source).toString('utf8')
          const rewritten = rewriteDigitFontCssUrls(rawCss, resolvedBase, item.fileName)
          if (rewritten !== rawCss) {
            item.source = rewritten
          }
        }
      }
    }
  }
}
