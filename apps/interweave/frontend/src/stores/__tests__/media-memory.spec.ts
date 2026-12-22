// @vitest-environment jsdom

import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vite-plus/test'

import {
  getMediaMemoryKey,
  MEDIA_STORAGE_NAMESPACE,
  resolveRestoreTime,
  resolveSeekRatioTime,
  useMediaMemoryStore
} from '../media-memory'

describe('media-memory store', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('视频与音频音量偏好独立持久化并钳位到合法范围', () => {
    const store = useMediaMemoryStore()
    expect(store.getVolumePreferences('video')).toEqual({ volume: 1, muted: false })
    expect(store.getVolumePreferences('audio')).toEqual({ volume: 1, muted: false })

    store.setVolumePreferences('video', 0.35, true)
    store.setVolumePreferences('audio', 1.8, false)
    expect(store.getVolumePreferences('video')).toEqual({ volume: 0.35, muted: true })
    expect(store.getVolumePreferences('audio')).toEqual({ volume: 1, muted: false })

    // 模拟重启重建 Pinia 实例，应从 localStorage 读回分开存储的音量偏好。
    setActivePinia(createPinia())
    const restarted = useMediaMemoryStore()
    expect(restarted.getVolumePreferences('video')).toEqual({ volume: 0.35, muted: true })
    expect(restarted.getVolumePreferences('audio')).toEqual({ volume: 1, muted: false })
  })

  it('localStorage 数据损坏时安全回退默认音量与非静音', () => {
    localStorage.setItem(`${MEDIA_STORAGE_NAMESPACE}:videoVolumePreferences`, '{not-json')
    localStorage.setItem(
      `${MEDIA_STORAGE_NAMESPACE}:audioVolumePreferences`,
      JSON.stringify({ volume: 'bad', muted: 1 })
    )

    setActivePinia(createPinia())
    const store = useMediaMemoryStore()
    expect(store.getVolumePreferences('video')).toEqual({ volume: 1, muted: false })
    expect(store.getVolumePreferences('audio')).toEqual({ volume: 1, muted: false })
  })

  it('播放速率与进度按资源仅会话内记忆，resetCurrentTime 保留倍速', () => {
    const store = useMediaMemoryStore()
    const keyA = getMediaMemoryKey({ id: 's1', type: 'file', location: '/a.mp4' })
    const keyAReplaced = getMediaMemoryKey({ id: 's1', type: 'file', location: '/b.mp4' })
    const keyUrl = getMediaMemoryKey({ id: 'u1', type: 'url', location: 'https://example.com/a.mp3' })

    expect(keyA).toBe('s1|/a.mp4')
    expect(keyAReplaced).toBe('s1|/b.mp4')
    expect(keyUrl).toBe('u1')

    store.setPlaybackRate(keyA, 1.5)
    store.setCurrentTime(keyA, 42)
    store.setPlaybackRate(keyUrl, 20) // 超出上限自动钳位到 16
    expect(store.getPlaybackRate(keyA)).toBe(1.5)
    expect(store.getCurrentTime(keyA)).toBe(42)
    expect(store.getCurrentTime(keyAReplaced)).toBe(0)
    expect(store.getPlaybackRate(keyUrl)).toBe(16)

    store.resetCurrentTime(keyA)
    expect(store.getCurrentTime(keyA)).toBe(0)
    expect(store.getPlaybackRate(keyA)).toBe(1.5)

    // 模拟应用重启，会话态不落盘。
    setActivePinia(createPinia())
    const restarted = useMediaMemoryStore()
    expect(restarted.getPlaybackRate(keyA)).toBe(1)
    expect(restarted.getCurrentTime(keyA)).toBe(0)
  })

  it('resolveRestoreTime 与 resolveSeekRatioTime 正确处理边界', () => {
    expect(resolveRestoreTime(12, Number.NaN)).toBeNull()
    expect(resolveRestoreTime(12, 0)).toBeNull()
    expect(resolveRestoreTime(0, 100)).toBeNull()
    expect(resolveRestoreTime(99.9, 100)).toBe(0)
    expect(resolveRestoreTime(40, 100)).toBe(40)

    expect(resolveSeekRatioTime(0.5, 80)).toBe(40)
    expect(resolveSeekRatioTime(1.5, 80)).toBe(80)
    expect(resolveSeekRatioTime(-0.2, 80)).toBe(0)
    expect(resolveSeekRatioTime(0.5, Number.NaN)).toBeNull()
  })
})
