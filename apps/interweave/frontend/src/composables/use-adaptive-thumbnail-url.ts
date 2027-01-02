import { DEFAULT_CDN_ORIGIN, isCloudflareImageTransformUrl, selectCloudflareImageWidth } from '@greypan/asset-cdn'
import { computed, type MaybeRefOrGetter, onMounted, onScopeDispose, ref, type Ref, toValue, watch } from 'vue'

import { buildAdaptiveThumbnailUrl, selectThumbnailSizeTier } from '@/utils/library/thumbnail'

export interface ThumbnailSlotState {
  key: number
  src: string | null
  ready: boolean
  /** 槽位发起请求时固化的宽度口径快照（Cloudflare 为 cloudflareWidthTier，后端动态缩略图为 sizeTier）。 */
  width: number
  /** 槽位发起请求时固化的版本号快照，防止异步 decode 完成后复活过期缓存。 */
  version: number
}

export interface LoadedAdaptiveThumbnail {
  url: string
  width: number
  version: number
  slotIdx: 0 | 1
}

export interface UseAdaptiveThumbnailOptions {
  targetRef: Ref<HTMLElement | null>
  baseUrl: MaybeRefOrGetter<string | null | undefined>
  fallbackWidth: MaybeRefOrGetter<number>
  fallbackHeight: MaybeRefOrGetter<number>
  objectFit?: MaybeRefOrGetter<'cover' | 'contain' | 'fill' | undefined>
  sourceWidth?: MaybeRefOrGetter<number | undefined>
  sourceHeight?: MaybeRefOrGetter<number | undefined>
  version?: MaybeRefOrGetter<number | undefined>
  skip?: MaybeRefOrGetter<boolean>
  /** 固定尺寸缩略图可关闭 ResizeObserver 与挂载期 DOM 尺寸读取，直接使用 fallbackWidth/fallbackHeight 计算档位（默认 true，仅在初始化时读取）。 */
  observeResize?: boolean
  debounceMs?: number
  onLoad?: (loaded: LoadedAdaptiveThumbnail) => void
  onError?: () => void
}

function resolveSnapshotWidth(
  baseUrl: string | null | undefined,
  sizeTier: number,
  cloudflareWidthTier: number,
  origin = DEFAULT_CDN_ORIGIN
): number {
  return baseUrl && isCloudflareImageTransformUrl(baseUrl, origin) ? cloudflareWidthTier : sizeTier
}

// ============================================================================
// 模块级共享 ResizeObserver 与 DPR 监听（避免上百个卡片各自创建监听器）
// ============================================================================

type ResizeCallback = (width: number, height: number) => void

let sharedResizeObserver: ResizeObserver | null = null
const resizeListeners = new WeakMap<Element, ResizeCallback>()

function getSharedResizeObserver(): ResizeObserver | null {
  if (typeof window === 'undefined' || typeof window.ResizeObserver !== 'function') {
    return null
  }
  if (!sharedResizeObserver) {
    sharedResizeObserver = new window.ResizeObserver(entries => {
      for (const entry of entries) {
        const cb = resizeListeners.get(entry.target)
        if (!cb) continue
        const { width, height } = entry.contentRect
        cb(width, height)
      }
    })
  }
  return sharedResizeObserver
}

function observeElementResize(el: Element, cb: ResizeCallback) {
  const observer = getSharedResizeObserver()
  if (!observer) return
  resizeListeners.set(el, cb)
  observer.observe(el)
}

function unobserveElementResize(el: Element) {
  resizeListeners.delete(el)
  sharedResizeObserver?.unobserve(el)
}

const sharedDpr = ref<number>(readWindowDpr())
let dprMql: MediaQueryList | null = null
let dprMqlHandler: (() => void) | null = null
let dprResizeBound = false
let dprResizeTimer: ReturnType<typeof setTimeout> | null = null
let dprConsumers = 0

function readWindowDpr(): number {
  if (typeof window === 'undefined') return 1
  const raw = window.devicePixelRatio
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 1
}

function detachDprMql() {
  if (dprMql && dprMqlHandler) {
    if (typeof dprMql.removeEventListener === 'function') {
      dprMql.removeEventListener('change', dprMqlHandler)
    }
  }
  dprMql = null
  dprMqlHandler = null
}

