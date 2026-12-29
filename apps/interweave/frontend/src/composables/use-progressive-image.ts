import { DEFAULT_CDN_ORIGIN, isCloudflareImageTransformUrl, selectCloudflareImageWidth } from '@greypan/asset-cdn'
import { computed, type MaybeRefOrGetter, ref, toValue, watch } from 'vue'

import { resolveProgressiveImageLayers } from '@/utils/library/progressive-image'
import { buildAdaptiveThumbnailUrl, selectThumbnailSizeTier } from '@/utils/library/thumbnail'
import { getBestLoadedThumbnail } from '@/utils/library/thumbnail-state'

export interface NaturalSize {
  width: number
  height: number
}

export interface UseProgressiveImageOptions {
  src: MaybeRefOrGetter<string>
  thumbnailSrc?: MaybeRefOrGetter<string | null | undefined>
  sourceId?: MaybeRefOrGetter<string | null | undefined>
  sourceLocation?: MaybeRefOrGetter<string | null | undefined>
  isVideo?: MaybeRefOrGetter<boolean | undefined>
  sourceWidth?: MaybeRefOrGetter<number | null | undefined>
  sourceHeight?: MaybeRefOrGetter<number | null | undefined>
  /** 唯一尺寸输入：拿到首个 > 0 宽度后一次性计算并锁定 fitWidth / fitUrl，不随 resize 重发请求。 */
  targetWidth?: MaybeRefOrGetter<number | undefined>
  targetHeight?: MaybeRefOrGetter<number | undefined>
  version?: MaybeRefOrGetter<number | undefined>
  onLoad?: () => void
  onError?: () => void
}

function readWindowDpr(): number {
  if (typeof window === 'undefined') return 1
  const raw = window.devicePixelRatio
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 1
}

