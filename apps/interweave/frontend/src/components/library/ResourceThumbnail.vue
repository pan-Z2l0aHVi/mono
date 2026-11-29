<script setup lang="ts">
import { lucideTriangleAlert } from '@greypan/web-ui/icons'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import type { ResourceKind, ResourceSourceView } from '@/stores/library'

import { resourceIcon, resourceKindClass, unavailableResourceIcon } from './presentation'
import { appendQueryParam, isCrossOriginMediaUrl } from './thumbnail'
import { getThumbnailVersion, markThumbnailKnownCached } from './thumbnailState'

const LOADING_SPINNER_DELAY_MS = 250

const props = defineProps<{
  kind: ResourceKind
  detail?: boolean
  unavailable?: boolean
  source: ResourceSourceView | null
  mediaUrl: string | null
  /**
   * 服务端派生缩略图的地址（含正式 `/resource-thumbnail/<id>` 与待添加 `/pending-resource-thumbnail/<token>`）。
   * 有值时始终优先展示它：列表与弹窗绝不创建离屏 `<video>`，也不在列表层读原图做 canvas 回填。
   */
  thumbnailUrl?: string | null
}>()

const imageRef = ref<HTMLImageElement | null>(null)
const faviconReady = ref(false)
const faviconFailed = ref(false)
const favicon = computed(() => (props.source?.type === 'url' ? props.source.metadata?.faviconUrl || '' : ''))
watch(favicon, () => {
  faviconReady.value = false
  faviconFailed.value = false
})

const imageReady = ref(false)
const mediaFailed = ref(false)
const serverThumbFailed = ref(false)
const serverThumbReady = ref(false)
const showLoadingSpinner = ref(false)
const mediaKey = ref(0)

let unmounted = false
let loadingSpinnerTimer: ReturnType<typeof setTimeout> | null = null

const thumbVersion = computed(() => getThumbnailVersion(props.source?.id))

const resolvedThumbnailUrl = computed(() => {
  if (!props.thumbnailUrl) return null
  return thumbVersion.value > 0
    ? appendQueryParam(props.thumbnailUrl, 'v', String(thumbVersion.value))
    : props.thumbnailUrl
})

// 图片兜底地址：仅在图片且服务端缩略图缺席/404 时启用纯 <img> 展示（如 SVG 或尚未回填的远端直链图片）。
const displayImageFallbackUrl = computed(() => {
  if (props.kind !== 'image') return null
  if (props.mediaUrl) {
    return props.source?.type === 'file' ? (props.source.available ? props.mediaUrl : null) : props.mediaUrl
  }
  if (props.source?.type === 'url' && props.source.location) {
    return props.source.location
  }
  return null
})

// 正式与待添加的图片/视频来源均优先走后端缩略图；失效 file 来源仍可命中离线缩略图缓存。
const serverThumbActive = computed(
  () =>
    Boolean(resolvedThumbnailUrl.value) &&
    !serverThumbFailed.value &&
    (props.kind === 'image' || props.kind === 'video')
)

const serverThumbCrossOrigin = computed(() =>
  isCrossOriginMediaUrl(resolvedThumbnailUrl.value) ? 'anonymous' : undefined
)

const imageFallbackActive = computed(
  () =>
    props.kind === 'image' && !serverThumbActive.value && Boolean(displayImageFallbackUrl.value) && !mediaFailed.value
)

const showFallback = computed(() => {
  if (favicon.value && faviconReady.value && !faviconFailed.value) return false
  if (serverThumbActive.value && serverThumbReady.value) return false
  if (!imageFallbackActive.value) return true
  const imageMatchesSource = imageRef.value?.getAttribute('src') === displayImageFallbackUrl.value
  return !imageReady.value && !(imageMatchesSource && imageRef.value?.complete)
})

const isMediaLoading = computed(() => {
  if (serverThumbActive.value) return !serverThumbReady.value
  if (imageFallbackActive.value) {
    const imageMatchesSource = imageRef.value?.getAttribute('src') === displayImageFallbackUrl.value
    return !imageReady.value && !(imageMatchesSource && imageRef.value?.complete)
  }
  return false
})

function clearLoadingSpinner() {
  if (loadingSpinnerTimer !== null) {
    clearTimeout(loadingSpinnerTimer)
    loadingSpinnerTimer = null
  }
  showLoadingSpinner.value = false
}

