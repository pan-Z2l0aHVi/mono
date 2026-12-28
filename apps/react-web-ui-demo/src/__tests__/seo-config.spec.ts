import { describe, expect, it } from 'vite-plus/test'

import { restoreGithubPagesRedirect } from '@/app/redirect'

import { createReactWebUiSeoOptions } from '../../seo-config'

describe('react-web-ui-demo SEO config & redirect guard', () => {
  it('derives 49 canonical routes and 14 non-canonical aliases dynamically from doc-demo-kit', () => {
    const options = createReactWebUiSeoOptions('https://greypan.com', '/mono/react-web-ui-demo/')
    expect(options.rootRedirectTarget).toBe('/home/')

    const canonical = options.routes.filter(route => !route.canonicalPath)
    const aliases = options.routes.filter(route => Boolean(route.canonicalPath))

    expect(canonical).toHaveLength(49)
    expect(aliases).toHaveLength(14)

    for (const alias of aliases) {
      expect(alias.robots).toBe('noindex,follow')
      expect(alias.canonicalPath).toMatch(/^\/components\/[^/]+\/[^/]+\/$/)
    }
  })

  it('rejects unsafe redirect payloads', () => {
    const calls: string[] = []
    const makeWin = (search: string) => ({
      location: { search } as Location,
      history: {
        replaceState: (_s: unknown, _t: string, url?: string | URL | null) => {
          if (typeof url === 'string') calls.push(url)
        }
      } as History
    })

    for (const bad of ['//evil.example', '/\\evil.example', '/home\r\nfoo', 'javascript:alert(1)']) {
      expect(
        restoreGithubPagesRedirect('/mono/react-web-ui-demo/', makeWin(`?redirect=${encodeURIComponent(bad)}`))
      ).toBe(false)
    }
    expect(calls).toHaveLength(0)

    expect(restoreGithubPagesRedirect('/mono/react-web-ui-demo/', makeWin('?redirect=%2Fcomponents%2Fbutton'))).toBe(
      true
    )
    expect(calls).toEqual(['/mono/react-web-ui-demo/components/button'])
  })
})
