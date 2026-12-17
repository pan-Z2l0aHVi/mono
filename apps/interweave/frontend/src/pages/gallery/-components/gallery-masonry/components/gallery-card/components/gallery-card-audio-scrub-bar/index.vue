<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import GalleryCardProgressTrack from '@/components/gallery-card-progress-track/index.vue'

const props = defineProps<{
  active: boolean
  selectionMode: boolean
  progress: number
}>()

const emit = defineEmits<{
  seek: [ratio: number]
}>()

const audioTrackRef = ref<HTMLElement | null>(null)
const KEYBOARD_SEEK_STEP = 0.05

const audioScrubHovering = ref(false)
const audioScrubFocused = ref(false)
const audioDragging = ref(false)
const audioDragRatio = ref(0)
let audioDragPointerId: number | null = null

const displayedAudioProgress = computed(() => (audioDragging.value ? audioDragRatio.value : props.progress))
const progressPercent = computed(() => Math.round(displayedAudioProgress.value * 100))
const audioScrubActive = computed(
  () => (audioScrubHovering.value || audioDragging.value || audioScrubFocused.value) && !props.selectionMode
)

function handleAudioScrubKeydown(event: KeyboardEvent) {
  if (props.selectionMode) return
  let nextRatio: number | null = null
  if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
    nextRatio = Math.max(0, displayedAudioProgress.value - KEYBOARD_SEEK_STEP)
  } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
    nextRatio = Math.min(1, displayedAudioProgress.value + KEYBOARD_SEEK_STEP)
  } else if (event.key === 'Home') {
    nextRatio = 0
  } else if (event.key === 'End') {
    nextRatio = 1
  } else if (event.key === ' ' || event.key === 'Enter') {
    if (event.key === ' ') {
      event.preventDefault()
    }
    event.stopPropagation()
    return
  } else {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  emit('seek', nextRatio)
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
    emit('seek', finalRatio)
  }
}

function handleAudioScrubUp(event: PointerEvent) {
  finishAudioDrag(event.currentTarget as HTMLElement | null, true, event)
}

function handleAudioScrubCancel(event: PointerEvent) {
  finishAudioDrag(event.currentTarget as HTMLElement | null, false, event)
}

watch(
  () => props.active && !props.selectionMode,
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
})
</script>

<template>
  <!-- 音频进度条 hover/拖拽时整张卡片底部的阴影遮罩 -->
  <div
    v-if="active"
    data-audio-progress-scrim
    aria-hidden="true"
    class="pointer-events-none absolute inset-x-0 bottom-0 z-[3] h-10 bg-gradient-to-t from-black/55 via-black/22 to-transparent transition-opacity duration-200"
    :class="audioScrubActive ? 'opacity-100' : 'opacity-0'"
  />

  <!-- 音频试听进度条：间距与视频进度条一致（px-5 pb-2.5），支持点击与圆点跟手拖拽跳转 -->
  <div
    v-if="active"
    data-audio-progress-bar
    role="slider"
    :tabindex="selectionMode ? -1 : 0"
    aria-label="音频播放进度"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="progressPercent"
    :aria-valuetext="`${progressPercent}%`"
    class="absolute inset-x-0 bottom-0 z-[6] flex items-end h-8 px-5 pb-2.5 touch-none"
    :class="selectionMode ? 'pointer-events-none' : audioDragging ? 'cursor-grabbing' : 'cursor-pointer'"
    @click.stop
    @keydown="handleAudioScrubKeydown"
    @focus="audioScrubFocused = true"
    @blur="audioScrubFocused = false"
    @pointerdown.stop="handleAudioScrubDown"
    @pointermove="handleAudioScrubMove"
    @pointerup="handleAudioScrubUp"
    @pointercancel="handleAudioScrubCancel"
    @lostpointercapture="handleAudioScrubCancel"
    @pointerenter="audioScrubHovering = true"
    @pointerleave="audioScrubHovering = false"
  >
    <div ref="audioTrackRef" class="w-full">
      <GalleryCardProgressTrack :progress="displayedAudioProgress" :active="audioScrubActive" thumb-data-attr="audio" />
    </div>
  </div>
</template>
