import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { cdnAssetUrl, cdnImageUrl, DEFAULT_CDN_ORIGIN } from '../media'

describe('cdn media helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('builds R2 asset URLs with the default or a custom origin', () => {
    expect(cdnAssetUrl('official-website/interweave/workbuddy.svg')).toBe(
      `${DEFAULT_CDN_ORIGIN}/official-website/interweave/workbuddy.svg`
    )
    expect(cdnAssetUrl('folder/a b.png', { origin: 'https://cdn.example.com' })).toBe(
      'https://cdn.example.com/folder/a%20b.png'
    )
  })

  it('builds Cloudflare Images URLs with WebP, quality 95, and DPR-aware width by default', () => {
    expect(cdnImageUrl('official-website/interweave/logo.png', 20, { dpr: 2 })).toBe(
      `${DEFAULT_CDN_ORIGIN}/cdn-cgi/image/width=160,quality=95,format=webp/official-website/interweave/logo.png`
    )
    expect(
      cdnImageUrl('official-website/interweave/logo.png', 300, {
        dpr: 2,
        quality: 82,
        format: 'auto',
        origin: 'https://cdn.example.com'
      })
    ).toBe(
      'https://cdn.example.com/cdn-cgi/image/width=640,quality=82,format=auto/official-website/interweave/logo.png'
    )
  })

  it('keeps SVG assets on their original R2 URL', () => {
    expect(cdnImageUrl('folder/icon.svg', 800, { dpr: 2 })).toBe(`${DEFAULT_CDN_ORIGIN}/folder/icon.svg`)
  })
})
