import { defineLocal } from '@greypan/browser-kit/storage'
import { defineStore, getActivePinia } from 'pinia'

import type { ResourceSourceView } from './library'

export type MediaKind = 'video' | 'audio'

export interface MediaVolumePreferences {
  volume: number
  muted: boolean
}

export interface SessionMediaEntry {
  playbackRate?: number
  currentTime?: number
}

export const MEDIA_STORAGE_NAMESPACE = 'interweave:media'
const VIDEO_VOLUME_KEY = 'videoVolumePreferences'
const AUDIO_VOLUME_KEY = 'audioVolumePreferences'

const DEFAULT_VOLUME = 1
const DEFAULT_MUTED = false
const DEFAULT_PLAYBACK_RATE = 1
const MIN_PLAYBACK_RATE = 0.0625
const MAX_PLAYBACK_RATE = 16

const COMPLETED_EPSILON_SEC = 0.25
const SEEK_END_GUARD_SEC = 0.05

const mediaStorage = defineLocal(MEDIA_STORAGE_NAMESPACE)

function clampVolume(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_VOLUME
  return Math.min(1, Math.max(0, value))
}

function clampPlaybackRate(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return DEFAULT_PLAYBACK_RATE
  return Math.min(MAX_PLAYBACK_RATE, Math.max(MIN_PLAYBACK_RATE, value))
}

function normalizeCurrentTime(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0
  return value
}

function parseVolumePreferences(raw: unknown): MediaVolumePreferences {
  if (!raw || typeof raw !== 'object') {
    return { volume: DEFAULT_VOLUME, muted: DEFAULT_MUTED }
  }
  const candidate = raw as { volume?: unknown; muted?: unknown }
  return {
    volume: clampVolume(candidate.volume),
    muted: typeof candidate.muted === 'boolean' ? candidate.muted : DEFAULT_MUTED
  }
}

function storageKeyForKind(kind: MediaKind): string {
  return kind === 'video' ? VIDEO_VOLUME_KEY : AUDIO_VOLUME_KEY
}

function readVolumePreferences(kind: MediaKind): MediaVolumePreferences {
  return parseVolumePreferences(mediaStorage.get<unknown>(storageKeyForKind(kind)))
}

function writeVolumePreferences(kind: MediaKind, preferences: MediaVolumePreferences): void {
  mediaStorage.set(storageKeyForKind(kind), preferences)
}

/**
 * 计算按资源记住播放速率与进度的会话键。
 *
 * 不能使用 PreviewSession 的 `mediaKey`：它包含 `updatedAt`，重命名或改标签会重置进度。
 * 对本地文件拼接 `location`，防止同一 `source.id` 原地更换文件路径后误跳到旧文件进度。
 */
export function getMediaMemoryKey(
  source: Pick<ResourceSourceView, 'id' | 'type' | 'location'> | null | undefined
): string | null {
  if (!source?.id) return null
  if (source.type === 'file') {
    return `${source.id}|${source.location}`
  }
  return source.id
}

/**
 * 计算 `loadedmetadata` 时应恢复的播放位置（秒）。
 *
 * 返回 `null` 表示当前时长无效或没有可恢复的历史进度（调用方不应写入 `currentTime`）。
 * 若历史进度已接近结尾（`duration - 0.25s`），返回 `0` 以从头播放。
 */
export function resolveRestoreTime(savedTime: number | undefined, duration: number): number | null {
  if (!Number.isFinite(duration) || duration <= 0) return null
  if (savedTime === undefined || !Number.isFinite(savedTime) || savedTime <= 0) return null
  const epsilon = Math.min(COMPLETED_EPSILON_SEC, duration * 0.1)
  if (savedTime >= duration - epsilon) return 0
  return Math.min(savedTime, Math.max(0, duration - Math.min(SEEK_END_GUARD_SEC, duration * 0.05)))
}

