import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { siteStorage } from '@/utils/storage'

import {
  DEMO_SETTINGS_MESSAGE_TYPE,
  buildInterweaveDemoUrl,
  postInterweaveDemoSettings,
  resolveInterweaveDemoBaseUrl
} from '../-utils/demo-url'
import {
  DEFAULT_R2_DOWNLOAD_BASE_URL,
  RELEASES_API_URL,
  RELEASES_FALLBACK_URL,
  formatFileSize,
  resolveLatestInterweaveRelease,
  type InterweaveReleaseInfo,
  type ReleaseCacheAdapter
} from '../-utils/releases'

function createJsonResponse(body: unknown, ok = true, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status: ok ? status : status >= 400 ? status : 500,
    headers: { 'content-type': 'application/json' }
  })
}

function createMemoryCache(initial: InterweaveReleaseInfo | null = null): ReleaseCacheAdapter & {
  value: InterweaveReleaseInfo | null
  write: ReturnType<typeof vi.fn<(release: InterweaveReleaseInfo) => void>>
} {
  const cache = {
    value: initial,
    read: () => cache.value,
    write: vi.fn<(release: InterweaveReleaseInfo) => void>(release => {
      cache.value = release
    })
  }
  return cache
}

const VALID_R2_RELEASE: InterweaveReleaseInfo = {
  version: 'v0.1.9',
  tagName: 'interweave/v0.1.9',
  releaseUrl: 'https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.1.9',
  publishedAt: '2026-12-22T00:00:00Z',
  macosAsset: {
    name: 'interweave-0.1.9-macos-arm64.dmg',
    downloadUrl: `${DEFAULT_R2_DOWNLOAD_BASE_URL}/interweave/v0.1.9/interweave-0.1.9-macos-arm64.dmg`,
    sizeBytes: 10_115_649
  },
  windowsAsset: null,
  linuxAsset: null,
  checksumsAsset: null
}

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

