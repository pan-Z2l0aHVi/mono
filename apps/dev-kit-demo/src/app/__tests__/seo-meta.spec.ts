import { createInitialStaticDescriptionGuard, syncDocumentSeoMeta } from '@greypan/doc-demo-kit'
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { resolveDevKitRouteSeoMeta } from '../seo-meta'

describe('dev-kit-demo runtime SEO meta sync', () => {
  afterEach(() => {
    document.head.innerHTML = ''
  })

  it('derives synchronous English and Chinese titles and descriptions without reading document.title', () => {
    const enHome = resolveDevKitRouteSeoMeta({ path: '/home', locale: 'en' })
    expect(enHome.title).toBe('Overview · Dev Kit')
    expect(enHome.description).toBe('Front-end development engineering toolkit.')

    const enModule = resolveDevKitRouteSeoMeta({
      path: '/browser-kit/dom',
      locale: 'en',
      meta: {
        nav: { section: 'browser-kit', order: 40, label: 'dom' },
        search: { keywords: 'DOM 视口 滚动位置' }
      }
    })
    expect(enModule.title).toBe('dom · browser-kit · Dev Kit')
    expect(enModule.description).toContain('@greypan/browser-kit dom')
    expect(enModule.description).not.toMatch(/[\u4e00-\u9fff]/)

    const zhModule = resolveDevKitRouteSeoMeta({
      path: '/browser-kit/dom',
      locale: 'zh-CN',
      meta: {
        nav: { section: 'browser-kit', order: 40, label: 'dom' },
        search: { keywords: 'DOM 视口 滚动位置' }
      }
    })
    expect(zhModule.title).toBe('dom · browser-kit · Dev Kit')
    expect(zhModule.description).toContain('@greypan/browser-kit dom')
    expect(zhModule.description).toMatch(/[\u4e00-\u9fff]/)
    expect(zhModule.description).toContain('模块文档')
  })

  it('preserves static zh-CN description on first landing, then syncs on en/zh-CN switches with zero duplicates', () => {
    document.head.innerHTML = '<meta name="description" content="静态构建期精准中文描述" />'
    const guard = createInitialStaticDescriptionGuard('zh-CN')
    const meta = {
      nav: { section: 'browser-kit' as const, order: 40, label: 'dom' },
      search: { keywords: 'DOM 视口 滚动位置' }
    }

    const first = resolveDevKitRouteSeoMeta({ path: '/browser-kit/dom', locale: 'zh-CN', meta })
    syncDocumentSeoMeta({
      ...first,
      preserveExistingDescription: guard.shouldPreserve('zh-CN', '/browser-kit/dom')
    })
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(
      '静态构建期精准中文描述'
    )
    expect(document.head.querySelector('meta[property="og:description"]')?.getAttribute('content')).toBe(
      '静态构建期精准中文描述'
    )

    const enNext = resolveDevKitRouteSeoMeta({ path: '/browser-kit/dom', locale: 'en', meta })
    syncDocumentSeoMeta({
      ...enNext,
      preserveExistingDescription: guard.shouldPreserve('en', '/browser-kit/dom')
    })
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(enNext.description)
    expect(document.head.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(enNext.title)
    expect(document.head.querySelectorAll('meta[name="description"]')).toHaveLength(1)
    expect(document.head.querySelectorAll('meta[property="og:title"]')).toHaveLength(1)
  })
})
