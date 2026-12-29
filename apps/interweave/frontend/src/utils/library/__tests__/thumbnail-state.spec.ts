import { afterEach, describe, expect, it } from 'vite-plus/test'

import {
  THUMBNAIL_FAILED_MAX_ENTRIES,
  THUMBNAIL_FAILED_TTL_MS,
  bumpThumbnailVersion,
  bumpVideoThumbnailVersion,
  clearThumbnailStateForSource,
  getBestLoadedThumbnail,
  getThumbnailVersion,
  isThumbnailBackfillAttempted,
  isThumbnailKnownCached,
  isThumbnailKnownFailed,
  markThumbnailBackfillAttempted,
  markThumbnailKnownCached,
  markThumbnailKnownFailed,
  recordLoadedThumbnail,
  resetThumbnailState
} from '../thumbnail-state'

describe('thumbnailState knownFailedKeys', () => {
  afterEach(() => {
    resetThumbnailState()
  })

  it('在 20s TTL 内命中失败缓存，过期后自动失效', () => {
    const t0 = 1_000_000
    markThumbnailKnownFailed('src-1', 'https://cdn.example.com/a.mp4', t0)
    expect(isThumbnailKnownFailed('src-1', 'https://cdn.example.com/a.mp4', t0 + THUMBNAIL_FAILED_TTL_MS - 1)).toBe(
      true
    )
    expect(isThumbnailKnownFailed('src-1', 'https://cdn.example.com/a.mp4', t0 + THUMBNAIL_FAILED_TTL_MS)).toBe(false)
  })

  it('markThumbnailKnownCached、bumpThumbnailVersion、clearThumbnailStateForSource 与 online 事件均清除失败态', () => {
    const t0 = 2_000_000
    markThumbnailKnownFailed('src-a', 'https://cdn.example.com/a.mp4', t0)
    markThumbnailKnownCached('src-a', 'https://cdn.example.com/a.mp4')
    expect(isThumbnailKnownFailed('src-a', 'https://cdn.example.com/a.mp4', t0 + 1)).toBe(false)

    markThumbnailKnownFailed('src-b', 'https://cdn.example.com/b.mp4', t0)
    bumpThumbnailVersion('src-b')
    expect(isThumbnailKnownFailed('src-b', 'https://cdn.example.com/b.mp4', t0 + 1)).toBe(false)

    markThumbnailKnownFailed('src-c', 'https://cdn.example.com/c.mp4', t0)
    clearThumbnailStateForSource('src-c')
    expect(isThumbnailKnownFailed('src-c', 'https://cdn.example.com/c.mp4', t0 + 1)).toBe(false)

    markThumbnailKnownFailed('src-d', 'https://cdn.example.com/d.mp4', t0)
    window.dispatchEvent(new Event('online'))
    expect(isThumbnailKnownFailed('src-d', 'https://cdn.example.com/d.mp4', t0 + 1)).toBe(false)
  })

  it('超过 2000 条容量上限时淘汰最旧条目', () => {
    const t0 = 3_000_000
    for (let i = 0; i < THUMBNAIL_FAILED_MAX_ENTRIES + 5; i++) {
      markThumbnailKnownFailed(`src-${i}`, `https://cdn.example.com/${i}.mp4`, t0)
    }
    expect(isThumbnailKnownFailed('src-0', 'https://cdn.example.com/0.mp4', t0 + 1)).toBe(false)
    expect(isThumbnailKnownFailed('src-4', 'https://cdn.example.com/4.mp4', t0 + 1)).toBe(false)
    expect(
      isThumbnailKnownFailed(
        `src-${THUMBNAIL_FAILED_MAX_ENTRIES + 4}`,
        `https://cdn.example.com/${THUMBNAIL_FAILED_MAX_ENTRIES + 4}.mp4`,
        t0 + 1
      )
    ).toBe(true)
  })
})

describe('bumpVideoThumbnailVersion', () => {
  afterEach(() => {
    resetThumbnailState()
  })

  it('仅推进视频缩略图版本并清理视频跟踪键，不影响图片等非视频条目', () => {
    const t0 = 4_000_000
    markThumbnailKnownCached('vid-1', '/a.mp4', true)
    markThumbnailBackfillAttempted('vid-1', '/a.mp4', true)
    markThumbnailKnownFailed('vid-2', '/b.mp4', t0, true)

    markThumbnailKnownCached('img-1', '/c.jpg', false)
    markThumbnailKnownFailed('img-2', '/d.jpg', t0, false)

    expect(getThumbnailVersion('vid-1', true)).toBe(0)
    expect(getThumbnailVersion('img-1', false)).toBe(0)

    expect(bumpVideoThumbnailVersion()).toBe(1)

    expect(getThumbnailVersion('vid-1', true)).toBe(1)
    expect(getThumbnailVersion('img-1', false)).toBe(0)
    expect(isThumbnailKnownCached('vid-1', '/a.mp4')).toBe(false)
    expect(isThumbnailBackfillAttempted('vid-1', '/a.mp4')).toBe(false)
    expect(isThumbnailKnownFailed('vid-2', '/b.mp4', t0 + 1)).toBe(false)

    // 非视频条目不受影响
    expect(isThumbnailKnownCached('img-1', '/c.jpg')).toBe(true)
    expect(isThumbnailKnownFailed('img-2', '/d.jpg', t0 + 1)).toBe(true)
  })
})

