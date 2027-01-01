// cspell:words llms
import { describe, expect, it } from 'vite-plus/test'

import { restoreGithubPagesRedirect } from '@/app'
import { buildRuntimeCanonicalUrl } from '@/app/page-head'

import { createOfficialWebsiteSeoOptions, INTERWEAVE_FAQ_ITEMS } from '../../seo-config'

describe('official-website SEO config & redirect guard', () => {
  it('provides 10 FAQ items matching FaqSection and valid SoftwareApplication/FAQPage JSON-LD', () => {
    expect(INTERWEAVE_FAQ_ITEMS).toHaveLength(10)

    const options = createOfficialWebsiteSeoOptions('https://greypan.com')
    expect(options.rootRedirectTarget).toBe('/interweave/')
    expect(options.routes).toHaveLength(1)
    const interweaveRoute = options.routes[0]
    expect(interweaveRoute?.path).toBe('/interweave/')
    if (!interweaveRoute) throw new Error('Expected interweave route')

    const graph = (interweaveRoute.jsonLd as { '@graph': Array<{ '@type': string; mainEntity?: unknown[] }> })['@graph']
    const types = graph.map(node => node['@type'])
    expect(types).toEqual(['Organization', 'WebSite', 'SoftwareApplication', 'FAQPage', 'BreadcrumbList'])

    const faqNode = graph.find(node => node['@type'] === 'FAQPage')
    expect(faqNode?.mainEntity).toHaveLength(10)

    const softwareNode = graph.find(node => node['@type'] === 'SoftwareApplication') as
      | { downloadUrl?: string }
      | undefined
    expect(softwareNode?.downloadUrl).toBe('https://github.com/pan-Z2l0aHVi/mono/releases')
    expect(softwareNode?.downloadUrl).not.toBe('https://cdn.greypan.com')
  })

  it('rejects protocol-relative, backslash, and control-char redirect payloads', () => {
    const createMockWin = (search: string) => {
      const calls: string[] = []
      return {
        calls,
        win: {
          location: { search } as Location,
          history: {
            replaceState: (_state: unknown, _title: string, url?: string | URL | null) => {
              if (typeof url === 'string') calls.push(url)
            }
          } as History
        }
      }
    }

    for (const bad of [
      '//evil.example/phish',
      '/\\evil.example/phish',
      '/interweave\r\nSet-Cookie:a=1',
      'https://evil'
    ]) {
      const mock = createMockWin(`?redirect=${encodeURIComponent(bad)}`)
      expect(restoreGithubPagesRedirect('/mono/official-website/', mock.win)).toBe(false)
      expect(mock.calls).toHaveLength(0)
    }

    const ok = createMockWin('?redirect=%2Finterweave%2F')
    expect(restoreGithubPagesRedirect('/mono/official-website/', ok.win)).toBe(true)
    expect(ok.calls).toEqual(['/mono/official-website/interweave/'])
  })
})

describe('official-website basePath and runtime canonical consistency', () => {
  it('derives JSON-LD URLs from basePath for both root and subpath deployments', () => {
    const rootOpts = createOfficialWebsiteSeoOptions('https://greypan.com', '/')
    const rootGraph = JSON.stringify(rootOpts.routes[0]?.jsonLd)
    expect(rootGraph).toContain('https://greypan.com/interweave/')
    expect(rootGraph).toContain('https://greypan.com/interweave/og-cover.png')
    expect(rootGraph).not.toContain('/mono/official-website/')
    expect(rootOpts.llmsHighlights?.join('\n')).toContain('https://greypan.com/interweave-demo/')
    expect(rootOpts.llmsHighlights?.join('\n')).not.toContain('/mono/')
    expect(rootOpts.routes[0]?.noscriptHtml).toContain('https://greypan.com/dev-kit-demo/')
    expect(rootOpts.routes[0]?.noscriptHtml).not.toContain('/mono/')

    const subOpts = createOfficialWebsiteSeoOptions('https://greypan.com', '/mono/official-website/')
    const subGraph = JSON.stringify(subOpts.routes[0]?.jsonLd)
    expect(subGraph).toContain('https://greypan.com/mono/official-website/interweave/')
    expect(subOpts.llmsHighlights?.join('\n')).toContain('https://greypan.com/mono/interweave-demo/')
    expect(subOpts.routes[0]?.noscriptHtml).toContain('https://greypan.com/mono/dev-kit-demo/')
    expect(rootOpts.routes[0]?.noscriptHtml).toContain('<a href="https://greypan.com/">GreyPan</a>')
    expect(subOpts.routes[0]?.noscriptHtml).toContain('<a href="https://greypan.com/">GreyPan</a>')
  })

  it('handles base without trailing slash without duplicating prefix', () => {
    expect(
      buildRuntimeCanonicalUrl(undefined, '/mono/official-website', '/mono/official-website/', 'https://greypan.com')
    ).toBe('https://greypan.com/mono/official-website/')
    expect(
      buildRuntimeCanonicalUrl(
        undefined,
        '/mono/official-website/interweave',
        '/mono/official-website/',
        'https://greypan.com'
      )
    ).toBe('https://greypan.com/mono/official-website/interweave/')
  })
})
