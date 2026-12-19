import { useEffect } from 'react'

export const DEFAULT_SITE_DESCRIPTION = 'Official product websites for GreyPan apps and tools.'
export const DEFAULT_SITE_ICON = `${import.meta.env.BASE_URL}favicon.svg`

export interface PageHeadOptions {
  title: string
  description?: string
  icon?: string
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

function upsertMetaDescription(content: string) {
  let meta = document.head.querySelector<HTMLMetaElement>('meta[name="description"]')
  if (!meta) {
    meta = document.createElement('meta')
    meta.name = 'description'
    document.head.appendChild(meta)
  }
  meta.content = content
}

/**
 * Sync per-product route metadata (`<title>`, `<meta name="description">`, and favicon)
 * so each sub-route under `src/pages/<product>/` owns its own browser identity while
 * falling back to site-level defaults when fields are omitted (e.g. 404).
 */
export function usePageHead({ title, description, icon }: PageHeadOptions) {
  useEffect(() => {
    document.title = title
  }, [title])

  useEffect(() => {
    upsertMetaDescription(description ?? DEFAULT_SITE_DESCRIPTION)
  }, [description])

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