describe('thumbnailState loadedThumbnails', () => {
  afterEach(() => {
    resetThumbnailState()
  })

  it('保留同版本更高档位，忽略低档位覆盖并支持 LRU 淘汰', () => {
    recordLoadedThumbnail('img-1', '/a.jpg', '/resource-thumbnail/img-1?size=160', 160, 0)
    recordLoadedThumbnail('img-1', '/a.jpg', '/resource-thumbnail/img-1?size=640', 640, 0)
    recordLoadedThumbnail('img-1', '/a.jpg', '/resource-thumbnail/img-1?size=320', 320, 0)

    expect(getBestLoadedThumbnail('img-1', '/a.jpg')).toEqual({
      url: '/resource-thumbnail/img-1?size=640',
      width: 640,
      version: 0
    })

    recordLoadedThumbnail('img-bad', '/bad.jpg', '/bad', Number.NaN, 0)
    recordLoadedThumbnail('img-bad', '/bad.jpg', '/bad', Number.POSITIVE_INFINITY, 0)
    recordLoadedThumbnail('img-bad', '/bad.jpg', '/bad', 0, 0)
    expect(getBestLoadedThumbnail('img-bad', '/bad.jpg')).toBeNull()

    for (let i = 0; i < THUMBNAIL_FAILED_MAX_ENTRIES - 1; i++) {
      recordLoadedThumbnail(`lru-${i}`, `/${i}.jpg`, `/t/${i}?size=160`, 160, 0)
    }
    // 命中 img-1 将其刷新至队尾；再插入新条目达到上限溢出时应淘汰最早未访问的 lru-0，而非 img-1。
    expect(getBestLoadedThumbnail('img-1', '/a.jpg')?.width).toBe(640)
    recordLoadedThumbnail('lru-new', '/new.jpg', '/t/new?size=160', 160, 0)
    expect(getBestLoadedThumbnail('lru-0', '/0.jpg')).toBeNull()
    expect(getBestLoadedThumbnail('img-1', '/a.jpg')?.width).toBe(640)
    expect(getBestLoadedThumbnail('lru-new', '/new.jpg')?.url).toBe('/t/new?size=160')
  })

  it('校验版本号防止旧异步回调复活，并在失败/版本递增/清理时同步移除', () => {
    recordLoadedThumbnail('img-1', '/a.jpg', '/t/1?size=160', 160, 0)
    bumpThumbnailVersion('img-1')
    expect(getBestLoadedThumbnail('img-1', '/a.jpg')).toBeNull()

    // 旧版本号 0 回调不得复活写入
    recordLoadedThumbnail('img-1', '/a.jpg', '/t/1?size=640', 640, 0)
    expect(getBestLoadedThumbnail('img-1', '/a.jpg')).toBeNull()

    // 新版本号 1 可正常写入，随后 markThumbnailKnownFailed 立即清理
    recordLoadedThumbnail('img-1', '/a.jpg', '/t/1?size=320&v=1', 320, 1)
    expect(getBestLoadedThumbnail('img-1', '/a.jpg')?.width).toBe(320)
    markThumbnailKnownFailed('img-1', '/a.jpg')
    expect(getBestLoadedThumbnail('img-1', '/a.jpg')).toBeNull()

    // 视频条目随 bumpVideoThumbnailVersion 在 videoTrackedKeys.clear() 前被清理
    recordLoadedThumbnail('vid-1', '/v.mp4', '/t/v1?size=320', 320, 0, true)
    recordLoadedThumbnail('img-keep', '/k.jpg', '/t/k?size=320', 320, 0, false)
    bumpVideoThumbnailVersion()
    expect(getBestLoadedThumbnail('vid-1', '/v.mp4', true)).toBeNull()
    expect(getBestLoadedThumbnail('img-keep', '/k.jpg', false)?.width).toBe(320)

    clearThumbnailStateForSource('img-keep')
    expect(getBestLoadedThumbnail('img-keep', '/k.jpg', false)).toBeNull()
  })
})
