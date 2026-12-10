<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps<{
  active: boolean
  selectionMode: boolean
  progress: number
}>()

const emit = defineEmits<{
  seek: [ratio: number]
}>()

const audioTrackRef = ref<HTMLElement | null>(null)
const audioScrubHovering = ref(false)
const audioDragging = ref(false)
const audioDragRatio = ref(0)
let audioDragPointerId: number | null = null

const displayedAudioProgress = computed(() => (audioDragging.value ? audioDragRatio.value : props.progress))
const audioScrubActive = computed(() => (audioScrubHovering.value || audioDragging.value) && !props.selectionMode)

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
</template>
