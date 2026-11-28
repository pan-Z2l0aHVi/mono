import { reactive } from 'vue'

/**
 * 会话级缩略图缓存与机会性回填状态：
 * - knownCachedKeys：按 `${sourceId}:${location}` 记下已知有后端缓存的来源，PreviewDrawer 跳过重复 HEAD；
 * - attemptedBackfillKeys：按 `${sourceId}:${location}` 记下本会话已走到终态（204 / SecurityError / 4 次黑帧用尽）的来源；
 * - thumbnailVersions：按 sourceId 维护响应式版本号，回填 204 后递增以驱动已挂载缩略图穿透缓存重拉。
 */
const knownCachedKeys = new Set<string>()
const attemptedBackfillKeys = new Set<string>()
const thumbnailVersions = reactive<Record<string, number>>({})

export function thumbnailIdentityKey(sourceId: string, location: string): string {
  return `${sourceId}:${location}`
}

export function markThumbnailKnownCached(sourceId: string, location: string): void {
  if (!sourceId) return
  knownCachedKeys.add(thumbnailIdentityKey(sourceId, location))
}

export function isThumbnailKnownCached(sourceId: string, location: string): boolean {
  if (!sourceId) return false
  return knownCachedKeys.has(thumbnailIdentityKey(sourceId, location))
}

export function markThumbnailBackfillAttempted(sourceId: string, location: string): void {
  if (!sourceId) return
  attemptedBackfillKeys.add(thumbnailIdentityKey(sourceId, location))
}

export function isThumbnailBackfillAttempted(sourceId: string, location: string): boolean {
  if (!sourceId) return false
  return attemptedBackfillKeys.has(thumbnailIdentityKey(sourceId, location))
}

export function bumpThumbnailVersion(sourceId: string): number {
  if (!sourceId) return 0
  const next = (thumbnailVersions[sourceId] ?? 0) + 1
  thumbnailVersions[sourceId] = next
  return next
}

export function getThumbnailVersion(sourceId: string | null | undefined): number {
  if (!sourceId) return 0
  return thumbnailVersions[sourceId] ?? 0
}

export function clearThumbnailStateForSource(sourceId: string): void {
  if (!sourceId) return
  const prefix = `${sourceId}:`
  for (const key of knownCachedKeys) {
    if (key.startsWith(prefix)) knownCachedKeys.delete(key)
  }
  for (const key of attemptedBackfillKeys) {
    if (key.startsWith(prefix)) attemptedBackfillKeys.delete(key)
  }
  delete thumbnailVersions[sourceId]
}

export function resetThumbnailState(): void {
  knownCachedKeys.clear()
  attemptedBackfillKeys.clear()
  for (const key of Object.keys(thumbnailVersions)) {
    delete thumbnailVersions[key]
  }
}
