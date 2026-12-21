import { afterEach, describe, expect, it } from 'vite-plus/test'

import {
  THUMBNAIL_FAILED_MAX_ENTRIES,
  THUMBNAIL_FAILED_TTL_MS,
  bumpThumbnailVersion,
  bumpVideoThumbnailVersion,
  clearThumbnailStateForSource,
  getThumbnailVersion,
  isThumbnailBackfillAttempted,
  isThumbnailKnownCached,
  isThumbnailKnownFailed,
  markThumbnailBackfillAttempted,
  markThumbnailKnownCached,
  markThumbnailKnownFailed,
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
