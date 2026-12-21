import { describe, expect, it, vi } from 'vite-plus/test'

import {
  DEMO_SETTINGS_MESSAGE_TYPE,
  buildInterweaveDemoUrl,
  postInterweaveDemoSettings,
  resolveInterweaveDemoBaseUrl
} from '../-utils/demo-url'
import { formatFileSize, selectLatestInterweaveRelease } from '../-utils/releases'

describe('interweave-demo embed url and sync', () => {
  it('derives sibling interweave-demo path from /mono/official-website/ base', () => {
    expect(resolveInterweaveDemoBaseUrl('/mono/official-website/', '')).toBe('/mono/interweave-demo/')
    expect(buildInterweaveDemoUrl('dark', 'zh-CN', { baseUrl: '/mono/official-website/', envOverride: '' })).toBe(
      '/mono/interweave-demo/?theme=dark&lang=zh-CN'
    )
    expect(
      buildInterweaveDemoUrl('light', 'en', {
        chrome: 'macos',
        baseUrl: '/mono/official-website/',
        envOverride: ''
      })
    ).toBe('/mono/interweave-demo/?theme=light&lang=en&chrome=macos')
  })

  it('respects explicit env override with normalized trailing slash', () => {
    expect(resolveInterweaveDemoBaseUrl('/', 'http://127.0.0.1:4173/demo')).toBe('http://127.0.0.1:4173/demo/')
    expect(buildInterweaveDemoUrl('dark', 'en', { baseUrl: '/', envOverride: 'http://127.0.0.1:4173/demo/' })).toBe(
      'http://127.0.0.1:4173/demo/?theme=dark&lang=en'
    )
  })

  it('posts interweave-demo:settings payload to explicit iframe origin', () => {
    const postMessage = vi.fn<(message: unknown, targetOrigin: string) => void>()
    const fakeIframe = {
      src: 'https://greypan.com/mono/interweave-demo/?theme=dark&lang=zh-CN',
      contentWindow: { postMessage }
    } as unknown as HTMLIFrameElement
    postInterweaveDemoSettings(fakeIframe, 'light', 'en')
    expect(postMessage).toHaveBeenCalledWith(
      {
        type: DEMO_SETTINGS_MESSAGE_TYPE,
        theme: 'light',
        lang: 'en'
      },
      'https://greypan.com'
    )
  })
})

describe('GitHub Releases selection', () => {
  it('selects latest non-draft interweave/v* release and extracts dmg/exe/checksums', () => {
    const payload = [
      {
        tag_name: 'user-server/v0.1.2',
        draft: false,
        prerelease: false,
        html_url: 'https://github.com/pan-Z2l0aHVi/mono/releases/tag/user-server%2Fv0.1.2',
        assets: []
      },
      {
        tag_name: 'interweave/v0.2.0-beta.1',
        draft: false,
        prerelease: true,
        html_url: 'https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.2.0-beta.1',
        assets: []
      },
      {
        tag_name: 'interweave/v0.1.6',
        draft: false,
        prerelease: false,
        published_at: '2026-12-18T16:11:53Z',
        html_url: 'https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.1.6',
        assets: [
          {
            name: 'Interweave-0.1.6-arm64.dmg',
            browser_download_url: 'https://example.com/interweave.dmg',
            size: 18 * 1024 * 1024
          },
          {
            name: 'Interweave-0.1.6-amd64.exe',
            browser_download_url: 'https://example.com/interweave.exe',
            size: 15 * 1024 * 1024
          },
          {
            name: 'interweave-0.1.6-linux-x64.deb',
            browser_download_url: 'https://example.com/interweave.deb',
            size: 14 * 1024 * 1024
          },
          {
            name: 'SHA256SUMS.txt',
            browser_download_url: 'https://example.com/SHA256SUMS.txt',
            size: 256
          }
        ]
      }
    ]

    const result = selectLatestInterweaveRelease(payload)
    expect(result).toEqual({
      version: 'v0.1.6',
      tagName: 'interweave/v0.1.6',
      releaseUrl: 'https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.1.6',
      publishedAt: '2026-12-18T16:11:53Z',
      macosAsset: {
        name: 'Interweave-0.1.6-arm64.dmg',
        downloadUrl: 'https://example.com/interweave.dmg',
        sizeBytes: 18 * 1024 * 1024
      },
      windowsAsset: {
        name: 'Interweave-0.1.6-amd64.exe',
        downloadUrl: 'https://example.com/interweave.exe',
        sizeBytes: 15 * 1024 * 1024
      },
      linuxAsset: {
        name: 'interweave-0.1.6-linux-x64.deb',
        downloadUrl: 'https://example.com/interweave.deb',
        sizeBytes: 14 * 1024 * 1024
      },
      checksumsAsset: {
        name: 'SHA256SUMS.txt',
        downloadUrl: 'https://example.com/SHA256SUMS.txt',
        sizeBytes: 256
      }
    })
  })

  it('returns null on malformed or empty payloads and formats byte sizes safely', () => {
    expect(selectLatestInterweaveRelease(null)).toBeNull()
    expect(selectLatestInterweaveRelease([])).toBeNull()
    expect(formatFileSize(18.5 * 1024 * 1024)).toBe('18.5 MB')
    expect(formatFileSize(0)).toBe('')
  })
})
