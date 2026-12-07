<script setup lang="ts">
import { lucideFilm, lucideImage, lucideMusic, lucidePlay } from '@greypan/web-ui/icons'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

import AdaptiveThumbnailSlots from '@/components/library/AdaptiveThumbnailSlots.vue'
import { appendVideoPosterFragment } from '@/components/library/thumbnail'
import { getThumbnailVersion, markThumbnailKnownCached } from '@/components/library/thumbnailState'
import { useAdaptiveThumbnailUrl } from '@/composables/useAdaptiveThumbnailUrl'
import { useDelayedLoading } from '@/composables/useDelayedLoading'
import { releaseVideoElement } from '@/composables/useGalleryMediaControllers'
import { formatMediaDuration, GALLERY_CARD_SIZE_WIDTH, type GalleryCardSize } from '@/stores/gallery'
import type { ResourceView } from '@/stores/library'

const props = defineProps<{
  resource: ResourceView
  cardSize: GalleryCardSize
  selectionMode: boolean
  checked: boolean
  hoverVideoActive: boolean
  audioPlaying: boolean
  audioActive: boolean
  audioProgress: number
  audioCurrentTimeMs?: number
}>()

const emit = defineEmits<{
  openPreview: [resource: ResourceView]
  toggleChecked: [resource: ResourceView]
  hoverEnter: [resourceId: string]
  hoverLeave: [resourceId: string]
  toggleAudio: [resource: ResourceView]
  seekAudio: [resource: ResourceView, ratio: number]
  mediaMetaObserved: [sourceId: string, width: number, height: number, durationMs: number]
  cardContextMenu: [resource: ResourceView, event: MouseEvent]
}>()

const mediaCoverRef = ref<HTMLElement | null>(null)
const audioCoverRef = ref<HTMLElement | null>(null)
const thumbTargetRef = ref<HTMLElement | null>(null)
const fallbackImgRef = ref<HTMLImageElement | null>(null)
const fallbackLoaded = ref(false)
const fallbackFailed = ref(false)
const videoCoverReady = ref(false)
const videoCoverFailed = ref(false)
const videoElRef = ref<HTMLVideoElement | null>(null)
const videoProgress = ref(0)
const videoCurrentTimeSec = ref(0)
const videoDurationSec = ref(0)
const videoPlaying = ref(false)
const localDimensions = ref<{ width: number; height: number } | null>(null)
const localDurationMs = ref(0)

const AUDIO_RIPPLE_LAYERS = [0, 1, 2, 3] as const

// 视频进度条 hover scrub 状态
const scrubHovering = ref(false)
const scrubPreviewRatio = ref(0)
const audioTrackRef = ref<HTMLElement | null>(null)
const audioScrubHovering = ref(false)
const audioDragging = ref(false)
const audioDragRatio = ref(0)
let audioDragPointerId: number | null = null
let scrubDebounceTimer: ReturnType<typeof setTimeout> | null = null

function clearScrubTimer() {
  if (scrubDebounceTimer !== null) {
    clearTimeout(scrubDebounceTimer)
    scrubDebounceTimer = null
  }
}

const isImage = computed(() => props.resource.kind === 'image')
const isAudio = computed(() => props.resource.kind === 'audio')
const isVideo = computed(() => props.resource.kind === 'video')

/** 本地 file 来源走后端 mediaUrl，直链 url 来源直接走 location 原图/原媒体地址 */
const originalMediaUrl = computed(() => {
  const preferred = props.resource.preferred
  if (!preferred) return ''
  if (preferred.mediaUrl) return preferred.mediaUrl
  if (preferred.type === 'url' && preferred.location) return preferred.location
  return ''
})

watch(
  [isAudio, audioCoverRef, mediaCoverRef],
  ([audio, aEl, mEl]) => {
    thumbTargetRef.value = audio ? aEl : mEl
  },
  { immediate: true, flush: 'post' }
)

const preferredSource = computed(() => props.resource.preferred ?? null)
const thumbVersion = computed(() => getThumbnailVersion(preferredSource.value?.id))
const skipServerThumb = computed(() => !preferredSource.value?.thumbnailUrl)

const effectiveDimensions = computed(() => {
  const pw = props.resource.preferred?.width ?? 0
  const ph = props.resource.preferred?.height ?? 0
  const w = pw > 0 ? pw : (localDimensions.value?.width ?? 0)
  const h = ph > 0 ? ph : (localDimensions.value?.height ?? 0)
  return w > 0 && h > 0 ? { width: w, height: h } : null
})

