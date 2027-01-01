import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vite-plus/test'

import { buildInterweaveDemoSeoTags, demoSeoMetaPlugin } from '../seo-meta'

const testDir = path.dirname(fileURLToPath(import.meta.url))
const demoDir = path.resolve(testDir, '../..')

function getMetaContent(tags: ReturnType<typeof buildInterweaveDemoSeoTags>, attr: 'name' | 'property', key: string) {
  return tags.find(tag => tag.attrs?.[attr] === key)?.attrs?.content
}

describe('interweave-demo SEO meta injection', () => {
  it('injects noindex,follow and valid OG/Twitter tags for relative base "./"', () => {
    const tags = buildInterweaveDemoSeoTags({
      siteOrigin: 'https://greypan.com',
      basePath: './'
    })

    expect(getMetaContent(tags, 'name', 'robots')).toBe('noindex,follow')
    expect(getMetaContent(tags, 'property', 'og:url')).toBe('https://greypan.com/')
    expect(getMetaContent(tags, 'property', 'og:image')).toBe(
      'https://greypan.com/official-website/interweave/og-cover.png'
    )
    expect(getMetaContent(tags, 'name', 'twitter:card')).toBe('summary_large_image')
    expect(getMetaContent(tags, 'name', 'twitter:image')).toBe(
      'https://greypan.com/official-website/interweave/og-cover.png'
    )
  })

  it('replaces the upstream meta description with the demo-specific description', async () => {
    const plugin = demoSeoMetaPlugin({ siteOrigin: 'https://greypan.com' })
    const configResolved = plugin.configResolved
    const transformIndexHtml = plugin.transformIndexHtml
    if (typeof configResolved === 'function') {
      await configResolved.call({} as never, { base: '/mono/interweave-demo/' } as never)
    }
    const result =
      typeof transformIndexHtml === 'function'
        ? await transformIndexHtml.call(
            {} as never,
            '<html><head><meta name="description" content="old description"></head><body></body></html>',
            {} as never
          )
        : undefined
    expect(result && typeof result === 'object' && 'html' in result).toBe(true)
    const html = (result as { html: string }).html
    expect(html).toContain('<meta name="description" content="即时互动演示，界面交互一目了然。" />')
    expect(html).not.toContain('old description')
  })

  it('derives sibling official-website og:image under /mono/interweave-demo/ subpath', () => {
    const tags = buildInterweaveDemoSeoTags({
      siteOrigin: 'https://greypan.com/',
      basePath: '/mono/interweave-demo/'
    })

    expect(getMetaContent(tags, 'name', 'robots')).toBe('noindex,follow')
    expect(getMetaContent(tags, 'property', 'og:url')).toBe('https://greypan.com/mono/interweave-demo/')
    expect(getMetaContent(tags, 'property', 'og:image')).toBe(
      'https://greypan.com/mono/official-website/interweave/og-cover.png'
    )
  })

  it('skips tags already present in existing HTML to avoid duplicate meta tags', () => {
    const existingHtml = [
      '<html><head>',
      '<meta name="robots" content="noindex,follow" />',
      '<meta property="og:title" content="Existing Title" />',
      '</head><body></body></html>'
    ].join('')

    const tags = buildInterweaveDemoSeoTags({
      siteOrigin: 'https://greypan.com',
      basePath: '/mono/interweave-demo/',
      existingHtml
    })

    expect(tags.some(tag => tag.attrs?.name === 'robots')).toBe(false)
    expect(tags.some(tag => tag.attrs?.property === 'og:title')).toBe(false)
    expect(tags.some(tag => tag.attrs?.property === 'og:description')).toBe(true)
    expect(tags.some(tag => tag.attrs?.name === 'twitter:card')).toBe(true)
  })

  it('ignores commented-out meta tags when checking for existing tags', () => {
    const commentedHtml = '<html><head><!-- <meta name="robots" content="noindex,follow" /> --></head></html>'
    const tags = buildInterweaveDemoSeoTags({
      siteOrigin: 'https://greypan.com',
      basePath: '/mono/interweave-demo/',
      existingHtml: commentedHtml
    })
    expect(getMetaContent(tags, 'name', 'robots')).toBe('noindex,follow')
  })

  it('does not pollute desktop apps/interweave/frontend/index.html or vite.config.ts with noindex', () => {
    const desktopHtml = readFileSync(path.resolve(demoDir, '../interweave/frontend/index.html'), 'utf8')
    const desktopVite = readFileSync(path.resolve(demoDir, '../interweave/frontend/vite.config.ts'), 'utf8')

    expect(desktopHtml).not.toMatch(/noindex/i)
    expect(desktopVite).not.toMatch(/noindex/i)
  })

  it('references an existing og-cover.png asset in apps/official-website', () => {
    const ogCoverPath = path.resolve(demoDir, '../official-website/public/interweave/og-cover.png')
    expect(existsSync(ogCoverPath)).toBe(true)
  })

  it('wires configResolved basePath into transformIndexHtml via demoSeoMetaPlugin', async () => {
    const plugin = demoSeoMetaPlugin({ siteOrigin: 'https://greypan.com' })
    const configResolved = plugin.configResolved
    const transformIndexHtml = plugin.transformIndexHtml
    expect(typeof configResolved).toBe('function')
    expect(typeof transformIndexHtml).toBe('function')

    if (typeof configResolved === 'function') {
      await configResolved.call({} as never, { base: '/mono/interweave-demo/' } as never)
    }
    const result =
      typeof transformIndexHtml === 'function'
        ? await transformIndexHtml.call({} as never, '<html><head></head><body></body></html>', {} as never)
        : undefined
    expect(result && typeof result === 'object' && 'tags' in result).toBe(true)
    const tags = (result as { tags: ReturnType<typeof buildInterweaveDemoSeoTags> }).tags
    expect(getMetaContent(tags, 'name', 'robots')).toBe('noindex,follow')
    expect(getMetaContent(tags, 'property', 'og:url')).toBe('https://greypan.com/mono/interweave-demo/')
    expect(getMetaContent(tags, 'property', 'og:image')).toBe(
      'https://greypan.com/mono/official-website/interweave/og-cover.png'
    )
  })
})
