import { cleanup, render, screen } from '@testing-library/react'
import { act } from 'react'
import type { ReactElement } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { LocaleProvider, loadSiteLocale } from '@/i18n/locale'
import { ThemeProvider } from '@/utils/theme'

import { DownloadSection } from '../-components/DownloadSection'
import { FaqSection } from '../-components/FaqSection'
import { LiveDemoSection } from '../-components/LiveDemoSection'
import { SiteFooter } from '../-components/SiteFooter'
import {
  RELEASES_FALLBACK_URL,
  readCachedInterweaveRelease,
  writeCachedInterweaveRelease,
  type InterweaveReleaseInfo
} from '../-utils/releases'

const SAMPLE_RELEASE: InterweaveReleaseInfo = {
  version: 'v0.1.8',
  tagName: 'interweave/v0.1.8',
  releaseUrl: 'https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.1.8',
  publishedAt: '2026-12-20T00:00:00Z',
  macosAsset: {
    name: 'interweave-0.1.8-macos-arm64.dmg',
    downloadUrl:
      'https://github.com/pan-Z2l0aHVi/mono/releases/download/interweave/v0.1.8/interweave-0.1.8-macos-arm64.dmg',
    sizeBytes: 10 * 1024 * 1024
  },
  windowsAsset: {
    name: 'interweave-0.1.8-windows-x64.exe',
    downloadUrl:
      'https://github.com/pan-Z2l0aHVi/mono/releases/download/interweave/v0.1.8/interweave-0.1.8-windows-x64.exe',
    sizeBytes: 28 * 1024 * 1024
  },
  linuxAsset: {
    name: 'interweave-0.1.8-linux-x64.deb',
    downloadUrl:
      'https://github.com/pan-Z2l0aHVi/mono/releases/download/interweave/v0.1.8/interweave-0.1.8-linux-x64.deb',
    sizeBytes: 14 * 1024 * 1024
  },
  checksumsAsset: {
    name: 'checksums.txt',
    downloadUrl: 'https://github.com/pan-Z2l0aHVi/mono/releases/download/interweave/v0.1.8/checksums.txt',
    sizeBytes: 198
  }
}

function renderWithProviders(ui: ReactElement) {
  return render(
    <LocaleProvider initialLocale="zh-CN">
      <ThemeProvider>{ui}</ThemeProvider>
    </LocaleProvider>
  )
}

