import { describe, expect, it } from 'vite-plus/test'

import { isSafeRedirectRoute, restoreGithubPagesRedirect } from '@/app/redirect'

import { createVueWebUiSeoOptions } from '../../seo-config'

describe('vue-web-ui-demo SEO config', () => {
  it('derives 49 canonical routes and 14 non-canonical aliases dynamically from doc-demo-kit', () => {
    const options = createVueWebUiSeoOptions('https://greypan.com', '/mono/vue-web-ui-demo/')
    expect(options.rootRedirectTarget).toBe('/home/')

    const canonical = options.routes.filter(route => !route.canonicalPath)
    const aliases = options.routes.filter(route => Boolean(route.canonicalPath))

    expect(canonical).toHaveLength(49)
    expect(aliases).toHaveLength(14)

    for (const alias of aliases) {
      expect(alias.robots).toBe('noindex,follow')
      expect(alias.canonicalPath).toMatch(/^\/components\/[^/]+\/[^/]+\/$/)
    }

    const aliasPaths = new Set(aliases.map(route => route.path))
    expect(aliasPaths.has('/components/multi-select/option/')).toBe(true)
    expect(aliasPaths.has('/components/context-menu/dropdown-item/')).toBe(true)
    expect(aliasPaths.has('/components/button-group/')).toBe(true)
  })
})

describe('GitHub Pages redirect security guard', () => {
  it('accepts safe internal routes and rejects protocol-relative, backslash, or control chars', () => {
    expect(isSafeRedirectRoute('/home/')).toBe(true)
    expect(isSafeRedirectRoute('/components/button?tab=api#demo')).toBe(true)
    expect(isSafeRedirectRoute('//evil.example/phish')).toBe(false)
    expect(isSafeRedirectRoute('/\\evil.example/phish')).toBe(false)
    expect(isSafeRedirectRoute('https://evil.example')).toBe(false)
    expect(isSafeRedirectRoute('javascript:alert(1)')).toBe(false)
    expect(isSafeRedirectRoute('/home\r\nInjected')).toBe(false)
    expect(isSafeRedirectRoute(null)).toBe(false)
  })

  it('restores safe redirect query for both prefixed and root base paths', () => {
    const calls: string[] = []
    const fakeWin = {
      location: { search: '?redirect=%2Fhome%2F' } as Location,
      history: {
        replaceState: (_s: unknown, _t: string, url: string) => calls.push(url)
      } as unknown as History
    }
    expect(restoreGithubPagesRedirect('/mono/demo/', fakeWin)).toBe(true)
    expect(restoreGithubPagesRedirect('/', fakeWin)).toBe(true)
    expect(calls).toEqual(['/mono/demo/home/', '/home/'])
  })
})
