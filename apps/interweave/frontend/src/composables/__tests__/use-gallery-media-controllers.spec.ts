import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope } from 'vue'

import type { ResourceKind, ResourceView } from '@/stores/library'
import { useMediaMemoryStore } from '@/stores/media-memory'

import {
  releaseVideoElement,
  useGalleryAudioController,
  useVideoHoverController,
  VIDEO_HOVER_DEBOUNCE_MS
} from '../use-gallery-media-controllers'

function makeAudioResource(id: string): ResourceView {
  return {
    id,
    title: `Track ${id}`,
    note: '',
    createdAt: 1,
    updatedAt: 1,
    sources: [],
    preferred: {
      id: `src-${id}`,
      type: 'file',
      location: `/music/${id}.mp3`,
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: `/resource-media/src-${id}`,
      thumbnailUrl: null,
      metadata: null,
      width: 0,
      height: 0,
      durationMs: 0
    },
    tags: [],
    tagNames: [],
    available: true,
    kind: 'audio' as ResourceKind,
    sizeBytes: 100
  }
}

function installFakeAudio(initialDuration = 42) {
  class FakeAudio {
    src = ''
    duration = initialDuration
    currentTime = 0
    paused = true
    volume = 1
    muted = false
    playbackRate = 1
    defaultPlaybackRate = 1
    readyState = 4
    ended = false
    onvolumechange: (() => void) | null = null
    onratechange: (() => void) | null = null
    onplay: (() => void) | null = null
    onpause: (() => void) | null = null
    onended: (() => void) | null = null
    ontimeupdate: (() => void) | null = null
    onloadedmetadata: (() => void) | null = null
    onerror: (() => void) | null = null
    pause = vi.fn<() => void>(() => {
      this.paused = true
      this.onpause?.()
    })
    play = vi.fn<() => Promise<void>>(async () => {
      this.paused = false
      this.onplay?.()
    })
    removeAttribute = vi.fn<(name: string) => void>()
    load = vi.fn<() => void>()
    constructor() {
      instances.push(this)
    }
  }

  const instances: FakeAudio[] = []
  vi.stubGlobal('Audio', FakeAudio)
  return instances
}

