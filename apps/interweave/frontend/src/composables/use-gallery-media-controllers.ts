import { onScopeDispose, ref } from 'vue'

import type { ResourceView } from '@/stores/library'
import {
  getMediaMemoryKey,
  isSameRate,
  isSameVolume,
  resolveRestoreTime,
  resolveSeekRatioTime,
  resolveMediaMemory
} from '@/stores/media-memory'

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
  memory?: ReturnType<typeof resolveMediaMemory>
}

/**
 * 页内独立单实例音频试听控制器：
 * - 与虚拟列表 DOM 生命周期解耦，卡片滚出视口继续播放
 * - 打开 PreviewDrawer 或离开 /gallery 路由时由调用方触发 stop()
 * - 与 PreviewDrawer 共享音频音量（持久化）与按资源倍速/进度（会话态）
 * - 与静音视频悬停预览互不干扰
 */
export function useGalleryAudioController(options: AudioControllerOptions = {}) {
  const playingAudioId = ref<string | null>(null)
  const isPlaying = ref(false)
  const progress = ref(0)
  const currentTimeMs = ref(0)

  let memoryStore: ReturnType<typeof resolveMediaMemory> | null = options.memory ?? null
  function getMemory(): ReturnType<typeof resolveMediaMemory> | null {
    if (memoryStore) return memoryStore
    try {
      memoryStore = resolveMediaMemory()
      return memoryStore
    } catch {
      return null
    }
  }

  let audioEl: HTMLAudioElement | null = null
  let currentSourceId: string | null = null
  let currentMemoryKey: string | null = null
  let pendingSeekRatio: number | null = null
  let progressRestored = false
  let ended = false
  let userChangedRate = false
  let expectedVolume = 1
  let expectedMuted = false
  let expectedRate = 1

  function canSaveCurrentTime(audio: HTMLAudioElement): boolean {
    return audioEl === audio && currentMemoryKey !== null && progressRestored && !ended && audio.readyState > 0
  }

  function cleanupAudioElement(audio: HTMLAudioElement) {
    audio.onplay = null
    audio.onpause = null
    audio.onended = null
    audio.ontimeupdate = null
    audio.onloadedmetadata = null
    audio.onvolumechange = null
    audio.onratechange = null
    audio.onseeking = null
    audio.onerror = null
    try {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    } catch {
      // jsdom 兼容
    }
  }

  function stop(stopOptions?: { skipSave?: boolean }) {
    const prevAudio = audioEl
    if (prevAudio && !stopOptions?.skipSave && canSaveCurrentTime(prevAudio)) {
      getMemory()?.setCurrentTime(currentMemoryKey, prevAudio.currentTime)
    }
    audioEl = null
    playingAudioId.value = null
    isPlaying.value = false
    progress.value = 0
    currentTimeMs.value = 0
    currentSourceId = null
    currentMemoryKey = null
    pendingSeekRatio = null
    progressRestored = false
    ended = false
    userChangedRate = false
    if (prevAudio) cleanupAudioElement(prevAudio)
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
          if (audioEl === activeAudio) stop({ skipSave: true })
        })
      }
      return
    }

    stop()
    if (typeof Audio === 'undefined') return

    const memory = getMemory()
    const memoryKey = getMediaMemoryKey(preferred)
    const audio = new Audio()
    audioEl = audio
    playingAudioId.value = resource.id
    currentSourceId = sourceId
    currentMemoryKey = memoryKey
    progress.value = 0
    currentTimeMs.value = 0
    progressRestored = false
    ended = false
    userChangedRate = false

    const preferences = memory?.getVolumePreferences('audio') ?? { volume: 1, muted: false }
    expectedVolume = preferences.volume
    expectedMuted = preferences.muted
    expectedRate = memory?.getPlaybackRate(memoryKey) ?? 1
    try {
      audio.volume = expectedVolume
      audio.muted = expectedMuted
      audio.defaultPlaybackRate = expectedRate
      audio.playbackRate = expectedRate
    } catch {
      // jsdom 兼容
    }

    audio.onplay = () => {
      if (audioEl !== audio) return
      isPlaying.value = true
      if (ended && !audio.ended) ended = false
    }
    audio.onseeking = () => {
      if (audioEl !== audio) return
      if (ended && !audio.ended) ended = false
    }
    audio.onpause = () => {
      if (audioEl !== audio) return
      isPlaying.value = false
      if (canSaveCurrentTime(audio)) {
        memory?.setCurrentTime(currentMemoryKey, audio.currentTime)
      }
    }
    audio.onvolumechange = () => {
      if (audioEl !== audio) return
      if (isSameVolume(audio.volume, expectedVolume) && audio.muted === expectedMuted) return
      expectedVolume = audio.volume
      expectedMuted = audio.muted
      memory?.setVolumePreferences('audio', audio.volume, audio.muted)
    }
    audio.onratechange = () => {
      if (audioEl !== audio) return
      if (isSameRate(audio.playbackRate, expectedRate)) return
      expectedRate = audio.playbackRate
      userChangedRate = true
      memory?.setPlaybackRate(currentMemoryKey, audio.playbackRate)
    }
    audio.onended = () => {
      if (audioEl !== audio) return
      ended = true
      memory?.resetCurrentTime(currentMemoryKey)
      stop({ skipSave: true })
    }
    audio.ontimeupdate = () => {
      if (audioEl !== audio) return
      currentTimeMs.value = Math.max(0, Math.round(audio.currentTime * 1000))
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        progress.value = Math.min(1, Math.max(0, audio.currentTime / audio.duration))
      }
      if (canSaveCurrentTime(audio)) {
        memory?.setCurrentTime(currentMemoryKey, audio.currentTime)
      }
    }
    audio.onloadedmetadata = () => {
      if (audioEl !== audio || !currentSourceId) return
      if (!userChangedRate) {
        const savedRate = memory?.getPlaybackRate(currentMemoryKey) ?? 1
        expectedRate = savedRate
        try {
          audio.defaultPlaybackRate = savedRate
          audio.playbackRate = savedRate
        } catch {
          // jsdom 兼容
        }
      }
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        if (pendingSeekRatio !== null) {
          const ratio = pendingSeekRatio
          pendingSeekRatio = null
          const target = resolveSeekRatioTime(ratio, audio.duration)
          if (target !== null) {
            try {
              audio.currentTime = target
            } catch {
              // jsdom 兼容
            }
            currentTimeMs.value = Math.round(target * 1000)
            progress.value = Math.min(1, Math.max(0, ratio))
          }
        } else {
          const target = resolveRestoreTime(memory?.getCurrentTime(currentMemoryKey), audio.duration)
          if (target !== null) {
            try {
              audio.currentTime = target
            } catch {
              // jsdom 兼容
            }
            currentTimeMs.value = Math.round(target * 1000)
            progress.value = Math.min(1, Math.max(0, target / audio.duration))
          }
        }
        progressRestored = true
        options.onMetadata?.(currentSourceId, Math.round(audio.duration * 1000))
      }
    }
    audio.onerror = () => {
      if (audioEl === audio) stop({ skipSave: true })
    }

    audio.src = mediaUrl
    void audio.play().catch(() => {
      if (audioEl === audio) stop({ skipSave: true })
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
