// @vitest-environment jsdom
import { cooliconsBoxOffRound } from '@greypan/icons/coolicons'
import { fluentMusicNoteOff220Regular } from '@greypan/icons/fluent'
import { hugeiconsFileNotFound, hugeiconsLicenseNo, hugeiconsNoInternet } from '@greypan/icons/hugeicons'
import { tablerMovieOff } from '@greypan/icons/tabler'
import { vadivamImageOff } from '@greypan/icons/vadivam'
import type { WebUiIcon } from '@greypan/web-ui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import { query } from '@/__tests__/test-utils'
import type { ResourceSourceView } from '@/stores/library'
import {
  bumpThumbnailVersion,
  isThumbnailKnownCached,
  isThumbnailKnownFailed,
  resetThumbnailState
} from '@/utils/library/thumbnail-state'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import ResourceThumbnail from '../index.vue'

function fileSource(overrides: Partial<ResourceSourceView> = {}): ResourceSourceView {
  return {
    id: 'src-1',
    type: 'file',
    location: '/tmp/clip.mp4',
    available: true,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: '/resource-media/src-1',
    thumbnailUrl: '/resource-thumbnail/src-1',
    metadata: null,
    ...overrides
  }
}

function mountThumbnail(props: InstanceType<typeof ResourceThumbnail>['$props']) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({
    render: () => h(ResourceThumbnail, props)
  })
  app.mount(host)
  return {
    host,
    unmount() {
      app.unmount()
      host.remove()
    }
  }
}

