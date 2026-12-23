// @vitest-environment jsdom
import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import type { ResourceSourceView, ResourceView } from '@/stores/library'
import {
  getThumbnailVersion,
  isThumbnailBackfillAttempted,
  isThumbnailKnownCached,
  resetThumbnailState
} from '@/utils/library/thumbnail-state'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import PreviewDrawer from '../index.vue'

function makeVideoResource(overrides: Partial<ResourceSourceView> = {}): ResourceView {
  const source: ResourceSourceView = {
    id: 'src-remote-vid',
    type: 'url',
    location: 'https://cdn.example.com/clip.mp4',
    available: true,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: null,
    thumbnailUrl: '/resource-thumbnail/src-remote-vid',
    metadata: null,
    ...overrides
  }
  return {
    id: 'res-vid-1',
    title: 'Demo Video',
    kind: ResourceKind.ResourceKindVideo,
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

function flushMicrotasks() {
  return new Promise(resolve => setTimeout(resolve, 0))
}

function stubCanvas(options: { pixelValue?: number; throwSecurityError?: boolean } = {}) {
  const origCreate = document.createElement.bind(document)
  return vi.spyOn(document, 'createElement').mockImplementation(((tag: string, opts?: ElementCreationOptions) => {
    const el = origCreate(tag, opts)
    if (tag.toLowerCase() === 'canvas') {
      const canvas = el as HTMLCanvasElement
      vi.spyOn(canvas, 'getContext').mockReturnValue(
        fromAny<CanvasRenderingContext2D, unknown>({
          drawImage: () => {
            if (options.throwSecurityError) {
              throw new DOMException('Tainted canvas', 'SecurityError')
            }
          },
          getImageData: () => {
            if (options.throwSecurityError) {
              throw new DOMException('Tainted canvas', 'SecurityError')
            }
            const v = options.pixelValue ?? 120
            return fromAny<ImageData, unknown>({ data: new Uint8ClampedArray([v, v, v, 255, v, v, v, 255]) })
          }
        })
      )
      canvas.toBlob = cb => cb(new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }))
    }
    return el
  }) as typeof document.createElement)
}

describe('PreviewDrawer：视频首帧机会性捕获与回填', () => {
  beforeEach(() => {
    resetThumbnailState()
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('HEAD 返回 200 时跳过捕获，且 <video> 绝不强加 crossorigin="anonymous"', async () => {
    const fetchSpy = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    const saveThumbnail = vi.fn<(thumbnailUrl: string, jpeg: Blob) => Promise<boolean>>(async () => true)

    const host = document.createElement('div')
    document.body.append(host)
    const resource = makeVideoResource()
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: true,
          resource,
          mobile: false,
          openExternal: async () => {},
          saveThumbnail
        })
    })
    app.mount(host)
    try {
      await nextTick()
      await flushMicrotasks()

      const video = host.querySelector('video')
      expect(video).not.toBeNull()
      expect(video?.hasAttribute('crossorigin')).toBe(false)
      expect(fetchSpy).toHaveBeenCalledWith(
        '/resource-thumbnail/src-remote-vid',
        expect.objectContaining({ method: 'HEAD' })
      )
      expect(isThumbnailKnownCached(resource.preferred!.id, resource.preferred!.location)).toBe(true)
      expect(saveThumbnail).not.toHaveBeenCalled()
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('HEAD 返回 404 且 loadeddata 到达后自动捕获非黑帧并回填，204 后递增缩略图版本号', async () => {
    stubCanvas({ pixelValue: 160 })
    const fetchSpy = vi.fn<typeof fetch>(async () => new Response(null, { status: 404 }))
    vi.stubGlobal('fetch', fetchSpy)
    const saveThumbnail = vi.fn<(thumbnailUrl: string, jpeg: Blob) => Promise<boolean>>(async () => true)

    const host = document.createElement('div')
    document.body.append(host)
    const resource = makeVideoResource()
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: true,
          resource,
          mobile: false,
          openExternal: async () => {},
          saveThumbnail
        })
    })
    app.mount(host)
    try {
      await nextTick()
      await flushMicrotasks()

      const video = host.querySelector<HTMLVideoElement>('video')!
      Object.defineProperty(video, 'readyState', { value: 2, configurable: true })
      Object.defineProperty(video, 'videoWidth', { value: 640, configurable: true })
      Object.defineProperty(video, 'videoHeight', { value: 360, configurable: true })
      video.dispatchEvent(new Event('loadeddata'))
      await flushMicrotasks()

      expect(saveThumbnail).toHaveBeenCalledTimes(1)
      expect(saveThumbnail).toHaveBeenCalledWith('/resource-thumbnail/src-remote-vid', expect.any(Blob))
      expect(getThumbnailVersion('src-remote-vid')).toBe(1)
      expect(isThumbnailKnownCached('src-remote-vid', resource.preferred!.location)).toBe(true)
      expect(isThumbnailBackfillAttempted('src-remote-vid', resource.preferred!.location)).toBe(true)
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('跨域视频触发 canvas SecurityError 时静默放弃并标记终态，不影响播放', async () => {
    stubCanvas({ throwSecurityError: true })
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response(null, { status: 404 }))
    )
    const saveThumbnail = vi.fn<(thumbnailUrl: string, jpeg: Blob) => Promise<boolean>>(async () => true)

    const host = document.createElement('div')
    document.body.append(host)
    const resource = makeVideoResource()
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: true,
          resource,
          mobile: false,
          openExternal: async () => {},
          saveThumbnail
        })
    })
    app.mount(host)
    try {
      await nextTick()
      await flushMicrotasks()

      const video = host.querySelector<HTMLVideoElement>('video')!
      Object.defineProperty(video, 'readyState', { value: 2, configurable: true })
      Object.defineProperty(video, 'videoWidth', { value: 640, configurable: true })
      Object.defineProperty(video, 'videoHeight', { value: 360, configurable: true })
      video.dispatchEvent(new Event('loadeddata'))
      await flushMicrotasks()

      expect(saveThumbnail).not.toHaveBeenCalled()
      expect(getThumbnailVersion('src-remote-vid')).toBe(0)
      expect(isThumbnailBackfillAttempted('src-remote-vid', resource.preferred!.location)).toBe(true)
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('Cloudflare Images 缩略图只读，不执行 HEAD 或 POST 回填', async () => {
    const fetchSpy = vi.fn<typeof fetch>(async () => new Response(null, { status: 404 }))
    vi.stubGlobal('fetch', fetchSpy)
    const saveThumbnail = vi.fn<(thumbnailUrl: string, jpeg: Blob) => Promise<boolean>>(async () => true)
    const resource = makeVideoResource({
      thumbnailUrl:
        'https://cdn.greypan.com/cdn-cgi/image/width=800,quality=95,format=webp/interweave/samples/video.webp'
    })

    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: true,
          resource,
          mobile: false,
          openExternal: async () => {},
          saveThumbnail
        })
    })
    app.mount(host)
    try {
      await nextTick()
      await flushMicrotasks()
      expect(host.querySelector('video')).not.toBeNull()
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(saveThumbnail).not.toHaveBeenCalled()
      expect(isThumbnailKnownCached('src-remote-vid', resource.preferred!.location)).toBe(false)
      expect(isThumbnailBackfillAttempted('src-remote-vid', resource.preferred!.location)).toBe(false)
    } finally {
      app.unmount()
      host.remove()
    }
  })
})
