<script setup lang="ts">
import { lucidePlay } from '@greypan/web-ui/icons'
import { computed } from 'vue'

import type { GalleryCardSize } from '@/stores/gallery'

const AUDIO_RIPPLE_LAYERS = [0, 1, 2, 3] as const

const props = defineProps<{
  title: string
  cardSize: GalleryCardSize
  visible: boolean
  playing: boolean
}>()

const emit = defineEmits<{
  toggle: []
}>()

const audioPlayButtonSize = computed(() => {
  if (props.cardSize === 'small') return 36
  if (props.cardSize === 'large') return 54
  return 44
})

const audioPlayIconSize = computed(() => {
  if (props.cardSize === 'small') return 16
  if (props.cardSize === 'large') return 24
  return 20
})
</script>

<template>
  <div class="relative z-[4] w-1/2 h-full shrink-0 flex items-center justify-center">
    <div v-if="visible" class="relative inline-flex items-center justify-center">
      <template v-if="playing">
        <span
          v-for="layer in AUDIO_RIPPLE_LAYERS"
          :key="layer"
          data-audio-play-ripple
          aria-hidden="true"
          class="gallery-audio-ripple pointer-events-none absolute inset-0 rounded-full"
          :class="layer > 0 ? 'gallery-audio-ripple-extra' : ''"
          :style="layer > 0 ? { animationDelay: `${layer * 0.6}s` } : undefined"
        />
      </template>
      <web-ui-button
        icon
        variant="glass"
        class="relative z-[1] [--wui-button-color:var(--wui-color-accent)] [--wui-icon-color:var(--wui-color-accent)]"
        :style="{
          '--wui-control-size': `${audioPlayButtonSize}px`,
          '--wui-button-width': `${audioPlayButtonSize}px`
        }"
        :aria-label="playing ? `暂停 ${title}` : `播放 ${title}`"
        @click.stop="emit('toggle')"
      >
        <svg
          v-if="playing"
          :width="audioPlayIconSize"
          :height="audioPlayIconSize"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >
          <rect x="6" y="5" width="4" height="14" rx="1" />
          <rect x="14" y="5" width="4" height="14" rx="1" />
        </svg>
        <web-ui-icon v-else :icon="lucidePlay" :size="audioPlayIconSize" />
      </web-ui-button>
    </div>
  </div>
</template>

<style scoped>
@keyframes gallery-audio-ripple {
  0% {
    transform: scale(1);
    opacity: 0.45;
  }

  100% {
    transform: scale(2.05);
    opacity: 0;
  }
}

.gallery-audio-ripple {
  will-change: transform, opacity;
  border: 1.5px solid color-mix(in srgb, var(--wui-color-accent) 52%, transparent);
  background: color-mix(in srgb, var(--wui-color-accent) 14%, transparent);
  animation: gallery-audio-ripple 2.4s cubic-bezier(0.22, 1, 0.36, 1) infinite;
}

@media (prefers-reduced-motion: reduce) {
  .gallery-audio-ripple {
    transform: scale(1.22);
    opacity: 0.28;
    animation: none;
  }

  .gallery-audio-ripple-extra {
    display: none;
  }
}

:global(web-ui-theme[motion='reduced'] .gallery-audio-ripple) {
  transform: scale(1.22);
  opacity: 0.28;
  animation: none;
}

:global(web-ui-theme[motion='reduced'] .gallery-audio-ripple-extra) {
  display: none;
}
</style>
