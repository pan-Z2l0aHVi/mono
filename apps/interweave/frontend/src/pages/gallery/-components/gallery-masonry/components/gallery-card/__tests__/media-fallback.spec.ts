import { lucideFilm, tablerMovieOff } from '@greypan/web-ui/icons'
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import type { ResourceSourceView, ResourceView } from '@/stores/library'
import { bumpThumbnailVersion, isThumbnailKnownFailed, resetThumbnailState } from '@/utils/library/thumbnail-state'

import { ResourceKind } from '../../../../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import GalleryCard from '../index.vue'

function makeResource(kind: ResourceKind, sourceOverrides: Partial<ResourceSourceView> = {}): ResourceView {
  const source: ResourceSourceView = {
    id: 'src-1',
    type: 'url',
    location: 'https://cdn.example.com/photo.jpg',
    available: true,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: null,
    thumbnailUrl: '/resource-thumbnail/src-1',
    metadata: null,
    width: 800,
    height: 600,
    durationMs: 0,
    ...sourceOverrides
  }
  return {
    id: 'res-1',
    title: 'Remote Media',
    kind,
    sizeBytes: null,
    note: '',
    available: true,
    createdAt: 1,
    updatedAt: 1,
    preferred: source,
    sources: [source],
    tags: [],
    tagNames: []
  }
}

