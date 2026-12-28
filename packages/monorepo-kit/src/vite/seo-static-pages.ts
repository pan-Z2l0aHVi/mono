// cspell:words llms
import fs from 'node:fs'
import path from 'node:path'

import type { Plugin } from 'vite'

export interface SeoOgImage {
  /** 相对于应用 `base` 的图片路径（如 `og-cover.png` 或 `interweave/og-cover.png`），或绝对 HTTPS URL。 */
  readonly path: string
  readonly width: number
  readonly height: number
  readonly alt: string
}

export interface SeoRouteEntry {
  /** 路由路径（如 `/interweave/`、`/home/`、`/components/button/`）。 */
  readonly path: string
  readonly title: string
  readonly description: string
  /** 若为别名或旧路径，指向规范路由路径（如 `/components/select/option/`）。 */
  readonly canonicalPath?: string
  /** 默认 `index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1`。 */
  readonly robots?: string
  /** Open Graph 类型，默认 `website`。 */
  readonly ogType?: 'website' | 'article'
  /** Sitemap `changefreq`，默认 `weekly`。 */
  readonly changefreq?: 'daily' | 'weekly' | 'monthly'
  /** Sitemap `priority`（0.0 - 1.0），默认 `0.8`。 */
  readonly priority?: number
  /** 在 `llms.txt` 中的分组标题（可选）。 */
  readonly llmsSection?: string
  /** 可选结构化数据（JSON-LD 对象或 `@graph` 对象）。 */
  readonly jsonLd?: Record<string, unknown> | readonly Record<string, unknown>[]
  /** 可选 `<noscript>` 语义化 HTML 片段（注入在 `</body>` 前）。 */
  readonly noscriptHtml?: string
}

export interface SeoStaticPagesOptions {
  /** 站点源域名，默认取 `process.env.VITE_SITE_ORIGIN || 'https://greypan.com'`。 */
  readonly siteOrigin?: string
  readonly siteName: string
  readonly defaultLocale?: string
  readonly alternateLocale?: string
  readonly ogImage: SeoOgImage
  /** 根 `dist/index.html` 的规范着陆路由（如 `/interweave/` 或 `/home/`），不额外重复进 sitemap。 */
  readonly rootRedirectTarget?: string
  /** 根 `dist/index.html` 使用的标题与描述（默认复用 `rootRedirectTarget` 对应路由）。 */
  readonly rootTitle?: string
  readonly rootDescription?: string
  /** 所有需要生成静态 `dist/<route>/index.html` 的路由条目。 */
  readonly routes: readonly SeoRouteEntry[]
  /** 额外写入 `robots.txt` 的 `Disallow` 路径列表。 */
  readonly robotsDisallow?: readonly string[]
  /** 需要直接注入 `<meta name="robots" content="noindex,nofollow" />` 的非索引 HTML 文件名（相对于 `outDir`）。 */
  readonly noindexHtmlFiles?: readonly string[]
  /** 在非首页静态 HTML 中移除 `<link rel="preload" as="image" ...>`，默认 `true`。 */
  readonly stripImagePreloadOnSubroutes?: boolean
  /** `llms.txt` 顶部站点摘要与核心卖点。 */
  readonly llmsSummary: string
  readonly llmsHighlights?: readonly string[]
}

const DEFAULT_SITE_ORIGIN = 'https://greypan.com'
const DEFAULT_ROBOTS = 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1'

export function normalizeSiteOrigin(origin?: string): string {
  const raw = (origin ?? process.env.VITE_SITE_ORIGIN ?? DEFAULT_SITE_ORIGIN).trim()
  return (raw || DEFAULT_SITE_ORIGIN).replace(/\/+$/, '')
}

