import { watch, type ComputedRef, type Ref } from 'vue'

import type { ResourceSourceView } from '@/stores/library'
import type { PreviewState } from '@/utils/library/preview-session'
import {
  SAMPLE_CANVAS_EDGE,
  THUMBNAIL_JPEG_QUALITY,
  THUMBNAIL_MAX_EDGE,
  canvasToJpegBlob,
  isBlackFrame,
  isWritableBackendThumbnailUrl
} from '@/utils/library/thumbnail'
import {
  bumpThumbnailVersion,
  isThumbnailBackfillAttempted,
  isThumbnailKnownCached,
  markThumbnailBackfillAttempted,
  markThumbnailKnownCached
} from '@/utils/library/thumbnail-state'

const VIDEO_CAPTURE_MAX_ATTEMPTS = 4
const VIDEO_CAPTURE_RETRY_INTERVAL_MS = 1000

interface VideoBackfillContext {
  mediaKey: string
  sourceId: string
  location: string
  thumbnailUrl: string
  expectedSrc: string
  headChecked: boolean
  needsBackfill: boolean
  videoLoaded: boolean
  videoEl: HTMLVideoElement | null
  attempts: number
  lastAttemptAt: number
  uploading: boolean
  terminal: boolean
  abortController: AbortController
}

export interface UseVideoThumbnailBackfillOptions {
  state: Ref<PreviewState>
  source: ComputedRef<ResourceSourceView | null>
  saveThumbnail: () => ((thumbnailUrl: string, jpeg: Blob) => Promise<boolean | void>) | null | undefined
}