describe('official-website Interweave components', () => {
  beforeAll(async () => {
    await loadSiteLocale('zh-CN')
  })

  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('caches and expires latest release info in localStorage safely', () => {
    const now = 1_700_000_000_000
    writeCachedInterweaveRelease(SAMPLE_RELEASE, now)
    expect(readCachedInterweaveRelease(now + 1000)).toEqual(SAMPLE_RELEASE)
    expect(readCachedInterweaveRelease(now + 61 * 60 * 1000)).toBeNull()

    localStorage.setItem('interweave:latest-release:v2', '{bad json')
    expect(readCachedInterweaveRelease(now)).toBeNull()
  })

  it('DownloadSection triggers direct download without target="_blank" when installer assets are available', () => {
    writeCachedInterweaveRelease(SAMPLE_RELEASE)
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}))

    renderWithProviders(<DownloadSection />)

    const macLink = screen.getByRole('link', { name: /下载 macOS 预览版 \(v0\.1\.8\)/ })
    const winLink = screen.getByRole('link', { name: /下载 Windows 预览版 \(v0\.1\.8\)/ })
    const linuxLink = screen.getByRole('link', { name: /下载 Linux 预览版 \(v0\.1\.8\)/ })

    expect(macLink.getAttribute('href')).toBe(SAMPLE_RELEASE.macosAsset?.downloadUrl)
    expect(macLink.getAttribute('download')).toBe(SAMPLE_RELEASE.macosAsset?.name)
    expect(macLink.getAttribute('target')).toBeNull()
    expect(macLink.textContent).not.toContain('↗')

    expect(winLink.getAttribute('href')).toBe(SAMPLE_RELEASE.windowsAsset?.downloadUrl)
    expect(winLink.getAttribute('download')).toBe(SAMPLE_RELEASE.windowsAsset?.name)
    expect(winLink.getAttribute('target')).toBeNull()
    expect(winLink.textContent).not.toContain('↗')

    expect(linuxLink.getAttribute('href')).toBe(SAMPLE_RELEASE.linuxAsset?.downloadUrl)
    expect(linuxLink.getAttribute('download')).toBe(SAMPLE_RELEASE.linuxAsset?.name)
    expect(linuxLink.getAttribute('target')).toBeNull()
    expect(linuxLink.textContent).not.toContain('↗')

    const linuxNote = screen.getByRole('note', { name: 'Linux 安装与版本要求' })
    expect(linuxNote.textContent).toContain('Ubuntu 24.04 LTS+')
    expect(linuxNote.textContent).toContain('sudo apt install ./interweave-*-linux-x64.deb')
  })

  it('DownloadSection promotes detected platform to the full-width first row in the 1-2 column grid', () => {
    writeCachedInterweaveRelease(SAMPLE_RELEASE)
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}))
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    )

    const { container } = renderWithProviders(<DownloadSection />)

    const grid = container.querySelector('#download > div.grid')
    expect(grid?.className).toContain('md:grid-cols-2')
    expect(grid?.className).not.toContain('md:grid-cols-3')

    const cards = Array.from(grid?.children ?? [])
    expect(cards).toHaveLength(3)
    expect(cards[0]?.textContent).toContain('Windows')
    expect(cards[0]?.className).toContain('md:col-span-2')
    expect(cards[1]?.textContent).toContain('macOS')
    expect(cards[1]?.className).not.toContain('md:col-span-2')
    expect(cards[2]?.textContent).toContain('Linux')
    expect(cards[2]?.className).not.toContain('md:col-span-2')
  })

  it('DownloadSection falls back to Releases page in new tab when installer assets are unavailable', () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}))

    renderWithProviders(<DownloadSection />)

    const macLink = screen.getByRole('link', { name: '获取 macOS 预览版' })
    expect(macLink.getAttribute('href')).toBe(RELEASES_FALLBACK_URL)
    expect(macLink.getAttribute('target')).toBe('_blank')
    expect(macLink.getAttribute('download')).toBeNull()
    expect(macLink.textContent).toContain('↗')
  })

  it('SiteFooter renders Release link text instead of GitHub Releases', () => {
    renderWithProviders(<SiteFooter />)

    const releaseLink = screen.getByRole('link', { name: /Release/ })
    expect(releaseLink.getAttribute('href')).toBe(RELEASES_FALLBACK_URL)
    expect(releaseLink.textContent).not.toContain('GitHub Releases')
  })

  it('LiveDemoSection mentions full keyboard operation and renders keyboard shortcut hints', () => {
    const { container } = renderWithProviders(<LiveDemoSection />)

    expect(screen.getByText(/支持纯键盘操作/)).toBeTruthy()
    const list = screen.getByRole('list', { name: '常用键盘操作' })
    expect(list.textContent).toContain('Tab')
    expect(list.textContent).toContain('Space')
    expect(list.textContent).toContain('长按 Space')
    expect(list.textContent).toContain('Esc')

    const trafficLights = container.querySelector('.iw-demo-frame [aria-hidden="true"]')
    expect(trafficLights?.className).toContain('hidden')
    expect(trafficLights?.className).toContain('sm:flex')
  })

  it('LiveDemoSection includes chrome=macos on desktop and omits it on mobile viewports', () => {
    const originalMatchMedia = window.matchMedia
    const noop = () => {}
    let isMobile = false
    window.matchMedia = vi.fn<(query: string) => MediaQueryList>().mockImplementation(query => ({
      matches: isMobile,
      media: query,
      onchange: null,
      addListener: noop,
      removeListener: noop,
      addEventListener: noop,
      removeEventListener: noop,
      dispatchEvent: () => false
    }))

    try {
      const { unmount } = renderWithProviders(<LiveDemoSection />)
      expect(screen.getByTitle('Interweave 在线交互演示').getAttribute('src')).toContain('chrome=macos')
      unmount()

      isMobile = true
      renderWithProviders(<LiveDemoSection />)
      expect(screen.getByTitle('Interweave 在线交互演示').getAttribute('src')).not.toContain('chrome=macos')
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })

  it('FaqSection keeps only the latest clicked item open during rapid sequential switches', () => {
    const { container } = renderWithProviders(<FaqSection />)
    const collapses = Array.from(container.querySelectorAll<HTMLElement & { open?: boolean }>('web-ui-collapse'))
    expect(collapses.length).toBeGreaterThanOrEqual(4)
    expect(collapses[0].open).toBe(true)

    // Rapidly dispatch open-change on items 1, 2, 3 in sequence without waiting for animations
    act(() => {
      for (const idx of [1, 2, 3]) {
        collapses[idx].open = true
        collapses[idx].dispatchEvent(new CustomEvent('open-change', { detail: { open: true }, bubbles: true }))
      }
    })

    const openIndices = collapses.map((el, i) => (el.open ? i : -1)).filter(i => i >= 0)
    expect(openIndices).toEqual([3])
  })
})
