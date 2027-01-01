import fs from 'node:fs'
import path from 'node:path'

import type { WebUiButton, WebUiCollapse } from '@greypan/web-ui'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test'

import { restoreGithubPagesRedirect } from '@/app'
import { DEFAULT_SITE_DESCRIPTION } from '@/app/page-head'
import { LocaleProvider, loadSiteLocale } from '@/i18n/locale'
import { COPY_FEEDBACK_RESET_MS } from '@/pages/interweave/-components/FaqSection'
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
    vi.useRealTimers()
    cleanup()
    window.location.hash = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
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
    expect(document.head.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toBe(
      '文件留在原地，灵感织成星图。'
    )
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

    const firstTrigger = collapses[0]!.querySelector<HTMLElement>('web-ui-button')
    const secondTrigger = collapses[1]!.querySelector<HTMLElement>('web-ui-button')
    if (!firstTrigger || !secondTrigger) throw new Error('expected FAQ collapse trigger buttons')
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

  it('expands and aligns initial FAQ deep link, handles hashchange, preserves FAQ hash within #faq, and keeps unmatched hash fallback', async () => {
    const restoreProperty = (target: object, prop: PropertyKey, desc: PropertyDescriptor | undefined) => {
      if (desc) {
        Object.defineProperty(target, prop, desc)
      } else {
        Reflect.deleteProperty(target, prop)
      }
    }
    const origInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight')
    const origScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')
    const origPageYOffset = Object.getOwnPropertyDescriptor(window, 'pageYOffset')
    const origScrollTop = Object.getOwnPropertyDescriptor(document.documentElement, 'scrollTop')
    const origScrollHeight = Object.getOwnPropertyDescriptor(document.documentElement, 'scrollHeight')

    let scrollYValue = 0
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollYValue })
    Object.defineProperty(window, 'pageYOffset', { configurable: true, get: () => scrollYValue })
    Object.defineProperty(document.documentElement, 'scrollTop', {
      configurable: true,
      get: () => scrollYValue,
      set: v => {
        scrollYValue = v
      }
    })
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 4000 })

    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation((arg1: unknown) => {
      if (typeof arg1 === 'object' && arg1 !== null && 'top' in arg1) {
        scrollYValue = Number((arg1 as ScrollToOptions).top ?? 0)
      }
    })

    // JSDOM 默认 getClientRects 为空，给元素提供稳定几何矩形以验证控制器对齐与同步
    const origGetClientRects = HTMLElement.prototype.getClientRects
    const origGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect
    const sectionTops: Record<string, number> = {
      demo: 600,
      why: 1200,
      highlights: 1800,
      roadmap: 2200,
      download: 2600,
      faq: 3000,
      'faq-3': 3200,
      'faq-7': 3500
    }
    HTMLElement.prototype.getClientRects = function (this: HTMLElement) {
      if (this.id && this.id in sectionTops) {
        return [{ width: 800, height: 80 }] as unknown as DOMRectList
      }
      return origGetClientRects.call(this)
    }
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.id && this.id in sectionTops) {
        const top = sectionTops[this.id]! - scrollYValue
        return {
          top,
          bottom: top + 80,
          left: 0,
          right: 800,
          width: 800,
          height: 80,
          x: 0,
          y: top,
          toJSON: () => ({})
        } as DOMRect
      }
      return origGetBoundingClientRect.call(this)
    }

    let primaryUnmount: (() => void) | undefined
    let fallbackUnmount: (() => void) | undefined
    try {
      window.location.hash = '#faq-3'
      const router = createTestRouter('/interweave/')
      await router.load()
      const rendered = renderWithRouter(router)
      primaryUnmount = rendered.unmount
      const { container } = rendered
      expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy()

      const collapses = Array.from(container.querySelectorAll<WebUiCollapse>('#faq web-ui-collapse'))
      expect(collapses).toHaveLength(10)
      await Promise.all(collapses.map(el => el.updateComplete))
      expect(collapses[0]!.open).toBe(false)
      expect(collapses[2]!.open).toBe(true)
      // #faq-3 使用 FAQ 专属 96px 偏移对齐（3200 - 96 = 3104）
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 3104, behavior: 'instant' })

      const callsAfterInitial = scrollToSpy.mock.calls.length

      // Unmatched hash does not throw, collapse current item, or trigger extra scroll
      window.history.replaceState(null, '', '#unknown-section')
      fireEvent(window, new HashChangeEvent('hashchange'))
      expect(collapses[2]!.open).toBe(true)
      expect(scrollToSpy).toHaveBeenCalledTimes(callsAfterInitial)

      // Valid hashchange switches open item and aligns #faq-7 (clamped to maxScrollTop = 3200)
      window.history.replaceState(null, '', '#faq-7')
      fireEvent(window, new HashChangeEvent('hashchange'))
      await waitFor(() => {
        expect(collapses[2]!.open).toBe(false)
        expect(collapses[6]!.open).toBe(true)
      })
      expect(scrollToSpy).toHaveBeenLastCalledWith({ top: 3200, behavior: 'instant' })

      // 留在 #faq 区块内微调滚动不把 #faq-7 降级为 #faq
      vi.useFakeTimers()
      const navigateSpy = vi.spyOn(router, 'navigate')
      window.dispatchEvent(new WheelEvent('wheel'))
      scrollYValue = 3050
      window.dispatchEvent(new Event('scroll'))
      vi.advanceTimersByTime(200)
      expect(navigateSpy).not.toHaveBeenCalled()

      // 滚动离开 #faq 进入 #download 时通过 TanStack Router replace 更新 hash
      scrollYValue = 2560
      window.dispatchEvent(new Event('scroll'))
      vi.advanceTimersByTime(200)
      expect(navigateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          hash: 'download',
          replace: true,
          resetScroll: false,
          hashScrollIntoView: false
        })
      )
      vi.useRealTimers()
      primaryUnmount()
      primaryUnmount = undefined

      // Fresh load with unmatched hash keeps default first item expanded and does not scroll
      scrollYValue = 0
      window.history.replaceState(null, '', '#does-not-exist')
      const fallbackRouter = createTestRouter('/interweave/')
      await fallbackRouter.load()
      scrollToSpy.mockClear()
      const fallback = renderWithRouter(fallbackRouter)
      fallbackUnmount = fallback.unmount
      expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy()
      const fallbackCollapses = Array.from(fallback.container.querySelectorAll<WebUiCollapse>('#faq web-ui-collapse'))
      await Promise.all(fallbackCollapses.map(el => el.updateComplete))
      expect(fallbackCollapses[0]!.open).toBe(true)
      expect(fallbackCollapses[1]!.open).toBe(false)
      expect(scrollToSpy).not.toHaveBeenCalledWith(expect.objectContaining({ behavior: 'instant' }))
    } finally {
      fallbackUnmount?.()
      primaryUnmount?.()
      HTMLElement.prototype.getClientRects = origGetClientRects
      HTMLElement.prototype.getBoundingClientRect = origGetBoundingClientRect
      restoreProperty(window, 'innerHeight', origInnerHeight)
      restoreProperty(window, 'scrollY', origScrollY)
      restoreProperty(window, 'pageYOffset', origPageYOffset)
      restoreProperty(document.documentElement, 'scrollTop', origScrollTop)
      restoreProperty(document.documentElement, 'scrollHeight', origScrollHeight)
    }
  })

  it('copies FAQ link URL with feedback, avoids toggling collapse, and cleans up timer on unmount', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    })

    try {
      const router = createTestRouter('/interweave/')
      await router.load()
      const { container, unmount } = renderWithRouter(router)
      expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy()

      const collapses = Array.from(container.querySelectorAll<WebUiCollapse>('#faq web-ui-collapse'))
      await Promise.all(collapses.map(el => el.updateComplete))

      const secondCopyBtn = container.querySelector<HTMLElement>('#faq-2 web-ui-button[data-faq-copy-index="2"]')!
      expect(secondCopyBtn).toBeTruthy()
      // Ensure copy button is NOT nested inside web-ui-collapse or its trigger button
      expect(secondCopyBtn.closest('web-ui-collapse')).toBeNull()
      expect(secondCopyBtn.getAttribute('aria-label')).toBe('复制第 2 题链接')

      const status = container.querySelector('#faq [role="status"]')!
      expect(status.getAttribute('aria-live')).toBe('polite')

      fireEvent.click(secondCopyBtn)
      await waitFor(() => {
        expect(writeText).toHaveBeenCalledTimes(1)
        expect(writeText.mock.calls[0]?.[0]).toMatch(/#faq-2$/)
        expect(status.textContent).toBe('已复制第 2 题链接')
      })
      // Must not toggle collapse state
      expect(collapses[0]!.open).toBe(true)
      expect(collapses[1]!.open).toBe(false)

      // Failure path shows failure message and does not toggle collapse
      writeText.mockRejectedValueOnce(new Error('denied'))
      const thirdCopyBtn = container.querySelector<HTMLElement>('#faq-3 web-ui-button[data-faq-copy-index="3"]')!
      fireEvent.click(thirdCopyBtn)
      await waitFor(() => {
        expect(status.textContent).toBe('复制第 3 题链接失败，请手动复制地址栏链接')
      })
      expect(collapses[0]!.open).toBe(true)
      expect(collapses[2]!.open).toBe(false)

      // Verify 2s reset clears status text in the DOM
      const setTimeoutSpy = vi.spyOn(window, 'setTimeout')
      const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout')
      writeText.mockResolvedValueOnce(undefined)
      fireEvent.click(secondCopyBtn)
      await waitFor(() => {
        expect(status.textContent).toBe('已复制第 2 题链接')
      })
      await waitFor(
        () => {
          expect(status.textContent).toBe('')
        },
        { timeout: 3000 }
      )

      // Schedule a fresh pending 2s reset timer and verify unmount clears it
      writeText.mockResolvedValueOnce(undefined)
      const callsBeforePending = setTimeoutSpy.mock.calls.length
      fireEvent.click(secondCopyBtn)
      await waitFor(() => {
        expect(status.textContent).toBe('已复制第 2 题链接')
      })
      const pendingResetOffset = setTimeoutSpy.mock.calls
        .slice(callsBeforePending)
        .findIndex(call => call[1] === COPY_FEEDBACK_RESET_MS)
      expect(pendingResetOffset).toBeGreaterThanOrEqual(0)
      const pendingResetTimerId = setTimeoutSpy.mock.results[callsBeforePending + pendingResetOffset]?.value
      expect(pendingResetTimerId).toBeDefined()

      // Late clipboard resolution after unmount must not schedule a new reset timer
      let resolveLate!: () => void
      writeText.mockReturnValueOnce(
        new Promise<void>(resolve => {
          resolveLate = resolve
        })
      )
      const setTimeoutCountBeforeUnmount = setTimeoutSpy.mock.calls.length
      fireEvent.click(secondCopyBtn)
      unmount()
      expect(clearTimeoutSpy).toHaveBeenCalledWith(pendingResetTimerId)
      resolveLate()
      await Promise.resolve()
      await new Promise(resolve => window.setTimeout(resolve, 0))
      const resetTimersAfterUnmount = setTimeoutSpy.mock.calls
        .slice(setTimeoutCountBeforeUnmount)
        .filter(call => call[1] === COPY_FEEDBACK_RESET_MS)
      expect(resetTimersAfterUnmount).toHaveLength(0)
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, 'clipboard', originalClipboard)
      } else {
        Reflect.deleteProperty(navigator, 'clipboard')
      }
    }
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