function isPositiveDimension(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function computeFitTarget(
  baseUrl: string,
  targetWidth: number,
  targetHeight: number | undefined,
  version: number | undefined,
  origin = DEFAULT_CDN_ORIGIN
): { url: string; width: number } | null {
  const dpr = readWindowDpr()
  const cssHeight =
    typeof targetHeight === 'number' && Number.isFinite(targetHeight) && targetHeight > 0 ? targetHeight : targetWidth
  const sizeTier = selectThumbnailSizeTier(targetWidth, cssHeight, dpr)
  const cloudflareWidth = selectCloudflareImageWidth(targetWidth, { dpr })
  const url = buildAdaptiveThumbnailUrl(baseUrl, sizeTier, version, cloudflareWidth, origin)
  if (!url) return null
  const width = isCloudflareImageTransformUrl(baseUrl, origin) ? cloudflareWidth : sizeTier
  return { url, width }
}

/**
 * 三层渐进图像加载状态管理（cached → fit → main）：
 * - 单一状态源：仅由内部 mainLoaded / mainFailed 驱动，主图加载完成或失败后立即卸载前两层；
 * - fit 档位在拿到首个有效正宽度时计算一次并锁定，切换 src 或 reset() 时重置。
 */
export function useProgressiveImage(options: UseProgressiveImageOptions) {
  const mainLoaded = ref(false)
  const mainFailed = ref(false)
  const cachedFailed = ref(false)
  const fitFailed = ref(false)
  const mainNatural = ref<NaturalSize | null>(null)
  const fitNatural = ref<NaturalSize | null>(null)
  const cachedNatural = ref<NaturalSize | null>(null)

  const lockedFit = ref<{ url: string; width: number } | null>(null)
  const cachedCandidate = ref<{ url: string; width: number | null } | null>(null)
  let loadEmitted = false

  function captureCachedCandidate() {
    const sourceId = toValue(options.sourceId) ?? ''
    const sourceLocation = toValue(options.sourceLocation) ?? ''
    const isVideo = Boolean(toValue(options.isVideo))
    if (sourceId) {
      const hit = getBestLoadedThumbnail(sourceId, sourceLocation, isVideo)
      if (hit) {
        cachedCandidate.value = { url: hit.url, width: hit.width }
        return
      }
    }
    const fallback = toValue(options.thumbnailSrc) ?? null
    cachedCandidate.value = fallback ? { url: fallback, width: null } : null
  }

  function tryLockFit() {
    if (lockedFit.value) return
    const baseUrl = toValue(options.thumbnailSrc)
    const width = toValue(options.targetWidth)
    if (!baseUrl || typeof width !== 'number' || !Number.isFinite(width) || width <= 0) return
    const height = toValue(options.targetHeight)
    const version = options.version !== undefined ? toValue(options.version) : undefined
    lockedFit.value = computeFitTarget(baseUrl, width, height, version)
  }

  function reset() {
    loadEmitted = false
    mainLoaded.value = false
    mainFailed.value = false
    cachedFailed.value = false
    fitFailed.value = false
    mainNatural.value = null
    fitNatural.value = null
    cachedNatural.value = null
    lockedFit.value = null
    captureCachedCandidate()
    tryLockFit()
  }

  watch(
    () =>
      [
        toValue(options.src),
        toValue(options.thumbnailSrc) ?? '',
        toValue(options.sourceId) ?? '',
        toValue(options.sourceLocation) ?? '',
        Boolean(toValue(options.isVideo)),
        options.version !== undefined ? toValue(options.version) : undefined
      ] as const,
    () => {
      reset()
    },
    { immediate: true, flush: 'sync' }
  )

  watch(
    () => toValue(options.targetWidth),
    () => {
      tryLockFit()
    },
    { immediate: true, flush: 'sync' }
  )

  const layers = computed(() =>
    resolveProgressiveImageLayers({
      mainSrc: toValue(options.src),
      cachedSrc: cachedCandidate.value?.url ?? null,
      cachedWidth: cachedCandidate.value?.width ?? null,
      fitSrc: lockedFit.value?.url ?? null,
      fitWidth: lockedFit.value?.width ?? null,
      cachedFailed: cachedFailed.value,
      fitFailed: fitFailed.value
    })
  )

  const showUnderlays = computed(() => !mainLoaded.value && !mainFailed.value)
  const cachedSrc = computed(() => (showUnderlays.value ? layers.value.cachedSrc : null))
  const fitSrc = computed(() => (showUnderlays.value ? layers.value.fitSrc : null))
  const mainSrc = computed(() => layers.value.mainSrc)

  /**
   * 优先级：main natural → sourceWidth/sourceHeight → fit natural → cached natural。
   * 注意：在 main 解码完成前仍优先使用后端记录的 sourceWidth/sourceHeight，
   * main 完成加载后以真实解码尺寸纠正 EXIF 旋转或过期元数据。
   */
  const effectiveNatural = computed<NaturalSize | null>(() => {
    if (mainNatural.value) return mainNatural.value
    const sw = toValue(options.sourceWidth)
    const sh = toValue(options.sourceHeight)
    if (isPositiveDimension(sw) && isPositiveDimension(sh)) {
      return { width: sw, height: sh }
    }
    return fitNatural.value ?? cachedNatural.value
  })

  function setNatural(target: typeof mainNatural, width: number, height: number) {
    if (isPositiveDimension(width) && isPositiveDimension(height)) {
      target.value = { width, height }
    }
  }

  function onCachedLoad(el: HTMLImageElement) {
    setNatural(cachedNatural, el.naturalWidth, el.naturalHeight)
  }

  function onCachedError() {
    cachedFailed.value = true
  }

  function onFitLoad(el: HTMLImageElement) {
    setNatural(fitNatural, el.naturalWidth, el.naturalHeight)
  }

  function onFitError() {
    fitFailed.value = true
  }

  function onMainLoad(el: HTMLImageElement) {
    if (loadEmitted) return
    loadEmitted = true
    setNatural(mainNatural, el.naturalWidth, el.naturalHeight)
    mainLoaded.value = true
    mainFailed.value = false
    options.onLoad?.()
  }

  function onMainError() {
    mainFailed.value = true
    options.onError?.()
  }

  return {
    cachedSrc,
    fitSrc,
    mainSrc,
    mainLoaded,
    mainFailed,
    effectiveNatural,
    onCachedLoad,
    onCachedError,
    onFitLoad,
    onFitError,
    onMainLoad,
    onMainError,
    reset
  }
}
