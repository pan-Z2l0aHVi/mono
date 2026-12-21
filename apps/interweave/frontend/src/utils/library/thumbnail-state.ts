import { reactive, ref } from 'vue'

/**
 * 会话级缩略图缓存与机会性回填状态：
 * - knownCachedKeys：按 `${sourceId}:${location}` 记下已知有后端缓存的来源，PreviewDrawer 跳过重复 HEAD；
 * - knownFailedKeys：按 `${sourceId}:${location}` 记下短 TTL（20s）缩略图加载失败态，抑制虚拟滚动复挂高频 404 重试，
 *   并在网络恢复（online）、版本号递增或清理时自动失效，避免覆盖后端区分瞬时/确定性错误的 5 分钟负缓存；
 * - attemptedBackfillKeys：按 `${sourceId}:${location}` 记下本会话已走到终态（204 / SecurityError / 4 次黑帧用尽）的来源；
 * - thumbnailVersions：按 sourceId 维护响应式版本号，回填 204 后递增以驱动已挂载缩略图穿透缓存重拉。
 */
export const THUMBNAIL_FAILED_TTL_MS = 20_000
export const THUMBNAIL_FAILED_MAX_ENTRIES = 2000

const knownCachedKeys = new Set<string>()
const knownFailedKeys = new Map<string, number>()
const attemptedBackfillKeys = new Set<string>()
const videoTrackedKeys = new Set<string>()
const thumbnailVersions = reactive<Record<string, number>>({})
const failedCacheEpoch = ref(0)
const videoThumbnailEpoch = ref(0)

let onlineListenerBound = false

function ensureOnlineListener(): void {
  if (onlineListenerBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return
  }
  onlineListenerBound = true
  window.addEventListener('online', () => {
    clearThumbnailFailedCache()
  })
}

export function thumbnailIdentityKey(sourceId: string, location: string): string {
  return `${sourceId}:${location}`
}

export function markThumbnailKnownCached(sourceId: string, location: string, isVideo = false): void {
  if (!sourceId) return
  const key = thumbnailIdentityKey(sourceId, location)
  knownCachedKeys.add(key)
  if (isVideo) videoTrackedKeys.add(key)
  if (knownFailedKeys.delete(key)) {
    failedCacheEpoch.value++
  }
}

export function isThumbnailKnownCached(sourceId: string, location: string): boolean {
  if (!sourceId) return false
  return knownCachedKeys.has(thumbnailIdentityKey(sourceId, location))
}

export function markThumbnailKnownFailed(sourceId: string, location: string, now = Date.now(), isVideo = false): void {
  if (!sourceId) return
  ensureOnlineListener()
  const key = thumbnailIdentityKey(sourceId, location)
  knownCachedKeys.delete(key)
  if (isVideo) videoTrackedKeys.add(key)

  if (knownFailedKeys.size >= THUMBNAIL_FAILED_MAX_ENTRIES && !knownFailedKeys.has(key)) {
    for (const [existingKey, expiresAt] of knownFailedKeys) {
      if (expiresAt <= now) {
        knownFailedKeys.delete(existingKey)
      }
    }
    while (knownFailedKeys.size >= THUMBNAIL_FAILED_MAX_ENTRIES) {
      const oldestKey = knownFailedKeys.keys().next().value
      if (oldestKey === undefined) break
      knownFailedKeys.delete(oldestKey)
    }
  }

  knownFailedKeys.delete(key)
  knownFailedKeys.set(key, now + THUMBNAIL_FAILED_TTL_MS)
  failedCacheEpoch.value++
}

export function isThumbnailKnownFailed(sourceId: string, location: string, now = Date.now()): boolean {
  // 订阅 epoch，确保 online 事件、bumpThumbnailVersion 或清理后组件能够响应式重判。
  if (failedCacheEpoch.value < 0 || !sourceId) return false
  const key = thumbnailIdentityKey(sourceId, location)
  const expiresAt = knownFailedKeys.get(key)
  if (expiresAt === undefined) return false
  if (expiresAt <= now) {
    knownFailedKeys.delete(key)
    return false
  }
  return true
}

export function clearThumbnailFailedCache(): void {
  if (knownFailedKeys.size === 0) return
  knownFailedKeys.clear()
  failedCacheEpoch.value++
}

export function markThumbnailBackfillAttempted(sourceId: string, location: string, isVideo = false): void {
  if (!sourceId) return
  const key = thumbnailIdentityKey(sourceId, location)
  attemptedBackfillKeys.add(key)
  if (isVideo) videoTrackedKeys.add(key)
}

export function isThumbnailBackfillAttempted(sourceId: string, location: string): boolean {
  if (!sourceId) return false
  return attemptedBackfillKeys.has(thumbnailIdentityKey(sourceId, location))
}

export function bumpThumbnailVersion(sourceId: string): number {
  if (!sourceId) return 0
  const prefix = `${sourceId}:`
  let clearedFailed = false
  for (const key of knownFailedKeys.keys()) {
    if (key.startsWith(prefix)) {
      knownFailedKeys.delete(key)
      clearedFailed = true
    }
  }
  if (clearedFailed) {
    failedCacheEpoch.value++
  }
  const next = (thumbnailVersions[sourceId] ?? 0) + 1
  thumbnailVersions[sourceId] = next
  return next
}

/** 切换视频缩略图随机抽帧模式时，仅失效视频来源缓存并推进视频版本号，不触发图片/音乐/文档重拉。 */
export function bumpVideoThumbnailVersion(): number {
  let clearedFailed = false
  for (const key of videoTrackedKeys) {
    knownCachedKeys.delete(key)
    attemptedBackfillKeys.delete(key)
    if (knownFailedKeys.delete(key)) {
      clearedFailed = true
    }
  }
  videoTrackedKeys.clear()
  if (clearedFailed) {
    failedCacheEpoch.value++
  }
  videoThumbnailEpoch.value += 1
  return videoThumbnailEpoch.value
}

export function getThumbnailVersion(sourceId: string | null | undefined, isVideo = false): number {
  if (!sourceId) return 0
  const base = thumbnailVersions[sourceId] ?? 0
  return isVideo ? base + videoThumbnailEpoch.value : base
}

export function clearThumbnailStateForSource(sourceId: string): void {
  if (!sourceId) return
  const prefix = `${sourceId}:`
  for (const key of knownCachedKeys) {
    if (key.startsWith(prefix)) knownCachedKeys.delete(key)
  }
  let clearedFailed = false
  for (const key of knownFailedKeys.keys()) {
    if (key.startsWith(prefix)) {
      knownFailedKeys.delete(key)
      clearedFailed = true
    }
  }
  if (clearedFailed) {
    failedCacheEpoch.value++
  }
  for (const key of attemptedBackfillKeys) {
    if (key.startsWith(prefix)) attemptedBackfillKeys.delete(key)
  }
  for (const key of videoTrackedKeys) {
    if (key.startsWith(prefix)) videoTrackedKeys.delete(key)
  }
  delete thumbnailVersions[sourceId]
}

export function resetThumbnailState(): void {
  knownCachedKeys.clear()
  if (knownFailedKeys.size > 0) {
    knownFailedKeys.clear()
    failedCacheEpoch.value++
  }
  attemptedBackfillKeys.clear()
  videoTrackedKeys.clear()
  videoThumbnailEpoch.value = 0
  for (const key of Object.keys(thumbnailVersions)) {
    delete thumbnailVersions[key]
  }
}
