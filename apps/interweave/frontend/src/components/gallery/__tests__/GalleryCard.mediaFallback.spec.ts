// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import { bumpThumbnailVersion, isThumbnailKnownFailed, resetThumbnailState } from '@/components/library/thumbnailState'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import GalleryCard from '../GalleryCard.vue'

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