const hintWidth = computed(() => {
  const baseW = GALLERY_CARD_SIZE_WIDTH[props.cardSize]
  return isAudio.value ? Math.round(baseW / 2) : baseW
})

const hintHeight = computed(() => {
  if (isAudio.value) return hintWidth.value
  const dims = effectiveDimensions.value
  if (dims && dims.width > 0 && dims.height > 0) {
    return Math.round(hintWidth.value * (dims.height / dims.width))
  }
  return Math.round(hintWidth.value * 0.75)
})

const adaptive = useAdaptiveThumbnailUrl({
  targetRef: thumbTargetRef,
  baseUrl: () => preferredSource.value?.thumbnailUrl ?? null,
  fallbackWidth: hintWidth,
  fallbackHeight: hintHeight,
  version: thumbVersion,
  skip: skipServerThumb,
  onLoad: () => {
    const preferred = preferredSource.value
    if (preferred?.id) {
      markThumbnailKnownCached(preferred.id, preferred.location)
    }
  }
})

const serverThumbActive = computed(
  () => !skipServerThumb.value && !adaptive.failed.value && Boolean(adaptive.activeSrc.value)
)

const imageFallbackSrc = computed(() => {
  if (!isImage.value || serverThumbActive.value) return ''
  return originalMediaUrl.value
})

const imageFallbackActive = computed(() => Boolean(imageFallbackSrc.value) && !fallbackFailed.value)

const imgFallbackReferrerPolicy = computed(() => (preferredSource.value?.type === 'url' ? 'no-referrer' : undefined))

const videoCoverFallbackUrl = computed(() => {
  const preferred = props.resource.preferred
  if (!isVideo.value || preferred?.type !== 'url' || !props.resource.available || !originalMediaUrl.value) {
    return ''
  }
  return appendVideoPosterFragment(originalMediaUrl.value)
})

const canPlayHoverVideo = computed(
  () =>
    !props.selectionMode &&
    props.hoverVideoActive &&
    isVideo.value &&
    props.resource.available &&
    Boolean(originalMediaUrl.value)
)

const videoCoverFallbackActive = computed(
  () =>
    isVideo.value &&
    !canPlayHoverVideo.value &&
    !serverThumbActive.value &&
    Boolean(videoCoverFallbackUrl.value) &&
    !videoCoverFailed.value
)

const hasVisibleMedia = computed(
  () =>
    (serverThumbActive.value && adaptive.isReady.value) ||
    (imageFallbackActive.value && fallbackLoaded.value) ||
    (videoCoverFallbackActive.value && videoCoverReady.value)
)
const hasPendingMedia = computed(
  () => serverThumbActive.value || imageFallbackActive.value || videoCoverFallbackActive.value
)

watch(
  () =>
    [
      props.resource.id,
      preferredSource.value?.id,
      preferredSource.value?.location,
      preferredSource.value?.thumbnailUrl,
      thumbVersion.value
    ] as const,
  () => {
    videoCoverReady.value = false
    videoCoverFailed.value = false
  }
)

watch([() => props.resource.id, imageFallbackSrc], () => {
  fallbackFailed.value = false
  fallbackLoaded.value = false
  void nextTick(() => {
    const img = fallbackImgRef.value
    if (img && img.complete && img.naturalWidth > 0) {
      fallbackLoaded.value = true
    }
  })
})

// 与应用内其它位置保持一致：250ms 防闪烁延时，出现后至少维持 300ms
const showSkeleton = useDelayedLoading(() => hasPendingMedia.value && !hasVisibleMedia.value)

const effectiveDurationMs = computed(() => {
  const persisted = props.resource.preferred?.durationMs ?? 0
  if (persisted > 0) return persisted
  if (localDurationMs.value > 0) return localDurationMs.value
  return videoDurationSec.value > 0 ? Math.round(videoDurationSec.value * 1000) : 0
})

const durationText = computed(() => formatMediaDuration(effectiveDurationMs.value))

const currentVideoTimeText = computed(() => {
  const currentMs = Math.round(videoCurrentTimeSec.value * 1000)
  return formatMediaDuration(currentMs) || '00:00'
})

const videoBadgeText = computed(() => {
  if (!durationText.value) return ''
  if (canPlayHoverVideo.value) {
    return `${currentVideoTimeText.value} / ${durationText.value}`
  }
  return durationText.value
})

const displayedAudioProgress = computed(() => (audioDragging.value ? audioDragRatio.value : props.audioProgress))
const audioScrubActive = computed(() => (audioScrubHovering.value || audioDragging.value) && !props.selectionMode)

