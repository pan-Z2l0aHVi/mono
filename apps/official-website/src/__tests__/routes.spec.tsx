import fs from 'node:fs'
import path from 'node:path'

import type { WebUiButton, WebUiCollapse } from '@greypan/web-ui'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test'

import { restoreGithubPagesRedirect } from '@/app'
import { DEFAULT_SITE_DESCRIPTION } from '@/app/page-head'
import { LocaleProvider, loadSiteLocale } from '@/i18n/locale'
import { REPO_URL } from '@/pages/interweave/-utils/releases'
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
    vi.restoreAllMocks()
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

    const { container } = renderWithRouter(router)
    expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy()
    expect(document.title).toContain('Interweave')
    expect(document.head.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toContain('Interweave')
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="icon"]')?.getAttribute('href')).toMatch(
      /interweave\/logo\.png$/
    )
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="icon"]')?.getAttribute('href')).toBe(
      'https://cdn.greypan.com/official-website/interweave/logo.png'
    )
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="icon"]')?.getAttribute('type')).toBe('image/png')
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.getAttribute('href')).toBe(
      'https://cdn.greypan.com/official-website/interweave/logo.png'
    )

    const layout = container.querySelector('web-ui-layout')
    expect(layout).toBeTruthy()
    expect(layout?.hasAttribute('no-sidebar')).toBe(true)
    expect(layout?.hasAttribute('header-glow')).toBe(true)
    expect(container.querySelector('[slot="sidebar"]')).toBeNull()
    expect(container.querySelector('[slot="banner"]')).toBeNull()
    expect(container.querySelector('[slot="tabbar"]')).toBeNull()
    expect(container.querySelector('[slot="header"]')).toBeTruthy()
    expect(container.querySelector('web-ui-back-top')).toBeTruthy()
    expect(container.textContent).not.toContain('真原生')
    expect(container.querySelector('#why')).toBeTruthy()
    expect(container.querySelector('#download [role="note"]')).toBeTruthy()
    const disabledPlatformBtns = Array.from(
      container.querySelectorAll('#download web-ui-button[disabled]:not([aria-busy="true"])')
    )
    expect(disabledPlatformBtns).toHaveLength(2)
    expect(disabledPlatformBtns.map(btn => btn.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('iOS'), expect.stringContaining('Android')])
    )
  })

  it('renders GitHub ghost icon link and web-ui-select language switcher in header', async () => {
    const router = createTestRouter('/interweave/')
    await router.load()
    const { container } = renderWithRouter(router)
    expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy()

    const githubLink = container.querySelector('a[aria-label="GitHub"]')
    expect(githubLink).toBeTruthy()
    expect(githubLink?.getAttribute('href')).toBe(REPO_URL)
    expect(githubLink?.getAttribute('target')).toBe('_blank')
    expect(githubLink?.getAttribute('rel')).toBe('noopener noreferrer')
    const githubBtn = githubLink?.querySelector('web-ui-button[variant="ghost"]')
    expect(githubBtn).toBeTruthy()
    expect(githubBtn?.hasAttribute('icon')).toBe(true)

    const themeBtn = container.querySelector('web-ui-button[icon]:not([variant="ghost"])')
    expect(themeBtn).toBeTruthy()

    const langSelect = container.querySelector('web-ui-select[icon]')
    expect(langSelect).toBeTruthy()
    const options = Array.from(langSelect!.querySelectorAll('web-ui-option')).map(el => el.getAttribute('value'))
    expect(options).toEqual(['zh-CN', 'en'])

    // Verify order: GitHub -> theme toggle -> language select
    expect(githubLink!.compareDocumentPosition(themeBtn!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(themeBtn!.compareDocumentPosition(langSelect!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // Link-wrapped buttons delegate tabindex="-1" into Shadow DOM <button> to avoid double Tab stops
    const linkButtons = Array.from(container.querySelectorAll<WebUiButton>('a web-ui-button[tabindex="-1"]'))
    expect(linkButtons.length).toBeGreaterThanOrEqual(3)
    for (const btn of linkButtons) {
      await btn.updateComplete
      expect(btn.shadowRoot?.querySelector('button')?.getAttribute('tabindex')).toBe('-1')
    }
  })

  it('toggles FAQ web-ui-collapse items as a single-open accordion', async () => {
    const router = createTestRouter('/interweave/')
    await router.load()
    const { container } = renderWithRouter(router)
    expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy()

    const collapses = Array.from(container.querySelectorAll<WebUiCollapse>('#faq web-ui-collapse'))
    expect(collapses).toHaveLength(10)

    await Promise.all(collapses.map(el => el.updateComplete))
    expect(collapses[0]!.open).toBe(true)
    expect(collapses[1]!.open).toBe(false)

    const firstTrigger = collapses[0]!.querySelector<HTMLElement>('web-ui-button')!
    const secondTrigger = collapses[1]!.querySelector<HTMLElement>('web-ui-button')!
    expect(firstTrigger.getAttribute('aria-expanded')).toBe('true')
    expect(secondTrigger.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(secondTrigger)
    await waitFor(() => {
      expect(collapses[0]!.open).toBe(false)
      expect(collapses[1]!.open).toBe(true)
      expect(firstTrigger.getAttribute('aria-expanded')).toBe('false')
      expect(secondTrigger.getAttribute('aria-expanded')).toBe('true')
    })

    fireEvent.click(secondTrigger)
    await waitFor(() => {
      expect(collapses[1]!.open).toBe(false)
      expect(secondTrigger.getAttribute('aria-expanded')).toBe('false')
    })
  })

  it('shows SVG skeleton and web-ui-spinner until demo iframe finishes loading, with accessible resize bars', async () => {
    const router = createTestRouter('/interweave/')

    await router.load()
    const { container } = renderWithRouter(router)
    expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy()

    const spinner = container.querySelector('#demo web-ui-spinner')
    expect(spinner).toBeTruthy()
    const overlay = spinner?.closest('[aria-hidden]')
    expect(overlay?.getAttribute('aria-hidden')).toBe('false')

    const iframe = container.querySelector('#demo iframe')
    expect(iframe).toBeTruthy()
    fireEvent.load(iframe!)
    expect(overlay?.getAttribute('aria-hidden')).toBe('true')

    const separators = container.querySelectorAll('#demo [role="separator"]')
    expect(separators).toHaveLength(3)
    expect(separators[0]?.getAttribute('aria-orientation')).toBe('vertical')
    expect(separators[0]?.getAttribute('aria-label')).toBe('拖曳调整窗口宽度')
    expect(separators[1]?.getAttribute('aria-orientation')).toBe('vertical')
    expect(separators[1]?.getAttribute('aria-label')).toBe('拖曳调整窗口宽度')
    expect(separators[2]?.getAttribute('aria-orientation')).toBe('horizontal')
    expect(separators[2]?.getAttribute('aria-label')).toBe('拖曳调整窗口高度')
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
