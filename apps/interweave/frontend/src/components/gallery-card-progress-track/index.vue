<script setup lang="ts">
defineProps<{
  progress: number
  active: boolean
  thumbDataAttr: 'video' | 'audio'
}>()
</script>

<template>
  <div class="relative w-full flex items-center">
    <div
      class="w-full rounded-full bg-(--wui-color-surface-secondary) overflow-hidden transition-[height] duration-150"
      :class="active ? 'h-2' : 'h-1'"
    >
      <div class="h-full bg-(--wui-color-accent) rounded-full" :style="{ width: `${progress * 100}%` }" />
    </div>
    <div
      :data-video-progress-thumb="thumbDataAttr === 'video' ? '' : undefined"
      :data-audio-progress-thumb="thumbDataAttr === 'audio' ? '' : undefined"
      aria-hidden="true"
      class="wui-glass pointer-events-none absolute z-[2] top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full [--wui-glass-corner-radius:8px] shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.78),inset_0_1px_1px_rgba(255,255,255,0.65),0_2px_8px_rgba(0,0,0,0.34)] transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
      :class="active ? 'scale-100' : 'scale-0'"
      :style="{ left: `${progress * 100}%` }"
    />
  </div>
</template>