export function normalizeBasePath(base: string): string {
  const trimmed = base.trim()
  if (!trimmed || trimmed === '/' || trimmed === './') return '/'
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`
}

function resolveWithinDir(baseDir: string, relPath: string, label: string): string {
  if (path.isAbsolute(relPath) || relPath.includes('\0')) {
    throw new Error(`[seo-static-pages] Invalid ${label}: path must be relative to outDir`)
  }
  const baseResolved = path.resolve(baseDir)
  const targetResolved = path.resolve(baseResolved, relPath)
  const relative = path.relative(baseResolved, targetResolved)
  if (!relative || relative === '.' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`[seo-static-pages] Path traversal rejected for ${label}`)
  }
  return targetResolved
}

export function normalizeRouteSlug(routePath: string): string {
  return routePath.trim().replace(/^\/+/, '').replace(/\/+$/, '')
}

/**
 * 按唯一公式 `${origin}${base}${route ? `${route}/` : ''}` 拼接带尾斜杠的规范绝对 URL。
 */
export function buildCanonicalUrl(siteOrigin: string, basePath: string, routePath: string): string {
  const origin = normalizeSiteOrigin(siteOrigin)
  const base = normalizeBasePath(basePath)
  const slug = normalizeRouteSlug(routePath)
  return slug ? `${origin}${base}${slug}/` : `${origin}${base}`
}

export function resolveAbsoluteAssetUrl(siteOrigin: string, basePath: string, assetPath: string): string {
  if (/^https?:\/\//i.test(assetPath)) return assetPath
  const origin = normalizeSiteOrigin(siteOrigin)
  const base = normalizeBasePath(basePath)
  const clean = assetPath.replace(/^\/+/, '')
  return `${origin}${base}${clean}`
}

export function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

export function escapeHtmlText(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

export function serializeJsonLd(data: Record<string, unknown> | readonly Record<string, unknown>[]): string {
  return JSON.stringify(data)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')
}

function isImagePreloadTag(tag: string): boolean {
  const hasPreload = /(?:^|\s)rel\s*=\s*(?:"preload"|'preload'|preload(?=\s|>|\/))/i.test(tag)
  const hasAsImage = /(?:^|\s)as\s*=\s*(?:"image"|'image'|image(?=\s|>|\/))/i.test(tag)
  return hasPreload && hasAsImage
}

export function stripImagePreloadLinks(html: string): string {
  return html.replace(/[ \t]*<link\b[^>]*>(?:[ \t]*\r?\n)?/gi, match => (isImagePreloadTag(match) ? '' : match))
}

function stripExistingSeoTags(html: string): string {
  return html
    .replace(
      /<meta\b[^>]*name\s*=\s*(?:"(?:description|robots|twitter:[^"]+)"|'(?:description|robots|twitter:[^']+)')[^>]*>\s*/gi,
      ''
    )
    .replace(/<meta\b[^>]*property\s*=\s*(?:"og:[^"]+"|'og:[^']+')[^>]*>\s*/gi, '')
    .replace(/<link\b[^>]*rel\s*=\s*(?:"canonical"|'canonical')[^>]*>\s*/gi, '')
    .replace(
      /<script\b[^>]*type\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json')[^>]*>[\s\S]*?<\/script>\s*/gi,
      ''
    )
}

export interface RenderSeoHtmlInput {
  readonly title: string
  readonly description: string
  readonly canonicalUrl: string
  readonly ogUrl: string
  readonly ogType: 'website' | 'article'
  readonly siteName: string
  readonly ogImageUrl: string
  readonly ogImageWidth: number
  readonly ogImageHeight: number
  readonly ogImageAlt: string
  readonly locale: string
  readonly alternateLocale?: string
  readonly robots: string
  readonly jsonLd?: Record<string, unknown> | readonly Record<string, unknown>[]
  readonly noscriptHtml?: string
  readonly stripImagePreload?: boolean
}

export function renderSeoRouteHtml(templateHtml: string, input: RenderSeoHtmlInput): string {
  let html = stripExistingSeoTags(templateHtml)

  if (input.stripImagePreload) {
    html = stripImagePreloadLinks(html)
  }

  const titleTag = `<title>${escapeHtmlText(input.title)}</title>`
  if (/<title\b[^>]*>[\s\S]*?<\/title>/i.test(html)) {
    html = html.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, () => titleTag)
  } else {
    html = html.replace(/<\/head>/i, `    ${titleTag}\n  </head>`)
  }

  const headLines = [
    `<meta name="description" content="${escapeHtmlAttr(input.description)}" />`,
    `<meta name="robots" content="${escapeHtmlAttr(input.robots)}" />`,
    `<link rel="canonical" href="${escapeHtmlAttr(input.canonicalUrl)}" />`,
    `<meta property="og:type" content="${escapeHtmlAttr(input.ogType)}" />`,
    `<meta property="og:site_name" content="${escapeHtmlAttr(input.siteName)}" />`,
    `<meta property="og:title" content="${escapeHtmlAttr(input.title)}" />`,
    `<meta property="og:description" content="${escapeHtmlAttr(input.description)}" />`,
    `<meta property="og:url" content="${escapeHtmlAttr(input.ogUrl)}" />`,
    `<meta property="og:image" content="${escapeHtmlAttr(input.ogImageUrl)}" />`,
    `<meta property="og:image:width" content="${String(input.ogImageWidth)}" />`,
    `<meta property="og:image:height" content="${String(input.ogImageHeight)}" />`,
    `<meta property="og:image:alt" content="${escapeHtmlAttr(input.ogImageAlt)}" />`,
    `<meta property="og:locale" content="${escapeHtmlAttr(input.locale)}" />`,
    ...(input.alternateLocale
      ? [`<meta property="og:locale:alternate" content="${escapeHtmlAttr(input.alternateLocale)}" />`]
      : []),
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtmlAttr(input.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtmlAttr(input.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtmlAttr(input.ogImageUrl)}" />`,
    `<meta name="twitter:image:alt" content="${escapeHtmlAttr(input.ogImageAlt)}" />`
  ]

  if (input.jsonLd) {
    headLines.push(`<script type="application/ld+json">${serializeJsonLd(input.jsonLd)}</script>`)
  }

  const headBlock = `${headLines.map(line => `    ${line}`).join('\n')}\n  </head>`
  html = html.replace(/<\/head>/i, () => headBlock)

  if (input.noscriptHtml) {
    const noscriptBlock = `    <noscript>\n      ${input.noscriptHtml}\n    </noscript>\n  </body>`
    html = html.replace(/<\/body>/i, () => noscriptBlock)
  }

  return html
}

