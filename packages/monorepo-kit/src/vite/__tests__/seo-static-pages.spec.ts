// cspell:words llms
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vite-plus/test'

import {
  buildCanonicalUrl,
  escapeHtmlAttr,
  escapeHtmlText,
  escapeXml,
  injectNoindexMeta,
  renderLlmsTxt,
  renderRobotsTxt,
  renderSeoRouteHtml,
  renderSitemapXml,
  seoStaticPagesPlugin,
  serializeJsonLd,
  stripImagePreloadLinks,
  type SeoRouteEntry
} from '../seo-static-pages'

const SAMPLE_HTML = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/mono/official-website/favicon.svg" />
    <link rel="preload" as="image" href="/mono/official-website/hero.webp" type="image/webp" fetchpriority="high" />
    <meta name="description" content="Old description" />
    <title>Old Title</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`

describe('seo-static-pages helpers', () => {
  it('builds canonical URLs consistently for root base and subpath base with trailing slash', () => {
    expect(buildCanonicalUrl('https://greypan.com/', '/', '/interweave')).toBe('https://greypan.com/interweave/')
    expect(buildCanonicalUrl('https://greypan.com', '/mono/official-website/', '/interweave')).toBe(
      'https://greypan.com/mono/official-website/interweave/'
    )
    expect(buildCanonicalUrl('https://greypan.com', '/mono/dev-kit-demo', '/js-kit/plugin-system/')).toBe(
      'https://greypan.com/mono/dev-kit-demo/js-kit/plugin-system/'
    )
    expect(buildCanonicalUrl('https://greypan.com', '/mono/dev-kit-demo/', '/')).toBe(
      'https://greypan.com/mono/dev-kit-demo/'
    )
  })

  it('escapes dangerous characters inside JSON-LD to prevent script breakout', () => {
    const serialized = serializeJsonLd({
      '@context': 'https://schema.org',
      name: '</script><script>alert(1)</script>&'
    })
    expect(serialized).not.toContain('</script>')
    expect(serialized).toContain('\\u003c/script\\u003e')
    expect(JSON.parse(serialized)).toEqual({
      '@context': 'https://schema.org',
      name: '</script><script>alert(1)</script>&'
    })
  })

  it('strips any preload+image link regardless of base path or extension', () => {
    const stripped = stripImagePreloadLinks(SAMPLE_HTML)
    expect(stripped).not.toContain('rel="preload"')
    expect(stripped).toContain('rel="icon"')
  })

  it('renders route HTML with SEO meta, OG, Twitter, JSON-LD, noscript and optional preload stripping', () => {
    const html = renderSeoRouteHtml(SAMPLE_HTML, {
      title: 'Button · Web UI (Vue)',
      description: 'Accessible Web Component button.',
      canonicalUrl: 'https://greypan.com/mono/vue-web-ui-demo/components/button/',
      ogUrl: 'https://greypan.com/mono/vue-web-ui-demo/components/button/',
      ogType: 'article',
      siteName: 'Web UI (Vue)',
      ogImageUrl: 'https://greypan.com/mono/vue-web-ui-demo/og-cover.png',
      ogImageWidth: 1200,
      ogImageHeight: 630,
      ogImageAlt: 'Web UI (Vue)',
      locale: 'zh_CN',
      alternateLocale: 'en_US',
      robots: 'index,follow',
      jsonLd: { '@context': 'https://schema.org', '@type': 'TechArticle', headline: 'Button' },
      noscriptHtml: '<main><h1>Button</h1></main>',
      stripImagePreload: true
    })

    expect(html).toContain('<title>Button · Web UI (Vue)</title>')
    expect(html).not.toContain('Old Title')
    expect(html).not.toContain('Old description')
    expect(html).not.toContain('rel="preload"')
    expect(html).toContain(
      '<link rel="canonical" href="https://greypan.com/mono/vue-web-ui-demo/components/button/" />'
    )
    expect(html).toContain(
      '<meta property="og:image" content="https://greypan.com/mono/vue-web-ui-demo/og-cover.png" />'
    )
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />')
    expect(html).toContain('<script type="application/ld+json">')
    expect(html).toContain('<noscript>')
    expect(html).toContain('<h1>Button</h1>')
  })

  it('filters out noindex and alias routes from sitemap.xml and llms.txt deterministically', () => {
    const routes: SeoRouteEntry[] = [
      { path: '/home/', title: 'Home', description: 'Overview', priority: 1.0, llmsSection: 'Core' },
      { path: '/components/select/option/', title: 'Option', description: 'Select option', llmsSection: 'Components' },
      {
        path: '/components/autocomplete/option/',
        title: 'Option',
        description: 'Alias',
        canonicalPath: '/components/select/option/',
        robots: 'noindex,follow'
      },
      { path: '/hidden/', title: 'Hidden', description: 'Hidden', robots: 'noindex,nofollow' }
    ]

    const xml = renderSitemapXml(routes, 'https://greypan.com', '/mono/vue-web-ui-demo/')
    expect(xml).toContain('https://greypan.com/mono/vue-web-ui-demo/home/')
    expect(xml).toContain('https://greypan.com/mono/vue-web-ui-demo/components/select/option/')
    expect(xml).not.toContain('autocomplete/option')
    expect(xml).not.toContain('hidden')
    expect(xml).not.toContain('<lastmod>')

    const llms = renderLlmsTxt(
      { siteName: 'Web UI', llmsSummary: 'Lit components', routes },
      'https://greypan.com',
      '/mono/vue-web-ui-demo/'
    )
    expect(llms).toContain('[Home](https://greypan.com/mono/vue-web-ui-demo/home/)')
    expect(llms).not.toContain('autocomplete/option')
    expect(llms).not.toContain('hidden')

    const robots = renderRobotsTxt('https://greypan.com', '/mono/dev-kit-demo/', ['/*__codeblock-sandbox.html'])
    expect(robots).toContain('Disallow: /*__codeblock-sandbox.html')
    expect(robots).toContain('Sitemap: https://greypan.com/mono/dev-kit-demo/sitemap.xml')
  })

  it('injects noindex,nofollow meta into target HTML', () => {
    const out = injectNoindexMeta('<html><head><title>Sandbox</title></head><body></body></html>')
    expect(out).toContain('<meta name="robots" content="noindex,nofollow" />')
  })
})

describe('seoStaticPagesPlugin closeBundle', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('emits per-route static HTML, sitemap, robots, llms.txt and patches noindex files', () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-static-pages-'))
    tempDirs.push(rootDir)
    const outDir = path.join(rootDir, 'dist')
    fs.mkdirSync(outDir, { recursive: true })
    fs.writeFileSync(path.join(outDir, 'index.html'), SAMPLE_HTML, 'utf8')
    fs.writeFileSync(
      path.join(outDir, '__codeblock-sandbox.html'),
      '<!doctype html><html><head><title>Sandbox</title></head><body></body></html>',
      'utf8'
    )

    const plugin = seoStaticPagesPlugin({
      siteOrigin: 'https://greypan.com',
      siteName: 'Dev Kit',
      ogImage: { path: 'og-cover.png', width: 1200, height: 630, alt: 'Dev Kit' },
      rootRedirectTarget: '/home/',
      noindexHtmlFiles: ['__codeblock-sandbox.html'],
      llmsSummary: 'GreyPan developer toolkits.',
      routes: [
        { path: '/home/', title: '总览 · Dev Kit', description: 'Dev Kit overview.' },
        { path: '/js-kit/timer/', title: 'timer · js-kit · Dev Kit', description: 'Timer utilities.' }
      ]
    })

    const configResolved = plugin.configResolved as (cfg: {
      root: string
      base: string
      build: { outDir: string }
    }) => void
    const closeBundle = plugin.closeBundle as () => void
    configResolved({ root: rootDir, base: '/mono/dev-kit-demo/', build: { outDir: 'dist' } })
    closeBundle()

    const rootHtml = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8')
    expect(rootHtml).toContain('href="https://greypan.com/mono/dev-kit-demo/home/"')
    expect(rootHtml).toContain('rel="preload"')

    const homeHtml = fs.readFileSync(path.join(outDir, 'home/index.html'), 'utf8')
    expect(homeHtml).toContain('rel="preload"')

    const timerHtml = fs.readFileSync(path.join(outDir, 'js-kit/timer/index.html'), 'utf8')
    expect(timerHtml).not.toContain('rel="preload"')
    expect(timerHtml).toContain('<title>timer · js-kit · Dev Kit</title>')

    const sandboxHtml = fs.readFileSync(path.join(outDir, '__codeblock-sandbox.html'), 'utf8')
    expect(sandboxHtml).toContain('<meta name="robots" content="noindex,nofollow" />')

    expect(fs.existsSync(path.join(outDir, 'sitemap.xml'))).toBe(true)
    expect(fs.existsSync(path.join(outDir, 'robots.txt'))).toBe(true)
    expect(fs.existsSync(path.join(outDir, 'llms.txt'))).toBe(true)
  })
  it('preserves modulepreload and non-image preload links while escaping special chars', () => {
    const html = [
      '<html><head>',
      '  <link rel="preload" as="image" href="/hero.webp" />',
      '  <link rel="preload" as="font" href="/font.woff2" crossorigin />',
      '  <link rel="modulepreload" href="/assets/app.js" />',
      '  <link rel="icon" href="/icon.svg" />',
      '</head><body></body></html>'
    ].join('\n')
    const stripped = stripImagePreloadLinks(html)
    expect(stripped).not.toContain('as="image"')
    expect(stripped).toContain('as="font"')
    expect(stripped).toContain('rel="modulepreload"')
    expect(stripped).toContain('rel="icon"')
    expect(escapeHtmlAttr(`a&b"c'd<e>f`)).toBe('a&amp;b&quot;c&#39;d&lt;e&gt;f')
    expect(escapeHtmlText('a&b<c>d')).toBe('a&amp;b&lt;c&gt;d')
    expect(escapeXml(`a&b"c'd<e>f`)).toBe('a&amp;b&quot;c&apos;d&lt;e&gt;f')
  })

  it('rejects path traversal in route.path and noindexHtmlFiles', () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-static-pages-traversal-'))
    tempDirs.push(rootDir)
    const outDir = path.join(rootDir, 'dist')
    fs.mkdirSync(outDir, { recursive: true })
    fs.writeFileSync(path.join(outDir, 'index.html'), SAMPLE_HTML, 'utf8')

    const badRoutePlugin = seoStaticPagesPlugin({
      siteOrigin: 'https://greypan.com',
      siteName: 'Test',
      ogImage: { path: 'og.png', width: 1200, height: 630, alt: 'Test' },
      llmsSummary: 'Test',
      routes: [{ path: '/../escape/', title: 'Escape', description: 'Escape' }]
    })
    ;(badRoutePlugin.configResolved as (cfg: { root: string; base: string; build: { outDir: string } }) => void)({
      root: rootDir,
      base: '/',
      build: { outDir: 'dist' }
    })
    expect(() => (badRoutePlugin.closeBundle as () => void)()).toThrow(/Path traversal rejected/)

    const badNoindexPlugin = seoStaticPagesPlugin({
      siteOrigin: 'https://greypan.com',
      siteName: 'Test',
      ogImage: { path: 'og.png', width: 1200, height: 630, alt: 'Test' },
      noindexHtmlFiles: ['../outside.html'],
      llmsSummary: 'Test',
      routes: [{ path: '/home/', title: 'Home', description: 'Home' }]
    })
    ;(badNoindexPlugin.configResolved as (cfg: { root: string; base: string; build: { outDir: string } }) => void)({
      root: rootDir,
      base: '/',
      build: { outDir: 'dist' }
    })
    expect(() => (badNoindexPlugin.closeBundle as () => void)()).toThrow(/Path traversal rejected/)
  })
})
