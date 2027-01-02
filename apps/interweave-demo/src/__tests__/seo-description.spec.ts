// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { DEMO_META_DESCRIPTION_EN, DEMO_META_DESCRIPTION_ZH, syncDemoMetaDescription } from '../seo-description'

describe('interweave-demo runtime meta description sync', () => {
  afterEach(() => {
    document.head.innerHTML = ''
  })

  it('updates description, og:description, and twitter:description across locale switches', () => {
    document.head.innerHTML =
      '<meta name="description" content="" /><meta property="og:description" content="" /><meta name="twitter:description" content="" />'

    syncDemoMetaDescription('zh-CN')
    expect(document.head.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toBe(
      DEMO_META_DESCRIPTION_ZH
    )
    expect(document.head.querySelector<HTMLMetaElement>('meta[property="og:description"]')?.content).toBe(
      DEMO_META_DESCRIPTION_ZH
    )
    expect(document.head.querySelector<HTMLMetaElement>('meta[name="twitter:description"]')?.content).toBe(
      DEMO_META_DESCRIPTION_ZH
    )

    syncDemoMetaDescription('en')
    expect(document.head.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toBe(
      DEMO_META_DESCRIPTION_EN
    )
    expect(document.head.querySelector<HTMLMetaElement>('meta[property="og:description"]')?.content).toBe(
      DEMO_META_DESCRIPTION_EN
    )
    expect(document.head.querySelector<HTMLMetaElement>('meta[name="twitter:description"]')?.content).toBe(
      DEMO_META_DESCRIPTION_EN
    )

    syncDemoMetaDescription('zh-CN')
    expect(document.head.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toBe(
      DEMO_META_DESCRIPTION_ZH
    )
  })
})