function mountCard(resource: ResourceView, cardSize: 'small' | 'medium' | 'large' = 'medium') {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({
    render: () =>
      h(GalleryCard, {
        resource,
        cardSize,
        selectionMode: false,
        checked: false,
        hoverVideoActive: false,
        audioPlaying: false,
        audioActive: false,
        audioProgress: 0
      })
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

describe('GalleryCard：远程图像与视频链接封面兜底', () => {
  beforeEach(() => {
    resetThumbnailState()
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('远程图像链接的后端缩略图 404 时，应回退到原图 URL 并携带 referrerpolicy="no-referrer"', async () => {
    const resource = makeResource(ResourceKind.ResourceKindImage, {
      id: 'img-url-1',
      type: 'url',
      location: 'https://cdn.example.com/photo.jpg',
      thumbnailUrl: '/resource-thumbnail/img-url-1'
    })
    const mounted = mountCard(resource, 'medium')
    try {
      const initialImg = mounted.host.querySelector('img')
      expect(initialImg?.getAttribute('src')).toBe('/resource-thumbnail/img-url-1')

      initialImg!.dispatchEvent(new Event('error'))
      await nextTick()

      const fallbackImg = mounted.host.querySelector('img')
      expect(fallbackImg).not.toBeNull()
      expect(fallbackImg?.getAttribute('src')).toBe('https://cdn.example.com/photo.jpg')
      expect(fallbackImg?.getAttribute('referrerpolicy')).toBe('no-referrer')
    } finally {
      mounted.unmount()
    }
  })

  it('远程视频链接的后端缩略图 404 时，直接回退静态视频图标并记录短 TTL 失败态，虚拟滚动复挂不重复请求，回填后切回 <img>', async () => {
    const resource = makeResource(ResourceKind.ResourceKindVideo, {
      id: 'vid-url-1',
      type: 'url',
      location: 'https://cdn.example.com/clip.mp4',
      thumbnailUrl: '/resource-thumbnail/vid-url-1'
    })
    const mounted = mountCard(resource, 'medium')
    try {
      const initialImg = mounted.host.querySelector('img')
      expect(initialImg?.getAttribute('src')).toBe('/resource-thumbnail/vid-url-1')

      initialImg!.dispatchEvent(new Event('error'))
      await nextTick()

      expect(mounted.host.querySelector('img')).toBeNull()
      expect(mounted.host.querySelector('video')).toBeNull()
      expect(mounted.host.querySelector('web-ui-icon')).not.toBeNull()
      expect(isThumbnailKnownFailed('vid-url-1', 'https://cdn.example.com/clip.mp4')).toBe(true)
    } finally {
      mounted.unmount()
    }

    // 20s TTL 内虚拟滚动复挂：直接跳过后端 <img> 请求并展示静态图标
    const remounted = mountCard(resource, 'medium')
    try {
      expect(remounted.host.querySelector('img')).toBeNull()
      expect(remounted.host.querySelector('video')).toBeNull()
      expect(remounted.host.querySelector('web-ui-icon')).not.toBeNull()

      // PreviewDrawer 机会性回填或手动刷新递增版本号：清除失败态并切回 <img>
      bumpThumbnailVersion('vid-url-1')
      await nextTick()

      const reloadedImg = remounted.host.querySelector('img')
      expect(reloadedImg?.getAttribute('src')).toBe('/resource-thumbnail/vid-url-1?v=1')
      expect(remounted.host.querySelector('video')).toBeNull()
    } finally {
      remounted.unmount()
    }
  })
})

describe('GalleryCard：加载态、胶囊常驻、视频加载态时长与无闪烁换档', () => {
  beforeEach(() => {
    resetThumbnailState()
  })

  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('缩略图加载延迟触发时应展示居中 web-ui-spinner', async () => {
    vi.useFakeTimers()
    const resource = makeResource(ResourceKind.ResourceKindImage, {
      id: 'img-loading-1',
      thumbnailUrl: '/resource-thumbnail/img-loading-1'
    })
    const mounted = mountCard(resource, 'medium')
    try {
      vi.advanceTimersByTime(300)
      await nextTick()
      const skeleton = mounted.host.querySelector('[data-thumbnail-loading]')
      expect(skeleton).not.toBeNull()
      expect(skeleton?.className).not.toContain('animate-pulse')
      expect(skeleton?.querySelector('.animate-pulse')).not.toBeNull()
      expect(skeleton?.querySelector('web-ui-spinner')).not.toBeNull()
      expect(skeleton?.querySelector('.animate-pulse web-ui-spinner')).toBeNull()
    } finally {
      mounted.unmount()
    }
  })

  it('首次展示完成后缩略图切换档位应关闭淡入过渡，避免露出灰底闪烁', async () => {
    const resource = makeResource(ResourceKind.ResourceKindImage, {
      id: 'img-tier-1',
      thumbnailUrl: '/resource-thumbnail/img-tier-1'
    })
    const mounted = mountCard(resource, 'medium')
    try {
      const img = mounted.host.querySelector('img')!
      expect(img.className).not.toContain('!transition-none')
      img.dispatchEvent(new Event('load'))
      await nextTick()
      expect(img.className).toContain('!transition-none')
    } finally {
      mounted.unmount()
    }
  })

  it('视频悬停加载中右上角仅展示总时长，开始播放后再展示 当前时间 / 总时长', async () => {
    const resource = makeResource(ResourceKind.ResourceKindVideo, {
      id: 'vid-badge-1',
      type: 'file',
      location: '/tmp/sample.mp4',
      mediaUrl: '/resource-media/vid-badge-1',
      thumbnailUrl: '/resource-thumbnail/vid-badge-1',
      durationMs: 5000
    })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () =>
        h(GalleryCard, {
          resource,
          cardSize: 'medium',
          selectionMode: false,
          checked: false,
          hoverVideoActive: true,
          audioPlaying: false,
          audioActive: false,
          audioProgress: 0
        })
    })
    app.mount(host)
    try {
      await nextTick()
      expect(host.textContent).toContain('00:05')
      expect(host.textContent).not.toContain('00:00 / 00:05')

      const video = host.querySelector('video')!
      video.dispatchEvent(new Event('playing'))
      await nextTick()
      expect(host.textContent).toContain('00:00 / 00:05')
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('图像分辨率与音频时长徽章均常驻、使用等宽字体，标题为 14px 且下划线为 300ms 非线性过渡', async () => {
    const imgRes = makeResource(ResourceKind.ResourceKindImage, {
      id: 'img-pill-1',
      width: 1920,
      height: 1080
    })
    const imgMounted = mountCard(imgRes, 'medium')
    try {
      const pill = imgMounted.host.querySelector('[data-image-resolution-badge]')
      expect(pill).not.toBeNull()
      expect(pill?.tagName).toBe('SPAN')
      expect(pill?.className).toContain('font-mono')
      expect(pill?.className).not.toContain('opacity-0')
      expect(pill?.className).not.toContain('group-hover:opacity-100')
      expect(pill?.className).not.toContain('group-focus-within:opacity-100')
      expect(imgMounted.host.querySelectorAll('web-ui-theme').length).toBe(0)

      const title = imgMounted.host.querySelector('p')
      expect(title?.className).toContain('text-sm')
      const underline = imgMounted.host.querySelector('[data-gallery-focus-underline]')
      expect(underline?.className.split(/\s+/)).toContain('inline')
      expect(underline?.className).toContain('transition-[background-size]')
      expect(underline?.className).toContain('duration-300')
      expect(underline?.className).toContain('ease-[cubic-bezier(0.22,1,0.36,1)]')
      expect(underline?.className).toContain('bg-right-bottom')
      expect(underline?.className).toContain('bg-left-bottom')
      expect(underline?.className).toContain('bg-[length:0%_4px]')
      expect(underline?.className).toContain('motion-reduce:transition-none')
    } finally {
      imgMounted.unmount()
    }

    const audioRes = makeResource(ResourceKind.ResourceKindAudio, {
      id: 'audio-pill-1',
      durationMs: 120000
    })
    const audioMounted = mountCard(audioRes, 'medium')
    try {
      const pill = audioMounted.host.querySelector('[data-audio-time-badge]')
      expect(pill).not.toBeNull()
      expect(pill?.tagName).toBe('SPAN')
      expect(pill?.className).toContain('font-mono')
      expect(pill?.className).not.toContain('opacity-0')
      expect(pill?.className).not.toContain('transition-opacity')
      expect(audioMounted.host.querySelectorAll('web-ui-theme').length).toBe(0)
    } finally {
      audioMounted.unmount()
    }
  })

  it('视频卡片不可用或悬停播放失败时切换为 tablerMovieOff，非解码错误派发 mediaPlaybackError，且回退图标尺寸与音乐卡片一致并随档位递增', async () => {
    const iconProp = (host: HTMLElement) =>
      host.querySelector<HTMLElement & { icon?: unknown; size?: number }>('[data-gallery-fallback-icon]')

    // 1. 可用无缩略图视频保持 lucideFilm，不可用视频展示 tablerMovieOff
    const okVideo = makeResource(ResourceKind.ResourceKindVideo, {
      id: 'vid-ok-no-thumb',
      thumbnailUrl: null
    })
    const okMounted = mountCard(okVideo, 'medium')
    try {
      expect(iconProp(okMounted.host)?.icon).toEqual(lucideFilm)
    } finally {
      okMounted.unmount()
    }

    const deadVideo: ResourceView = {
      ...makeResource(ResourceKind.ResourceKindVideo, {
        id: 'vid-dead-no-thumb',
        available: false,
        thumbnailUrl: null
      }),
      available: false
    }
    const deadMounted = mountCard(deadVideo, 'medium')
    try {
      expect(iconProp(deadMounted.host)?.icon).toEqual(tablerMovieOff)
    } finally {
      deadMounted.unmount()
    }

    // 2. 悬停视频播放触发非解码错误：切换 tablerMovieOff，上报 mediaPlaybackError + hoverLeave
    const playbackErrors: ResourceView[] = []
    const hoverLeaves: string[] = []
    const hoverVideo = makeResource(ResourceKind.ResourceKindVideo, {
      id: 'vid-hover-fail',
      location: 'https://cdn.example.com/404.mp4',
      thumbnailUrl: null
    })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () =>
        h(GalleryCard, {
          resource: hoverVideo,
          cardSize: 'medium',
          selectionMode: false,
          checked: false,
          hoverVideoActive: true,
          audioPlaying: false,
          audioActive: false,
          audioProgress: 0,
          onMediaPlaybackError: (res: ResourceView) => playbackErrors.push(res),
          onHoverLeave: (id: string) => hoverLeaves.push(id)
        })
    })
    app.mount(host)
    try {
      await nextTick()
      const video = host.querySelector('video')!
      expect(video).not.toBeNull()
      video.dispatchEvent(new Event('error'))
      await nextTick()

      expect(iconProp(host)?.icon).toEqual(tablerMovieOff)
      expect(playbackErrors).toHaveLength(1)
      expect(hoverLeaves).toContain(hoverVideo.id)
      expect(host.querySelector('video')).toBeNull()
    } finally {
      app.unmount()
      host.remove()
    }

    // 2b. 悬停视频触发纯解码错误（MEDIA_ERR_DECODE=3）：本地切换 tablerMovieOff，但不派发 mediaPlaybackError
    const decodeErrors: ResourceView[] = []
    const decodeHost = document.createElement('div')
    document.body.append(decodeHost)
    const decodeApp = createApp({
      render: () =>
        h(GalleryCard, {
          resource: makeResource(ResourceKind.ResourceKindVideo, {
            id: 'vid-decode-fail',
            location: 'https://cdn.example.com/hevc.mp4',
            thumbnailUrl: null
          }),
          cardSize: 'medium',
          selectionMode: false,
          checked: false,
          hoverVideoActive: true,
          audioPlaying: false,
          audioActive: false,
          audioProgress: 0,
          onMediaPlaybackError: (res: ResourceView) => decodeErrors.push(res)
        })
    })
    decodeApp.mount(decodeHost)
    try {
      await nextTick()
      const video = decodeHost.querySelector('video')!
      Object.defineProperty(video, 'error', { value: { code: 3 }, configurable: true })
      video.dispatchEvent(new Event('error'))
      await nextTick()

      expect(iconProp(decodeHost)?.icon).toEqual(tablerMovieOff)
      expect(decodeErrors).toHaveLength(0)
    } finally {
      decodeApp.unmount()
      decodeHost.remove()
    }

    // 3. 回退图标尺寸与音乐卡片在各档位严格一致，且满足 small < medium < large（不硬编码像素值）
    const sizes = ['small', 'medium', 'large'] as const
    const observedBySize: Record<(typeof sizes)[number], number> = { small: 0, medium: 0, large: 0 }
    for (const cardSize of sizes) {
      const audioMounted = mountCard(
        makeResource(ResourceKind.ResourceKindAudio, { id: `a-${cardSize}`, thumbnailUrl: null }),
        cardSize
      )
      const videoMounted = mountCard(
        makeResource(ResourceKind.ResourceKindVideo, { id: `v-${cardSize}`, thumbnailUrl: null }),
        cardSize
      )
      const imageMounted = mountCard(
        {
          ...makeResource(ResourceKind.ResourceKindImage, {
            id: `i-${cardSize}`,
            available: false,
            thumbnailUrl: null,
            location: ''
          }),
          available: false
        },
        cardSize
      )
      try {
        const audioSize = iconProp(audioMounted.host)?.size ?? 0
        const videoSize = iconProp(videoMounted.host)?.size ?? 0
        const imageSize = iconProp(imageMounted.host)?.size ?? 0
        expect(audioSize).toBeGreaterThan(0)
        expect(videoSize).toBe(audioSize)
        expect(imageSize).toBe(audioSize)
        observedBySize[cardSize] = videoSize
      } finally {
        audioMounted.unmount()
        videoMounted.unmount()
        imageMounted.unmount()
      }
    }
    expect(observedBySize.small).toBeLessThan(observedBySize.medium)
    expect(observedBySize.medium).toBeLessThan(observedBySize.large)
  })
})