describe('useGalleryMediaControllers', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    setActivePinia(createPinia())
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('debounces video hover activation and enforces single active instance', () => {
    const scope = effectScope()
    try {
      const ctrl = scope.run(() => useVideoHoverController())!

      ctrl.scheduleHover('v1')
      expect(ctrl.activeHoverVideoId.value).toBeNull()

      vi.advanceTimersByTime(VIDEO_HOVER_DEBOUNCE_MS - 10)
      expect(ctrl.activeHoverVideoId.value).toBeNull()

      vi.advanceTimersByTime(10)
      expect(ctrl.activeHoverVideoId.value).toBe('v1')

      // Scheduling another replaces pending and updates after debounce
      ctrl.scheduleHover('v2')
      vi.advanceTimersByTime(VIDEO_HOVER_DEBOUNCE_MS)
      expect(ctrl.activeHoverVideoId.value).toBe('v2')

      ctrl.cancelHover()
      expect(ctrl.activeHoverVideoId.value).toBeNull()
    } finally {
      scope.stop()
    }
  })

  it('explicitly pauses, removes src, and reloads video element on release', () => {
    const pause = vi.fn<() => void>()
    const removeAttribute = vi.fn<(name: string) => void>()
    const load = vi.fn<() => void>()
    releaseVideoElement(fromPartial<HTMLVideoElement>({ pause, removeAttribute, load }))
    expect(pause).toHaveBeenCalledTimes(1)
    expect(removeAttribute).toHaveBeenCalledWith('src')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('manages single-instance audio playback and stops cleanly', async () => {
    const instances = installFakeAudio(42)
    const onMetadata = vi.fn<(sourceId: string, durationMs: number) => void>()
    const scope = effectScope()
    try {
      const audio = scope.run(() => useGalleryAudioController({ onMetadata }))!

      audio.toggle(makeAudioResource('a1'))
      expect(audio.playingAudioId.value).toBe('a1')
      expect(instances).toHaveLength(1)
      instances[0]!.onloadedmetadata?.()
      expect(onMetadata).toHaveBeenCalledWith('src-a1', 42_000)

      // Seek while paused updates currentTime, progress & currentTimeMs without forcing playback
      instances[0]!.pause()
      audio.seek(0.5)
      expect(instances[0]!.currentTime).toBe(21)
      expect(audio.progress.value).toBe(0.5)
      expect(audio.currentTimeMs.value).toBe(21_000)
      expect(instances[0]!.play).toHaveBeenCalledTimes(1)

      // Seek before duration is ready keeps progress and applies once metadata loads
      instances[0]!.duration = Number.NaN
      audio.seek(0.25)
      expect(audio.progress.value).toBe(0.25)
      instances[0]!.duration = 40
      instances[0]!.onloadedmetadata?.()
      expect(instances[0]!.currentTime).toBe(10)
      expect(audio.currentTimeMs.value).toBe(10_000)

      // Switch track stops first and starts second
      audio.toggle(makeAudioResource('a2'))
      expect(instances[0]!.pause).toHaveBeenCalled()
      expect(instances[0]!.removeAttribute).toHaveBeenCalledWith('src')
      expect(audio.playingAudioId.value).toBe('a2')

      audio.stop()
      expect(audio.playingAudioId.value).toBeNull()
      expect(audio.currentTimeMs.value).toBe(0)
    } finally {
      scope.stop()
    }
  })

  it('plays remote URL audio resources via preferred.location when mediaUrl is absent', () => {
    const instances = installFakeAudio(12)
    const urlResource: ResourceView = {
      ...makeAudioResource('u1'),
      preferred: {
        ...makeAudioResource('u1').preferred!,
        type: 'url',
        location: 'https://cdn.example.com/song.mp3',
        mediaUrl: null
      }
    }

    const scope = effectScope()
    try {
      const audio = scope.run(() => useGalleryAudioController())!

      audio.toggle(urlResource)
      expect(audio.playingAudioId.value).toBe('u1')
      expect(instances).toHaveLength(1)
      expect(instances[0]!.src).toBe('https://cdn.example.com/song.mp3')
      expect(instances[0]!.play).toHaveBeenCalledTimes(1)
    } finally {
      scope.stop()
    }
  })

  it('恢复音频音量/静音/倍速/进度记忆，ended 仅归零进度，onerror 不覆盖进度', () => {
    const instances = installFakeAudio(60)
    const store = useMediaMemoryStore()
    store.setVolumePreferences('audio', 0.4, true)
    store.setPlaybackRate('src-mem|/music/mem.mp3', 1.25)
    store.setCurrentTime('src-mem|/music/mem.mp3', 18)

    const scope = effectScope()
    try {
      const audio = scope.run(() => useGalleryAudioController())!
      audio.toggle(makeAudioResource('mem'))
      const el = instances[0]!
      expect(el.volume).toBe(0.4)
      expect(el.muted).toBe(true)
      expect(el.defaultPlaybackRate).toBe(1.25)
      expect(el.playbackRate).toBe(1.25)

      el.onloadedmetadata?.()
      expect(el.currentTime).toBe(18)

      // ended 时归零进度但保留倍速。
      el.ended = true
      el.onended?.()
      expect(store.getCurrentTime('src-mem|/music/mem.mp3')).toBe(0)
      expect(store.getPlaybackRate('src-mem|/music/mem.mp3')).toBe(1.25)

      // 重新播放并出现 error 时，不应把进度写成错误时的 0。
      store.setCurrentTime('src-err|/music/err.mp3', 22)
      audio.toggle(makeAudioResource('err'))
      const errEl = instances[1]!
      errEl.currentTime = 0
      errEl.onerror?.()
      expect(store.getCurrentTime('src-err|/music/err.mp3')).toBe(22)
    } finally {
      scope.stop()
    }
  })
})
