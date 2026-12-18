import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { effectScope } from 'vue'

import type { ResourceKind, ResourceView } from '@/stores/library'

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
})