describe('resolveLatestInterweaveRelease', () => {
  beforeEach(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.clear()
    }
  })

  it('returns valid R2 manifest, writes cache, and skips GitHub API', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(createJsonResponse(VALID_R2_RELEASE))
    const cache = createMemoryCache()

    const result = await resolveLatestInterweaveRelease({
      fetch: fetchMock,
      cache
    })

    expect(result).toEqual(VALID_R2_RELEASE)
    expect(cache.write).toHaveBeenCalledWith(VALID_R2_RELEASE)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      `${DEFAULT_R2_DOWNLOAD_BASE_URL}/interweave/latest.json`,
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    )
  })

  it('normalizes custom HTTPS manifestBaseUrl and falls back to default for non-HTTPS', async () => {
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(createJsonResponse(VALID_R2_RELEASE))
      .mockResolvedValueOnce(createJsonResponse(VALID_R2_RELEASE))
    const cache = createMemoryCache()

    await resolveLatestInterweaveRelease({
      fetch: fetchMock,
      manifestBaseUrl: 'https://downloads.example.com///',
      cache
    })
    await resolveLatestInterweaveRelease({
      fetch: fetchMock,
      manifestBaseUrl: 'http://insecure.example.com',
      cache
    })

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://downloads.example.com/interweave/latest.json',
      expect.any(Object)
    )
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      `${DEFAULT_R2_DOWNLOAD_BASE_URL}/interweave/latest.json`,
      expect.any(Object)
    )
  })

  it('falls back to GitHub when R2 manifest fails or is invalid', async () => {
    const githubPayload = [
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

    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(createJsonResponse({ ...VALID_R2_RELEASE, macosAsset: null }))
      .mockResolvedValueOnce(createJsonResponse(githubPayload))
    const cache = createMemoryCache()

    const result = await resolveLatestInterweaveRelease({
      fetch: fetchMock,
      cache
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      RELEASES_API_URL,
      expect.objectContaining({
        headers: { Accept: 'application/vnd.github+json' },
        signal: expect.any(AbortSignal)
      })
    )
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
    expect(cache.write).toHaveBeenCalledWith(result)
  })

  it('rejects non-HTTPS GitHub assets and bad sizes, and skips 0-asset newer release to older valid release', async () => {
    const githubPayload = [
      {
        tag_name: 'interweave/v0.2.0',
        draft: false,
        prerelease: false,
        html_url: 'https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.2.0',
        assets: [
          {
            name: 'Interweave-0.2.0.dmg',
            browser_download_url: 'http://insecure.example.com/interweave.dmg',
            size: 100
          },
          {
            name: 'Interweave-0.2.0.exe',
            browser_download_url: 'https://example.com/interweave.exe',
            size: -1
          },
          {
            name: 'Interweave-0.2.0.deb',
            browser_download_url: 'https://example.com/interweave.deb',
            size: 'not-a-number'
          },
          {
            name: 'Interweave-0.2.0-null.dmg',
            browser_download_url: 'https://example.com/interweave-null.dmg',
            size: null
          }
        ]
      },
      {
        tag_name: 'interweave/v0.1.9',
        draft: false,
        prerelease: false,
        html_url: 'http://insecure.example.com/release',
        assets: [
          {
            name: 'Interweave-0.1.9.dmg',
            browser_download_url: 'https://example.com/interweave-0.1.9.dmg'
          }
        ]
      }
    ]

    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(createJsonResponse({}, false, 503))
      .mockResolvedValueOnce(createJsonResponse(githubPayload))
    const cache = createMemoryCache()

    const result = await resolveLatestInterweaveRelease({
      fetch: fetchMock,
      cache
    })

    expect(result).toEqual({
      version: 'v0.1.9',
      tagName: 'interweave/v0.1.9',
      releaseUrl: RELEASES_FALLBACK_URL,
      publishedAt: null,
      macosAsset: {
        name: 'Interweave-0.1.9.dmg',
        downloadUrl: 'https://example.com/interweave-0.1.9.dmg',
        sizeBytes: 0
      },
      windowsAsset: null,
      linuxAsset: null,
      checksumsAsset: null
    })
  })

  it('aborts immediately without falling back to GitHub or writing cache when external signal aborts', async () => {
    const controller = new AbortController()
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockImplementationOnce(async (_input, init) => {
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'))
        })
        controller.abort()
      })
    })
    const cache = createMemoryCache()

    const result = await resolveLatestInterweaveRelease({
      fetch: fetchMock,
      cache,
      signal: controller.signal
    })

    expect(result).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(cache.write).not.toHaveBeenCalled()
  })

  it('exits immediately without calling fetch when external signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const fetchMock = vi.fn<typeof globalThis.fetch>()
    const cache = createMemoryCache()

    const result = await resolveLatestInterweaveRelease({
      fetch: fetchMock,
      cache,
      signal: controller.signal
    })

    expect(result).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(cache.write).not.toHaveBeenCalled()
  })

  it('aborts timed-out R2 fetch and falls back to GitHub', async () => {
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementationOnce(async (_input, init) => {
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Timeout', 'AbortError'))
          })
        })
      })
      .mockResolvedValueOnce(
        createJsonResponse([
          {
            tag_name: 'interweave/v0.1.9',
            draft: false,
            prerelease: false,
            html_url: 'https://github.com/pan-Z2l0aHVi/mono/releases/tag/interweave%2Fv0.1.9',
            assets: [
              {
                name: 'Interweave-0.1.9.dmg',
                browser_download_url: 'https://example.com/interweave-0.1.9.dmg',
                size: 1024
              }
            ]
          }
        ])
      )
    const cache = createMemoryCache()

    const result = await resolveLatestInterweaveRelease({
      fetch: fetchMock,
      cache,
      r2TimeoutMs: 15
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result?.version).toBe('v0.1.9')
    expect(cache.write).toHaveBeenCalledWith(result)
  })

  it('returns null on malformed GitHub payloads and formats byte sizes safely', async () => {
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(createJsonResponse(null))
      .mockResolvedValueOnce(createJsonResponse([]))
    const cache = createMemoryCache()

    expect(await resolveLatestInterweaveRelease({ fetch: fetchMock, cache })).toBeNull()
    expect(cache.write).not.toHaveBeenCalled()
    expect(formatFileSize(18.5 * 1024 * 1024)).toBe('18.5 MB')
    expect(formatFileSize(0)).toBe('')
  })

  it('persists valid releases through default siteStorage cache adapter with a 1-hour TTL', async () => {
    const baseNow = 1_700_000_000_000
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(baseNow)
    const setSpy = vi.spyOn(siteStorage, 'set')
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(createJsonResponse(VALID_R2_RELEASE))

    const result = await resolveLatestInterweaveRelease({ fetch: fetchMock })
    expect(result).toEqual(VALID_R2_RELEASE)
    expect(setSpy).toHaveBeenCalledWith('interweave:latest-release:v4', VALID_R2_RELEASE, 60 * 60 * 1000)

    nowSpy.mockReturnValue(baseNow + 30 * 60 * 1000)
    expect(siteStorage.get('interweave:latest-release:v4')).toEqual(VALID_R2_RELEASE)

    nowSpy.mockReturnValue(baseNow + 61 * 60 * 1000)
    expect(siteStorage.get('interweave:latest-release:v4')).toBeNull()
  })
})
