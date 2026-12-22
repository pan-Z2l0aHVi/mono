<script setup lang="ts">
import { computed } from 'vue'

import { MonoDigits } from '@/components/mono-digits'
import type { ResourceDownloadProgress } from '@/composables/download-progress'
import { formatSize } from '@/utils/library/presentation'

export type GalleryDownloadOverlayVariant = 'regular' | 'compact' | 'pill'

interface VariantStyleConfig {
  containerClass: string
  pieStyleClass: string
  spinnerSize: number
  labelClass: string
}

const VARIANT_CONFIG: Record<GalleryDownloadOverlayVariant, VariantStyleConfig> = {
  regular: {
    containerClass: 'size-[76px] rounded-full flex flex-col items-center justify-center gap-1',
    pieStyleClass: '[--wui-progress-circle-size:34px]',
    spinnerSize: 26,
    labelClass: 'max-w-[64px] truncate text-[11px] leading-none font-medium text-white/95'
  },
  compact: {
    containerClass: 'size-[56px] rounded-full flex flex-col items-center justify-center gap-0.5',
    pieStyleClass: '[--wui-progress-circle-size:22px]',
    spinnerSize: 18,
    labelClass: 'max-w-[46px] truncate text-[10px] leading-none font-medium text-white/95'
  },
  pill: {
    containerClass: 'h-8 rounded-full px-2.5 flex items-center justify-center gap-1.5',
    pieStyleClass: '[--wui-progress-circle-size:18px]',
    spinnerSize: 16,
    labelClass: 'max-w-[64px] truncate text-[11px] leading-none font-medium text-white/95'
  }
}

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

const styleConfig = computed(() => VARIANT_CONFIG[props.variant])
</script>

<template>
  <div class="pointer-events-none absolute inset-0 z-[7] flex items-center justify-center p-1">
    <div
      data-gallery-download-progress
      :data-download-variant="variant"
      :role="progress.percent === null ? 'progressbar' : undefined"
      :aria-label="progress.percent === null ? `正在下载 ${title}` : undefined"
      class="bg-black/60 text-white/95 shadow-lg ring-1 ring-white/15 backdrop-blur-md"
      :class="styleConfig.containerClass"
    >
      <web-ui-progress-circle
        v-if="progress.percent !== null"
        variant="pie"
        :value="progress.percent"
        :aria-label="`正在下载 ${title}`"
        :aria-valuetext="`${progress.percent}%`"
        class="shrink-0 [--wui-progress-circle-fill-color:rgba(255,255,255,0.95)] [--wui-progress-circle-track-color:rgba(255,255,255,0.24)]"
        :class="styleConfig.pieStyleClass"
      />
      <web-ui-spinner v-else :size="styleConfig.spinnerSize" color="rgba(255, 255, 255, 0.95)" class="shrink-0" />
      <MonoDigits :text="label" whole aria-hidden="true" :class="styleConfig.labelClass" />
    </div>
  </div>
</template>
