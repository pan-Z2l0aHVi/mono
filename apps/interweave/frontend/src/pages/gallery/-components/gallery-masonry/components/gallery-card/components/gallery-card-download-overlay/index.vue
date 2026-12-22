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
    containerClass: 'flex-col gap-1.5 px-3 py-2 [--wui-glow-blur:12px] [--wui-glow-overhang:64px]',
    pieStyleClass: '[--wui-progress-circle-size:36px]',
    spinnerSize: 28,
    labelClass: 'max-w-[68px] text-xs'
  },
  compact: {
    containerClass: 'flex-col gap-1 px-2 py-1.5 [--wui-glow-blur:10px] [--wui-glow-overhang:44px]',
    pieStyleClass: '[--wui-progress-circle-size:24px]',
    spinnerSize: 20,
    labelClass: 'max-w-[52px] text-[11px]'
  },
  pill: {
    containerClass: 'gap-1.5 px-2.5 py-1 [--wui-glow-blur:10px] [--wui-glow-overhang:36px]',
    pieStyleClass: '[--wui-progress-circle-size:18px]',
    spinnerSize: 16,
    labelClass: 'max-w-[64px] text-[11px]'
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
      class="wui-glow flex items-center justify-center text-black/88 [--wui-glow-color:rgb(255_255_255_/_0.92)] dark:text-white/95 dark:[--wui-glow-color:rgb(0_0_0_/_0.88)]"
      :class="styleConfig.containerClass"
    >
      <web-ui-progress-circle
        v-if="progress.percent !== null"
        variant="pie"
        :value="progress.percent"
        :aria-label="`正在下载 ${title}`"
        :aria-valuetext="`${progress.percent}%`"
        class="shrink-0"
        :class="styleConfig.pieStyleClass"
      />
      <web-ui-spinner v-else :size="styleConfig.spinnerSize" color="var(--wui-color-accent)" class="shrink-0" />
      <MonoDigits
        :text="label"
        whole
        aria-hidden="true"
        class="truncate leading-none font-medium drop-shadow-[0_1px_2px_rgba(255,255,255,0.6)] dark:drop-shadow-[0_1px_3px_rgba(0,0,0,0.5)]"
        :class="styleConfig.labelClass"
      />
    </div>
  </div>
</template>