function syncDprListener() {
  if (typeof window === 'undefined') return
  const nextDpr = readWindowDpr()
  if (sharedDpr.value !== nextDpr) {
    sharedDpr.value = nextDpr
  }
  detachDprMql()
  if (dprConsumers <= 0 || typeof window.matchMedia !== 'function') return

  try {
    const mql = window.matchMedia(`(resolution: ${nextDpr}dppx)`)
    const handler = () => {
      syncDprListener()
    }
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handler)
      dprMql = mql
      dprMqlHandler = handler
    }
  } catch {
    // 部分受限环境不支持 resolution media query，由 resize 兜底。
  }
}

function handleWindowResizeForDpr() {
  if (dprResizeTimer !== null) {
    clearTimeout(dprResizeTimer)
  }
  dprResizeTimer = setTimeout(() => {
    dprResizeTimer = null
    const nextDpr = readWindowDpr()
    if (nextDpr !== sharedDpr.value) {
      syncDprListener()
    }
  }, 150)
}

function retainDprObserver() {
  dprConsumers++
  if (dprConsumers === 1) {
    syncDprListener()
    if (typeof window !== 'undefined' && !dprResizeBound) {
      window.addEventListener('resize', handleWindowResizeForDpr, { passive: true })
      dprResizeBound = true
    }
  }
}

function releaseDprObserver() {
  dprConsumers = Math.max(0, dprConsumers - 1)
  if (dprConsumers === 0) {
    detachDprMql()
    if (dprResizeTimer !== null) {
      clearTimeout(dprResizeTimer)
      dprResizeTimer = null
    }
    if (typeof window !== 'undefined' && dprResizeBound) {
      window.removeEventListener('resize', handleWindowResizeForDpr)
      dprResizeBound = false
    }
  }
}

/** 仅用于前端单元测试在切换 window.devicePixelRatio 后重置共享状态。 */
export function resetAdaptiveThumbnailGlobalsForTest() {
  detachDprMql()
  if (dprResizeTimer !== null) {
    clearTimeout(dprResizeTimer)
    dprResizeTimer = null
  }
  if (typeof window !== 'undefined' && dprResizeBound) {
    window.removeEventListener('resize', handleWindowResizeForDpr)
    dprResizeBound = false
  }
  dprConsumers = 0
  sharedDpr.value = readWindowDpr()
  sharedResizeObserver?.disconnect()
  sharedResizeObserver = null
}

// ============================================================================
// 统一自适应缩略图 + 双槽位无闪烁切换 Composable
// ============================================================================