export function injectNoindexMeta(html: string): string {
  const cleaned = html.replace(/<meta\b[^>]*name\s*=\s*(?:"robots"|'robots')[^>]*>\s*/gi, '')
  return cleaned.replace(/<\/head>/i, '    <meta name="robots" content="noindex,nofollow" />\n  </head>')
}

export function isIndexableRoute(route: SeoRouteEntry): boolean {
  const robots = (route.robots ?? DEFAULT_ROBOTS).toLowerCase()
  if (robots.includes('noindex')) return false
  if (route.canonicalPath && normalizeRouteSlug(route.canonicalPath) !== normalizeRouteSlug(route.path)) {
    return false
  }
  return true
}

export function renderSitemapXml(routes: readonly SeoRouteEntry[], siteOrigin: string, basePath: string): string {
  const indexable = routes.filter(isIndexableRoute)
  const urls = indexable
    .map(route => {
      const loc = buildCanonicalUrl(siteOrigin, basePath, route.path)
      const changefreq = route.changefreq ?? 'weekly'
      const priority = (route.priority ?? 0.8).toFixed(1)
      return [
        '  <url>',
        `    <loc>${escapeXml(loc)}</loc>`,
        `    <changefreq>${changefreq}</changefreq>`,
        `    <priority>${priority}</priority>`,
        '  </url>'
      ].join('\n')
    })
    .join('\n')

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    urls,
    '</urlset>',
    ''
  ].join('\n')
}

export function renderRobotsTxt(siteOrigin: string, basePath: string, disallowPaths: readonly string[] = []): string {
  const sitemapUrl = resolveAbsoluteAssetUrl(siteOrigin, basePath, 'sitemap.xml')
  const lines = ['User-agent: *', 'Allow: /']
  for (const disallow of disallowPaths) {
    lines.push(`Disallow: ${disallow}`)
  }
  lines.push('', `Sitemap: ${sitemapUrl}`, '')
  return lines.join('\n')
}

export function renderLlmsTxt(
  options: Pick<SeoStaticPagesOptions, 'siteName' | 'llmsSummary' | 'llmsHighlights' | 'routes'>,
  siteOrigin: string,
  basePath: string
): string {
  const indexable = options.routes.filter(isIndexableRoute)
  const lines: string[] = [`# ${options.siteName}`, '', `> ${options.llmsSummary}`, '']

  if (options.llmsHighlights && options.llmsHighlights.length > 0) {
    lines.push('## Key Highlights', '')
    for (const item of options.llmsHighlights) {
      lines.push(`- ${item}`)
    }
    lines.push('')
  }

  const grouped = new Map<string, SeoRouteEntry[]>()
  for (const route of indexable) {
    const section = route.llmsSection ?? 'Pages'
    const bucket = grouped.get(section)
    if (bucket) {
      bucket.push(route)
    } else {
      grouped.set(section, [route])
    }
  }

  for (const [section, entries] of grouped) {
    lines.push(`## ${section}`, '')
    for (const entry of entries) {
      const url = buildCanonicalUrl(siteOrigin, basePath, entry.path)
      lines.push(`- [${entry.title}](${url}): ${entry.description}`)
    }
    lines.push('')
  }

  return lines.join('\n')
}

/**
 * Vite 构建期静态 SEO 与 GEO 插件：
 * - 为每条路由生成 `dist/<route>/index.html`（消除 GitHub Pages 深层路由 404）；
 * - 精准注入每页 `<title>`、`description`、`robots`、`canonical`、`og:*`、`twitter:*`、JSON-LD 与 `<noscript>`；
 * - 清理非首页 Hero `<link rel="preload" as="image">`，对沙箱页等指定 HTML 直接注入 `noindex,nofollow`；
 * - 生成确定性（无时间戳）的 `sitemap.xml`、`robots.txt` 与 `llms.txt`。
 */
