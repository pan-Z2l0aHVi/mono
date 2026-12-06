<script setup lang="ts">
import { lucideFilm, lucideImage, lucideMusic, lucidePlay } from '@greypan/web-ui/icons'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import ResourceContextMenuItems from '@/components/library/ResourceContextMenuItems.vue'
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

const thumbFailed = ref(false)
const videoElRef = ref<HTMLVideoElement | null>(null)
const videoProgress = ref(0)
const localDimensions = ref<{ width: number; height: number } | null>(null)
const localDurationMs = ref(0)

watch(
  () => props.resource.preferred?.thumbnailUrl ?? props.resource.preferred?.mediaUrl ?? '',
  () => {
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
  return persisted > 0 ? persisted : localDurationMs.value
})

const durationText = computed(() => formatMediaDuration(effectiveDurationMs.value))

const mediaAspectStyle = computed(() => {
  if (isAudio.value) {
    return { aspectRatio: '1 / 1' }
  }
  const pw = props.resource.preferred?.width ?? 0
  const ph = props.resource.preferred?.height ?? 0
  const w = pw > 0 ? pw : (localDimensions.value?.width ?? 0)
  const h = ph > 0 ? ph : (localDimensions.value?.height ?? 0)
  if (w > 0 && h > 0) {
    return { aspectRatio: `${w} / ${h}`, maxHeight: '460px' }
  }
  return { aspectRatio: '4 / 3', maxHeight: '460px' }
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
    emit('hoverLeave', props.resource.id)
  }
}

function handleImageLoad(event: Event) {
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
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration * 1000) : 0
  if (w > 0 && h > 0) localDimensions.value = { width: w, height: h }
  if (dur > 0) localDurationMs.value = dur
  if ((w > 0 && (preferred.width ?? 0) <= 0) || (dur > 0 && (preferred.durationMs ?? 0) <= 0)) {
    emit('mediaMetaObserved', preferred.id, w, h, dur)
  }
}

function handleVideoTimeUpdate(event: Event) {
  const video = event.target as HTMLVideoElement | null
  if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return
  videoProgress.value = Math.min(1, Math.max(0, video.currentTime / video.duration))
}

watch(canPlayHoverVideo, active => {
  if (!active && videoElRef.value) {
    releaseVideoElement(videoElRef.value)
    videoProgress.value = 0
  }
})

onBeforeUnmount(() => {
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
      class="group relative rounded-2xl overflow-hidden bg-(--wui-color-surface) border transition-shadow cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-(--wui-color-accent) focus-visible:outline-offset-2"
      :class="
        checked
          ? 'border-(--wui-color-accent) ring-2 ring-(--wui-color-accent)'
          : 'border-(--wui-color-border) [@media(hover:hover)_and_(pointer:fine)]:hover:shadow-md'
      "
      @click="handleCardClick"
      @keydown.enter="handleCardKeydown"
      @keydown.space="handleCardKeydown"
      @pointerenter="handlePointerEnter"
      @pointerleave="handlePointerLeave"
    >
      <!-- 媒体封面/预览区 -->
      <div
        class="relative w-full overflow-hidden flex items-center justify-center"
        :class="
          isAudio
            ? 'bg-gradient-to-br from-[color-mix(in_srgb,var(--wui-color-accent)_22%,var(--wui-color-surface))] to-[color-mix(in_srgb,var(--wui-color-accent)_6%,var(--wui-color-surface))]'
            : 'bg-black/5 dark:bg-white/5'
        "
        :style="mediaAspectStyle"
      >
        <img
          v-if="displayThumbnailSrc && !thumbFailed"
          :src="displayThumbnailSrc"
          :alt="resource.title"
          loading="lazy"
          draggable="false"
          class="w-full h-full object-contain"
          @load="handleImageLoad"
          @error="thumbFailed = true"
        />

        <div v-else class="flex flex-col items-center justify-center gap-2 text-(--wui-color-text-muted) p-4">
          <web-ui-icon :icon="fallbackIcon" :size="32" />
        </div>

        <!-- 视频悬停静音循环预览（全局单实例激活时挂载，禁止 crossorigin） -->
        <video
          v-if="canPlayHoverVideo"
          ref="videoElRef"
          :src="resource.preferred?.mediaUrl ?? undefined"
          muted
          playsinline
          loop
          autoplay
          preload="auto"
          class="absolute inset-0 w-full h-full object-contain bg-black"
          @loadedmetadata="handleVideoLoadedMetadata"
          @timeupdate="handleVideoTimeUpdate"
        />

        <!-- 视频悬停极简底部进度细条 -->
        <div v-if="canPlayHoverVideo" class="absolute inset-x-0 bottom-0 h-1 bg-black/30 pointer-events-none">
          <div
            class="h-full bg-(--wui-color-accent) transition-[width] duration-75"
            :style="{ width: `${Math.round(videoProgress * 100)}%` }"
          />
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

        <!-- 图片/视频极简模式：悬停时浮现标题与标签摘要 -->
        <div
          v-if="!isAudio && !selectionMode"
          class="absolute inset-x-0 bottom-0 px-3 py-2 bg-gradient-to-t from-black/75 via-black/45 to-transparent text-white opacity-0 [@media(hover:none)]:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity pointer-events-none"
        >
          <p class="text-xs font-medium truncate">{{ resource.title }}</p>
          <div v-if="resource.tagNames.length > 0" class="flex flex-wrap gap-1 mt-1">
            <span
              v-for="tag in resource.tagNames.slice(0, 3)"
              :key="tag"
              class="px-1.5 py-0.5 rounded text-[10px] bg-white/20 backdrop-blur-xs"
            >
              #{{ tag }}
            </span>
          </div>
        </div>
      </div>

      <!-- 音频卡片常驻底部标题与时长 -->
      <div v-if="isAudio" class="px-3 py-2.5 flex items-center justify-between gap-2">
        <span class="text-xs font-medium text-(--wui-color-text) truncate">{{ resource.title }}</span>
        <span v-if="durationText" class="text-[11px] text-(--wui-color-text-muted) tabular-nums shrink-0">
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
