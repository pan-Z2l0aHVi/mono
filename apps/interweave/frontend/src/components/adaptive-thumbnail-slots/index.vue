<script setup lang="ts">
import type { ThumbnailSlotState } from '@/composables/use-adaptive-thumbnail-url'
import { isCrossOriginMediaUrl } from '@/utils/library/thumbnail'

const props = defineProps<{
  slots: readonly [ThumbnailSlotState, ThumbnailSlotState]
  activeSlot: 0 | 1
  ready: boolean
  /** 换档无缝替换时关闭透明过渡，避免旧槽位卸载瞬间新图从 opacity-0 淡入导致闪烁。 */
  suppressFade?: boolean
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

function handleLoad(event: Event, slotIdx: 0 | 1) {
  const img = event.currentTarget instanceof HTMLImageElement ? event.currentTarget : null
  const expectedSrc = props.slots[slotIdx].src
  if (slotIdx !== props.activeSlot && img && typeof img.decode === 'function') {
    void img
      .decode()
      .catch(() => undefined)
      .finally(() => {
        if (props.slots[slotIdx].src === expectedSrc) {
          emit('load', slotIdx)
        }
      })
    return
  }
  emit('load', slotIdx)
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
        suppressFade ? '!transition-none' : '',
        slotIdx === activeSlot
          ? ready
            ? 'opacity-100'
            : 'pointer-events-none opacity-0'
          : 'pointer-events-none absolute inset-0 opacity-0'
      ]"
      @load="handleLoad($event, slotIdx)"
      @error="emit('error', slotIdx)"
    />
  </template>
</template>
