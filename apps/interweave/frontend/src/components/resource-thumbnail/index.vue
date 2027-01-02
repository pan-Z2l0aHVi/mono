<script setup lang="ts">
import { lucideTriangleAlert } from '@greypan/icons/lucide'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import { useAdaptiveThumbnailUrl } from '@/composables/use-adaptive-thumbnail-url'
import type { ResourceKind, ResourceSourceView } from '@/stores/library'
import { resourceIcon, resourceKindClass, unavailableResourceIcon } from '@/utils/library/presentation'
import {
  getThumbnailVersion,
  isThumbnailKnownFailed,
  markThumbnailKnownCached,
  markThumbnailKnownFailed,
  recordLoadedThumbnail
} from '@/utils/library/thumbnail-state'

import AdaptiveThumbnailSlots from '../adaptive-thumbnail-slots/index.vue'

const LOADING_REVEAL_DELAY_MS = 250

const props = defineProps<{
  kind: ResourceKind
  detail?: boolean
  hintSize?: number
  unavailable?: boolean
  source: ResourceSourceView | null
  mediaUrl: string | null
  /**
   * 服务端派生缩略图的地址（含正式 `/resource-thumbnail/<id>` 与待添加 `/pending-resource-thumbnail/<token>`）。
   * 有值时始终优先展示它：列表与弹窗绝不创建离屏 `<video>`，也不在列表层读原图做 canvas 回填。
   */
  thumbnailUrl?: string | null
}>()

const containerRef = ref<HTMLElement | null>(null)
const faviconRef = ref<HTMLImageElement | null>(null)
const slotImgRefs = ref<[HTMLImageElement | null, HTMLImageElement | null]>([null, null])
const imageRef = ref<HTMLImageElement | null>(null)
const faviconReady = ref(false)
const faviconFailed = ref(false)
const favicon = computed(() => (props.source?.type === 'url' ? props.source.metadata?.faviconUrl || '' : ''))

const imageReady = ref(false)
const mediaFailed = ref(false)
const showPendingIndicators = ref(false)
const mediaKey = ref(0)

let unmounted = false
let pendingRevealTimer: ReturnType<typeof setTimeout> | null = null
let sourceEpoch = 0
const slotSourceEpochs: [number, number] = [0, 0]

watch(
  () => [props.source?.id ?? '', props.source?.location ?? ''] as const,
  () => {
    sourceEpoch += 1
  },
  { flush: 'sync' }
)

const thumbVersion = computed(() => getThumbnailVersion(props.source?.id, props.kind === 'video'))
const fallbackEdge = computed(() => (props.hintSize && props.hintSize > 0 ? props.hintSize : props.detail ? 96 : 40))
const thumbnailObjectFit = computed(() => (props.kind === 'web' ? 'contain' : 'cover'))

const isSupportedServerThumbKind = computed(
  () =>
    props.kind === 'image' ||
    props.kind === 'video' ||
    props.kind === 'audio' ||
    props.kind === 'document' ||
    props.kind === 'web'
)

const skipServerThumb = computed(
  () =>
    !props.thumbnailUrl ||
    !isSupportedServerThumbKind.value ||
    Boolean(props.source?.id && isThumbnailKnownFailed(props.source.id, props.source.location))
)

const adaptive = useAdaptiveThumbnailUrl({
  targetRef: containerRef,
  baseUrl: () => props.thumbnailUrl,
  fallbackWidth: fallbackEdge,
  fallbackHeight: fallbackEdge,
  objectFit: thumbnailObjectFit,
  sourceWidth: () => props.source?.width,
  sourceHeight: () => props.source?.height,
  version: thumbVersion,
  skip: skipServerThumb,
  observeResize: Boolean(props.detail),
  onLoad: loaded => {
    if (props.source?.id) {
      if (slotSourceEpochs[loaded.slotIdx] !== sourceEpoch) return
      const isVideo = props.kind === 'video'
      markThumbnailKnownCached(props.source.id, props.source.location, isVideo)
      recordLoadedThumbnail(props.source.id, props.source.location, loaded.url, loaded.width, loaded.version, isVideo)
    }
  },
  onError: () => {
    if (props.source?.id) {
      markThumbnailKnownFailed(props.source.id, props.source.location, Date.now(), props.kind === 'video')
    }
  }
})

