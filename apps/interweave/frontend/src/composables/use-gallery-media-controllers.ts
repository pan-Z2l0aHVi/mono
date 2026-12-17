import { onScopeDispose, ref } from 'vue'

import type { ResourceView } from '@/stores/library'

export const VIDEO_HOVER_DEBOUNCE_MS = 200

/**
 * 显式释放 HTMLVideoElement 的解码缓冲区：
 * 仅靠 v-if 卸载无法保证 WebKit 立即回收硬件解码器。
 */
export function releaseVideoElement(video: HTMLVideoElement | null | undefined) {
  if (!video) return
  try {
    video.pause()
    video.removeAttribute('src')
    video.load()
  } catch {
    // 测试环境（jsdom）下部分媒体方法可能未实现，静默兜底。
  }
}

/**
 * 全局单实例视频悬停预览控制器：
 * - 同一时刻最多仅允许 1 个卡片激活悬停静音预览
 * - 200ms 悬停防抖，避免快速划过瀑布流频繁启停解码器
 * - 滚动或打开 PreviewDrawer 时立即取消并释放
 */
export function useVideoHoverController(delayMs = VIDEO_HOVER_DEBOUNCE_MS) {
  const activeHoverVideoId = ref<string | null>(null)
  let pendingId: string | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  function clearPendingTimer() {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    pendingId = null
  }

  function scheduleHover(resourceId: string) {
    if (activeHoverVideoId.value === resourceId && timer === null) return
    clearPendingTimer()
    pendingId = resourceId
    timer = setTimeout(() => {
      timer = null
      if (pendingId === resourceId) {
        activeHoverVideoId.value = resourceId
      }
      pendingId = null
    }, delayMs)
  }

  function cancelHover(resourceId?: string) {
    if (resourceId) {
      if (pendingId === resourceId) clearPendingTimer()
      if (activeHoverVideoId.value === resourceId) activeHoverVideoId.value = null
      return
    }
    clearPendingTimer()
    activeHoverVideoId.value = null
  }

  onScopeDispose(() => {
    cancelHover()
  })

  return {
    activeHoverVideoId,
    scheduleHover,
    cancelHover
  }
}

export interface AudioControllerOptions {
  onMetadata?: (sourceId: string, durationMs: number) => void
}

/**
 * 页内独立单实例音频试听控制器：
 * - 与虚拟列表 DOM 生命周期解耦，卡片滚出视口继续播放
 * - 打开 PreviewDrawer 或离开 /gallery 路由时由调用方触发 stop()
 * - 与静音视频悬停预览互不干扰
 */
export function useGalleryAudioController(options: AudioControllerOptions = {}) {
  const playingAudioId = ref<string | null>(null)
  const isPlaying = ref(false)
  const progress = ref(0)
  const currentTimeMs = ref(0)

  let audioEl: HTMLAudioElement | null = null
  let currentSourceId: string | null = null
  let pendingSeekRatio: number | null = null

  function cleanupAudioElement() {
    if (!audioEl) return
    audioEl.onplay = null
    audioEl.onpause = null
    audioEl.onended = null
    audioEl.ontimeupdate = null
    audioEl.onloadedmetadata = null
    audioEl.onerror = null
    try {
      audioEl.pause()
      audioEl.removeAttribute('src')
      audioEl.load()
    } catch {
      // jsdom 兼容
    }
    audioEl = null
  }

  function stop() {
    cleanupAudioElement()
    playingAudioId.value = null
    isPlaying.value = false
    progress.value = 0
    currentTimeMs.value = 0
    currentSourceId = null
    pendingSeekRatio = null
  }

  function toggle(resource: ResourceView) {
    const preferred = resource.preferred
    const mediaUrl =
      preferred?.mediaUrl || (preferred?.type === 'url' && preferred.location ? preferred.location : null)
    const sourceId = preferred?.id ?? null
    if (!mediaUrl || !sourceId || !resource.available) return

    if (playingAudioId.value === resource.id && audioEl) {
      if (isPlaying.value) {
        audioEl.pause()
      } else {
        const activeAudio = audioEl
        void activeAudio.play().catch(() => {
          if (audioEl === activeAudio) stop()
        })
      }
      return
    }

    stop()
    if (typeof Audio === 'undefined') return

    const audio = new Audio()
    audioEl = audio
    playingAudioId.value = resource.id
    currentSourceId = sourceId
    progress.value = 0
    currentTimeMs.value = 0

    audio.onplay = () => {
      if (audioEl === audio) isPlaying.value = true
    }
    audio.onpause = () => {
      if (audioEl === audio) isPlaying.value = false
    }
    audio.onended = () => {
      if (audioEl === audio) stop()
    }
    audio.ontimeupdate = () => {
      if (audioEl !== audio) return
      currentTimeMs.value = Math.max(0, Math.round(audio.currentTime * 1000))
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        progress.value = Math.min(1, Math.max(0, audio.currentTime / audio.duration))
      }
    }
    audio.onloadedmetadata = () => {
      if (audioEl !== audio || !currentSourceId) return
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        if (pendingSeekRatio !== null) {
          const ratio = pendingSeekRatio
          pendingSeekRatio = null
          audio.currentTime = ratio * audio.duration
          currentTimeMs.value = Math.round(ratio * audio.duration * 1000)
          progress.value = ratio
        }
        options.onMetadata?.(currentSourceId, Math.round(audio.duration * 1000))
      }
    }
    audio.onerror = () => {
      if (audioEl === audio) stop()
    }

    audio.src = mediaUrl
    void audio.play().catch(() => {
      if (audioEl === audio) stop()
    })
  }

  function seek(ratio: number) {
    if (!audioEl) return
    const clamped = Math.min(1, Math.max(0, ratio))
    if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
      pendingSeekRatio = null
      audioEl.currentTime = clamped * audioEl.duration
      currentTimeMs.value = Math.round(clamped * audioEl.duration * 1000)
      progress.value = clamped
    } else {
      pendingSeekRatio = clamped
      progress.value = clamped
    }
  }

  onScopeDispose(() => {
    stop()
  })

  return {
    playingAudioId,
    isPlaying,
    progress,
    currentTimeMs,
    toggle,
    seek,
    stop
  }
}