const currentAudioTimeText = computed(() => {
  const rawMs = props.audioCurrentTimeMs ?? 0
  const currentMs =
    rawMs > 0 ? rawMs : effectiveDurationMs.value > 0 ? Math.round(props.audioProgress * effectiveDurationMs.value) : 0
  return formatMediaDuration(currentMs) || '00:00'
})

const audioBadgeText = computed(() => {
  if (!durationText.value) return ''
  if (props.audioActive) {
    return `${currentAudioTimeText.value} / ${durationText.value}`
  }
  return durationText.value
})

const resolutionText = computed(() => {
  const dims = effectiveDimensions.value
  return dims ? `${dims.width} × ${dims.height}` : ''
})

const displayedVideoProgress = computed(() => (scrubHovering.value ? scrubPreviewRatio.value : videoProgress.value))

const scrubTargetTimeText = computed(() => {
  const totalMs = effectiveDurationMs.value
  if (totalMs <= 0) return '00:00'
  const targetMs = Math.round(scrubPreviewRatio.value * totalMs)
  return formatMediaDuration(targetMs) || '00:00'
})

// 图像/视频按原始宽高比渲染；音频卡片固定为 2:1 严格左右 55 分（左侧 1:1 封面 + 右侧 1:1 控制区）
const mediaAspectStyle = computed(() => {
  if (isAudio.value) {
    return { aspectRatio: '2 / 1' }
  }
  const dims = effectiveDimensions.value
  if (dims) {
    return { aspectRatio: `${dims.width} / ${dims.height}` }
  }
  return { aspectRatio: '4 / 3' }
})

const fallbackIcon = computed(() => {
  if (props.resource.kind === 'video') return lucideFilm
  if (props.resource.kind === 'audio') return lucideMusic
  return lucideImage
})

const fallbackIconSize = computed(() => {
  if (!isAudio.value) return 32
  if (props.cardSize === 'small') return 36
  if (props.cardSize === 'large') return 58
  return 46
})

const audioPlayButtonSize = computed(() => {
  if (props.cardSize === 'small') return 36
  if (props.cardSize === 'large') return 54
  return 44
})

const audioPlayIconSize = computed(() => {
  if (props.cardSize === 'small') return 16
  if (props.cardSize === 'large') return 24
  return 20
})

function handleCardClick() {
  if (props.selectionMode) {
    emit('toggleChecked', props.resource)
    return
  }
  emit('openPreview', props.resource)
}

function handleCardKeydown(event: KeyboardEvent) {
  if (event.target !== event.currentTarget) return
  event.preventDefault()
  handleCardClick()
}

function handleCardContextMenu(event: MouseEvent) {
  emit('cardContextMenu', props.resource, event)
}

function handlePointerEnter() {
  if (!props.selectionMode && isVideo.value && props.resource.available && originalMediaUrl.value) {
    emit('hoverEnter', props.resource.id)
  }
}

function handlePointerLeave() {
  if (isVideo.value) {
    scrubHovering.value = false
    clearScrubTimer()
    emit('hoverLeave', props.resource.id)
  }
}

function setAdaptiveImgRef(el: unknown, slotIdx: 0 | 1) {
  const img = el instanceof HTMLImageElement ? el : null
  if (img) {
    adaptive.syncCachedComplete(img, slotIdx)
  }
}

function handleFallbackImageLoad(event: Event) {
  fallbackLoaded.value = true
  const img = event.target as HTMLImageElement | null
  if (!img || !img.naturalWidth || !img.naturalHeight) return
  if (props.resource.kind === 'image') {
    const preferred = props.resource.preferred
    if (preferred && ((preferred.width ?? 0) <= 0 || (preferred.height ?? 0) <= 0)) {
      localDimensions.value = { width: img.naturalWidth, height: img.naturalHeight }
      emit('mediaMetaObserved', preferred.id, img.naturalWidth, img.naturalHeight, 0)
    }
  }
}

function handleVideoCoverLoadedMetadata(event: Event) {
  const video = event.target as HTMLVideoElement | null
  if (!video) return
  if (video.readyState >= 1) {
    videoCoverReady.value = true
  }
  const preferred = props.resource.preferred
  const w = video.videoWidth || 0
  const h = video.videoHeight || 0
  const durSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0
  const durMs = durSec > 0 ? Math.round(durSec * 1000) : 0
  if (durMs > 0) localDurationMs.value = durMs
  if (w > 0 && h > 0) localDimensions.value = { width: w, height: h }
  if (preferred && ((preferred.width ?? 0) <= 0 || (preferred.height ?? 0) <= 0 || (preferred.durationMs ?? 0) <= 0)) {
    if (w > 0 || durMs > 0) {
      emit('mediaMetaObserved', preferred.id, w, h, durMs)
    }
  }
}

