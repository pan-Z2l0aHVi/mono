import { buildCanonicalUrl, normalizeBasePath, normalizeSiteOrigin } from '@greypan/monorepo-kit/vite'
import type { HtmlTagDescriptor, Plugin } from 'vite-plus'

import { DEMO_META_DESCRIPTION_ZH } from './seo-description'

export interface InterweaveDemoSeoMetaOptions {
  readonly siteOrigin?: string
  readonly basePath?: string
}

const DEMO_TITLE = 'Interweave · 在线交互演示'
const DEMO_DESCRIPTION = DEMO_META_DESCRIPTION_ZH

function resolveNormalizedBase(basePath?: string): string {
  const trimmed = (basePath ?? '').trim()
  if (!trimmed || trimmed === './' || trimmed === '.') {
    return '/'
  }
  return normalizeBasePath(trimmed)
}

function hasExistingMeta(html: string, attr: 'name' | 'property', key: string): boolean {
  const uncommentedHtml = html.replace(/<!--[\s\S]*?-->/g, '')
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`<meta\\b[^>]*\\b${attr}\\s*=\\s*["']${escapedKey}["'][^>]*>`, 'i')
  return pattern.test(uncommentedHtml)
}

function replaceMetaDescription(html: string, content: string): string {
  const escaped = content.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  return html.replace(
    /<meta\b[^>]*\bname\s*=\s*["']description["'][^>]*>/gi,
    () => `<meta name="description" content="${escaped}" />`
  )
}

/**
 * 为 `apps/interweave-demo` 生成 `noindex,follow` 与 Open Graph / Twitter Card 标签描述符。
 * 复用 `@greypan/monorepo-kit/vite` URL 归一化工具，并跳过输入 HTML 中已存在的同名标签。
 */
export function buildInterweaveDemoSeoTags(
  options: InterweaveDemoSeoMetaOptions & { readonly existingHtml?: string } = {}
): HtmlTagDescriptor[] {
  const origin = normalizeSiteOrigin(options.siteOrigin)
  const normalizedBase = resolveNormalizedBase(options.basePath)
  const siblingPrefix = normalizedBase.replace(/[^/]+\/$/, '') || '/'
  const demoUrl = buildCanonicalUrl(origin, normalizedBase, '')
  const ogImageUrl = `${origin}${siblingPrefix}official-website/interweave/og-cover.png`
  const existingHtml = options.existingHtml ?? ''

  const candidates: Array<{ attr: 'name' | 'property'; key: string; content: string }> = [
    { attr: 'name', key: 'description', content: DEMO_DESCRIPTION },
    { attr: 'name', key: 'robots', content: 'noindex,follow' },
    { attr: 'property', key: 'og:type', content: 'website' },
    { attr: 'property', key: 'og:site_name', content: 'Interweave · GreyPan' },
    { attr: 'property', key: 'og:title', content: DEMO_TITLE },
    { attr: 'property', key: 'og:description', content: DEMO_DESCRIPTION },
    { attr: 'property', key: 'og:url', content: demoUrl },
    { attr: 'property', key: 'og:image', content: ogImageUrl },
    { attr: 'property', key: 'og:image:width', content: '1200' },
    { attr: 'property', key: 'og:image:height', content: '630' },
    { attr: 'name', key: 'twitter:card', content: 'summary_large_image' },
    { attr: 'name', key: 'twitter:title', content: DEMO_TITLE },
    { attr: 'name', key: 'twitter:description', content: DEMO_DESCRIPTION },
    { attr: 'name', key: 'twitter:image', content: ogImageUrl }
  ]

  const tags: HtmlTagDescriptor[] = []
  for (const item of candidates) {
    if (hasExistingMeta(existingHtml, item.attr, item.key)) continue
    tags.push({
      tag: 'meta',
      attrs: {
        [item.attr]: item.key,
        content: item.content
      },
      injectTo: 'head'
    })
  }
  return tags
}

export function demoSeoMetaPlugin(options: InterweaveDemoSeoMetaOptions = {}): Plugin {
  let resolvedBase = options.basePath
  return {
    name: 'interweave-demo-seo-meta',
    configResolved(config) {
      if (options.basePath === undefined) {
        resolvedBase = config.base
      }
    },
    transformIndexHtml(html) {
      const htmlWithDescription = replaceMetaDescription(html, DEMO_DESCRIPTION)
      const tags = buildInterweaveDemoSeoTags({
        siteOrigin: options.siteOrigin ?? process.env.SITE_ORIGIN,
        basePath: resolvedBase,
        existingHtml: htmlWithDescription
      })
      return { html: htmlWithDescription, tags }
    }
  }
}
