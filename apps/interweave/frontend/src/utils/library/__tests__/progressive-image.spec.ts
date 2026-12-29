import { describe, expect, it } from 'vite-plus/test'

import { normalizeImageCacheKey, resolveProgressiveImageLayers } from '../progressive-image'

describe('normalizeImageCacheKey', () => {
  it('data: 与 blob: URL 原样返回', () => {
    expect(normalizeImageCacheKey('data:image/png;base64,abc')).toBe('data:image/png;base64,abc')
    expect(normalizeImageCacheKey('blob:https://example.com/1234')).toBe('blob:https://example.com/1234')
  })

  it('HTTP(S) 与相对路径按排序后的 query 参数规范化', () => {
    expect(normalizeImageCacheKey('/resource-thumbnail/s1?v=2&size=640#top')).toBe(
      normalizeImageCacheKey('/resource-thumbnail/s1?size=640&v=2#top')
    )
    expect(normalizeImageCacheKey('/resource-thumbnail/s1')).not.toBe(
      normalizeImageCacheKey('/resource-thumbnail/s1?size=640')
    )
  })
})

describe('resolveProgressiveImageLayers', () => {
  it('按规范化键去重且保留原始 URL', () => {
    const layers = resolveProgressiveImageLayers({
      mainSrc: '/resource-media/s1',
      cachedSrc: '/resource-thumbnail/s1?v=1&size=640',
      cachedWidth: 640,
      fitSrc: '/resource-thumbnail/s1?size=640&v=1',
      fitWidth: 640
    })
    expect(layers).toEqual({
      cachedSrc: '/resource-thumbnail/s1?v=1&size=640',
      fitSrc: null,
      mainSrc: '/resource-media/s1'
    })
  })

  it('cachedWidth >= fitWidth（同口径）时跳过 fit 不降级', () => {
    expect(
      resolveProgressiveImageLayers({
        mainSrc: '/resource-media/s1',
        cachedSrc: '/resource-thumbnail/s1?size=960',
        cachedWidth: 960,
        fitSrc: '/resource-thumbnail/s1?size=640',
        fitWidth: 640
      }).fitSrc
    ).toBeNull()
  })

  it('cached 与 main 同义或失败时分别屏蔽，不影响其余层', () => {
    expect(
      resolveProgressiveImageLayers({
        mainSrc: 'https://cdn.greypan.com/a.webp',
        cachedSrc: 'https://cdn.greypan.com/a.webp',
        fitSrc: 'https://cdn.greypan.com/cdn-cgi/image/width=800,quality=95,format=webp/a.webp',
        fitWidth: 800
      })
    ).toEqual({
      cachedSrc: null,
      fitSrc: 'https://cdn.greypan.com/cdn-cgi/image/width=800,quality=95,format=webp/a.webp',
      mainSrc: 'https://cdn.greypan.com/a.webp'
    })

    expect(
      resolveProgressiveImageLayers({
        mainSrc: '/resource-media/s1',
        cachedSrc: '/resource-thumbnail/s1?size=160',
        cachedWidth: 160,
        fitSrc: '/resource-thumbnail/s1?size=640',
        fitWidth: 640,
        fitFailed: true
      })
    ).toEqual({
      cachedSrc: '/resource-thumbnail/s1?size=160',
      fitSrc: null,
      mainSrc: '/resource-media/s1'
    })
  })
})
