export type DemoSeoLocale = 'zh-CN' | 'en'

export const DEMO_META_DESCRIPTION_ZH = '即时互动演示，界面交互一目了然。'
export const DEMO_META_DESCRIPTION_EN = 'Live interactive demo — every interface interaction at a glance.'

export function getDemoMetaDescription(locale: DemoSeoLocale): string {
  return locale === 'en' ? DEMO_META_DESCRIPTION_EN : DEMO_META_DESCRIPTION_ZH
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  let meta = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!meta) {
    meta = document.createElement('meta')
    meta.setAttribute(attr, key)
    document.head.appendChild(meta)
  }
  meta.setAttribute('content', content)
}

export function syncDemoMetaDescription(locale: DemoSeoLocale): void {
  if (typeof document === 'undefined' || !document.head) return
  const content = getDemoMetaDescription(locale)
  upsertMeta('name', 'description', content)
  upsertMeta('property', 'og:description', content)
  upsertMeta('name', 'twitter:description', content)
}