function handleVideoLoadedMetadata(event: Event) {
  const video = event.target as HTMLVideoElement | null
  if (!video) return
  const preferred = props.resource.preferred
  if (!preferred) return
  const w = video.videoWidth || 0
  const h = video.videoHeight || 0
  const durSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0
  const dur = durSec > 0 ? Math.round(durSec * 1000) : 0
  if (durSec > 0) videoDurationSec.value = durSec
  if (w > 0 && h > 0) localDimensions.value = { width: w, height: h }
  if (dur > 0) localDurationMs.value = dur
  if ((w > 0 && (preferred.width ?? 0) <= 0) || (dur > 0 && (preferred.durationMs ?? 0) <= 0)) {
    emit('mediaMetaObserved', preferred.id, w, h, dur)
  }
}

function handleVideoPlaying() {
  videoPlaying.value = true
}

function handleVideoWaiting() {
  videoPlaying.value = false
}

function handleVideoTimeUpdate(event: Event) {
  const video = event.target as HTMLVideoElement | null
  if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return
  videoDurationSec.value = video.duration
  videoCurrentTimeSec.value = video.currentTime
  if (video.currentTime > 0 && !video.paused) {
    videoPlaying.value = true
  }
  if (!scrubHovering.value) {
    videoProgress.value = Math.min(1, Math.max(0, video.currentTime / video.duration))
  }
}

function updateScrubRatio(event: PointerEvent) {
  const bar = event.currentTarget as HTMLElement | null
  if (!bar) return
  const rect = bar.getBoundingClientRect()
  if (rect.width <= 0) return
  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
  scrubPreviewRatio.value = ratio

  clearScrubTimer()
  scrubDebounceTimer = setTimeout(() => {
    scrubDebounceTimer = null
    const video = videoElRef.value
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return
    video.currentTime = ratio * video.duration
    videoCurrentTimeSec.value = video.currentTime
    videoProgress.value = ratio
    if (video.paused) {
      void video.play().catch(() => {})
    }
  }, 30)
}

function computeAudioSeekRatio(event: PointerEvent, fallbackEl: HTMLElement | null) {
  const track = audioTrackRef.value ?? fallbackEl
  if (!track) return null
  const rect = track.getBoundingClientRect()
  if (rect.width <= 0) return null
  return Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
}

function handleAudioScrubDown(event: PointerEvent) {
  if (props.selectionMode || event.button !== 0) return
  event.preventDefault()
  const bar = event.currentTarget as HTMLElement | null
  const ratio = computeAudioSeekRatio(event, bar)
  if (ratio === null) return
  audioDragging.value = true
  audioDragPointerId = event.pointerId
  audioDragRatio.value = ratio
  try {
    bar?.setPointerCapture?.(event.pointerId)
  } catch {
    // 测试环境合成 PointerEvent 无活跃指针 ID，忽略 capture 异常
  }
}

function handleAudioScrubMove(event: PointerEvent) {
  if (!audioDragging.value || event.pointerId !== audioDragPointerId) return
  const ratio = computeAudioSeekRatio(event, event.currentTarget as HTMLElement | null)
  if (ratio === null) return
  audioDragRatio.value = ratio
}

function finishAudioDrag(bar: HTMLElement | null, commit: boolean, event?: PointerEvent) {
  if (!audioDragging.value) return
  if (event && event.pointerId !== audioDragPointerId) return
  const finalRatio = event ? (computeAudioSeekRatio(event, bar) ?? audioDragRatio.value) : audioDragRatio.value
  const pointerId = audioDragPointerId
  audioDragging.value = false
  audioDragPointerId = null
  if (pointerId !== null) {
    try {
      if (bar?.hasPointerCapture?.(pointerId)) {
        bar.releasePointerCapture(pointerId)
      }
    } catch {
      // 静默兜底
    }
  }
  if (commit) {
    emit('seekAudio', props.resource, finalRatio)
  }
}

function handleAudioScrubUp(event: PointerEvent) {
  finishAudioDrag(event.currentTarget as HTMLElement | null, true, event)
}

function handleAudioScrubCancel(event: PointerEvent) {
  finishAudioDrag(event.currentTarget as HTMLElement | null, false, event)
}

