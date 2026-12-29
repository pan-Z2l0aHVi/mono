import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope, ref } from 'vue'

import { recordLoadedThumbnail, resetThumbnailState } from '@/utils/library/thumbnail-state'

import { useProgressiveImage } from '../use-progressive-image'

function makeImg(naturalWidth: number, naturalHeight: number): HTMLImageElement {
  const el = document.createElement('img')
  Object.defineProperty(el, 'naturalWidth', { value: naturalWidth, configurable: true })
  Object.defineProperty(el, 'naturalHeight', { value: naturalHeight, configurable: true })
  return el
}

describe('useProgressiveImage', () => {
  afterEach(() => {
    resetThumbnailState()
    vi.restoreAllMocks()
  })

  it('复用已缓存小缩略图并仅在首个正宽度时锁定 fit URL，画廊大图不降级', () => {
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(1)

    const cfOriginal = 'https://cdn.greypan.com/interweave/samples/lake.webp'
    const cfBase = 'https://cdn.greypan.com/cdn-cgi/image/width=800,quality=95,format=webp/interweave/samples/lake.webp'
    const cfSmall =
      'https://cdn.greypan.com/cdn-cgi/image/width=160,quality=95,format=webp/interweave/samples/lake.webp'

    recordLoadedThumbnail('src-cf', cfOriginal, cfSmall, 160, 0)

    const targetWidth = ref(0)
    const scope = effectScope()
    const api = scope.run(() =>
      useProgressiveImage({
        src: cfOriginal,
        thumbnailSrc: cfBase,
        sourceId: 'src-cf',
        sourceLocation: cfOriginal,
        targetWidth
      })
    )!

    // 零宽度不锁定 fit
    expect(api.cachedSrc.value).toBe(cfSmall)
    expect(api.fitSrc.value).toBeNull()

    // 首个正宽度锁定 fit（800px -> cloudflare width tier >= 800）
    targetWidth.value = 720
    const firstFit = api.fitSrc.value
    expect(firstFit).not.toBeNull()
    expect(firstFit).not.toBe(cfSmall)

    // 后续拖拽/动画宽度变化不重算 fit
    targetWidth.value = 1400
    expect(api.fitSrc.value).toBe(firstFit)

    scope.stop()

    // 画廊已加载高档位（1200 >= 720）时直接复用，不额外拉 fit
    recordLoadedThumbnail(
      'src-cf-hi',
      cfOriginal,
      'https://cdn.greypan.com/cdn-cgi/image/width=1200,quality=95,format=webp/interweave/samples/lake.webp',
      1200,
      0
    )
    const scopeHi = effectScope()
    const apiHi = scopeHi.run(() =>
      useProgressiveImage({
        src: cfOriginal,
        thumbnailSrc: cfBase,
        sourceId: 'src-cf-hi',
        sourceLocation: cfOriginal,
        targetWidth: 720
      })
    )!
    expect(apiHi.fitSrc.value).toBeNull()
    scopeHi.stop()
  })

  it('effectiveNatural 遵循 main > sourceWidth/sourceHeight > fit > cached 并在 main load 后卸载前两层', () => {
    const onLoad = vi.fn<() => void>()
    const scope = effectScope()
    const api = scope.run(() =>
      useProgressiveImage({
        src: '/resource-media/s1',
        thumbnailSrc: '/resource-thumbnail/s1',
        sourceWidth: 4000,
        sourceHeight: 3000,
        targetWidth: 640,
        onLoad
      })
    )!

    api.onCachedLoad(makeImg(160, 240))
    expect(api.effectiveNatural.value).toEqual({ width: 4000, height: 3000 })

    // main 解码完成（例如 EXIF 旋转后的真实尺寸 3000x4000）覆盖元数据并卸载前两层
    api.onMainLoad(makeImg(3000, 4000))
    api.onMainLoad(makeImg(3000, 4000))
    expect(onLoad).toHaveBeenCalledTimes(1)
    expect(api.effectiveNatural.value).toEqual({ width: 3000, height: 4000 })
    expect(api.cachedSrc.value).toBeNull()
    expect(api.fitSrc.value).toBeNull()
    scope.stop()
  })
})
