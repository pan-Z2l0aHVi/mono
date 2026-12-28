import { useEffect } from 'react'

export const DEFAULT_SITE_DESCRIPTION = 'Official product websites for GreyPan apps and tools.'
export const DEFAULT_SITE_ICON = `${import.meta.env.BASE_URL}favicon.svg`
const DEFAULT_ROBOTS = 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1'

export interface PageHeadOptions {
  title: string
  description?: string
  icon?: string
  canonicalPath?: string
  noIndex?: boolean
}

function resolveIconType(href: string): string | undefined {
  if (href.endsWith('.svg')) return 'image/svg+xml'
  if (href.endsWith('.png')) return 'image/png'
  return undefined
}

function upsertLink(rel: string, href: string, type?: string) {
  let link = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
  if (!link) {
    link = document.createElement('link')
    link.rel = rel
    document.head.appendChild(link)
  }
  if (type) {
    link.type = type
  } else {
    link.removeAttribute('type')
  }
  link.href = href
}

function removeLink(rel: string) {
  document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)?.remove()
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  let meta = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!meta) {
    meta = document.createElement('meta')
    meta.setAttribute(attr, key)
    document.head.appendChild(meta)
  }
  meta.content = content
}

export function buildRuntimeCanonicalUrl(
  canonicalPath?: string,
  pathname: string = window.location.pathname,
  baseUrl: string = import.meta.env.BASE_URL,
  siteOrigin: string = import.meta.env.VITE_SITE_ORIGIN || 'https://greypan.com'
): string {
  const origin = siteOrigin.trim().replace(/\/+$/, '') || 'https://greypan.com'
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  const baseNoSlash = base === '/' ? '' : base.slice(0, -1)
  let rawPath = canonicalPath
  if (rawPath === undefined) {
    if (pathname.startsWith(base)) {
      rawPath = pathname.slice(base.length)
    } else if (baseNoSlash && pathname === baseNoSlash) {
      rawPath = ''
    } else {
      rawPath = pathname
    }
  }
  const slug = rawPath.replace(/^\/+/, '').replace(/\/+$/, '')
  return slug ? `${origin}${base}${slug}/` : `${origin}${base}`
}

/**
 * Sync per-product route metadata (`<title>`, `<meta name="description">`, canonical, robots,
 * Open Graph / Twitter Card, and favicon) so each sub-route under `src/pages/<product>/` owns
 * its own browser & SEO identity while falling back to site-level defaults when fields are omitted (e.g. 404).
 */
export function usePageHead({ title, description, icon, canonicalPath, noIndex }: PageHeadOptions) {
  const resolvedDescription = description ?? DEFAULT_SITE_DESCRIPTION

  useEffect(() => {
    document.title = title
    upsertMeta('property', 'og:title', title)
    upsertMeta('name', 'twitter:title', title)
  }, [title])

  useEffect(() => {
    upsertMeta('name', 'description', resolvedDescription)
    upsertMeta('property', 'og:description', resolvedDescription)
    upsertMeta('name', 'twitter:description', resolvedDescription)
  }, [resolvedDescription])

  useEffect(() => {
    upsertMeta('name', 'robots', noIndex ? 'noindex,follow' : DEFAULT_ROBOTS)
    if (noIndex) {
      removeLink('canonical')
    } else {
      const canonicalUrl = buildRuntimeCanonicalUrl(canonicalPath)
      upsertLink('canonical', canonicalUrl)
      upsertMeta('property', 'og:url', canonicalUrl)
    }
  }, [canonicalPath, noIndex])

  useEffect(() => {
    const resolvedIcon = icon ?? DEFAULT_SITE_ICON
    upsertLink('icon', resolvedIcon, resolveIconType(resolvedIcon))
    if (icon) {
      upsertLink('apple-touch-icon', icon)
    } else {
      removeLink('apple-touch-icon')
    }
  }, [icon])
}