function scheduleLoadingSpinner() {
  if (!isMediaLoading.value) {
    clearLoadingSpinner()
    return
  }
  if (showLoadingSpinner.value || loadingSpinnerTimer !== null) return
  loadingSpinnerTimer = setTimeout(() => {
    loadingSpinnerTimer = null
    if (!unmounted && isMediaLoading.value) {
      showLoadingSpinner.value = true
    }
  }, LOADING_SPINNER_DELAY_MS)
}

watch(
  () =>
    [
      props.kind,
      props.source?.id,
      props.source?.location,
      props.mediaUrl,
      props.source?.available,
      resolvedThumbnailUrl.value
    ] as const,
  (next, previous) => {
    if (
      previous &&
      next[0] === previous[0] &&
      next[1] === previous[1] &&
      next[2] === previous[2] &&
      next[3] === previous[3] &&
      next[4] === previous[4] &&
      next[5] === previous[5]
    ) {
      return
    }
    if (!previous || next[2] !== previous[2] || next[4] !== previous[4] || next[5] !== previous[5]) {
      mediaKey.value++
    }
    imageReady.value = false
    mediaFailed.value = false
    serverThumbFailed.value = false
    serverThumbReady.value = false
    clearLoadingSpinner()
    scheduleLoadingSpinner()
  },
  { immediate: true }
)

watch(isMediaLoading, scheduleLoadingSpinner, { immediate: true })

onBeforeUnmount(() => {
  unmounted = true
  clearLoadingSpinner()
})

function handleServerThumbLoad() {
  serverThumbReady.value = true
  if (props.source?.id) {
    markThumbnailKnownCached(props.source.id, props.source.location)
  }
}

function handleServerThumbError() {
  serverThumbFailed.value = true
  serverThumbReady.value = false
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
  <div class="relative size-10 shrink-0 rounded-[10px]">
    <div
      class="relative grid size-full place-items-center overflow-hidden rounded-[inherit]"
      :class="[resourceKindClass(kind), unavailable && !detail ? 'opacity-60' : '']"
    >
      <img
        v-if="favicon && !faviconFailed"
        :src="favicon"
        referrerpolicy="no-referrer"
        class="absolute size-5 object-contain [-webkit-user-drag:none]"
        alt=""
        draggable="false"
        @load="faviconReady = true"
        @error="faviconFailed = true"
      />
      <img
        v-if="serverThumbActive"
        v-show="serverThumbReady"
        :key="`server-thumb-${mediaKey}`"
        :src="resolvedThumbnailUrl ?? undefined"
        :crossorigin="serverThumbCrossOrigin"
        class="size-full object-cover [-webkit-user-drag:none]"
        alt=""
        draggable="false"
        loading="lazy"
        decoding="async"
        @load="handleServerThumbLoad"
        @error="handleServerThumbError"
      />
      <img
        v-if="imageFallbackActive"
        :key="`image-${mediaKey}`"
        ref="imageRef"
        :src="displayImageFallbackUrl ?? undefined"
        referrerpolicy="no-referrer"
        class="size-full object-cover [-webkit-user-drag:none]"
        alt=""
        draggable="false"
        loading="lazy"
        decoding="async"
        @load="handleImageLoad"
        @error="handleMediaError"
      />
      <web-ui-icon
        v-if="showFallback"
        :icon="unavailable || source?.available === false ? unavailableResourceIcon(kind, source) : resourceIcon(kind)"
        :size="detail ? 32 : 20"
        :class="showLoadingSpinner ? 'opacity-25 brightness-110 dark:brightness-75' : mediaFailed ? 'opacity-60' : ''"
      />
      <web-ui-spinner
        v-if="showLoadingSpinner"
        data-thumbnail-spinner
        :size="detail ? 22 : 16"
        class="pointer-events-none absolute text-(--wui-color-text)"
        aria-hidden="true"
      />
    </div>
    <span
      v-if="unavailable"
      data-unavailable-badge
      class="pointer-events-none absolute flex items-center justify-center rounded-full bg-orange-100/95 text-orange-600 shadow-[0_1px_3px_rgb(0_0_0/0.14)] backdrop-blur-xs dark:bg-orange-950/90 dark:text-orange-400"
      :class="detail ? 'bottom-1.5 left-1.5 size-6' : 'bottom-[3px] left-[3px] size-4'"
    >
      <web-ui-icon :icon="lucideTriangleAlert" :size="detail ? 14 : 11" class="block" />
    </span>
  </div>
</template>
