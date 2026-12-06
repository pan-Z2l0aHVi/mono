<script setup lang="ts">
import { lucideFilm, lucideImage, lucideMusic, lucidePlay } from '@greypan/web-ui/icons'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import ResourceContextMenuItems from '@/components/library/ResourceContextMenuItems.vue'
import { useDelayedLoading } from '@/composables/useDelayedLoading'
import { releaseVideoElement } from '@/composables/useGalleryMediaControllers'
import { copyShortcutHint as getCopyShortcutHint } from '@/services/runtime'
import { formatMediaDuration, type GalleryCardSize } from '@/stores/gallery'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

const props = defineProps<{
  resource: ResourceView
  cardSize: GalleryCardSize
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
const videoCurrentTimeSec = ref(0)
const videoDurationSec = ref(0)
const videoPlaying = ref(false)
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

const isImage = computed(() => props.resource.kind === 'image')
const isAudio = computed(() => props.resource.kind === 'audio')
const isVideo = computed(() => props.resource.kind === 'video')

const displayThumbnailSrc = computed(() => {
  const preferred = props.resource.preferred
  if (!preferred) return ''
  // 图像在大图视图下直接渲染原图以保证清晰度
  if (props.resource.kind === 'image' && props.cardSize === 'large' && preferred.mediaUrl) {
    return preferred.mediaUrl
  }
  if (preferred.thumbnailUrl) return preferred.thumbnailUrl
  if (props.resource.kind === 'image' && preferred.mediaUrl) return preferred.mediaUrl
  return ''
})

watch(displayThumbnailSrc, () => {
  thumbLoaded.value = false
  thumbFailed.value = false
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

const currentVideoTimeText = computed(() => {
  const totalMs = effectiveDurationMs.value
  if (scrubHovering.value && totalMs > 0) {
    return formatMediaDuration(Math.round(scrubPreviewRatio.value * totalMs)) || '00:00'
  }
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

const effectiveDimensions = computed(() => {
  const pw = props.resource.preferred?.width ?? 0
  const ph = props.resource.preferred?.height ?? 0
  const w = pw > 0 ? pw : (localDimensions.value?.width ?? 0)
  const h = ph > 0 ? ph : (localDimensions.value?.height ?? 0)
  return w > 0 && h > 0 ? { width: w, height: h } : null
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

// 完全按原始宽高比渲染，不设高度或比例上限
const mediaAspectStyle = computed(() => {
  if (isAudio.value) {
    return { aspectRatio: '1 / 1' }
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
  if (props.cardSize === 'small') return 28
  if (props.cardSize === 'large') return 48
  return 36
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
    const isOriginalMedia = preferred && Boolean(preferred.mediaUrl) && displayThumbnailSrc.value === preferred.mediaUrl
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

onBeforeUnmount(() => {
  clearScrubTimer()
  releaseVideoElement(videoElRef.value)
})
</script>

<template>
  <web-ui-context-menu class="block w-full min-w-0" @contextmenu="handleContextMenuOpen">
    <article
      tabindex="0"
      role="button"
      :aria-label="resource.title"
      :aria-pressed="selectionMode ? checked : undefined"
      class="group relative w-full min-w-0 cursor-default select-none focus-visible:outline-2 focus-visible:outline-(--wui-color-accent) focus-visible:outline-offset-2 rounded-[18px]"
      @click="handleCardClick"
      @keydown.enter="handleCardKeydown"
      @keydown.space="handleCardKeydown"
      @pointerenter="handlePointerEnter"
      @pointerleave="handlePointerLeave"
    >
      <!-- 无边框封面区：保持四角 18px 圆角，内容铺满无黑边/白边，isolate 防止 WebKit scale 时圆角裁切闪烁 -->
      <div
        class="relative isolate w-full rounded-[18px] overflow-hidden flex items-center justify-center transition-shadow"
        :class="[
          isAudio
            ? 'bg-gradient-to-br from-[color-mix(in_srgb,var(--wui-color-accent)_22%,var(--wui-color-surface))] to-[color-mix(in_srgb,var(--wui-color-accent)_6%,var(--wui-color-surface))]'
            : 'bg-black/5 dark:bg-white/5',
          checked
            ? 'ring-2 ring-(--wui-color-accent) ring-offset-2 ring-offset-(--wui-color-bg)'
            : '[@media(hover:hover)_and_(pointer:fine)]:group-hover:shadow-lg'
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
          class="w-full h-full object-cover transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          :class="[
            thumbLoaded ? 'opacity-100' : 'opacity-0',
            isImage ? '[@media(hover:hover)_and_(pointer:fine)]:group-hover:scale-[1.06]' : ''
          ]"
          @load="handleImageLoad"
          @error="thumbFailed = true"
        />

        <div
          v-else
          class="flex flex-col items-center justify-center gap-2 p-4"
          :class="isAudio ? 'text-(--wui-color-accent)' : 'text-(--wui-color-text-muted)'"
        >
          <web-ui-icon
            :icon="fallbackIcon"
            :size="fallbackIconSize"
            :class="isAudio ? '[--wui-icon-color:var(--wui-color-accent)]' : ''"
          />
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

        <!-- 视频悬停可交互进度条：左右留白缩窄 + hover 加粗重阴影 + 目标时间提示 + debounce seek -->
        <div
          v-if="canPlayHoverVideo"
          class="absolute inset-x-0 bottom-0 h-8 flex items-end px-5 bg-gradient-to-t from-black/45 to-transparent"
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
            <div
              class="w-full rounded-full bg-white/35 overflow-hidden transition-[height,box-shadow] duration-150"
              :class="
                scrubHovering
                  ? 'h-2 shadow-[0_4px_16px_rgba(0,0,0,0.95),0_1px_6px_rgba(0,0,0,0.75)]'
                  : 'h-1 shadow-[0_2px_6px_rgba(0,0,0,0.75)]'
              "
            >
              <div
                class="h-full bg-(--wui-color-accent) rounded-full transition-[width] duration-75"
                :style="{ width: `${Math.round(displayedVideoProgress * 100)}%` }"
              />
            </div>
          </div>
        </div>

        <!-- 视频右上角常驻深色玻璃时长胶囊（hover 预览时展示 当前进度 / 总时长） -->
        <div v-if="isVideo && videoBadgeText" class="absolute top-2 right-2 pointer-events-none">
          <web-ui-theme appearance="dark" no-reveal>
            <web-ui-button
              variant="glass"
              size="20"
              tabindex="-1"
              aria-hidden="true"
              class="[--wui-button-px:8px] [--wui-font-size:11px] font-medium tabular-nums"
            >
              {{ videoBadgeText }}
            </web-ui-button>
          </web-ui-theme>
        </div>

        <!-- 音频悬停时右上角深色玻璃时长胶囊 -->
        <div
          v-if="isAudio && durationText"
          class="absolute top-2 right-2 pointer-events-none opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100 transition-opacity duration-150"
        >
          <web-ui-theme appearance="dark" no-reveal>
            <web-ui-button
              variant="glass"
              size="20"
              tabindex="-1"
              aria-hidden="true"
              class="[--wui-button-px:8px] [--wui-font-size:11px] font-medium tabular-nums"
            >
              {{ durationText }}
            </web-ui-button>
          </web-ui-theme>
        </div>

        <!-- 图像悬停时右上角深色玻璃分辨率胶囊 -->
        <div
          v-if="isImage && resolutionText"
          class="absolute top-2 right-2 pointer-events-none opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100 transition-opacity duration-150"
        >
          <web-ui-theme appearance="dark" no-reveal>
            <web-ui-button
              variant="glass"
              size="20"
              tabindex="-1"
              aria-hidden="true"
              class="[--wui-button-px:8px] [--wui-font-size:11px] font-medium tabular-nums"
            >
              {{ resolutionText }}
            </web-ui-button>
          </web-ui-theme>
        </div>

        <!-- 音频轻量试听悬浮按钮：web-ui-button glass icon button + accent 图标色 -->
        <web-ui-button
          v-if="isAudio && resource.available && resource.preferred?.mediaUrl && !selectionMode"
          icon
          variant="glass"
          class="absolute bottom-2.5 right-2.5 [--wui-button-color:var(--wui-color-accent)] [--wui-icon-color:var(--wui-color-accent)]"
          :aria-label="audioPlaying ? `暂停 ${resource.title}` : `播放 ${resource.title}`"
          @click.stop="emit('toggleAudio', resource)"
        >
          <svg v-if="audioPlaying" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
          <web-ui-icon v-else :icon="lucidePlay" :size="16" />
        </web-ui-button>

        <!-- 音频试听进度条 -->
        <div v-if="isAudio && audioActive" class="absolute inset-x-0 bottom-0 h-1 bg-black/20 pointer-events-none">
          <div
            class="h-full bg-(--wui-color-accent) transition-[width] duration-75"
            :style="{ width: `${Math.round(audioProgress * 100)}%` }"
          />
        </div>

        <!-- 选择态全圆角 web-ui-checkbox 指示 -->
        <web-ui-checkbox
          v-if="selectionMode"
          :checked="checked"
          tabindex="-1"
          aria-hidden="true"
          class="absolute top-2 left-2 pointer-events-none [--wui-internal-checkbox-radius:9999px]"
        />
      </div>

      <!-- 统一封面下方常驻 12px 多行完整标题（强制允许长无空格文件名换行，避免溢出重叠） -->
      <div class="pt-1.5 px-0.5 min-w-0">
        <p
          class="min-w-0 w-full text-[12px] leading-snug font-medium text-(--wui-color-text) [overflow-wrap:anywhere] break-words m-0"
        >
          {{ resource.title }}
        </p>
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