// 图像兜底地址：仅在图像且服务端缩略图缺席/失败/静态跳过（如 SVG）时启用纯 <img> 展示。
// 远程 url 来源始终使用原始 location 兜底，避免列表滚动打穿原图流式代理缓存。
const displayImageFallbackUrl = computed(() => {
  if (props.kind !== 'image') return null
  if (props.source?.type === 'url') {
    return props.source.location || null
  }
  if (props.mediaUrl) {
    return props.source?.type === 'file' ? (props.source.available ? props.mediaUrl : null) : props.mediaUrl
  }
  return null
})

// 正式与待添加的图像/视频/音乐/文档来源均优先走后端缩略图；失效 file 来源仍可命中离线缩略图缓存。
// 后端视频缩略图 404 时直接回退静态图标，绝不在列表层创建离屏 <video>。
const serverThumbActive = computed(
  () => !skipServerThumb.value && !adaptive.failed.value && Boolean(adaptive.activeSrc.value)
)

const imageFallbackActive = computed(
  () =>
    props.kind === 'image' && !serverThumbActive.value && Boolean(displayImageFallbackUrl.value) && !mediaFailed.value
)

const faviconActive = computed(
  () => Boolean(favicon.value) && !faviconFailed.value && !serverThumbActive.value && !imageFallbackActive.value
)

function isImageElementComplete(el: HTMLImageElement | null, expectedSrc: string | null): boolean {
  if (!el || !expectedSrc) return false
  return el.getAttribute('src') === expectedSrc && el.complete && el.naturalWidth > 0
}

const serverThumbIsReady = computed(() => {
  if (!serverThumbActive.value) return false
  if (adaptive.isReady.value) return true
  const idx = adaptive.activeSlot.value
  return isImageElementComplete(slotImgRefs.value[idx], adaptive.slots.value[idx].src)
})

const imageFallbackIsReady = computed(
  () =>
    imageFallbackActive.value &&
    (imageReady.value || isImageElementComplete(imageRef.value, displayImageFallbackUrl.value))
)

const faviconIsReady = computed(
  () => faviconActive.value && (faviconReady.value || isImageElementComplete(faviconRef.value, favicon.value))
)

const isMediaLoading = computed(() => {
  if (serverThumbActive.value) return !serverThumbIsReady.value
  if (imageFallbackActive.value) return !imageFallbackIsReady.value
  if (faviconActive.value) return !faviconIsReady.value
  return false
})

const showLoadingSpinner = computed(() => isMediaLoading.value && showPendingIndicators.value)

// 通用防闪烁：图片/favicon 在 250ms 内加载期间不展示 fallback icon 与 loading，避免命中缓存或本地快速加载时一闪而过；
// 仅在无媒体源、加载失败或超过 250ms 仍未就绪时展示占位图标。
const showFallback = computed(() => {
  if (serverThumbIsReady.value || imageFallbackIsReady.value || faviconIsReady.value) {
    return false
  }
  if (isMediaLoading.value) return showPendingIndicators.value
  return true
})

// 真实缩略图或网站 favicon 就绪后切回中性底面，避免高饱和 fallback 底色从透明图、favicon 或圆角边缘透出。
const surfaceClass = computed(() => {
  if (faviconIsReady.value) {
    return 'bg-white ring-1 ring-inset ring-black/6 dark:bg-white/10 dark:ring-white/10'
  }
  if (serverThumbIsReady.value || imageFallbackIsReady.value) {
    return 'bg-(--wui-color-state-layer-hover)'
  }
  return resourceKindClass(props.kind)
})

function clearPendingIndicators() {
  if (pendingRevealTimer !== null) {
    clearTimeout(pendingRevealTimer)
    pendingRevealTimer = null
  }
  showPendingIndicators.value = false
}

function schedulePendingIndicators() {
  if (!isMediaLoading.value) {
    clearPendingIndicators()
    return
  }
  if (showPendingIndicators.value || pendingRevealTimer !== null) return
  pendingRevealTimer = setTimeout(() => {
    pendingRevealTimer = null
    if (!unmounted && isMediaLoading.value) {
      showPendingIndicators.value = true
    }
  }, LOADING_REVEAL_DELAY_MS)
}