export function seoStaticPagesPlugin(options: SeoStaticPagesOptions): Plugin {
  let outDir = 'dist'
  let basePath = '/'
  const stripImagePreloadOnSubroutes = options.stripImagePreloadOnSubroutes ?? true
  const defaultLocale = (options.defaultLocale ?? 'zh-CN').replace('-', '_')
  const alternateLocale = options.alternateLocale?.replace('-', '_')

  return {
    name: 'greypan:seo-static-pages',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
      basePath = normalizeBasePath(config.base)
    },
    closeBundle() {
      const rootHtmlPath = path.join(outDir, 'index.html')
      if (!fs.existsSync(rootHtmlPath)) return

      const templateHtml = fs.readFileSync(rootHtmlPath, 'utf8')
      const siteOrigin = normalizeSiteOrigin(options.siteOrigin)
      const ogImageUrl = resolveAbsoluteAssetUrl(siteOrigin, basePath, options.ogImage.path)
      const rootTargetSlug = options.rootRedirectTarget ? normalizeRouteSlug(options.rootRedirectTarget) : ''

      // 1. 更新根 dist/index.html（保留 Hero preload，canonical 指向规范着陆页）
      const targetRoute = rootTargetSlug
        ? options.routes.find(r => normalizeRouteSlug(r.path) === rootTargetSlug)
        : undefined
      const rootCanonicalUrl = buildCanonicalUrl(siteOrigin, basePath, options.rootRedirectTarget ?? '/')
      const rootHtml = renderSeoRouteHtml(templateHtml, {
        title: options.rootTitle ?? targetRoute?.title ?? options.siteName,
        description: options.rootDescription ?? targetRoute?.description ?? options.llmsSummary,
        canonicalUrl: rootCanonicalUrl,
        ogUrl: rootCanonicalUrl,
        ogType: targetRoute?.ogType ?? 'website',
        siteName: options.siteName,
        ogImageUrl,
        ogImageWidth: options.ogImage.width,
        ogImageHeight: options.ogImage.height,
        ogImageAlt: options.ogImage.alt,
        locale: defaultLocale,
        alternateLocale,
        robots: DEFAULT_ROBOTS,
        jsonLd: targetRoute?.jsonLd,
        noscriptHtml: targetRoute?.noscriptHtml,
        stripImagePreload: false
      })
      fs.writeFileSync(rootHtmlPath, rootHtml, 'utf8')

      // 2. 为每条声明路由发射 dist/<route>/index.html
      for (const route of options.routes) {
        const slug = normalizeRouteSlug(route.path)
        if (!slug) continue

        const canonicalUrl = buildCanonicalUrl(siteOrigin, basePath, route.canonicalPath ?? route.path)
        const selfUrl = buildCanonicalUrl(siteOrigin, basePath, route.path)
        const isLandingRoute = slug === rootTargetSlug

        const routeHtml = renderSeoRouteHtml(templateHtml, {
          title: route.title,
          description: route.description,
          canonicalUrl,
          ogUrl: canonicalUrl,
          ogType: route.ogType ?? 'website',
          siteName: options.siteName,
          ogImageUrl,
          ogImageWidth: options.ogImage.width,
          ogImageHeight: options.ogImage.height,
          ogImageAlt: options.ogImage.alt,
          locale: defaultLocale,
          alternateLocale,
          robots: route.robots ?? (canonicalUrl !== selfUrl ? 'noindex,follow' : DEFAULT_ROBOTS),
          jsonLd: route.jsonLd,
          noscriptHtml: route.noscriptHtml,
          stripImagePreload: stripImagePreloadOnSubroutes && !isLandingRoute
        })

        const targetDir = resolveWithinDir(outDir, slug, `route.path "${route.path}"`)
        fs.mkdirSync(targetDir, { recursive: true })
        fs.writeFileSync(path.join(targetDir, 'index.html'), routeHtml, 'utf8')
      }

      // 3. 对指定非索引 HTML 文件注入 noindex,nofollow（如 __codeblock-sandbox.html）
      for (const relFile of options.noindexHtmlFiles ?? []) {
        const targetFile = resolveWithinDir(outDir, relFile, `noindexHtmlFiles "${relFile}"`)
        if (!fs.existsSync(targetFile)) continue
        const raw = fs.readFileSync(targetFile, 'utf8')
        fs.writeFileSync(targetFile, injectNoindexMeta(raw), 'utf8')
      }

      // 4. 发射确定性 sitemap.xml、robots.txt、llms.txt
      fs.writeFileSync(path.join(outDir, 'sitemap.xml'), renderSitemapXml(options.routes, siteOrigin, basePath), 'utf8')
      fs.writeFileSync(
        path.join(outDir, 'robots.txt'),
        renderRobotsTxt(siteOrigin, basePath, options.robotsDisallow),
        'utf8'
      )
      fs.writeFileSync(path.join(outDir, 'llms.txt'), renderLlmsTxt(options, siteOrigin, basePath), 'utf8')
    }
  }
}
