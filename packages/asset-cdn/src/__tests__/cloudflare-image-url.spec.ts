import { describe, expect, it } from 'vite-plus/test'

import {
  buildCloudflareImageUrl,
  buildR2AssetUrl,
  DEFAULT_CDN_ORIGIN,
  isCloudflareImageTransformUrl,
  selectCloudflareImageWidth
} from '../cloudflare-image-url'

const ORIGIN = DEFAULT_CDN_ORIGIN
const KEY = 'interweave/samples/alpine-lake.webp'

describe('cloudflare image url utilities', () => {
  it('exposes the default CDN origin', () => {
    expect(DEFAULT_CDN_ORIGIN).toBe('https://cdn.greypan.com')
  })

  it('selects physical width tiers with dpr, epsilon boundaries and downgrade hysteresis', () => {
    expect(selectCloudflareImageWidth(0, { dpr: 1 })).toBe(0)
    expect(selectCloudflareImageWidth(40, { dpr: 1 })).toBe(80)
    expect(selectCloudflareImageWidth(40, { dpr: 2 })).toBe(80)
    expect(selectCloudflareImageWidth(41, { dpr: 2 })).toBe(160)
    expect(selectCloudflareImageWidth(64, { dpr: 1, currentWidth: 160 })).toBe(80)
    expect(selectCloudflareImageWidth(65, { dpr: 1, currentWidth: 160 })).toBe(160)
    expect(selectCloudflareImageWidth(400, { dpr: 2 })).toBe(800)
    expect(selectCloudflareImageWidth(400, { dpr: 3 })).toBe(1280)
    expect(selectCloudflareImageWidth(400.00000000000006, { dpr: 1 })).toBe(480)
    expect(selectCloudflareImageWidth(320, { dpr: 1 })).toBe(320)
    expect(selectCloudflareImageWidth(2561, { dpr: 1 })).toBe(2560)
    expect(selectCloudflareImageWidth(900, { dpr: 3 })).toBe(2560)
    expect(selectCloudflareImageWidth(300, { dpr: 1, currentWidth: 480 })).toBe(480)
    expect(selectCloudflareImageWidth(280, { dpr: 1, currentWidth: 640 })).toBe(320)
    expect(selectCloudflareImageWidth(310, { dpr: 1, currentWidth: 960 })).toBe(480)
    expect(selectCloudflareImageWidth(400.00000000000006, { dpr: 1, currentWidth: 480 })).toBe(480)
  })

  it('builds image urls from raw keys and preserves the final physical width', () => {
    expect(
      buildCloudflareImageUrl(KEY, {
        origin: ORIGIN,
        width: 800,
        quality: 95,
        format: 'webp'
      })
    ).toBe(`${ORIGIN}/cdn-cgi/image/width=800,quality=95,format=webp/${KEY}`)
    expect(buildCloudflareImageUrl(KEY, { origin: ORIGIN, width: 801, quality: 120 })).toBe(
      `${ORIGIN}/cdn-cgi/image/width=960,quality=95,format=webp/${KEY}`
    )
    expect(buildCloudflareImageUrl(KEY, { origin: ORIGIN, width: 800, quality: 10, format: 'auto' })).toBe(
      `${ORIGIN}/cdn-cgi/image/width=800,quality=40,format=auto/${KEY}`
    )
    expect(buildCloudflareImageUrl(KEY, { origin: ORIGIN, width: 40 })).toBe(
      `${ORIGIN}/cdn-cgi/image/width=80,quality=95,format=webp/${KEY}`
    )
    expect(buildCloudflareImageUrl(KEY, { origin: ORIGIN, width: 81 })).toBe(
      `${ORIGIN}/cdn-cgi/image/width=160,quality=95,format=webp/${KEY}`
    )
    expect(buildCloudflareImageUrl(KEY, { origin: ORIGIN, width: 0 })).toBe(`${ORIGIN}/${KEY}`)
  })

  it('checks trusted origin exactly and rejects similar hosts, credentials, ports and nested transforms', () => {
    const valid = `${ORIGIN}/cdn-cgi/image/width=800,quality=95,format=webp/${KEY}`
    expect(isCloudflareImageTransformUrl(valid, ORIGIN)).toBe(true)
    expect(isCloudflareImageTransformUrl(`https://cdn.greypan.com.evil.test/cdn-cgi/image/w=1/${KEY}`, ORIGIN)).toBe(
      false
    )
    expect(isCloudflareImageTransformUrl(`https://user${':pw@'}cdn.greypan.com/cdn-cgi/image/w=1/${KEY}`, ORIGIN)).toBe(
      false
    )
    expect(isCloudflareImageTransformUrl(`https://cdn.greypan.com:8443/cdn-cgi/image/w=1/${KEY}`, ORIGIN)).toBe(false)
    expect(isCloudflareImageTransformUrl(`http://cdn.greypan.com/cdn-cgi/image/w=1/${KEY}`, ORIGIN)).toBe(false)
    expect(isCloudflareImageTransformUrl(`${ORIGIN}/cdn-cgi/image/w=1/cdn-cgi/image/w=2/${KEY}`, ORIGIN)).toBe(false)
  })

  it('rewrites same-origin transform urls once and passes external urls through', () => {
    const existing = `${ORIGIN}/cdn-cgi/image/width=480,quality=82,format=webp/${KEY}?v=3#hero`
    expect(buildCloudflareImageUrl(existing, { origin: ORIGIN, width: 1280 })).toBe(
      `${ORIGIN}/cdn-cgi/image/width=1280,quality=95,format=webp/${KEY}?v=3#hero`
    )
    expect(buildCloudflareImageUrl('https://cdn.example.com/pic.jpg', { origin: ORIGIN, width: 640 })).toBe(
      'https://cdn.example.com/pic.jpg'
    )
    expect(
      buildCloudflareImageUrl('https://cdn.greypan.com.evil.test/cdn-cgi/image/w=1/pic.jpg', {
        origin: ORIGIN,
        width: 640
      })
    ).toBe('https://cdn.greypan.com.evil.test/cdn-cgi/image/w=1/pic.jpg')
  })

  it('handles encoded keys, queries, hashes and skips svg/gif', () => {
    const key = 'folder/中文 图片%预览.png'
    expect(buildCloudflareImageUrl(key, { origin: ORIGIN, width: 640 })).toBe(
      `${ORIGIN}/cdn-cgi/image/width=640,quality=95,format=webp/folder/%E4%B8%AD%E6%96%87%20%E5%9B%BE%E7%89%87%25%E9%A2%84%E8%A7%88.png`
    )
    expect(
      buildCloudflareImageUrl(`${ORIGIN}/folder/my%20photo.png?token=abc`, {
        origin: ORIGIN,
        width: 640
      })
    ).toBe(`${ORIGIN}/cdn-cgi/image/width=640,quality=95,format=webp/folder/my%20photo.png?token=abc`)
    expect(buildCloudflareImageUrl('folder/icon.SVG', { origin: ORIGIN, width: 640 })).toBe(`${ORIGIN}/folder/icon.SVG`)
    expect(buildCloudflareImageUrl('folder/anim.gif', { origin: ORIGIN, width: 640 })).toBe(`${ORIGIN}/folder/anim.gif`)
  })

  it('builds raw R2 urls and preserves data/blob/external urls', () => {
    expect(buildR2AssetUrl(KEY, ORIGIN)).toBe(`${ORIGIN}/${KEY}`)
    expect(buildR2AssetUrl('folder/中文 图片.png', ORIGIN)).toBe(
      `${ORIGIN}/folder/%E4%B8%AD%E6%96%87%20%E5%9B%BE%E7%89%87.png`
    )
    expect(buildR2AssetUrl('data:image/png;base64,AA==', ORIGIN)).toBe('data:image/png;base64,AA==')
    expect(buildR2AssetUrl('https://cdn.example.com/a.png', ORIGIN)).toBe('https://cdn.example.com/a.png')
  })

  it('preserves encoded slashes and rejects traversal and encoded nested transforms', () => {
    expect(buildCloudflareImageUrl('folder/a%2Fb.webp', { origin: ORIGIN, width: 640 })).toBe(
      `${ORIGIN}/cdn-cgi/image/width=640,quality=95,format=webp/folder/a%2Fb.webp`
    )
    expect(buildR2AssetUrl('folder/a%2Fb.webp', ORIGIN)).toBe(`${ORIGIN}/folder/a%2Fb.webp`)

    expect(buildCloudflareImageUrl('../secret.png', { origin: ORIGIN, width: 640 })).toBe('../secret.png')
    expect(buildCloudflareImageUrl('folder/%2e%2e/secret.png', { origin: ORIGIN, width: 640 })).toBe(
      'folder/%2e%2e/secret.png'
    )
    expect(buildCloudflareImageUrl('folder/./photo.png', { origin: ORIGIN, width: 640 })).toBe('folder/./photo.png')
    expect(buildR2AssetUrl('../secret.png', ORIGIN)).toBe('../secret.png')

    expect(isCloudflareImageTransformUrl(`${ORIGIN}/%63dn-cgi/image/w=1/${KEY}`, ORIGIN)).toBe(true)
    const nested = `${ORIGIN}/cdn-cgi/image/w=1/%63dn-cgi/image/w=2/${KEY}`
    expect(isCloudflareImageTransformUrl(nested, ORIGIN)).toBe(false)
    expect(buildCloudflareImageUrl(nested, { origin: ORIGIN, width: 640 })).toBe(nested)
    expect(
      buildCloudflareImageUrl('cdn-cgi/image/w=1/%63dn-cgi/image/w=2/a.webp', { origin: ORIGIN, width: 640 })
    ).toBe('cdn-cgi/image/w=1/%63dn-cgi/image/w=2/a.webp')
    expect(buildCloudflareImageUrl(`${ORIGIN}/`, { origin: ORIGIN, width: 640 })).toBe(`${ORIGIN}/`)

    const traversalTransform = 'cdn-cgi/image/w=1/../../../secret.webp'
    expect(isCloudflareImageTransformUrl(traversalTransform, ORIGIN)).toBe(false)
    expect(buildCloudflareImageUrl(traversalTransform, { origin: ORIGIN, width: 640 })).toBe(traversalTransform)
    const encodedTraversalTransform = 'cdn-cgi/image/w=1/%2e%2e/secret.webp'
    expect(isCloudflareImageTransformUrl(encodedTraversalTransform, ORIGIN)).toBe(false)
    expect(buildCloudflareImageUrl(encodedTraversalTransform, { origin: ORIGIN, width: 640 })).toBe(
      encodedTraversalTransform
    )
    const foldedTraversalTransform = 'cdn-cgi/image/w=1/a/%2e%2e/secret.webp'
    expect(isCloudflareImageTransformUrl(foldedTraversalTransform, ORIGIN)).toBe(false)
    expect(buildCloudflareImageUrl(foldedTraversalTransform, { origin: ORIGIN, width: 640 })).toBe(
      foldedTraversalTransform
    )
  })
})