watch(
  () =>
    [
      props.kind,
      props.source?.id,
      props.source?.location,
      props.mediaUrl,
      props.source?.available,
      props.thumbnailUrl,
      thumbVersion.value,
      favicon.value
    ] as const,
  (next, previous) => {
    if (
      previous &&
      next[0] === previous[0] &&
      next[1] === previous[1] &&
      next[2] === previous[2] &&
      next[3] === previous[3] &&
      next[4] === previous[4] &&
      next[5] === previous[5] &&
      next[6] === previous[6] &&
      next[7] === previous[7]
    ) {
      return
    }
    if (!previous || next[2] !== previous[2] || next[4] !== previous[4] || next[5] !== previous[5]) {
      mediaKey.value++
    }
    imageReady.value = false
    mediaFailed.value = false
    faviconReady.value = false
    faviconFailed.value = false
    clearPendingIndicators()
    schedulePendingIndicators()
  },
  { immediate: true }
)

watch(isMediaLoading, schedulePendingIndicators, { immediate: true })

onBeforeUnmount(() => {
  unmounted = true
  clearPendingIndicators()
})

function setSlotImgRef(el: unknown, slotIdx: 0 | 1) {
  const img = el instanceof HTMLImageElement ? el : null
  slotImgRefs.value[slotIdx] = img
  if (img) {
    slotSourceEpochs[slotIdx] = sourceEpoch
    adaptive.syncCachedComplete(img, slotIdx)
  }
}

function handleImageLoad() {
  imageReady.value = true
  mediaFailed.value = false
}

function handleMediaError() {
  mediaFailed.value = true
  imageReady.value = false
}
</script>

<template>
  <div ref="containerRef" class="relative size-10 shrink-0 rounded-[10px]">
    <div
      class="relative grid size-full place-items-center overflow-hidden rounded-[inherit]"
      :class="[surfaceClass, unavailable && !detail ? 'opacity-60' : '']"
    >
      <img
        v-if="faviconActive"
        ref="faviconRef"
        :src="favicon"
        referrerpolicy="no-referrer"
        class="absolute size-5 object-contain [-webkit-user-drag:none]"
        :class="faviconIsReady ? 'opacity-100' : 'pointer-events-none opacity-0'"
        alt=""
        draggable="false"
        loading="lazy"
        decoding="async"
        @load="faviconReady = true"
        @error="faviconFailed = true"
      />
      <AdaptiveThumbnailSlots
        v-if="serverThumbActive"
        :slots="adaptive.slots.value"
        :active-slot="adaptive.activeSlot.value"
        :ready="serverThumbIsReady"
        :suppress-fade="adaptive.hasDisplayed.value"
        :img-class="
          kind === 'web'
            ? 'absolute inset-0 size-full bg-white object-contain p-1 [-webkit-user-drag:none]'
            : 'absolute inset-0 size-full object-cover [-webkit-user-drag:none]'
        "
        @img-ref="setSlotImgRef"
        @load="adaptive.onSlotLoad"
        @error="adaptive.onSlotError"
      />
      <img
        v-if="imageFallbackActive"
        :key="`image-${mediaKey}`"
        ref="imageRef"
        :src="displayImageFallbackUrl ?? undefined"
        referrerpolicy="no-referrer"
        class="absolute inset-0 size-full object-cover [-webkit-user-drag:none]"
        :class="imageFallbackIsReady ? 'opacity-100' : 'pointer-events-none opacity-0'"
        alt=""
        draggable="false"
        loading="lazy"
        decoding="async"
        @load="handleImageLoad"
        @error="handleMediaError"
      />
      <web-ui-icon
        v-if="showFallback"
        :icon="unavailable || source?.available === false ? unavailableResourceIcon(kind) : resourceIcon(kind)"
        :size="detail ? 32 : 20"
        :class="showLoadingSpinner ? 'opacity-25 brightness-110 dark:brightness-75' : ''"
      />
      <web-ui-spinner
        v-if="showLoadingSpinner"
        data-thumbnail-spinner
        :size="detail ? 22 : 16"
        class="pointer-events-none absolute text-current"
        aria-hidden="true"
      />
    </div>
    <span
      v-if="unavailable"
      data-unavailable-badge
      class="pointer-events-none absolute flex items-center justify-center rounded-full bg-orange-100/95 text-orange-600 ring-1 ring-white/80 shadow-[0_1px_3px_rgb(0_0_0/0.14)] backdrop-blur-xs dark:bg-orange-950/90 dark:text-orange-400 dark:ring-black/50"
      :class="detail ? 'bottom-1.5 left-1.5 size-6' : 'bottom-[3px] left-[3px] size-4'"
    >
      <web-ui-icon :icon="lucideTriangleAlert" :size="detail ? 14 : 11" class="block" />
    </span>
  </div>
</template>
