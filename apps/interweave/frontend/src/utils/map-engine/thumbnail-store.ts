import { isCloudflareImageTransformUrl, selectCloudflareImageWidth } from '@greypan/web-ui/cloudflare-image-url'

import {
  INTERWEAVE_CDN_ORIGIN,
  buildAdaptiveThumbnailUrl,
  isCrossOriginMediaUrl,
  selectThumbnailSizeTier
} from '@/utils/library/thumbnail'

interface ThumbEntry {
  baseUrl: string
  status: 'loading' | 'loaded' | 'error'
  img: HTMLImageElement
}

interface ThumbDemand {
  tier: number
  cloudflare: boolean
}

export interface MapThumbnailStoreOptions {
  dpr?: number
  origin?: string
  maxEntries?: number
  requestFrame?: () => void
  createImage?: () => HTMLImageElement
}

export interface MapThumbnailStore {
  beginFrame: () => void
  getOrRequest: (baseUrl: string, screenDiameter: number) => HTMLImageElement | null
  flush: () => void
  setDpr: (dpr: number) => void
  reset: () => void
}

const DEFAULT_MAX_ENTRIES = 256

export function createMapThumbnailStore(options: MapThumbnailStoreOptions = {}): MapThumbnailStore {
  const origin = options.origin ?? INTERWEAVE_CDN_ORIGIN
  const maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES)
  const createImage = options.createImage ?? (() => new Image())
  const thumbCache = new Map<string, ThumbEntry>()
  const lastLoadedByBase = new Map<string, HTMLImageElement>()
  const latestUrlByBase = new Map<string, string>()
  const tierByBase = new Map<string, number>()
  const frameDemands = new Map<string, ThumbDemand>()
  let dpr = options.dpr ?? 1
  let epoch = 0

  function reset() {
    epoch++
    thumbCache.clear()
    lastLoadedByBase.clear()
    latestUrlByBase.clear()
    tierByBase.clear()
    frameDemands.clear()
  }

  function trimCache() {
    while (thumbCache.size > maxEntries) {
      const oldest = thumbCache.keys().next().value
      if (oldest === undefined) break
      const entry = thumbCache.get(oldest)
      thumbCache.delete(oldest)
      if (entry && latestUrlByBase.get(entry.baseUrl) === oldest) {
        latestUrlByBase.delete(entry.baseUrl)
        lastLoadedByBase.delete(entry.baseUrl)
        tierByBase.delete(entry.baseUrl)
      }
    }
  }

  function ensureRequest(baseUrl: string, resolvedUrl: string) {
    latestUrlByBase.set(baseUrl, resolvedUrl)
    const existing = thumbCache.get(resolvedUrl)
    if (existing) {
      thumbCache.delete(resolvedUrl)
      thumbCache.set(resolvedUrl, existing)
      if (existing.status === 'loaded') {
        lastLoadedByBase.set(baseUrl, existing.img)
      }
      return
    }

    const img = createImage()
    const entry: ThumbEntry = { baseUrl, status: 'loading', img }
    const requestEpoch = epoch
    thumbCache.set(resolvedUrl, entry)
    trimCache()
    if (isCrossOriginMediaUrl(resolvedUrl)) {
      img.crossOrigin = 'anonymous'
    }
    img.onload = () => {
      if (requestEpoch !== epoch || thumbCache.get(resolvedUrl) !== entry) return
      entry.status = 'loaded'
      if (latestUrlByBase.get(baseUrl) === resolvedUrl) {
        lastLoadedByBase.set(baseUrl, img)
        options.requestFrame?.()
      }
    }
    img.onerror = () => {
      if (requestEpoch !== epoch || thumbCache.get(resolvedUrl) !== entry) return
      entry.status = 'error'
    }
    img.src = resolvedUrl
  }

  function getOrRequest(baseUrl: string, screenDiameter: number): HTMLImageElement | null {
    if (!baseUrl || (typeof Image === 'undefined' && !options.createImage)) return null
    const cloudflare = isCloudflareImageTransformUrl(baseUrl, origin)
    const previousTier = tierByBase.get(baseUrl)
    const tier = cloudflare
      ? selectCloudflareImageWidth(screenDiameter, { dpr, currentWidth: previousTier })
      : selectThumbnailSizeTier(screenDiameter, screenDiameter, dpr, previousTier)
    if (tier > 0) {
      const existingDemand = frameDemands.get(baseUrl)
      if (!existingDemand || tier > existingDemand.tier) {
        frameDemands.set(baseUrl, { tier, cloudflare })
      }
    }

    const latestUrl = latestUrlByBase.get(baseUrl)
    if (latestUrl) {
      const entry = thumbCache.get(latestUrl)
      if (entry?.status === 'loaded') return entry.img
    }
    return lastLoadedByBase.get(baseUrl) ?? null
  }

  function flush() {
    for (const [baseUrl, demand] of frameDemands) {
      tierByBase.set(baseUrl, demand.tier)
      const resolvedUrl =
        buildAdaptiveThumbnailUrl(
          baseUrl,
          demand.tier,
          undefined,
          demand.cloudflare ? demand.tier : undefined,
          origin
        ) ?? baseUrl
      ensureRequest(baseUrl, resolvedUrl)
    }
  }

  function setDpr(nextDpr: number) {
    dpr = Number.isFinite(nextDpr) && nextDpr > 0 ? Math.max(1, nextDpr) : 1
  }

  return {
    beginFrame: () => frameDemands.clear(),
    getOrRequest,
    flush,
    setDpr,
    reset
  }
}