export function useAdaptiveThumbnailUrl(options: UseAdaptiveThumbnailOptions) {
  const debounceMs = options.debounceMs ?? 150
  const observeResize = options.observeResize ?? true

  retainDprObserver()

  const measuredSize = ref<{ width: number; height: number } | null>(null)

  const currentDpr = computed(() => {
    // 兼容未触发 matchMedia 变更的单测环境：当无监听或处于 jsdom 时读取实时 devicePixelRatio
    if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
      return readWindowDpr()
    }
    return sharedDpr.value
  })

  const effectiveSize = computed(() => {
    if (measuredSize.value && measuredSize.value.width > 0 && measuredSize.value.height > 0) {
      return measuredSize.value
    }
    return {
      width: toValue(options.fallbackWidth),
      height: toValue(options.fallbackHeight)
    }
  })

  const sizeTier = ref<number>(
    selectThumbnailSizeTier(effectiveSize.value.width, effectiveSize.value.height, currentDpr.value)
  )
  const effectiveCloudflareWidth = computed(() => {
    const size = effectiveSize.value
    const fit = toValue(options.objectFit) ?? 'cover'
    const sourceWidth = toValue(options.sourceWidth) ?? 0
    const sourceHeight = toValue(options.sourceHeight) ?? 0
    if (fit === 'cover' && size.width > 0 && size.height > 0 && sourceWidth > 0 && sourceHeight > 0) {
      return Math.max(size.width, size.height * (sourceWidth / sourceHeight))
    }
    return size.width
  })
  const cloudflareWidthTier = ref<number>(
    selectCloudflareImageWidth(effectiveCloudflareWidth.value, { dpr: currentDpr.value })
  )

  let resizeDebounceTimer: ReturnType<typeof setTimeout> | null = null
  function clearResizeTimer() {
    if (resizeDebounceTimer !== null) {
      clearTimeout(resizeDebounceTimer)
      resizeDebounceTimer = null
    }
  }

  function recomputeTierImmediate() {
    const next = selectThumbnailSizeTier(
      effectiveSize.value.width,
      effectiveSize.value.height,
      currentDpr.value,
      sizeTier.value
    )
    if (next !== sizeTier.value) {
      sizeTier.value = next
    }
    const nextCloudflareWidth = selectCloudflareImageWidth(effectiveCloudflareWidth.value, {
      dpr: currentDpr.value,
      currentWidth: cloudflareWidthTier.value
    })
    if (nextCloudflareWidth !== cloudflareWidthTier.value) {
      cloudflareWidthTier.value = nextCloudflareWidth
    }
  }

  function scheduleTierRecompute() {
    clearResizeTimer()
    resizeDebounceTimer = setTimeout(() => {
      resizeDebounceTimer = null
      recomputeTierImmediate()
    }, debounceMs)
  }

  // 当静态 hint（如 cardSize 切换）或 DPR 变化时，按防抖更新档位
  watch(
    () =>
      [
        toValue(options.fallbackWidth),
        toValue(options.fallbackHeight),
        toValue(options.objectFit),
        toValue(options.sourceWidth),
        toValue(options.sourceHeight),
        currentDpr.value
      ] as const,
    () => {
      if (!measuredSize.value) {
        recomputeTierImmediate()
      } else {
        scheduleTierRecompute()
      }
    }
  )

  // 监听 targetRef 绑定共享 ResizeObserver（固定尺寸缩略图可通过 observeResize: false 跳过 DOM 尺寸读取与观察）
  let observedEl: HTMLElement | null = null
  if (observeResize) {
    watch(
      options.targetRef,
      el => {
        if (observedEl) {
          unobserveElementResize(observedEl)
          observedEl = null
        }
        measuredSize.value = null
        if (el) {
          observedEl = el
          if (el.clientWidth > 0 && el.clientHeight > 0) {
            measuredSize.value = { width: el.clientWidth, height: el.clientHeight }
          }
          observeElementResize(el, (width, height) => {
            if (width <= 0 || height <= 0) return
            measuredSize.value = { width, height }
            scheduleTierRecompute()
          })
        }
      },
      { flush: 'post', immediate: true }
    )

    onMounted(() => {
      const el = options.targetRef.value
      if (el && el.clientWidth > 0 && el.clientHeight > 0) {
        measuredSize.value = { width: el.clientWidth, height: el.clientHeight }
        recomputeTierImmediate()
      }
    })
  }

  // 双槽位 A/B 状态机
  const slots = ref<[ThumbnailSlotState, ThumbnailSlotState]>([
    { key: 0, src: null, ready: false, width: 0, version: 0 },
    { key: 0, src: null, ready: false, width: 0, version: 0 }
  ])
  const activeSlot = ref<0 | 1>(0)
  const pendingSlot = ref<0 | 1 | null>(null)
  const failed = ref(false)
  const hasDisplayed = ref(false)

  const targetUrl = computed(() => {
    if (toValue(options.skip)) return null
    const base = toValue(options.baseUrl)
    if (!base) return null
    const ver = options.version !== undefined ? toValue(options.version) : undefined
    return buildAdaptiveThumbnailUrl(base, sizeTier.value, ver, cloudflareWidthTier.value)
  })

  const identityKey = computed(() => {
    const base = toValue(options.baseUrl) ?? ''
    const ver = options.version !== undefined ? (toValue(options.version) ?? 0) : 0
    const skip = Boolean(toValue(options.skip))
    return `${skip ? '1' : '0'}|${base}|${ver}`
  })

  let prevIdentity = ''
  watch(
    [identityKey, targetUrl],
    ([nextId, nextUrl]) => {
      const idChanged = nextId !== prevIdentity
      prevIdentity = nextId
      const base = toValue(options.baseUrl)
      const snapshotWidth = resolveSnapshotWidth(base, sizeTier.value, cloudflareWidthTier.value)
      const snapshotVersion = options.version !== undefined ? (toValue(options.version) ?? 0) : 0

      if (idChanged) {
        failed.value = false
        hasDisplayed.value = false
        pendingSlot.value = null
        activeSlot.value = 0
        slots.value[0] = {
          key: slots.value[0].key + 1,
          src: nextUrl,
          ready: false,
          width: nextUrl ? snapshotWidth : 0,
          version: snapshotVersion
        }
        slots.value[1] = {
          key: slots.value[1].key + 1,
          src: null,
          ready: false,
          width: 0,
          version: 0
        }
        return
      }

      // 仅 sizeTier 变化
      const currentActive = slots.value[activeSlot.value]
      if (!nextUrl) {
        pendingSlot.value = null
        return
      }
      if (currentActive.src === nextUrl && currentActive.ready) {
        pendingSlot.value = null
        return
      }

      if (currentActive.ready && currentActive.src) {
        const nextSlotIdx: 0 | 1 = activeSlot.value === 0 ? 1 : 0
        slots.value[nextSlotIdx] = {
          key: slots.value[nextSlotIdx].key + 1,
          src: nextUrl,
          ready: false,
          width: snapshotWidth,
          version: snapshotVersion
        }
        pendingSlot.value = nextSlotIdx
      } else {
        // 尚无已展示的图（含首次加载失败后切档重试）：直接更新激活槽位重试
        failed.value = false
        pendingSlot.value = null
        slots.value[activeSlot.value] = {
          key: currentActive.key + 1,
          src: nextUrl,
          ready: false,
          width: snapshotWidth,
          version: snapshotVersion
        }
      }
    },
    { immediate: true }
  )

  function onSlotLoad(slotIdx: 0 | 1) {
    const slot = slots.value[slotIdx]
    if (!slot.src) return
    const loaded: LoadedAdaptiveThumbnail = {
      url: slot.src,
      width: slot.width,
      version: slot.version,
      slotIdx
    }
    slot.ready = true

    if (slotIdx === pendingSlot.value) {
      const oldIdx = activeSlot.value
      activeSlot.value = slotIdx
      pendingSlot.value = null
      slots.value[oldIdx] = {
        key: slots.value[oldIdx].key,
        src: null,
        ready: false,
        width: 0,
        version: 0
      }
      failed.value = false
      hasDisplayed.value = true
      options.onLoad?.(loaded)
      return
    }

    if (slotIdx === activeSlot.value) {
      failed.value = false
      hasDisplayed.value = true
      options.onLoad?.(loaded)
    }
  }

  function onSlotError(slotIdx: 0 | 1) {
    if (slotIdx === pendingSlot.value) {
      // 切档预加载失败：丢弃过渡槽位，保留当前已显示的旧图
      slots.value[slotIdx] = {
        key: slots.value[slotIdx].key,
        src: null,
        ready: false,
        width: 0,
        version: 0
      }
      pendingSlot.value = null
      return
    }
    if (slotIdx === activeSlot.value) {
      slots.value[slotIdx].ready = false
      failed.value = true
      options.onError?.()
    }
  }

  function syncCachedComplete(el: HTMLImageElement | null, slotIdx: 0 | 1) {
    const slot = slots.value[slotIdx]
    if (!el || !slot.src) return
    if (el.getAttribute('src') === slot.src && el.complete && el.naturalWidth > 0) {
      if (slotIdx !== activeSlot.value && typeof el.decode === 'function') {
        const expectedSrc = slot.src
        void el
          .decode()
          .catch(() => undefined)
          .finally(() => {
            if (slots.value[slotIdx].src === expectedSrc) {
              onSlotLoad(slotIdx)
            }
          })
        return
      }
      onSlotLoad(slotIdx)
    }
  }

  const activeSrc = computed(() => slots.value[activeSlot.value].src)
  const isReady = computed(() => slots.value[activeSlot.value].ready)

  onScopeDispose(() => {
    clearResizeTimer()
    if (observedEl) {
      unobserveElementResize(observedEl)
      observedEl = null
    }
    releaseDprObserver()
  })

  return {
    effectiveSize,
    sizeTier,
    cloudflareWidthTier,
    targetUrl,
    slots,
    activeSlot,
    pendingSlot,
    activeSrc,
    isReady,
    hasDisplayed,
    failed,
    onSlotLoad,
    onSlotError,
    syncCachedComplete
  }
}
