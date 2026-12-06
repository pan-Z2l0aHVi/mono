<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { WindowMasonry } from 'virtua/vue'
import { computed, onMounted, onScopeDispose, ref, watch } from 'vue'

import { GALLERY_CARD_SIZE_WIDTH, type GalleryCardSize } from '@/stores/gallery'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import GalleryCard from './GalleryCard.vue'

const props = defineProps<{
  resources: ResourceView[]
  cardSize: GalleryCardSize
  selectionMode: boolean
  checkedIds: string[]
  activeHoverVideoId: string | null
  playingAudioId: string | null
  audioPlaying: boolean
  audioProgress: number
  resolveDefaultOpenWith: (resource: ResourceView) => Promise<string>
  resolveDefaultOpenWithIcon: (resource: ResourceView) => Promise<string | null>
  fileManagerIconUrl: string | null
}>()

const emit = defineEmits<{
  openPreview: [resource: ResourceView]
  toggleChecked: [resource: ResourceView]
  hoverEnter: [resourceId: string]
  hoverLeave: [resourceId: string]
  masonryScroll: []
  toggleAudio: [resource: ResourceView]
  mediaMetaObserved: [sourceId: string, width: number, height: number, durationMs: number]
  openDefault: [resource: ResourceView]
  showInFileManager: [source: ResourceSourceView]
  copy: [resource: ResourceView]
  copyLocation: [source: ResourceSourceView]
  setWallpaper: [resource: ResourceView]
  detail: [resource: ResourceView]
  startRename: [resource: ResourceView]
  editTags: [resource: ResourceView]
  delete: [resource: ResourceView]
  recover: [source: ResourceSourceView]
}>()

const GAP = 16
const SCROLL_HOVER_COOLDOWN_MS = 150

const containerRef = ref<HTMLElement>()
const { width: containerWidth } = useElementSize(containerRef)

function computeLanes(width: number, cardSize: GalleryCardSize): number {
  if (!width || width <= 0) return 3
  const minColWidth = GALLERY_CARD_SIZE_WIDTH[cardSize]
  if (width < minColWidth * 2 + GAP) return 2
  return Math.max(2, Math.floor((width + GAP) / (minColWidth + GAP)))
}

const lanes = ref(3)
let lanesTimer: ReturnType<typeof setTimeout> | null = null

watch(
  [containerWidth, () => props.cardSize],
  ([width, size], [, prevSize]) => {
    if (width <= 0) return
    const next = computeLanes(width, size)
    if (lanesTimer !== null) {
      clearTimeout(lanesTimer)
      lanesTimer = null
    }
    if (next === lanes.value) return
    if (size !== prevSize) {
      lanes.value = next
      return
    }
    lanesTimer = setTimeout(() => {
      lanesTimer = null
      lanes.value = next
    }, 120)
  },
  { immediate: true }
)

const isScrolling = ref(false)
let scrollIdleTimer: ReturnType<typeof setTimeout> | null = null

function markScrolling() {
  if (!isScrolling.value) {
    isScrolling.value = true
  }
  emit('masonryScroll')
  if (scrollIdleTimer !== null) {
    clearTimeout(scrollIdleTimer)
  }
  scrollIdleTimer = setTimeout(() => {
    scrollIdleTimer = null
    isScrolling.value = false
  }, SCROLL_HOVER_COOLDOWN_MS)
}

onMounted(() => {
  window.addEventListener('scroll', markScrolling, { passive: true, capture: true })
})

onScopeDispose(() => {
  if (lanesTimer !== null) clearTimeout(lanesTimer)
  if (scrollIdleTimer !== null) clearTimeout(scrollIdleTimer)
  window.removeEventListener('scroll', markScrolling, { capture: true })
})

const checkedSet = computed(() => new Set(props.checkedIds))
</script>

<template>
  <div ref="containerRef" class="w-full min-w-0" :class="{ 'pointer-events-none': isScrolling }">
    <WindowMasonry :data="resources" :lanes="lanes" :gap="GAP" :buffer-size="320" @scroll="markScrolling">
      <template #default="{ item }">
        <GalleryCard
          :key="item.id"
          :resource="item"
          :card-size="cardSize"
          :selection-mode="selectionMode"
          :checked="checkedSet.has(item.id)"
          :hover-video-active="activeHoverVideoId === item.id"
          :audio-playing="playingAudioId === item.id && audioPlaying"
          :audio-active="playingAudioId === item.id"
          :audio-progress="playingAudioId === item.id ? audioProgress : 0"
          :resolve-default-open-with="resolveDefaultOpenWith"
          :resolve-default-open-with-icon="resolveDefaultOpenWithIcon"
          :file-manager-icon-url="fileManagerIconUrl"
          @open-preview="emit('openPreview', $event)"
          @toggle-checked="emit('toggleChecked', $event)"
          @hover-enter="emit('hoverEnter', $event)"
          @hover-leave="emit('hoverLeave', $event)"
          @toggle-audio="emit('toggleAudio', $event)"
          @media-meta-observed="(sid, w, h, dur) => emit('mediaMetaObserved', sid, w, h, dur)"
          @open-default="emit('openDefault', $event)"
          @show-in-file-manager="emit('showInFileManager', $event)"
          @copy="emit('copy', $event)"
          @copy-location="emit('copyLocation', $event)"
          @set-wallpaper="emit('setWallpaper', $event)"
          @detail="emit('detail', $event)"
          @start-rename="emit('startRename', $event)"
          @edit-tags="emit('editTags', $event)"
          @delete="emit('delete', $event)"
          @recover="emit('recover', $event)"
        />
      </template>
    </WindowMasonry>
  </div>
</template>