export function useVideoThumbnailBackfill(options: UseVideoThumbnailBackfillOptions) {
  let disposed = false
  let activeBackfill: VideoBackfillContext | null = null

  function resetActiveBackfill() {
    if (activeBackfill) {
      activeBackfill.abortController.abort()
      activeBackfill = null
    }
  }

  function isSameActiveVideo(ctx: VideoBackfillContext, video: HTMLVideoElement): boolean {
    if (disposed || activeBackfill !== ctx || ctx.terminal) return false
    if (options.state.value.kind !== 'video' || options.state.value.mediaKey !== ctx.mediaKey) return false
    if (options.source.value?.id !== ctx.sourceId) return false
    if (!video.isConnected) return false
    if (ctx.expectedSrc && video.getAttribute('src') !== ctx.expectedSrc && video.currentSrc !== ctx.expectedSrc) {
      return false
    }
    return true
  }

  function sampleVideoIsBlack(video: HTMLVideoElement): boolean | 'tainted' {
    if (typeof document === 'undefined') return 'tainted'
    const sampleCanvas = document.createElement('canvas')
    sampleCanvas.width = SAMPLE_CANVAS_EDGE
    sampleCanvas.height = SAMPLE_CANVAS_EDGE
    const context = sampleCanvas.getContext('2d', { willReadFrequently: true })
    if (!context) return false
    try {
      context.drawImage(video, 0, 0, SAMPLE_CANVAS_EDGE, SAMPLE_CANVAS_EDGE)
      const { data } = context.getImageData(0, 0, SAMPLE_CANVAS_EDGE, SAMPLE_CANVAS_EDGE)
      return isBlackFrame(data)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'SecurityError') {
        return 'tainted'
      }
      return 'tainted'
    }
  }

  async function uploadCapturedBlob(thumbnailUrl: string, blob: Blob): Promise<boolean> {
    if (!isWritableBackendThumbnailUrl(thumbnailUrl)) return false
    const save = options.saveThumbnail()
    if (save) {
      const result = await save(thumbnailUrl, blob)
      return result !== false
    }
    try {
      const response = await fetch(thumbnailUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'image/jpeg' },
        body: blob
      })
      return response.ok
    } catch {
      return false
    }
  }

  async function tryCaptureVideoFrame(ctx: VideoBackfillContext, video: HTMLVideoElement) {
    if (!ctx.headChecked || !ctx.needsBackfill || ctx.uploading || ctx.terminal) return
    if (!isSameActiveVideo(ctx, video)) return
    if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) return

    const now = Date.now()
    if (ctx.attempts > 0 && now - ctx.lastAttemptAt < VIDEO_CAPTURE_RETRY_INTERVAL_MS) return
    ctx.attempts += 1
    ctx.lastAttemptAt = now

    const blackCheck = sampleVideoIsBlack(video)
    if (blackCheck === 'tainted') {
      // 跨域视频无 CORS 头触发 canvas 污染：静默放弃并记终态，绝不破坏播放。
      ctx.terminal = true
      markThumbnailBackfillAttempted(ctx.sourceId, ctx.location, true)
      return
    }

    if (blackCheck && ctx.attempts < VIDEO_CAPTURE_MAX_ATTEMPTS) {
      // 片头黑帧：等待后续 timeupdate 节流重试。
      return
    }

    if (typeof document === 'undefined') return
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, THUMBNAIL_MAX_EDGE / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) return

    try {
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
    } catch {
      ctx.terminal = true
      markThumbnailBackfillAttempted(ctx.sourceId, ctx.location, true)
      return
    }

    ctx.uploading = true
    try {
      const blob = await canvasToJpegBlob(canvas, THUMBNAIL_JPEG_QUALITY)
      if (!blob || !isSameActiveVideo(ctx, video)) return
      const saved = await uploadCapturedBlob(ctx.thumbnailUrl, blob)
      if (disposed || activeBackfill !== ctx) return
      if (saved) {
        ctx.terminal = true
        markThumbnailKnownCached(ctx.sourceId, ctx.location, true)
        markThumbnailBackfillAttempted(ctx.sourceId, ctx.location, true)
        bumpThumbnailVersion(ctx.sourceId)
      } else if (ctx.attempts >= VIDEO_CAPTURE_MAX_ATTEMPTS) {
        ctx.terminal = true
        markThumbnailBackfillAttempted(ctx.sourceId, ctx.location, true)
      }
    } finally {
      ctx.uploading = false
    }
  }

  async function checkThumbnailCacheHead(ctx: VideoBackfillContext) {
    try {
      const response = await fetch(ctx.thumbnailUrl, {
        method: 'HEAD',
        signal: ctx.abortController.signal
      })
      if (disposed || activeBackfill !== ctx || ctx.terminal) return
      ctx.headChecked = true
      if (response.ok) {
        ctx.needsBackfill = false
        ctx.terminal = true
        markThumbnailKnownCached(ctx.sourceId, ctx.location, true)
        return
      }
      if (response.status === 404) {
        ctx.needsBackfill = true
        if (ctx.videoLoaded && ctx.videoEl) {
          void tryCaptureVideoFrame(ctx, ctx.videoEl)
        }
      }
    } catch {
      // 网络抖动或主动中止：不标记 attemptedBackfillKeys，允许后续重新打开时再探测。
    }
  }

  watch(
    [
      () => options.state.value.kind,
      () => (options.state.value.kind === 'video' ? options.state.value.mediaKey : '')
    ] as const,
    ([kind, mediaKey]) => {
      resetActiveBackfill()
      if (kind !== 'video' || !mediaKey) return
      const source = options.source.value
      if (!source?.id || !source.thumbnailUrl) return
      if (!isWritableBackendThumbnailUrl(source.thumbnailUrl)) return
      if (
        isThumbnailKnownCached(source.id, source.location) ||
        isThumbnailBackfillAttempted(source.id, source.location)
      ) {
        return
      }
      const ctx: VideoBackfillContext = {
        mediaKey,
        sourceId: source.id,
        location: source.location,
        thumbnailUrl: source.thumbnailUrl,
        expectedSrc: options.state.value.kind === 'video' ? options.state.value.src : '',
        headChecked: false,
        needsBackfill: false,
        videoLoaded: false,
        videoEl: null,
        attempts: 0,
        lastAttemptAt: 0,
        uploading: false,
        terminal: false,
        abortController: new AbortController()
      }
      activeBackfill = ctx
      void checkThumbnailCacheHead(ctx)
    },
    { immediate: true }
  )

  function onVideoLoaded(mediaKey: string, video: HTMLVideoElement) {
    if (activeBackfill && activeBackfill.mediaKey === mediaKey) {
      activeBackfill.videoLoaded = true
      activeBackfill.videoEl = video
      if (activeBackfill.headChecked && activeBackfill.needsBackfill) {
        void tryCaptureVideoFrame(activeBackfill, video)
      }
    }
  }

  function onVideoTimeUpdate(mediaKey: string, video: HTMLVideoElement) {
    if (!activeBackfill || activeBackfill.mediaKey !== mediaKey) return
    if (activeBackfill.headChecked && activeBackfill.needsBackfill && !activeBackfill.terminal) {
      activeBackfill.videoEl = video
      void tryCaptureVideoFrame(activeBackfill, video)
    }
  }

  function dispose() {
    disposed = true
    resetActiveBackfill()
  }

  return {
    onVideoLoaded,
    onVideoTimeUpdate,
    dispose
  }
}
