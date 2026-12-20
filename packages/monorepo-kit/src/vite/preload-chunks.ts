import type { Plugin } from 'vite'

export interface PreloadChunksOptions {
  /** 匹配输出 bundle 中 chunk `fileName` 的正则列表（命中任一即注入 `modulepreload`）。 */
  readonly patterns: readonly RegExp[]
  /** 是否给注入的 `<link>` 添加 `crossorigin` 属性；默认 `true`（与 Vite 原生行为一致）。 */
  readonly crossorigin?: boolean
}

function normalizeBase(base: string): string {
  return base.endsWith('/') ? base : `${base}/`
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function hasModulePreloadLink(html: string, href: string): boolean {
  const linkTags = html.match(/<link\b[^>]*>/gi) ?? []
  const escapedHref = escapeRegExp(href)
  const relPattern = /(?:^|\s)rel\s*=\s*(?:"modulepreload"|'modulepreload'|modulepreload(?=\s|>|\/))/i
  const hrefPattern = new RegExp(
    String.raw`(?:^|\s)href\s*=\s*(?:"${escapedHref}"|'${escapedHref}'|${escapedHref}(?=\s|>|\/))`,
    'i'
  )
  return linkTags.some(tag => relPattern.test(tag) && hrefPattern.test(tag))
}

/**
 * 在构建期把符合 `patterns` 的异步 chunk 自动注入 `<head>` 的 `<link rel="modulepreload">`。
 *
 * 典型场景：入口通过顶层 `await` 动态加载的源语种 catalog（如 wuchale 的 `main.0.zh-CN.compiled-*.js`），
 * 提前与主入口并行下载，消除执行完首屏 JS 后的二次串行 RTT。已存在于 HTML 中的同 `href` modulepreload 标签自动跳过。
 */
export function preloadChunksPlugin(options: PreloadChunksOptions): Plugin {
  let base = '/'
  const crossorigin = options.crossorigin ?? true

  return {
    name: 'greypan:preload-chunks',
    apply: 'build',
    configResolved(config) {
      base = normalizeBase(config.base)
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle || options.patterns.length === 0) return

        const matched = new Set<string>()
        for (const item of Object.values(ctx.bundle)) {
          if (item.type !== 'chunk') continue
          if (options.patterns.some(pattern => pattern.test(item.fileName))) {
            matched.add(item.fileName)
          }
        }

        if (matched.size === 0) return

        const tags = [...matched]
          .sort()
          .map(fileName => `${base}${fileName}`)
          .filter(href => !hasModulePreloadLink(html, href))
          .map(href => ({
            tag: 'link',
            attrs: crossorigin ? { rel: 'modulepreload', crossorigin: true, href } : { rel: 'modulepreload', href },
            injectTo: 'head' as const
          }))

        return tags.length > 0 ? tags : undefined
      }
    }
  }
}
