<script setup lang="ts">
import { computed } from 'vue'

import { MonoDigits } from '@/components/mono-digits'
import type { ResourceDownloadProgress } from '@/composables/download-progress'
import { formatSize } from '@/utils/library/presentation'

export type GalleryDownloadOverlayVariant = 'regular' | 'compact' | 'pill'

const props = defineProps<{
  progress: ResourceDownloadProgress
  title: string
  variant: GalleryDownloadOverlayVariant
}>()

const label = computed(() => {
  if (props.progress.percent !== null) return `${props.progress.percent}%`
  if (props.progress.bytesWritten > 0) return formatSize(props.progress.bytesWritten)
  return '下载中'
})

const containerClass = computed(() => {
  if (props.variant === 'pill') {
    return 'h-8 rounded-full px-2.5 flex items-center justify-center gap-1.5'
  }
  if (props.variant === 'compact') {
    return 'size-[56px] rounded-full flex flex-col items-center justify-center gap-0.5'
  }
  return 'size-[76px] rounded-full flex flex-col items-center justify-center gap-1'
})

const pieStyleClass = computed(() => {
  if (props.variant === 'pill') {
    return '[--wui-progress-circle-size:18px]'
  }
  if (props.variant === 'compact') {
    return '[--wui-progress-circle-size:22px]'
  }
  return '[--wui-progress-circle-size:34px]'
})

const spinnerSize = computed(() => {
  if (props.variant === 'pill') return 16
  if (props.variant === 'compact') return 18
  return 26
})

const labelClass = computed(() => {
  if (props.variant === 'compact') {
    return 'max-w-[46px] truncate text-[10px] leading-none font-medium text-white/95'
  }
  return 'max-w-[64px] truncate text-[11px] leading-none font-medium text-white/95'
})
</script>

<template>
  <div class="pointer-events-none absolute inset-0 z-[7] flex items-center justify-center p-1">
    <div
      data-gallery-download-progress
      :data-download-variant="variant"
      :aria-label="progress.percent === null ? `正在下载 ${title}` : undefined"
      class="bg-black/60 text-white/95 shadow-lg ring-1 ring-white/15 backdrop-blur-md"
      :class="containerClass"
    >
      <web-ui-progress-circle
        v-if="progress.percent !== null"
        variant="pie"
        :value="progress.percent"
        :aria-label="`正在下载 ${title}`"
        :aria-valuetext="`${progress.percent}%`"
        class="shrink-0 [--wui-progress-circle-fill-color:rgba(255,255,255,0.95)] [--wui-progress-circle-track-color:rgba(255,255,255,0.24)]"
        :class="pieStyleClass"
      />
      <web-ui-spinner v-else :size="spinnerSize" color="rgba(255, 255, 255, 0.95)" class="shrink-0" />
      <MonoDigits :text="label" whole aria-hidden="true" :class="labelClass" />
    </div>
  </div>
</template>
