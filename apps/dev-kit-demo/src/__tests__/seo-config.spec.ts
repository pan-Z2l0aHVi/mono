import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vite-plus/test'

import { isSafeRedirectRoute, restoreGithubPagesRedirect } from '@/app/redirect'

import { createDevKitSeoOptions, DEV_KIT_CANONICAL_DOCS } from '../../seo-config'

const PAGES_DIR = path.resolve(import.meta.dirname, '../pages')

function collectPageRoutes(dir: string, prefix = ''): string[] {
  const routes: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('-') || entry.name.startsWith('[')) continue
    const nextDir = path.join(dir, entry.name)
    const nextPrefix = `${prefix}/${entry.name}`
    const indexFile = path.join(nextDir, 'index.vue')
    if (fs.existsSync(indexFile)) {
      const content = fs.readFileSync(indexFile, 'utf8')
      if (!/redirect\s*:/.test(content)) {
        routes.push(`${nextPrefix}/`)
      }
    }
    routes.push(...collectPageRoutes(nextDir, nextPrefix))
  }
  return routes.sort()
}

describe('dev-kit-demo SEO config', () => {
  it('stays 100% synced with all 35 non-redirect routes under src/pages', () => {
    const actualRoutes = collectPageRoutes(PAGES_DIR)
    const configuredRoutes = DEV_KIT_CANONICAL_DOCS.map(doc => doc.path).sort()
    expect(actualRoutes).toHaveLength(35)
    expect(configuredRoutes).toEqual(actualRoutes)
  })

  it('configures root redirect target, package aliases, and sandbox noindex', () => {
    const options = createDevKitSeoOptions('https://greypan.com', '/mono/dev-kit-demo/')
    expect(options.rootRedirectTarget).toBe('/home/')
    expect(options.noindexHtmlFiles).toContain('__codeblock-sandbox.html')
    expect(options.robotsDisallow).toContain('/*__codeblock-sandbox.html')

    const aliases = options.routes.filter(route => route.canonicalPath)
    expect(aliases).toHaveLength(5)
    for (const alias of aliases) {
      expect(alias.robots).toBe('noindex,follow')
      expect(alias.canonicalPath).toMatch(/^\/[^/]+\/getting-started\/$/)
    }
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
