<script setup lang="ts">
import { lucideFilm, lucideImage, lucideMusic, lucidePlay } from '@greypan/web-ui/icons'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import ResourceContextMenuItems from '@/components/library/ResourceContextMenuItems.vue'
import { useDelayedLoading } from '@/composables/useDelayedLoading'
import { releaseVideoElement } from '@/composables/useGalleryMediaControllers'
import { copyShortcutHint as getCopyShortcutHint } from '@/services/runtime'
import { formatMediaDuration } from '@/stores/gallery'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

const props = defineProps<{
  resource: ResourceView
  selectionMode: boolean
  checked: boolean
  hoverVideoActive: boolean
  audioPlaying: boolean
  audioActive: boolean
  audioProgress: number
  resolveDefaultOpenWith: (resource: ResourceView) => Promise<string>
  resolveDefaultOpenWithIcon: (resource: ResourceView) => Promise<string | null>
  fileManagerIconUrl: string | null
}>()

const emit = defineEmits<{
  openPreview: [resource: ResourceView]
  toggleChecked: [resource: ResourceView]
  hoverEnter: [resourceId: string]
  hoverLeave: [resourceId: string]
  toggleAudio: [resource: ResourceView]
  mediaMetaObserved: [sourceId: string, width: number, height: number, durationMs: number]
  openDefault: [resource: ResourceView]
  showInFileManager: [source: ResourceSourceView]
  copy: [resource: ResourceView]
  copyLocation: [source: ResourceSourceView]
  setWallpaper: [resource: ResourceView]
  detail: [resource: ResourceView]
  startRename: [resource: ResourceView]
  editTags: [resource: ResourceView]
  delete: [resource: ResourceView]
  recover: [source: ResourceSourceView]
}>()

const copyShortcutHint = computed(() => getCopyShortcutHint())
const defaultOpenWithName = ref<string | null>(null)
const defaultOpenWithIconUrl = ref<string | null>(null)

function handleContextMenuOpen() {
  void props
    .resolveDefaultOpenWith(props.resource)
    .then(name => {
      defaultOpenWithName.value = name || null
    })
    .catch(() => {
      defaultOpenWithName.value = null
    })
  void props
    .resolveDefaultOpenWithIcon(props.resource)
    .then(icon => {
      defaultOpenWithIconUrl.value = icon
    })
    .catch(() => {
      defaultOpenWithIconUrl.value = null
    })
}

const thumbLoaded = ref(false)
const thumbFailed = ref(false)
const videoElRef = ref<HTMLVideoElement | null>(null)
const videoProgress = ref(0)
const videoDurationSec = ref(0)
const localDimensions = ref<{ width: number; height: number } | null>(null)
const localDurationMs = ref(0)

// 视频进度条 hover scrub 状态
const scrubHovering = ref(false)
const scrubPreviewRatio = ref(0)
let scrubDebounceTimer: ReturnType<typeof setTimeout> | null = null

function clearScrubTimer() {
  if (scrubDebounceTimer !== null) {
    clearTimeout(scrubDebounceTimer)
    scrubDebounceTimer = null
  }
}

watch(
  () => props.resource.preferred?.thumbnailUrl ?? props.resource.preferred?.mediaUrl ?? '',
  () => {
    thumbLoaded.value = false
    thumbFailed.value = false
  }
)

const isAudio = computed(() => props.resource.kind === 'audio')
const isVideo = computed(() => props.resource.kind === 'video')

const displayThumbnailSrc = computed(() => {
  const preferred = props.resource.preferred
  if (!preferred) return ''
  if (preferred.thumbnailUrl) return preferred.thumbnailUrl
  if (props.resource.kind === 'image' && preferred.mediaUrl) return preferred.mediaUrl
  return ''
})

// 与应用内其它位置保持一致：250ms 防闪烁延时，出现后至少维持 300ms
const showSkeleton = useDelayedLoading(
  () => Boolean(displayThumbnailSrc.value) && !thumbLoaded.value && !thumbFailed.value
)

const canPlayHoverVideo = computed(
  () =>
    !props.selectionMode &&
    props.hoverVideoActive &&
    isVideo.value &&
    props.resource.available &&
    Boolean(props.resource.preferred?.mediaUrl)
)

const effectiveDurationMs = computed(() => {
  const persisted = props.resource.preferred?.durationMs ?? 0
  if (persisted > 0) return persisted
  if (localDurationMs.value > 0) return localDurationMs.value
  return videoDurationSec.value > 0 ? Math.round(videoDurationSec.value * 1000) : 0
})

const durationText = computed(() => formatMediaDuration(effectiveDurationMs.value))

const displayedVideoProgress = computed(() => (scrubHovering.value ? scrubPreviewRatio.value : videoProgress.value))

const scrubTargetTimeText = computed(() => {
  const totalMs = effectiveDurationMs.value
  if (totalMs <= 0) return '00:00'
  const targetMs = Math.round(scrubPreviewRatio.value * totalMs)
  return formatMediaDuration(targetMs) || '00:00'
})

