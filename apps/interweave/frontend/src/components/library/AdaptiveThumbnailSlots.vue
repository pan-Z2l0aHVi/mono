<script setup lang="ts">
import type { ThumbnailSlotState } from '@/composables/useAdaptiveThumbnailUrl'

import { isCrossOriginMediaUrl } from './thumbnail'

defineProps<{
  slots: readonly [ThumbnailSlotState, ThumbnailSlotState]
  activeSlot: 0 | 1
  ready: boolean
  alt?: string
  imgClass?: string
}>()

const emit = defineEmits<{
  load: [slotIdx: 0 | 1]
  error: [slotIdx: 0 | 1]
  imgRef: [el: HTMLImageElement | null, slotIdx: 0 | 1]
}>()

function slotCrossOrigin(src: string | null) {
  return isCrossOriginMediaUrl(src) ? 'anonymous' : undefined
}

function handleRef(el: unknown, slotIdx: 0 | 1) {
  emit('imgRef', el instanceof HTMLImageElement ? el : null, slotIdx)
}
</script>

<template>
  <template v-for="slotIdx in [0, 1] as const" :key="slotIdx">
    <img
      v-if="slots[slotIdx].src"
      :ref="el => handleRef(el, slotIdx)"
      :key="`${slotIdx}-${slots[slotIdx].key}`"
      :src="slots[slotIdx].src ?? undefined"
      :crossorigin="slotCrossOrigin(slots[slotIdx].src)"
      :alt="slotIdx === activeSlot && ready ? (alt ?? '') : ''"
      :aria-hidden="slotIdx !== activeSlot || !ready ? 'true' : undefined"
      loading="lazy"
      decoding="async"
      draggable="false"
      :class="[
        imgClass,
        slotIdx === activeSlot
          ? ready
            ? 'opacity-100'
            : 'pointer-events-none opacity-0'
          : 'pointer-events-none absolute inset-0 opacity-0'
      ]"
      @load="emit('load', slotIdx)"
      @error="emit('error', slotIdx)"
    />
  </template>
</template>