/** 把 `[0, 1]` 比例安全转换为秒数；时长或比例非法时返回 `null`。 */
export function resolveSeekRatioTime(ratio: number, duration: number): number | null {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(ratio)) return null
  const clamped = Math.min(1, Math.max(0, ratio))
  return clamped * duration
}

/** 比较两次音量值是否等价，用于过滤浏览器异步派发的同值 `volumechange`。 */
export function isSameVolume(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-4
}

/** 比较两次倍速值是否等价，用于过滤浏览器异步派发的同值 `ratechange`。 */
export function isSameRate(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-4
}

/**
 * 音视频预览全局记忆：
 * - 视频与音频的音量（含静音态）分开持久化在 `localStorage`（`interweave:media`）；
 * - 播放速率与播放进度按资源保存在纯内存 `Map` 中，仅当前会话有效，重启自动重置。
 */
function createMediaMemoryState() {
  const volumePreferences: Record<MediaKind, MediaVolumePreferences> = {
    video: readVolumePreferences('video'),
    audio: readVolumePreferences('audio')
  }

  // 会话态仅由 PreviewDrawer 与 useGalleryAudioController 读写，无响应式渲染消费者。
  const sessionEntries = new Map<string, SessionMediaEntry>()

  function getVolumePreferences(kind: MediaKind): MediaVolumePreferences {
    return { ...volumePreferences[kind] }
  }

  function setVolumePreferences(kind: MediaKind, volume: number, muted: boolean): void {
    const next: MediaVolumePreferences = {
      volume: clampVolume(volume),
      muted: Boolean(muted)
    }
    const prev = volumePreferences[kind]
    if (prev.muted === next.muted && isSameVolume(prev.volume, next.volume)) return
    volumePreferences[kind] = next
    writeVolumePreferences(kind, next)
  }

  function getPlaybackRate(key: string | null): number {
    if (!key) return DEFAULT_PLAYBACK_RATE
    const saved = sessionEntries.get(key)?.playbackRate
    return saved !== undefined ? clampPlaybackRate(saved) : DEFAULT_PLAYBACK_RATE
  }

  function setPlaybackRate(key: string | null, rate: number): void {
    if (!key || !Number.isFinite(rate) || rate <= 0) return
    const nextRate = clampPlaybackRate(rate)
    const entry = sessionEntries.get(key)
    if (entry) {
      entry.playbackRate = nextRate
    } else {
      sessionEntries.set(key, { playbackRate: nextRate })
    }
  }

  function getCurrentTime(key: string | null): number {
    if (!key) return 0
    return normalizeCurrentTime(sessionEntries.get(key)?.currentTime)
  }

  function setCurrentTime(key: string | null, time: number): void {
    if (!key || !Number.isFinite(time) || time < 0) return
    const nextTime = normalizeCurrentTime(time)
    const entry = sessionEntries.get(key)
    if (entry) {
      entry.currentTime = nextTime
    } else {
      sessionEntries.set(key, { currentTime: nextTime })
    }
  }

  /** 播放结束时仅把进度归零，保留该资源的播放速率。 */
  function resetCurrentTime(key: string | null): void {
    if (!key) return
    const entry = sessionEntries.get(key)
    if (!entry) return
    entry.currentTime = 0
  }

  function resetSession(): void {
    sessionEntries.clear()
  }

  return {
    getVolumePreferences,
    setVolumePreferences,
    getPlaybackRate,
    setPlaybackRate,
    getCurrentTime,
    setCurrentTime,
    resetCurrentTime,
    resetSession
  }
}

export type MediaMemoryState = ReturnType<typeof createMediaMemoryState>

export const useMediaMemoryStore = defineStore('media-memory', createMediaMemoryState)

let fallbackMemory: MediaMemoryState | null = null

/** 获取音视频记忆实例；在未挂载 Pinia 的独立组件测试环境下自动回退到进程内实例。 */
export function resolveMediaMemory(): MediaMemoryState {
  if (getActivePinia()) return useMediaMemoryStore()
  if (!fallbackMemory) fallbackMemory = createMediaMemoryState()
  return fallbackMemory
}