// 完全按原始宽高比渲染，不设高度或比例上限（标注 ④）
const mediaAspectStyle = computed(() => {
  if (isAudio.value) {
    return { aspectRatio: '1 / 1' }
  }
  const pw = props.resource.preferred?.width ?? 0
  const ph = props.resource.preferred?.height ?? 0
  const w = pw > 0 ? pw : (localDimensions.value?.width ?? 0)
  const h = ph > 0 ? ph : (localDimensions.value?.height ?? 0)
  if (w > 0 && h > 0) {
    return { aspectRatio: `${w} / ${h}` }
  }
  return { aspectRatio: '4 / 3' }
})

const fallbackIcon = computed(() => {
  if (props.resource.kind === 'video') return lucideFilm
  if (props.resource.kind === 'audio') return lucideMusic
  return lucideImage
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

function handlePointerEnter() {
  if (!props.selectionMode && isVideo.value && props.resource.available && props.resource.preferred?.mediaUrl) {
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

function handleImageLoad(event: Event) {
  thumbLoaded.value = true
  const img = event.target as HTMLImageElement | null
  if (!img || !img.naturalWidth || !img.naturalHeight) return
  if (props.resource.kind === 'image') {
    const preferred = props.resource.preferred
    const isOriginalMedia =
      preferred &&
      !preferred.thumbnailUrl &&
      Boolean(preferred.mediaUrl) &&
      displayThumbnailSrc.value === preferred.mediaUrl
    if (isOriginalMedia && ((preferred.width ?? 0) <= 0 || (preferred.height ?? 0) <= 0)) {
      localDimensions.value = { width: img.naturalWidth, height: img.naturalHeight }
      emit('mediaMetaObserved', preferred.id, img.naturalWidth, img.naturalHeight, 0)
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

function handleVideoTimeUpdate(event: Event) {
  const video = event.target as HTMLVideoElement | null
  if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return
  videoDurationSec.value = video.duration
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
    videoProgress.value = ratio
    if (video.paused) {
      void video.play().catch(() => {})
    }
  }, 60)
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
    clearScrubTimer()
    if (videoElRef.value) {
      releaseVideoElement(videoElRef.value)
      videoProgress.value = 0
    }
  }
})

onBeforeUnmount(() => {
  clearScrubTimer()
  releaseVideoElement(videoElRef.value)
})
</script>

<template>
  <web-ui-context-menu class="block pointer-events-auto" @contextmenu="handleContextMenuOpen">
    <article
      tabindex="0"
      role="button"
      :aria-label="resource.title"
      :aria-pressed="selectionMode ? checked : undefined"
      class="group relative cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-(--wui-color-accent) focus-visible:outline-offset-2 rounded-[18px]"
      @click="handleCardClick"
      @keydown.enter="handleCardKeydown"
      @keydown.space="handleCardKeydown"
      @pointerenter="handlePointerEnter"
      @pointerleave="handlePointerLeave"
    >
      <!-- 无边框封面区：保持四角 18px 圆角，内容铺满无黑边/白边 -->
      <div
        class="relative w-full rounded-[18px] overflow-hidden flex items-center justify-center transition-shadow"
        :class="[
          isAudio
            ? 'bg-gradient-to-br from-[color-mix(in_srgb,var(--wui-color-accent)_22%,var(--wui-color-surface))] to-[color-mix(in_srgb,var(--wui-color-accent)_6%,var(--wui-color-surface))]'
            : 'bg-black/5 dark:bg-white/5',
          checked
            ? 'ring-2 ring-(--wui-color-accent) ring-offset-2 ring-offset-(--wui-color-bg)'
            : '[@media(hover:hover)_and_(pointer:fine)]:group-hover:shadow-md'
        ]"
        :style="mediaAspectStyle"
      >
        <!-- 防闪烁灰色骨架屏（250ms 延迟） -->
        <div
          v-if="showSkeleton"
          aria-hidden="true"
          class="absolute inset-0 bg-black/8 dark:bg-white/10 animate-pulse pointer-events-none"
        />

        <img
          v-if="displayThumbnailSrc && !thumbFailed"
          :src="displayThumbnailSrc"
          :alt="resource.title"
          loading="lazy"
          draggable="false"
          class="w-full h-full object-cover transition-opacity duration-150"
          :class="thumbLoaded ? 'opacity-100' : 'opacity-0'"
          @load="handleImageLoad"
          @error="thumbFailed = true"
        />

        <div v-else class="flex flex-col items-center justify-center gap-2 text-(--wui-color-text-muted) p-4">
          <web-ui-icon :icon="fallbackIcon" :size="32" />
        </div>

        <!-- 视频悬停静音循环预览（object-cover 铺满去黑边） -->
        <video
          v-if="canPlayHoverVideo"
          ref="videoElRef"
          :src="resource.preferred?.mediaUrl ?? undefined"
          muted
          playsinline
          loop
          autoplay
          preload="auto"
          class="absolute inset-0 w-full h-full object-cover"
          @loadedmetadata="handleVideoLoadedMetadata"
          @timeupdate="handleVideoTimeUpdate"
        />

        <!-- 视频悬停可交互进度条：hover 加粗 + 重阴影 + 目标时间提示 + debounce seek -->
        <div
          v-if="canPlayHoverVideo"
          class="absolute inset-x-0 bottom-0 h-6 flex items-end px-2.5 pb-2 bg-gradient-to-t from-black/45 to-transparent cursor-ew-resize"
          @pointerenter="handleScrubEnter"
          @pointermove="handleScrubMove"
          @pointerleave="handleScrubLeave"
          @click.stop
        >
          <div
            v-if="scrubHovering"
            class="absolute bottom-5 -translate-x-1/2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-medium tabular-nums shadow-md pointer-events-none whitespace-nowrap"
            :style="{ left: `${Math.min(92, Math.max(8, Math.round(scrubPreviewRatio * 100)))}%` }"
          >
            {{ scrubTargetTimeText }}
          </div>
          <div
            class="w-full rounded-full bg-white/35 overflow-hidden transition-[height,box-shadow] duration-150"
            :class="
              scrubHovering ? 'h-2 shadow-[0_2px_10px_rgba(0,0,0,0.9)]' : 'h-1 shadow-[0_2px_6px_rgba(0,0,0,0.75)]'
            "
          >
            <div
              class="h-full bg-(--wui-color-accent) rounded-full transition-[width] duration-75"
              :style="{ width: `${Math.round(displayedVideoProgress * 100)}%` }"
            />
          </div>
        </div>

        <!-- 视频时长角标 -->
        <span
          v-if="isVideo && durationText"
          class="absolute top-2 right-2 px-1.5 py-0.5 rounded-md text-[11px] font-medium tabular-nums bg-black/65 text-white pointer-events-none"
        >
          {{ durationText }}
        </span>

        <!-- 音频轻量试听悬浮按钮 -->
        <button
          v-if="isAudio && resource.available && resource.preferred?.mediaUrl && !selectionMode"
          type="button"
          class="absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full flex items-center justify-center bg-(--wui-color-accent) text-(--wui-color-on-accent) shadow-md [@media(hover:hover)_and_(pointer:fine)]:hover:scale-105 transition-transform cursor-pointer border-0"
          :aria-label="audioPlaying ? `暂停 ${resource.title}` : `播放 ${resource.title}`"
          @click.stop="emit('toggleAudio', resource)"
        >
          <svg v-if="audioPlaying" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
          <web-ui-icon v-else :icon="lucidePlay" :size="16" />
        </button>

        <!-- 音频试听进度条 -->
        <div v-if="isAudio && audioActive" class="absolute inset-x-0 bottom-0 h-1 bg-black/20 pointer-events-none">
          <div
            class="h-full bg-(--wui-color-accent) transition-[width] duration-75"
            :style="{ width: `${Math.round(audioProgress * 100)}%` }"
          />
        </div>

        <!-- 选择态复选框指示 -->
        <div
          v-if="selectionMode"
          class="absolute top-2 left-2 w-5 h-5 rounded-full flex items-center justify-center border shadow-xs pointer-events-none"
          :class="
            checked
              ? 'bg-(--wui-color-accent) text-(--wui-color-on-accent) border-transparent'
              : 'bg-black/40 text-white border-white/80'
          "
        >
          <svg
            v-if="checked"
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="3"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
      </div>

      <!-- 统一封面下方常驻 12px 多行完整标题（无边框页面底，不放标签） -->
      <div class="pt-1.5 px-0.5 flex items-start justify-between gap-2">
        <p class="text-[12px] leading-snug font-medium text-(--wui-color-text) break-words m-0">
          {{ resource.title }}
        </p>
        <span
          v-if="isAudio && durationText"
          class="text-[11px] leading-snug text-(--wui-color-text-muted) tabular-nums shrink-0"
        >
          {{ durationText }}
        </span>
      </div>
    </article>

    <div slot="menu">
      <ResourceContextMenuItems
        :resource="resource"
        :batch-count="selectionMode && checked ? 1 : 0"
        :default-open-with-name="defaultOpenWithName"
        :default-open-with-icon-url="defaultOpenWithIconUrl"
        :file-manager-icon-url="fileManagerIconUrl"
        :copy-shortcut-hint="copyShortcutHint"
        @open-default="emit('openDefault', $event)"
        @show-in-file-manager="emit('showInFileManager', $event)"
        @copy="emit('copy', $event)"
        @copy-location="emit('copyLocation', $event)"
        @set-wallpaper="emit('setWallpaper', $event)"
        @detail="emit('detail', $event)"
        @start-rename="emit('startRename', $event)"
        @edit-tags="emit('editTags', $event)"
        @delete="$event && emit('delete', $event)"
        @recover="emit('recover', $event)"
      />
    </div>
  </web-ui-context-menu>
</template>
