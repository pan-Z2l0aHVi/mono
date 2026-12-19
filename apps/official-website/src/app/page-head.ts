import { useEffect } from 'react'

export interface PageHeadOptions {
  title: string
  description?: string
  icon?: string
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
  }
  link.href = href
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
 * so each sub-route under `src/pages/<product>/` owns its own browser identity.
 */
export function usePageHead({ title, description, icon }: PageHeadOptions) {
  useEffect(() => {
    document.title = title
  }, [title])

  useEffect(() => {
    if (description) {
      upsertMetaDescription(description)
    }
  }, [description])

  useEffect(() => {
    if (icon) {
      upsertLink('icon', icon, icon.endsWith('.png') ? 'image/png' : undefined)
      upsertLink('apple-touch-icon', icon)
    }
  }, [icon])
}