describe('ResourceThumbnail（纯后端缩略图架构）', () => {
  beforeEach(() => {
    resetThumbnailState()
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('视频缩略图仅走后端 <img>，404 时直接退回占位图标且绝不创建 <video>', async () => {
    const createElementSpy = vi.spyOn(document, 'createElement')
    const source = fileSource({ id: 'vid-1', location: '/tmp/demo.mp4', thumbnailUrl: '/resource-thumbnail/vid-1' })
    const mounted = mountThumbnail({
      kind: ResourceKind.ResourceKindVideo,
      source,
      mediaUrl: source.mediaUrl,
      thumbnailUrl: source.thumbnailUrl
    })
    try {
      const img = mounted.host.querySelector('img')
      expect(img?.getAttribute('src')).toBe('/resource-thumbnail/vid-1?size=80')
      expect(img?.getAttribute('loading')).toBe('lazy')

      expect(img).toBeTruthy()
      img!.dispatchEvent(new Event('error'))
      await nextTick()

      expect(mounted.host.querySelector('img')).toBeNull()
      expect(mounted.host.querySelector('video')).toBeNull()
      expect(mounted.host.querySelector('web-ui-icon')).not.toBeNull()
      const videoCalls = createElementSpy.mock.calls.filter(([tag]) => String(tag).toLowerCase() === 'video')
      expect(videoCalls).toHaveLength(0)
    } finally {
      mounted.unmount()
    }
  })

  it('后端缩略图加载成功后标记 knownCached，且支持 URL 视频缩略图与版本号穿透刷新', async () => {
    const source = fileSource({
      id: 'url-vid-1',
      type: 'url',
      location: 'https://example.com/movie.mp4',
      mediaUrl: null,
      thumbnailUrl: '/resource-thumbnail/url-vid-1'
    })
    const mounted = mountThumbnail({
      kind: ResourceKind.ResourceKindVideo,
      source,
      mediaUrl: null,
      thumbnailUrl: source.thumbnailUrl
    })
    try {
      const img = mounted.host.querySelector('img')
      expect(img?.getAttribute('src')).toBe('/resource-thumbnail/url-vid-1?size=80')

      // 模拟初次 404 回退到图标。
      expect(img).toBeTruthy()
      img!.dispatchEvent(new Event('error'))
      await nextTick()
      expect(mounted.host.querySelector('img')).toBeNull()

      // URL 视频 404 时直接回退静态视频图标，绝不在列表层挂载 <video>，并记入短 TTL 失败缓存。
      expect(mounted.host.querySelector('video')).toBeNull()
      expect(mounted.host.querySelector('web-ui-icon')).not.toBeNull()
      expect(isThumbnailKnownFailed(source.id, source.location)).toBe(true)

      // PreviewDrawer 机会性回填 204 后递增版本：自动清除失败缓存并附带 ?v=1 重拉。
      bumpThumbnailVersion(source.id)
      await nextTick()
      expect(isThumbnailKnownFailed(source.id, source.location)).toBe(false)

      const reloaded = mounted.host.querySelector('img')
      expect(reloaded?.getAttribute('src')).toBe('/resource-thumbnail/url-vid-1?size=80&v=1')
      expect(reloaded).toBeTruthy()
      reloaded!.dispatchEvent(new Event('load'))
      await nextTick()
      expect(isThumbnailKnownCached(source.id, source.location)).toBe(true)
    } finally {
      mounted.unmount()
    }
  })

  it('图片缩略图 404 时回退纯 <img> 展示（不加 crossorigin，不做列表层 canvas 回填）', async () => {
    const source = fileSource({
      id: 'img-svg',
      location: '/tmp/photo.webp',
      mediaUrl: '/resource-media/img-webp',
      thumbnailUrl: '/resource-thumbnail/img-webp'
    })
    const mounted = mountThumbnail({
      kind: ResourceKind.ResourceKindImage,
      source,
      mediaUrl: source.mediaUrl,
      thumbnailUrl: source.thumbnailUrl
    })
    try {
      const thumbImg = mounted.host.querySelector('img')
      expect(thumbImg?.getAttribute('src')).toBe('/resource-thumbnail/img-webp?size=80')
      expect(thumbImg).toBeTruthy()
      thumbImg!.dispatchEvent(new Event('error'))
      await nextTick()

      const fallbackImg = mounted.host.querySelector('img')
      expect(fallbackImg?.getAttribute('src')).toBe('/resource-media/img-webp')
      expect(fallbackImg?.hasAttribute('crossorigin')).toBe(false)
      expect(fallbackImg?.getAttribute('loading')).toBe('lazy')
    } finally {
      mounted.unmount()
    }
  })

  it('跨源本地媒体服务的后端缩略图自动设置 crossorigin="anonymous"', () => {
    const source = fileSource({
      id: 'win-vid',
      thumbnailUrl: 'http://127.0.0.1:45678/s/token/resource-thumbnail/win-vid'
    })
    const mounted = mountThumbnail({
      kind: ResourceKind.ResourceKindVideo,
      source,
      mediaUrl: null,
      thumbnailUrl: source.thumbnailUrl
    })
    try {
      const img = mounted.host.querySelector('img')
      expect(img?.getAttribute('crossorigin')).toBe('anonymous')
    } finally {
      mounted.unmount()
    }
  })

  it('所有资源类型与来源在失效时（列表缩略图与详情抽屉）均展示显式 no-* 不可用回退图标', async () => {
    const expectedFileIcons: Partial<Record<ResourceKind, unknown>> = {
      [ResourceKind.ResourceKindImage]: vadivamImageOff,
      [ResourceKind.ResourceKindVideo]: tablerMovieOff,
      [ResourceKind.ResourceKindAudio]: fluentMusicNoteOff220Regular,
      [ResourceKind.ResourceKindDocument]: hugeiconsLicenseNo,
      [ResourceKind.ResourceKindArchive]: cooliconsBoxOffRound,
      [ResourceKind.ResourceKindWeb]: hugeiconsNoInternet,
      [ResourceKind.ResourceKindJSON]: hugeiconsFileNotFound,
      [ResourceKind.ResourceKindFile]: hugeiconsFileNotFound
    }
    for (const [kind, expected] of Object.entries(expectedFileIcons) as [ResourceKind, unknown][]) {
      for (const sourceType of ['file', 'url'] as const) {
        for (const detail of [false, true]) {
          const source = fileSource({
            id: `${kind}-${sourceType}-${detail}`,
            type: sourceType,
            location: sourceType === 'url' ? 'https://example.com/missing' : '/missing/item',
            available: false,
            mediaUrl: null,
            thumbnailUrl: null
          })
          const mounted = mountThumbnail({
            kind,
            detail,
            unavailable: true,
            source,
            mediaUrl: null,
            thumbnailUrl: null
          })
          try {
            const pendingImg = mounted.host.querySelector('img')
            if (pendingImg) {
              pendingImg.dispatchEvent(new Event('error'))
              await nextTick()
            }
            const iconEl = mounted.host.querySelector<WebUiIcon>('div > div > web-ui-icon')
            expect(iconEl).not.toBeNull()
            expect(iconEl?.icon).toBe(expected)
          } finally {
            mounted.unmount()
          }
        }
      }
    }
  })

  it('仅 source.available 为 false 且未传 unavailable 时，列表与详情仍展示 no-* 不可用回退图标', () => {
    for (const detail of [false, true]) {
      const source = fileSource({
        id: `source-only-unavailable-${detail}`,
        type: 'file',
        location: '/missing/image.png',
        available: false,
        mediaUrl: null,
        thumbnailUrl: null
      })
      const mounted = mountThumbnail({
        kind: ResourceKind.ResourceKindImage,
        detail,
        unavailable: false,
        source,
        mediaUrl: null,
        thumbnailUrl: null
      })
      try {
        const iconEl = mounted.host.querySelector('web-ui-icon')
        expect(iconEl).not.toBeNull()
        expect(iconEl?.icon).toBe(vadivamImageOff)
      } finally {
        mounted.unmount()
      }
    }
  })

  it('缩略图与 favicon 在 250ms 内加载时不闪烁 fallback icon 或 loading，超时后才同时显示', async () => {
    vi.useFakeTimers()
    try {
      // 1. 250ms 内完成加载：全程不出现 fallback icon 和 spinner
      const fastSource = fileSource({ id: 'fast-thumb', thumbnailUrl: '/resource-thumbnail/fast-thumb' })
      const fastMounted = mountThumbnail({
        kind: ResourceKind.ResourceKindImage,
        source: fastSource,
        mediaUrl: fastSource.mediaUrl,
        thumbnailUrl: fastSource.thumbnailUrl
      })
      try {
        expect(fastMounted.host.querySelector('web-ui-icon')).toBeNull()
        expect(fastMounted.host.querySelector('[data-thumbnail-spinner]')).toBeNull()

        vi.advanceTimersByTime(150)
        await nextTick()
        expect(fastMounted.host.querySelector('web-ui-icon')).toBeNull()
        expect(fastMounted.host.querySelector('[data-thumbnail-spinner]')).toBeNull()

        query(fastMounted.host, 'img').dispatchEvent(new Event('load'))
        await nextTick()
        expect(fastMounted.host.querySelector('web-ui-icon')).toBeNull()
        expect(fastMounted.host.querySelector('[data-thumbnail-spinner]')).toBeNull()
      } finally {
        fastMounted.unmount()
      }

      // 2. 超过 250ms 仍未完成加载：同时显露降暗 fallback icon 与 spinner
      const slowSource = fileSource({ id: 'slow-thumb', thumbnailUrl: '/resource-thumbnail/slow-thumb' })
      const slowMounted = mountThumbnail({
        kind: ResourceKind.ResourceKindVideo,
        source: slowSource,
        mediaUrl: null,
        thumbnailUrl: slowSource.thumbnailUrl
      })
      try {
        expect(slowMounted.host.querySelector('web-ui-icon')).toBeNull()
        expect(slowMounted.host.querySelector('[data-thumbnail-spinner]')).toBeNull()

        vi.advanceTimersByTime(250)
        await nextTick()
        expect(slowMounted.host.querySelector('web-ui-icon')).not.toBeNull()
        expect(slowMounted.host.querySelector('[data-thumbnail-spinner]')).not.toBeNull()

        query(slowMounted.host, 'img').dispatchEvent(new Event('load'))
        await nextTick()
        expect(slowMounted.host.querySelector('web-ui-icon')).toBeNull()
        expect(slowMounted.host.querySelector('[data-thumbnail-spinner]')).toBeNull()
      } finally {
        slowMounted.unmount()
      }

      // 3. url 来源带 favicon：250ms 内不先闪网页图标
      const urlSource = fileSource({
        id: 'url-favicon',
        type: 'url',
        location: 'https://example.com',
        mediaUrl: null,
        thumbnailUrl: null,
        metadata: {
          title: 'Example',
          siteName: 'Example',
          description: '',
          faviconUrl: 'https://example.com/favicon.ico'
        }
      })
      const urlMounted = mountThumbnail({
        kind: ResourceKind.ResourceKindWeb,
        source: urlSource,
        mediaUrl: null,
        thumbnailUrl: null
      })
      try {
        expect(urlMounted.host.querySelector('web-ui-icon')).toBeNull()
        expect(urlMounted.host.querySelector('[data-thumbnail-spinner]')).toBeNull()
        const faviconImg = urlMounted.host.querySelector('img')
        expect(faviconImg?.getAttribute('loading')).toBe('lazy')
        expect(faviconImg?.getAttribute('decoding')).toBe('async')
        expect(faviconImg).toBeTruthy()
        faviconImg!.dispatchEvent(new Event('load'))
        await nextTick()
        expect(urlMounted.host.querySelector('web-ui-icon')).toBeNull()
      } finally {
        urlMounted.unmount()
      }

      // 4. 非媒体资源（无图片/favicon）：0ms 立即展示类型图标
      const docMounted = mountThumbnail({
        kind: ResourceKind.ResourceKindDocument,
        source: fileSource({ id: 'doc', location: '/tmp/notes.md', mediaUrl: null, thumbnailUrl: null }),
        mediaUrl: null,
        thumbnailUrl: null
      })
      try {
        expect(docMounted.host.querySelector('web-ui-icon')).not.toBeNull()
        expect(docMounted.host.querySelector('[data-thumbnail-spinner]')).toBeNull()
      } finally {
        docMounted.unmount()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('音乐资源在列表与详情均优先加载封面缩略图，404 失败后回退音乐图标', async () => {
    for (const detail of [false, true]) {
      const audioSource = fileSource({
        id: `audio-src-${detail}`,
        location: '/tmp/track.mp3',
        mediaUrl: `/resource-media/audio-src-${detail}`,
        thumbnailUrl: `/resource-thumbnail/audio-src-${detail}`
      })
      const mounted = mountThumbnail({
        kind: ResourceKind.ResourceKindAudio,
        detail,
        source: audioSource,
        mediaUrl: audioSource.mediaUrl,
        thumbnailUrl: audioSource.thumbnailUrl
      })
      try {
        const img = mounted.host.querySelector('img')
        expect(img?.getAttribute('src')).toBe(`/resource-thumbnail/audio-src-${detail}?size=${detail ? 160 : 80}`)

        expect(img).toBeTruthy()
        img!.dispatchEvent(new Event('error'))
        await nextTick()

        expect(mounted.host.querySelector('img')).toBeNull()
        expect(mounted.host.querySelector('web-ui-icon')).not.toBeNull()
      } finally {
        mounted.unmount()
      }
    }
  })

  it('SVG 资源优先请求后端缩略图并在 404 时回退原图；高 DPR 或 hintSize 自动升档', async () => {
    const svgSource = fileSource({
      id: 'svg-1',
      location: '/tmp/vector.svg',
      mediaUrl: '/resource-media/svg-1',
      thumbnailUrl: '/resource-thumbnail/svg-1'
    })
    const svgMounted = mountThumbnail({
      kind: ResourceKind.ResourceKindImage,
      source: svgSource,
      mediaUrl: svgSource.mediaUrl,
      thumbnailUrl: svgSource.thumbnailUrl
    })
    try {
      const thumbImg = svgMounted.host.querySelector('img')
      expect(thumbImg?.getAttribute('src')).toBe('/resource-thumbnail/svg-1?size=80')
      thumbImg?.dispatchEvent(new Event('error'))
      await nextTick()
      expect(svgMounted.host.querySelector('img')?.getAttribute('src')).toBe('/resource-media/svg-1')
    } finally {
      svgMounted.unmount()
    }

    const origDpr = window.devicePixelRatio
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 })
    try {
      const hiSource = fileSource({
        id: 'hi-1',
        location: '/tmp/photo.jpg',
        mediaUrl: '/resource-media/hi-1',
        thumbnailUrl: '/resource-thumbnail/hi-1'
      })
      const hiMounted = mountThumbnail({
        kind: ResourceKind.ResourceKindImage,
        hintSize: 400,
        source: hiSource,
        mediaUrl: hiSource.mediaUrl,
        thumbnailUrl: hiSource.thumbnailUrl
      })
      try {
        // 400 * 2 = 800 -> 分桶 960
        expect(hiMounted.host.querySelector('img')?.getAttribute('src')).toBe('/resource-thumbnail/hi-1?size=960')
      } finally {
        hiMounted.unmount()
      }
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: origDpr })
    }
  })

  it('Cloudflare Images 缩略图按展示宽度乘 DPR 选档，横图 cover 放大绘制宽度，SVG 回原图地址', () => {
    const origDpr = window.devicePixelRatio
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 })
    try {
      const cfThumb = (file: string) =>
        `https://cdn.greypan.com/cdn-cgi/image/width=480,quality=95,format=webp/interweave/samples/${file}`
      const cfOriginal = (file: string) => `https://cdn.greypan.com/interweave/samples/${file}`

      const squareSource = fileSource({
        id: 'cf-square',
        location: '/tmp/photo.webp',
        mediaUrl: cfOriginal('photo.webp'),
        thumbnailUrl: cfThumb('photo.webp'),
        width: 800,
        height: 800
      })
      const square = mountThumbnail({
        kind: ResourceKind.ResourceKindImage,
        hintSize: 400,
        source: squareSource,
        mediaUrl: squareSource.mediaUrl,
        thumbnailUrl: squareSource.thumbnailUrl
      })
      try {
        expect(square.host.querySelector('img')?.getAttribute('src')).toBe(
          'https://cdn.greypan.com/cdn-cgi/image/width=800,quality=95,format=webp/interweave/samples/photo.webp'
        )
      } finally {
        square.unmount()
      }

      const wideSource = fileSource({
        id: 'cf-wide',
        location: '/tmp/wide.webp',
        mediaUrl: cfOriginal('wide.webp'),
        thumbnailUrl: cfThumb('wide.webp'),
        width: 1600,
        height: 800
      })
      const wide = mountThumbnail({
        kind: ResourceKind.ResourceKindImage,
        hintSize: 400,
        source: wideSource,
        mediaUrl: wideSource.mediaUrl,
        thumbnailUrl: wideSource.thumbnailUrl
      })
      try {
        expect(wide.host.querySelector('img')?.getAttribute('src')).toBe(
          'https://cdn.greypan.com/cdn-cgi/image/width=1600,quality=95,format=webp/interweave/samples/wide.webp'
        )
      } finally {
        wide.unmount()
      }

      const svgSource = fileSource({
        id: 'cf-svg',
        location: '/tmp/icon.svg',
        mediaUrl: cfOriginal('icon.svg'),
        thumbnailUrl: cfThumb('icon.svg')
      })
      const svg = mountThumbnail({
        kind: ResourceKind.ResourceKindImage,
        hintSize: 400,
        source: svgSource,
        mediaUrl: svgSource.mediaUrl,
        thumbnailUrl: svgSource.thumbnailUrl
      })
      try {
        expect(svg.host.querySelector('img')?.getAttribute('src')).toBe(
          'https://cdn.greypan.com/interweave/samples/icon.svg'
        )
      } finally {
        svg.unmount()
      }
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: origDpr })
    }
  })

  it('网页资源优先走后端 favicon 缩略图并在 404 时回退 metadata.faviconUrl', async () => {
    const webSource = fileSource({
      id: 'web-1',
      type: 'url',
      location: 'https://example.com/article',
      mediaUrl: null,
      thumbnailUrl: '/resource-thumbnail/web-1',
      metadata: {
        title: 'Example',
        siteName: 'Example',
        description: '',
        faviconUrl: 'https://example.com/fallback.png'
      }
    })
    const mounted = mountThumbnail({
      kind: ResourceKind.ResourceKindWeb,
      source: webSource,
      mediaUrl: null,
      thumbnailUrl: webSource.thumbnailUrl
    })
    try {
      const thumbImg = mounted.host.querySelector('img')
      expect(thumbImg?.getAttribute('src')).toBe('/resource-thumbnail/web-1?size=80')
      thumbImg?.dispatchEvent(new Event('error'))
      await nextTick()
      expect(mounted.host.querySelector('img')?.getAttribute('src')).toBe('https://example.com/fallback.png')
    } finally {
      mounted.unmount()
    }
  })

  it('图片兜底加载失败后回退图标保持满不透明度，缩略图与 favicon 就绪后切回中性底面', async () => {
    const imgSource = fileSource({
      id: 'img-fail-surface',
      location: '/tmp/broken.png',
      mediaUrl: '/resource-media/img-fail-surface',
      thumbnailUrl: null
    })
    const failed = mountThumbnail({
      kind: ResourceKind.ResourceKindImage,
      source: imgSource,
      mediaUrl: imgSource.mediaUrl,
      thumbnailUrl: null
    })
    try {
      const img = failed.host.querySelector('img')
      expect(img).toBeTruthy()
      img!.dispatchEvent(new Event('error'))
      await nextTick()

      const surface = failed.host.querySelector<HTMLElement>(':scope > div > div')
      const icon = failed.host.querySelector<HTMLElement>('web-ui-icon')
      expect(surface?.className).toContain('bg-[#2EB857]')
      expect(icon).toBeTruthy()
      expect(icon?.className).not.toContain('opacity-60')
    } finally {
      failed.unmount()
    }

    const webSource = fileSource({
      id: 'web-ready-surface',
      type: 'url',
      location: 'https://example.com',
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: {
        title: 'Example',
        siteName: 'Example',
        description: '',
        faviconUrl: 'https://example.com/favicon.ico'
      }
    })
    const ready = mountThumbnail({
      kind: ResourceKind.ResourceKindWeb,
      source: webSource,
      mediaUrl: null,
      thumbnailUrl: null
    })
    try {
      const surface = ready.host.querySelector<HTMLElement>(':scope > div > div')
      expect(surface?.className).toContain('bg-[#1FA2C4]')
      const faviconImg = ready.host.querySelector('img')
      expect(faviconImg).toBeTruthy()
      faviconImg!.dispatchEvent(new Event('load'))
      await nextTick()

      expect(surface?.className).not.toContain('bg-[#1FA2C4]')
      expect(surface?.className).toContain('bg-white')
    } finally {
      ready.unmount()
    }

    const thumbSource = fileSource({
      id: 'thumb-ready-surface',
      location: '/tmp/photo.png',
      mediaUrl: '/resource-media/thumb-ready-surface',
      thumbnailUrl: '/resource-thumbnail/thumb-ready-surface'
    })
    const thumbReady = mountThumbnail({
      kind: ResourceKind.ResourceKindImage,
      source: thumbSource,
      mediaUrl: thumbSource.mediaUrl,
      thumbnailUrl: thumbSource.thumbnailUrl
    })
    try {
      const surface = thumbReady.host.querySelector<HTMLElement>(':scope > div > div')
      expect(surface?.className).toContain('bg-[#2EB857]')
      const thumbImg = thumbReady.host.querySelector('img')
      expect(thumbImg).toBeTruthy()
      thumbImg!.dispatchEvent(new Event('load'))
      await nextTick()

      expect(surface?.className).not.toContain('bg-[#2EB857]')
      expect(surface?.className).toContain('bg-(--wui-color-state-layer-hover)')
    } finally {
      thumbReady.unmount()
    }
  })
})
