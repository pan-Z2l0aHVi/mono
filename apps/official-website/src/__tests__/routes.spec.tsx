import fs from 'node:fs'
import path from 'node:path'

import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test'

import { restoreGithubPagesRedirect } from '@/app'
import { DEFAULT_SITE_DESCRIPTION } from '@/app/page-head'
import { LocaleProvider, loadSiteLocale } from '@/i18n/locale'
import { routeTree } from '@/routeTree.gen.ts'
import { ThemeProvider } from '@/utils/theme'

function createTestRouter(initialEntry: string) {
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialEntry] })
  })
}

function renderWithRouter(router: ReturnType<typeof createTestRouter>) {
  return render(
    <LocaleProvider initialLocale="zh-CN">
      <ThemeProvider>
        <RouterProvider router={router} />
      </ThemeProvider>
    </LocaleProvider>
  )
}

describe('official-website file-based sub-routes', () => {
  beforeAll(async () => {
    await loadSiteLocale('zh-CN')
  })

  afterEach(() => {
    cleanup()
  })

  it('provides index.tsx in every route directory under src/pages', () => {
    const routesDir = path.resolve(import.meta.dirname, '../pages')
    const missing: string[] = []

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        if (entry.name.startsWith('-') || entry.name === '__tests__') continue
        const full = path.join(dir, entry.name)
        if (!fs.existsSync(path.join(full, 'index.tsx'))) {
          missing.push(path.relative(routesDir, full))
        }
        walk(full)
      }
    }

    expect(fs.existsSync(path.join(routesDir, 'index.tsx'))).toBe(true)
    walk(routesDir)
    expect(missing).toEqual([])
  })

  it('redirects root / to /interweave', async () => {
    const router = createTestRouter('/')

    await router.load()
    expect(router.state.location.pathname).toBe('/interweave')
    expect(router.state.matches.some(m => m.routeId === '/interweave/')).toBe(true)
  })

  it.each(['/interweave', '/interweave/'])('renders Interweave page directly on %s without redirecting', async from => {
    const router = createTestRouter(from)

    await router.load()
    expect(router.state.location.pathname).toBe(from)
    expect(router.state.matches.some(m => m.routeId === '/interweave/')).toBe(true)

    renderWithRouter(router)
    expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy()
    expect(document.title).toContain('Interweave')
    expect(document.head.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toContain('Interweave')
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="icon"]')?.getAttribute('href')).toMatch(
      /interweave\/logo\.png$/
    )
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.getAttribute('href')).toMatch(
      /interweave\/logo\.png$/
    )
  })

  it('renders 404 NotFound page with link back to / and resets site default head metadata', async () => {
    const interweaveRouter = createTestRouter('/interweave')
    await interweaveRouter.load()
    const { unmount } = renderWithRouter(interweaveRouter)
    expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy()
    unmount()

    const router = createTestRouter('/unknown-product')
    await router.load()
    renderWithRouter(router)
    expect(await screen.findByText('404')).toBeTruthy()
    const backLink = screen.getByRole('link')
    expect(backLink.getAttribute('href')).toBe('/')
    expect(document.title).toContain('404')
    expect(document.head.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toBe(
      DEFAULT_SITE_DESCRIPTION
    )
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="icon"]')?.getAttribute('href')).toMatch(
      /favicon\.svg$/
    )
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')).toBeNull()
  })

  it('restores GitHub Pages 404 redirect query while rejecting protocol-relative paths', () => {
    const replaceState = vi.fn<(data: unknown, unused: string, url?: string | URL | null) => void>()
    const restored = restoreGithubPagesRedirect('/mono/official-website/', {
      location: { search: '?redirect=%2Finterweave%23download' } as Location,
      history: { replaceState } as unknown as History
    })
    expect(restored).toBe(true)
    expect(replaceState).toHaveBeenCalledWith(null, '', '/mono/official-website/interweave#download')

    replaceState.mockClear()
    const rejected = restoreGithubPagesRedirect('/mono/official-website/', {
      location: { search: '?redirect=%2F%2Fevil.example%2Fphish' } as Location,
      history: { replaceState } as unknown as History
    })
    expect(rejected).toBe(false)
    expect(replaceState).not.toHaveBeenCalled()
  })
})