function handleScrubEnter(event: PointerEvent) {
  scrubHovering.value = true
  updateScrubRatio(event)
}

function handleScrubMove(event: PointerEvent) {
  if (!scrubHovering.value) scrubHovering.value = true
  updateScrubRatio(event)
}

function handleScrubLeave() {
  scrubHovering.value = false
  clearScrubTimer()
}

watch(canPlayHoverVideo, active => {
  if (!active) {
    scrubHovering.value = false
    videoPlaying.value = false
    videoCurrentTimeSec.value = 0
    clearScrubTimer()
    if (videoElRef.value) {
      releaseVideoElement(videoElRef.value)
      videoProgress.value = 0
    }
  } else {
    videoPlaying.value = false
    videoCurrentTimeSec.value = 0
  }
})

watch(
  () => props.audioActive && !props.selectionMode,
  enabled => {
    if (!enabled) {
      audioDragging.value = false
      audioDragPointerId = null
    }
  }
)

onBeforeUnmount(() => {
  audioDragging.value = false
  audioDragPointerId = null
  clearScrubTimer()
  releaseVideoElement(videoElRef.value)
})
</script>

<template>
  <article
    data-gallery-card
    :data-resource-id="resource.id"
    tabindex="0"
    role="button"
    :aria-label="resource.title"
    :aria-pressed="selectionMode ? checked : undefined"
    class="group relative w-full min-w-0 cursor-default select-none outline-none rounded-[18px]"
    @click="handleCardClick"
    @keydown.enter="handleCardKeydown"
    @keydown.space="handleCardKeydown"
    @contextmenu.prevent.stop="handleCardContextMenu"
    @pointerenter="handlePointerEnter"
    @pointerleave="handlePointerLeave"
  >
    <!-- 无边框封面区：保持四角 18px 圆角，内容铺满无黑边/白边，聚焦态仅显示纯内环高亮不缩放不跳变 -->
    <div
      ref="mediaCoverRef"
      data-gallery-card-cover
      class="relative isolate w-full rounded-[18px] overflow-hidden flex"
      :class="[
        isAudio
          ? 'items-stretch bg-gradient-to-br from-[color-mix(in_srgb,var(--wui-color-accent)_12%,var(--wui-color-surface))] to-[color-mix(in_srgb,var(--wui-color-accent)_4%,var(--wui-color-surface))]'
          : 'items-center justify-center bg-black/5 dark:bg-white/5',
        checked ? 'ring-2 ring-(--wui-color-accent) ring-offset-2 ring-offset-(--wui-color-bg)' : ''
      ]"
      :style="mediaAspectStyle"
    >
      <!-- 音频卡片：2:1 严格左右 55 分（左侧 1:1 封面/fallback + 右侧 1:1 居中播放控制） -->
      <template v-if="isAudio">
        <div
          ref="audioCoverRef"
          class="relative z-[1] w-1/2 h-full shrink-0 overflow-hidden flex items-center justify-center"
          :class="
            hasPendingMedia
              ? 'bg-black/5 dark:bg-white/5'
              : 'bg-gradient-to-br from-[color-mix(in_srgb,var(--wui-color-accent)_26%,var(--wui-color-surface))] to-[color-mix(in_srgb,var(--wui-color-accent)_10%,var(--wui-color-surface))] text-(--wui-color-accent)'
          "
        >
          <div
            v-if="showSkeleton"
            aria-hidden="true"
            class="absolute inset-0 bg-black/8 dark:bg-white/10 animate-pulse pointer-events-none"
          />
          <AdaptiveThumbnailSlots
            v-if="serverThumbActive"
            :slots="adaptive.slots.value"
            :active-slot="adaptive.activeSlot.value"
            :ready="adaptive.isReady.value"
            :alt="resource.title"
            img-class="w-full h-full object-cover transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            @img-ref="setAdaptiveImgRef"
            @load="adaptive.onSlotLoad"
            @error="adaptive.onSlotError"
          />
          <web-ui-icon
            v-else
            :icon="fallbackIcon"
            :size="fallbackIconSize"
            class="[--wui-icon-color:var(--wui-color-accent)]"
          />
        </div>

        <div class="relative z-[4] w-1/2 h-full shrink-0 flex items-center justify-center">
          <div
            v-if="resource.available && originalMediaUrl && !selectionMode"
            class="relative inline-flex items-center justify-center"
          >
            <template v-if="audioPlaying">
              <span
                v-for="layer in AUDIO_RIPPLE_LAYERS"
                :key="layer"
                data-audio-play-ripple
                aria-hidden="true"
                class="gallery-audio-ripple pointer-events-none absolute inset-0 rounded-full"
                :class="layer > 0 ? 'gallery-audio-ripple-extra' : ''"
                :style="layer > 0 ? { animationDelay: `${layer * 0.6}s` } : undefined"
              />
            </template>
            <web-ui-button
              icon
              variant="glass"
              class="relative z-[1] [--wui-button-color:var(--wui-color-accent)] [--wui-icon-color:var(--wui-color-accent)]"
              :style="{
                '--wui-control-size': `${audioPlayButtonSize}px`,
                '--wui-button-width': `${audioPlayButtonSize}px`
              }"
              :aria-label="audioPlaying ? `暂停 ${resource.title}` : `播放 ${resource.title}`"
              @click.stop="emit('toggleAudio', resource)"
            >
              <svg
                v-if="audioPlaying"
                :width="audioPlayIconSize"
                :height="audioPlayIconSize"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <rect x="6" y="5" width="4" height="14" rx="1" />
                <rect x="14" y="5" width="4" height="14" rx="1" />
              </svg>
              <web-ui-icon v-else :icon="lucidePlay" :size="audioPlayIconSize" />
            </web-ui-button>
          </div>
        </div>
      </template>

      <!-- 图像/视频卡片：全幅封面 -->
      <template v-else>
        <!-- 防闪烁灰色骨架屏（250ms 延迟） -->
        <div
          v-if="showSkeleton"
          aria-hidden="true"
          class="absolute inset-0 bg-black/8 dark:bg-white/10 animate-pulse pointer-events-none"
        />

        <AdaptiveThumbnailSlots
          v-if="serverThumbActive"
          :slots="adaptive.slots.value"
          :active-slot="adaptive.activeSlot.value"
          :ready="adaptive.isReady.value"
          :alt="resource.title"
          img-class="w-full h-full object-cover transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          @img-ref="setAdaptiveImgRef"
          @load="adaptive.onSlotLoad"
          @error="adaptive.onSlotError"
        />

        <img
          v-else-if="imageFallbackActive"
          ref="fallbackImgRef"
          :src="imageFallbackSrc"
          :referrerpolicy="imgFallbackReferrerPolicy"
          :alt="resource.title"
          loading="lazy"
          decoding="async"
          draggable="false"
          class="w-full h-full object-cover transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          :class="fallbackLoaded ? 'opacity-100' : 'opacity-0'"
          @load="handleFallbackImageLoad"
          @error="fallbackFailed = true"
        />

        <video
          v-else-if="videoCoverFallbackActive"
          data-video-cover-fallback
          :src="videoCoverFallbackUrl"
          preload="metadata"
          muted
          playsinline
          class="pointer-events-none w-full h-full object-cover transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          :class="videoCoverReady ? 'opacity-100' : 'opacity-0'"
          @loadedmetadata="handleVideoCoverLoadedMetadata"
          @loadeddata="videoCoverReady = true"
          @error="videoCoverFailed = true"
        />

        <div v-else class="flex flex-col items-center justify-center gap-2 p-4 text-(--wui-color-text-muted)">
          <web-ui-icon :icon="fallbackIcon" :size="fallbackIconSize" />
        </div>
      </template>

      <!-- 视频悬停静音循环预览（object-cover 铺满去黑边） -->
      <video
        v-if="canPlayHoverVideo"
        ref="videoElRef"
        :src="originalMediaUrl || undefined"
        muted
        playsinline
        loop
        autoplay
        preload="auto"
        class="absolute inset-0 w-full h-full object-cover"
        @loadedmetadata="handleVideoLoadedMetadata"
        @playing="handleVideoPlaying"
        @waiting="handleVideoWaiting"
        @timeupdate="handleVideoTimeUpdate"
      />

      <!-- 视频悬停预加载/缓冲中遮罩 -->
      <div
        v-if="canPlayHoverVideo && !videoPlaying"
        aria-hidden="true"
        class="absolute inset-0 flex items-center justify-center bg-black/25 pointer-events-none"
      >
        <web-ui-spinner :size="24" color="#fff" />
      </div>

      <!-- 视频进度条 hover 时整张卡片底部的大阴影遮罩 -->
      <div
        v-if="canPlayHoverVideo"
        data-video-progress-scrim
        aria-hidden="true"
        class="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/75 via-black/35 to-transparent transition-opacity duration-200"
        :class="scrubHovering ? 'opacity-100' : 'opacity-0'"
      />

      <!-- 视频悬停可交互进度条：左右留白缩窄 + 浅灰 track + hover 圆形端点 scale 出现 + 目标时间提示 + debounce seek -->
      <div
        v-if="canPlayHoverVideo"
        class="absolute inset-x-0 bottom-0 h-8 flex items-end px-5 bg-gradient-to-t from-black/35 to-transparent"
        @click.stop
      >
        <div
          class="relative w-full h-6 flex items-end pb-2.5 cursor-ew-resize"
          @pointerenter="handleScrubEnter"
          @pointermove="handleScrubMove"
          @pointerleave="handleScrubLeave"
        >
          <div
            v-if="scrubHovering"
            class="absolute bottom-6 -translate-x-1/2 px-2 py-0.5 rounded-full bg-black/80 text-white text-[10px] font-medium tabular-nums shadow-md pointer-events-none whitespace-nowrap"
            :style="{ left: `${Math.min(92, Math.max(8, Math.round(scrubPreviewRatio * 100)))}%` }"
          >
            {{ scrubTargetTimeText }}
          </div>
          <div class="relative w-full flex items-center">
            <div
              class="w-full rounded-full bg-(--wui-color-surface-secondary,#e4e4ec) overflow-hidden transition-[height] duration-150"
              :class="scrubHovering ? 'h-2' : 'h-1'"
            >
              <div
                class="h-full bg-(--wui-color-accent) rounded-full"
                :style="{ width: `${displayedVideoProgress * 100}%` }"
              />
            </div>
            <div
              data-video-progress-thumb
              aria-hidden="true"
              class="wui-glass pointer-events-none absolute z-[2] top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full [--wui-glass-corner-radius:8px] shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.78),inset_0_1px_1px_rgba(255,255,255,0.65),0_2px_8px_rgba(0,0,0,0.34)] transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
              :class="scrubHovering ? 'scale-100' : 'scale-0'"
              :style="{ left: `${displayedVideoProgress * 100}%` }"
            />
          </div>
        </div>
      </div>

      <!-- 视频右上角常驻深色玻璃时长胶囊（top=8px, right=8px；hover 预览时展示 当前进度 / 总时长） -->
      <div v-if="isVideo && videoBadgeText" class="absolute top-2 right-2 flex pointer-events-none">
        <web-ui-theme appearance="dark" no-reveal class="flex">
          <web-ui-button
            variant="glass"
            size="20"
            tabindex="-1"
            aria-hidden="true"
            class="[--wui-button-px:8px] [--wui-font-size:12px] font-mono font-medium tabular-nums"
          >
            {{ videoBadgeText }}
          </web-ui-button>
        </web-ui-theme>
      </div>

      <!-- 音频右上角深色玻璃时长胶囊（top=8px, right=8px；播放/激活时常驻展示 当前进度 / 总时长） -->
      <div
        v-if="isAudio && audioBadgeText"
        data-audio-time-badge
        class="absolute top-2 right-2 z-[6] flex pointer-events-none transition-opacity duration-150"
        :class="
          audioActive ? 'opacity-100' : 'opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100'
        "
      >
        <web-ui-theme appearance="dark" no-reveal class="flex">
          <web-ui-button
            variant="glass"
            size="20"
            tabindex="-1"
            aria-hidden="true"
            class="[--wui-button-px:8px] [--wui-font-size:12px] font-mono font-medium tabular-nums"
          >
            {{ audioBadgeText }}
          </web-ui-button>
        </web-ui-theme>
      </div>

      <!-- 图像悬停时右上角深色玻璃分辨率胶囊（top=8px, right=8px） -->
      <div
        v-if="isImage && resolutionText"
        class="absolute top-2 right-2 flex pointer-events-none opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100 transition-opacity duration-150"
      >
        <web-ui-theme appearance="dark" no-reveal class="flex">
          <web-ui-button
            variant="glass"
            size="20"
            tabindex="-1"
            aria-hidden="true"
            class="[--wui-button-px:8px] [--wui-font-size:12px] font-mono font-medium tabular-nums"
          >
            {{ resolutionText }}
          </web-ui-button>
        </web-ui-theme>
      </div>

      <!-- 音频进度条 hover/拖拽时整张卡片底部的阴影遮罩 -->
      <div
        v-if="isAudio && audioActive"
        data-audio-progress-scrim
        aria-hidden="true"
        class="pointer-events-none absolute inset-x-0 bottom-0 z-[3] h-10 bg-gradient-to-t from-black/55 via-black/22 to-transparent transition-opacity duration-200"
        :class="audioScrubActive ? 'opacity-100' : 'opacity-0'"
      />

      <!-- 音频试听进度条：间距与视频进度条一致（px-5 pb-2.5），支持点击与圆点跟手拖拽跳转 -->
      <div
        v-if="isAudio && audioActive"
        data-audio-progress-bar
        class="absolute inset-x-0 bottom-0 z-[6] flex items-end h-8 px-5 pb-2.5 touch-none"
        :class="selectionMode ? 'pointer-events-none' : audioDragging ? 'cursor-grabbing' : 'cursor-pointer'"
        @click.stop
        @pointerdown.stop="handleAudioScrubDown"
        @pointermove="handleAudioScrubMove"
        @pointerup="handleAudioScrubUp"
        @pointercancel="handleAudioScrubCancel"
        @lostpointercapture="handleAudioScrubCancel"
        @pointerenter="audioScrubHovering = true"
        @pointerleave="audioScrubHovering = false"
      >
        <div ref="audioTrackRef" class="relative w-full flex items-center">
          <div
            class="w-full rounded-full bg-(--wui-color-surface-secondary,#e4e4ec) overflow-hidden transition-[height] duration-150"
            :class="audioScrubActive ? 'h-2' : 'h-1'"
          >
            <div
              class="h-full bg-(--wui-color-accent) rounded-full"
              :style="{ width: `${displayedAudioProgress * 100}%` }"
            />
          </div>
          <div
            data-audio-progress-thumb
            aria-hidden="true"
            class="wui-glass pointer-events-none absolute z-[2] top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full [--wui-glass-corner-radius:8px] shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.78),inset_0_1px_1px_rgba(255,255,255,0.65),0_2px_8px_rgba(0,0,0,0.34)] transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
            :class="audioScrubActive ? 'scale-100' : 'scale-0'"
            :style="{ left: `${displayedAudioProgress * 100}%` }"
          />
        </div>
      </div>

      <!-- 选择态全圆角 web-ui-checkbox 指示 -->
      <web-ui-checkbox
        v-if="selectionMode"
        :checked="checked"
        tabindex="-1"
        aria-hidden="true"
        class="absolute top-2 left-2 pointer-events-none [--wui-internal-checkbox-radius:9999px]"
      />

      <!-- 键盘聚焦态 3px 玻璃内高光层（方案 B：对齐全局 --wui-focus-ring-width，100% 收在 18px 圆角内，仅 :focus-visible 显示） -->
      <div
        data-gallery-focus-bevel
        aria-hidden="true"
        class="pointer-events-none absolute inset-0 z-[10] rounded-[inherit] opacity-0 group-focus-visible:opacity-100 transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none shadow-[inset_0_0_0_3px_color-mix(in_srgb,var(--wui-color-accent)_72%,transparent)] dark:shadow-[inset_0_0_0_3px_color-mix(in_srgb,var(--wui-color-accent)_80%,transparent)]"
      />
    </div>

    <!-- 统一封面下方常驻 12px 多行完整标题（强制允许长无空格文件名换行，避免溢出重叠） -->
    <div class="pt-1.5 px-0.5 min-w-0">
      <p
        class="min-w-0 w-full text-[12px] leading-snug font-medium text-(--wui-color-text) transition-colors duration-150 group-focus-visible:text-(--wui-color-accent) [overflow-wrap:anywhere] break-words m-0"
      >
        {{ resource.title }}
      </p>
    </div>
  </article>
</template>

<style scoped>
@keyframes gallery-audio-ripple {
  0% {
    transform: scale(1);
    opacity: 0.45;
  }

  100% {
    transform: scale(2.05);
    opacity: 0;
  }
}

.gallery-audio-ripple {
  will-change: transform, opacity;
  border: 1.5px solid color-mix(in srgb, var(--wui-color-accent) 52%, transparent);
  background: color-mix(in srgb, var(--wui-color-accent) 14%, transparent);
  animation: gallery-audio-ripple 2.4s cubic-bezier(0.22, 1, 0.36, 1) infinite;
}

@media (prefers-reduced-motion: reduce) {
  .gallery-audio-ripple {
    transform: scale(1.22);
    opacity: 0.28;
    animation: none;
  }

  .gallery-audio-ripple-extra {
    display: none;
  }
}

:global(web-ui-theme[motion='reduced'] .gallery-audio-ripple) {
  transform: scale(1.22);
  opacity: 0.28;
  animation: none;
}

:global(web-ui-theme[motion='reduced'] .gallery-audio-ripple-extra) {
  display: none;
}
</style>
