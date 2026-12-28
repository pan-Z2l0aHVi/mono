import { describe, expect, it } from 'vite-plus/test'

import { REPO_URL, resolveLatestInterweaveRelease } from './releases'

describe('resolveLatestInterweaveRelease', () => {
  it('selects checksums.txt instead of checksums.txt.sig when .sig appears first in GitHub assets', async () => {
    const tag = 'interweave/v0.4.0'
    const downloadPrefix = `${REPO_URL}/releases/download/${tag}`
    const mockFetch: typeof globalThis.fetch = async url => {
      const target = typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url
      if (target.endsWith('/interweave/latest.json')) {
        return new Response('unavailable', { status: 503 })
      }
      return new Response(
        JSON.stringify([
          {
            tag_name: tag,
            html_url: `${REPO_URL}/releases/tag/${tag}`,
            published_at: '2026-12-28T00:00:00Z',
            draft: false,
            prerelease: false,
            assets: [
              {
                name: 'checksums.txt.sig',
                browser_download_url: `${downloadPrefix}/checksums.txt.sig`,
                size: 89
              },
              {
                name: 'checksums.txt',
                browser_download_url: `${downloadPrefix}/checksums.txt`,
                size: 312
              },
              {
                name: 'interweave-0.4.0-macos-arm64.dmg',
                browser_download_url: `${downloadPrefix}/interweave-0.4.0-macos-arm64.dmg`,
                size: 10_485_760
              }
            ]
          }
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }

    const release = await resolveLatestInterweaveRelease({
      fetch: mockFetch,
      cache: { read: () => null, write: () => {} }
    })

    expect(release).not.toBeNull()
    expect(release?.checksumsAsset?.name).toBe('checksums.txt')
    expect(release?.checksumsAsset?.downloadUrl.endsWith('/checksums.txt')).toBe(true)
  })
})
