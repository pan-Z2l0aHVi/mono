<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import { releaseVideoElement } from '@/composables/useGalleryMediaControllers'
import { formatMediaDuration } from '@/stores/gallery'

const props = defineProps<{
  active: boolean
  src: string
  effectiveDurationMs: number
}>()

const emit = defineEmits<{
  metaObserved: [width: number, height: number, durationMs: number]
  playbackChange: [payload: { playing: boolean; currentTimeSec: number; durationSec: number }]
}>()

const videoElRef = ref<HTMLVideoElement | null>(null)
const videoProgress = ref(0)
const videoCurrentTimeSec = ref(0)
const videoDurationSec = ref(0)
const videoPlaying = ref(false)
const scrubHovering = ref(false)
const scrubPreviewRatio = ref(0)
let scrubDebounceTimer: ReturnType<typeof setTimeout> | null = null

function clearScrubTimer() {
  if (scrubDebounceTimer !== null) {
    clearTimeout(scrubDebounceTimer)
    scrubDebounceTimer = null
  }
}

function emitPlayback() {
  emit('playbackChange', {
    playing: videoPlaying.value,
    currentTimeSec: videoCurrentTimeSec.value,
    durationSec: videoDurationSec.value
  })
}

const displayedVideoProgress = computed(() => (scrubHovering.value ? scrubPreviewRatio.value : videoProgress.value))

const scrubTargetTimeText = computed(() => {
  const totalMs = props.effectiveDurationMs
  if (totalMs <= 0) return '00:00'
  const targetMs = Math.round(scrubPreviewRatio.value * totalMs)
  return formatMediaDuration(targetMs) || '00:00'
})

function handleVideoLoadedMetadata(event: Event) {
  const video = event.target as HTMLVideoElement | null
  if (!video) return
  const w = video.videoWidth || 0
  const h = video.videoHeight || 0
  const durSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0
  const dur = durSec > 0 ? Math.round(durSec * 1000) : 0
  if (durSec > 0) videoDurationSec.value = durSec
  emitPlayback()
  if (w > 0 || dur > 0) {
    emit('metaObserved', w, h, dur)
  }
}

function handleVideoPlaying() {
  videoPlaying.value = true
  emitPlayback()
}

function handleVideoWaiting() {
  videoPlaying.value = false
  emitPlayback()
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
  emitPlayback()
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
    emitPlayback()
    if (video.paused) {
      void video.play().catch(() => {})
    }
  }, 30)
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

function resetScrub() {
  scrubHovering.value = false
  clearScrubTimer()
}

defineExpose({ resetScrub })

watch(
  () => props.active,
  active => {
    if (!active) {
      scrubHovering.value = false
      videoPlaying.value = false
      videoCurrentTimeSec.value = 0
      clearScrubTimer()
      if (videoElRef.value) {
        releaseVideoElement(videoElRef.value)
        videoProgress.value = 0
      }
      emitPlayback()
    } else {
      videoPlaying.value = false
      videoCurrentTimeSec.value = 0
      emitPlayback()
    }
  }
)

onBeforeUnmount(() => {
  clearScrubTimer()
  releaseVideoElement(videoElRef.value)
})
</script>

<template>
  <!-- 视频悬停静音循环预览（object-cover 铺满去黑边） -->
  <video
    v-if="active"
    ref="videoElRef"
    :src="src || undefined"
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
    v-if="active && !videoPlaying"
    aria-hidden="true"
    class="absolute inset-0 flex items-center justify-center bg-black/25 pointer-events-none"
  >
    <web-ui-spinner :size="24" color="#fff" />
  </div>

  <!-- 视频进度条 hover 时整张卡片底部的大阴影遮罩 -->
  <div
    v-if="active"
    data-video-progress-scrim
    aria-hidden="true"
    class="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/75 via-black/35 to-transparent transition-opacity duration-200"
    :class="scrubHovering ? 'opacity-100' : 'opacity-0'"
  />

  <!-- 视频悬停可交互进度条：左右留白缩窄 + 浅灰 track + hover 圆形端点 scale 出现 + 目标时间提示 + debounce seek -->
  <div
    v-if="active"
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
        class="absolute bottom-6 -translate-x-1/2 px-2 py-0.5 rounded-full bg-black/80 text-white text-xs font-medium tabular-nums shadow-md pointer-events-none whitespace-nowrap"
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
</template>
