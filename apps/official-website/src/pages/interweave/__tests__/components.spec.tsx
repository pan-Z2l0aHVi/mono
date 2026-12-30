import type { WebUiButton } from '@greypan/web-ui'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { act } from 'react'
import type { ReactElement } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { LocaleProvider, loadSiteLocale } from '@/i18n/locale'
import { DEFAULT_CDN_ORIGIN } from '@/utils/media'
import { siteStorage } from '@/utils/storage'
import { ThemeProvider } from '@/utils/theme'

import { DownloadSection } from '../-components/DownloadSection'
import { FaqSection } from '../-components/FaqSection'
import { FeaturesSection } from '../-components/FeaturesSection'
import { HeroSection } from '../-components/HeroSection'
import { LiveDemoSection } from '../-components/LiveDemoSection'
import { RoadmapSection } from '../-components/RoadmapSection'
import { SiteFooter } from '../-components/SiteFooter'
import { SiteHeader } from '../-components/SiteHeader'
import { DEFAULT_R2_DOWNLOAD_BASE_URL, RELEASES_FALLBACK_URL, type InterweaveReleaseInfo } from '../-utils/releases'

const SAMPLE_RELEASE: InterweaveReleaseInfo = {
  version: 'v0.1.9',
  tagName: 'interweave/v0.1.9',
  releaseUrl: 'https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.1.9',
  publishedAt: '2026-12-22T00:00:00Z',
  macosAsset: {
    name: 'interweave-0.1.9-macos-arm64.dmg',
    downloadUrl: `${DEFAULT_R2_DOWNLOAD_BASE_URL}/interweave/v0.1.9/interweave-0.1.9-macos-arm64.dmg`,
    sizeBytes: 10 * 1024 * 1024
  },
  windowsAsset: {
    name: 'interweave-0.1.9-windows-x64.exe',
    downloadUrl: `${DEFAULT_R2_DOWNLOAD_BASE_URL}/interweave/v0.1.9/interweave-0.1.9-windows-x64.exe`,
    sizeBytes: 28 * 1024 * 1024
  },
  linuxAsset: {
    name: 'interweave-0.1.9-linux-x64.deb',
    downloadUrl: `${DEFAULT_R2_DOWNLOAD_BASE_URL}/interweave/v0.1.9/interweave-0.1.9-linux-x64.deb`,
    sizeBytes: 14 * 1024 * 1024
  },
  checksumsAsset: {
    name: 'checksums.txt',
    downloadUrl: `${DEFAULT_R2_DOWNLOAD_BASE_URL}/interweave/v0.1.9/checksums.txt`,
    sizeBytes: 295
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

  it('DownloadSection triggers direct download without target="_blank" when installer assets are available', () => {
    siteStorage.set('interweave:latest-release:v4', SAMPLE_RELEASE)
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}))

    renderWithProviders(<DownloadSection />)

    const heading = screen.getByRole('heading', { level: 2, name: '下载 Interweave' })
    expect(heading.className).not.toContain('sr-only')

    const macLink = screen.getByRole('link', { name: /下载 macOS 预览版 \(v0\.1\.9\)/ })
    const winLink = screen.getByRole('link', { name: /下载 Windows 预览版 \(v0\.1\.9\)/ })
    const linuxLink = screen.getByRole('link', { name: /下载 Linux 预览版 \(v0\.1\.9\)/ })

    expect(macLink.getAttribute('href')).toBe(SAMPLE_RELEASE.macosAsset?.downloadUrl)
    expect(macLink.getAttribute('download')).toBe(SAMPLE_RELEASE.macosAsset?.name)
    expect(macLink.getAttribute('target')).toBeNull()
    expect(macLink.textContent).not.toContain('↗')
    expect(macLink.querySelector('web-ui-icon[slot="suffix"]')).toBeNull()

    expect(winLink.getAttribute('href')).toBe(SAMPLE_RELEASE.windowsAsset?.downloadUrl)
    expect(winLink.getAttribute('download')).toBe(SAMPLE_RELEASE.windowsAsset?.name)
    expect(winLink.getAttribute('target')).toBeNull()
    expect(winLink.textContent).not.toContain('↗')
    expect(winLink.querySelector('web-ui-icon[slot="suffix"]')).toBeNull()

    expect(linuxLink.getAttribute('href')).toBe(SAMPLE_RELEASE.linuxAsset?.downloadUrl)
    expect(linuxLink.getAttribute('download')).toBe(SAMPLE_RELEASE.linuxAsset?.name)
    expect(linuxLink.getAttribute('target')).toBeNull()
    expect(linuxLink.textContent).not.toContain('↗')
    expect(linuxLink.querySelector('web-ui-icon[slot="suffix"]')).toBeNull()

    const linuxNote = screen.getByRole('note', { name: 'Linux 安装与版本要求' })
    expect(linuxNote.textContent).toContain('Ubuntu 24.04 LTS+')
    expect(linuxNote.textContent).toContain('sudo apt install ./interweave-*-linux-x64.deb')
  })

  it('DownloadSection promotes detected platform to an enlarged full-width first row in the 1-2 column grid', () => {
    siteStorage.set('interweave:latest-release:v4', SAMPLE_RELEASE)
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
    expect(cards[0]?.querySelector<WebUiButton>('web-ui-button')?.size).toBe('48')
    expect(cards[1]?.textContent).toContain('macOS')
    expect(cards[1]?.className).not.toContain('md:col-span-2')
    expect(cards[1]?.querySelector<WebUiButton>('web-ui-button')?.size).toBe('44')
    expect(cards[2]?.textContent).toContain('Linux')
    expect(cards[2]?.className).not.toContain('md:col-span-2')
  })

  it('DownloadSection disables download buttons while loading so clicks do not jump to Releases list', () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}))

    const { container } = renderWithProviders(<DownloadSection />)

    expect(screen.queryByRole('link', { name: /获取 macOS 预览版/ })).toBeNull()
    const loadingButtons = Array.from(container.querySelectorAll<WebUiButton>('web-ui-button[aria-busy="true"]'))
    expect(loadingButtons).toHaveLength(3)
    for (const btn of loadingButtons) {
      expect(btn.disabled).toBe(true)
      expect(btn.textContent).toContain('正在获取最新版本…')
    }
  })

  it('DownloadSection prefers R2 latest.json and skips GitHub API when R2 succeeds', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          version: 'v0.1.9',
          tagName: 'interweave/v0.1.9',
          releaseUrl: 'https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.1.9',
          publishedAt: '2026-12-22T00:00:00.000Z',
          macosAsset: {
            name: 'interweave-0.1.9-macos-arm64.dmg',
            downloadUrl: 'https://cdn.example.com/interweave/v0.1.9/interweave-0.1.9-macos-arm64.dmg',
            sizeBytes: 10_115_649
          },
          windowsAsset: {
            name: 'interweave-0.1.9-windows-x64.exe',
            downloadUrl: 'https://cdn.example.com/interweave/v0.1.9/interweave-0.1.9-windows-x64.exe',
            sizeBytes: 29_071_360
          },
          linuxAsset: {
            name: 'interweave-0.1.9-linux-x64.deb',
            downloadUrl: 'https://cdn.example.com/interweave/v0.1.9/interweave-0.1.9-linux-x64.deb',
            sizeBytes: 10_768_192
          },
          checksumsAsset: null
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )

    renderWithProviders(<DownloadSection />)

    const macLink = await waitFor(() => screen.getByRole('link', { name: '下载 macOS 预览版 (v0.1.9)' }))
    expect(macLink.getAttribute('href')).toBe(
      'https://cdn.example.com/interweave/v0.1.9/interweave-0.1.9-macos-arm64.dmg'
    )
    expect(macLink.getAttribute('download')).toBe('interweave-0.1.9-macos-arm64.dmg')

    const winLink = screen.getByRole('link', { name: '下载 Windows 预览版 (v0.1.9)' })
    expect(winLink.getAttribute('href')).toBe(
      'https://cdn.example.com/interweave/v0.1.9/interweave-0.1.9-windows-x64.exe'
    )

    const linuxLink = screen.getByRole('link', { name: '下载 Linux 预览版 (v0.1.9)' })
    expect(linuxLink.getAttribute('href')).toBe(
      'https://cdn.example.com/interweave/v0.1.9/interweave-0.1.9-linux-x64.deb'
    )

    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('DownloadSection falls back to Releases page in new tab when both R2 and GitHub API fail', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network error'))

    renderWithProviders(<DownloadSection />)

    const macLink = await waitFor(() => screen.getByRole('link', { name: '获取 macOS 预览版' }))
    expect(macLink.getAttribute('href')).toBe(RELEASES_FALLBACK_URL)
    expect(macLink.getAttribute('target')).toBe('_blank')
    expect(macLink.getAttribute('download')).toBeNull()
    expect(macLink.textContent).not.toContain('↗')
    expect(macLink.querySelector('web-ui-icon[slot="suffix"]')).not.toBeNull()
  })

  it('SiteHeader and HeroSection unify download buttons with #download anchor and suffix download icon', () => {
    const { container: headerContainer } = renderWithProviders(<SiteHeader />)
    const headerLink = headerContainer.querySelector('a[href="#download"][aria-label="免费下载"]')
    expect(headerLink).not.toBeNull()
    expect(headerLink?.querySelector('web-ui-icon[slot="suffix"]')).not.toBeNull()

    cleanup()

    const { container: heroContainer } = renderWithProviders(<HeroSection />)
    const heroLink = heroContainer.querySelector('a[href="#download"][aria-label="免费下载"]')
    expect(heroLink).not.toBeNull()
    expect(heroLink?.querySelector('web-ui-icon[slot="suffix"]')).not.toBeNull()
  })

  it('FeaturesSection renders all 8 MCP agent badges including domestic agents as official external links', () => {
    renderWithProviders(<FeaturesSection />)

    const expectedAgents: Array<[string, string]> = [
      ['ChatGPT', 'https://chatgpt.com/'],
      ['Claude Desktop', 'https://claude.ai/download'],
      ['Cursor', 'https://cursor.com/'],
      ['OpenCode', 'https://opencode.ai/'],
      ['Codex', 'https://openai.com/codex/'],
      ['WorkBuddy', 'https://www.workbuddy.cn/'],
      ['千问办公', 'https://www.aliyun.com/product/qwenwork'],
      ['豆包工作', 'https://www.doubao.com/work']
    ]

    for (const [name, url] of expectedAgents) {
      const link = screen.getByRole('link', { name })
      expect(link.getAttribute('href')).toBe(url)
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    }
  })

  /* cspell:disable */
  it('Interweave 展示图片走 Cloudflare Images，SVG 与页面图标保留 R2 原图', () => {
    renderWithProviders(<FeaturesSection />)
    const agentSvgBadges: Array<[string, string]> = [
      ['ChatGPT', 'chatgpt'],
      ['Claude Desktop', 'claude'],
      ['Cursor', 'cursor'],
      ['OpenCode', 'opencode'],
      ['Codex', 'codex']
    ]
    for (const [name, file] of agentSvgBadges) {
      const link = screen.getByRole('link', { name })
      expect(link.querySelector('svg')).toBeNull()
      expect(link.querySelector('img')?.getAttribute('src')).toBe(
        `${DEFAULT_CDN_ORIGIN}/official-website/interweave/${file}.svg`
      )
    }
    expect(screen.getByRole('link', { name: 'OpenCode' }).querySelector('img')?.className).toContain('dark:invert')

    const workbuddy = screen.getByRole('link', { name: 'WorkBuddy' }).querySelector('img')
    expect(workbuddy?.getAttribute('src')).toBe(`${DEFAULT_CDN_ORIGIN}/official-website/interweave/workbuddy.svg`)

    const qwen = screen.getByRole('link', { name: '千问办公' })
    const qwenSources = Array.from(qwen.querySelectorAll('img')).map(img => img.getAttribute('src'))
    expect(qwenSources).toEqual([
      `${DEFAULT_CDN_ORIGIN}/cdn-cgi/image/width=80,quality=95,format=webp/official-website/interweave/qianwen-light.png`,
      `${DEFAULT_CDN_ORIGIN}/cdn-cgi/image/width=80,quality=95,format=webp/official-website/interweave/qianwen-dark.png`
    ])
    const doubao = screen.getByRole('link', { name: '豆包工作' }).querySelector('img')
    expect(doubao?.getAttribute('src')).toBe(
      `${DEFAULT_CDN_ORIGIN}/cdn-cgi/image/width=80,quality=95,format=webp/official-website/interweave/doubao-work.png`
    )

    cleanup()
    const header = renderWithProviders(<SiteHeader />)
    expect(header.container.querySelector('img')?.getAttribute('src')).toBe(
      `${DEFAULT_CDN_ORIGIN}/cdn-cgi/image/width=80,quality=95,format=webp/official-website/interweave/logo.png`
    )
    cleanup()
    const footer = renderWithProviders(<SiteFooter />)
    expect(footer.container.querySelector('img')?.getAttribute('src')).toBe(
      `${DEFAULT_CDN_ORIGIN}/cdn-cgi/image/width=80,quality=95,format=webp/official-website/interweave/logo.png`
    )

    cleanup()
    siteStorage.set('interweave:latest-release:v4', SAMPLE_RELEASE)
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}))
    const download = renderWithProviders(<DownloadSection />)
    const downloadLogos = Array.from(download.container.querySelectorAll('img')).map(img => img.getAttribute('src'))
    expect(downloadLogos.length).toBeGreaterThan(0)
    expect(
      downloadLogos.every(
        src =>
          src ===
          `${DEFAULT_CDN_ORIGIN}/cdn-cgi/image/width=80,quality=95,format=webp/official-website/interweave/logo.png`
      )
    ).toBe(true)
  })
  /* cspell:enable */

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

    const trafficLights = container.querySelector('[data-demo-frame] [aria-hidden="true"]')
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

  it('FeaturesSection showcases the Extensions Center with built-in plain-text editor and modular runtime', () => {
    renderWithProviders(<FeaturesSection />)

    expect(screen.getByRole('heading', { level: 3, name: '核心克制，能力无界' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 4, name: '纯文本编辑' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 4, name: '热插拔扩展底座' })).toBeTruthy()
  })

  it('RoadmapSection outlines upcoming format extensions, private cloud streaming, and feed subscriptions', () => {
    renderWithProviders(<RoadmapSection />)

    expect(screen.getByRole('heading', { level: 2, name: '以扩展之名，向更广阔处生长' })).toBeTruthy()
    expect(screen.getByText('PDF 深度阅读与批注')).toBeTruthy()
    expect(screen.getByText('EPUB / 电子书')).toBeTruthy()
    expect(screen.getByText('WebDAV / SMB')).toBeTruthy()
    expect(screen.getByText('私有云流媒体播放')).toBeTruthy()
    expect(screen.getByText('RSS / Atom 订阅')).toBeTruthy()
  })

  it('marks below-the-fold images lazy and async while keeping SiteHeader logo eager', () => {
    const features = renderWithProviders(<FeaturesSection />)
    const featureImgs = Array.from(features.container.querySelectorAll('img'))
    expect(featureImgs).toHaveLength(9)
    for (const img of featureImgs) {
      expect(img.getAttribute('loading')).toBe('lazy')
      expect(img.getAttribute('decoding')).toBe('async')
    }
    features.unmount()

    siteStorage.set('interweave:latest-release:v4', SAMPLE_RELEASE)
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}))
    const downloads = renderWithProviders(<DownloadSection />)
    const downloadImgs = Array.from(downloads.container.querySelectorAll('img'))
    expect(downloadImgs).toHaveLength(3)
    for (const img of downloadImgs) {
      expect(img.getAttribute('loading')).toBe('lazy')
      expect(img.getAttribute('decoding')).toBe('async')
    }
    downloads.unmount()

    const footer = renderWithProviders(<SiteFooter />)
    const footerImgs = Array.from(footer.container.querySelectorAll('img'))
    expect(footerImgs).toHaveLength(1)
    expect(footerImgs[0].getAttribute('loading')).toBe('lazy')
    expect(footerImgs[0].getAttribute('decoding')).toBe('async')
    footer.unmount()

    const header = renderWithProviders(<SiteHeader />)
    const headerImgs = Array.from(header.container.querySelectorAll('img'))
    expect(headerImgs).toHaveLength(1)
    expect(headerImgs[0].getAttribute('loading')).toBeNull()
    header.unmount()
  })
})
