<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { WindowMasonry } from 'virtua/vue'
import { computed, onScopeDispose, ref, watch } from 'vue'

import type { ResourceSourceView, ResourceView } from '@/stores/library'

import GalleryCard from './GalleryCard.vue'

const props = defineProps<{
  resources: ResourceView[]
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
const MIN_COLUMN_WIDTH = 240

const containerRef = ref<HTMLElement>()
const { width: containerWidth } = useElementSize(containerRef)

function computeLanes(width: number): number {
  if (!width || width <= 0) return 3
  if (width < 520) return 2
  return Math.max(2, Math.floor((width + GAP) / (MIN_COLUMN_WIDTH + GAP)))
}

const lanes = ref(3)
let lanesTimer: ReturnType<typeof setTimeout> | null = null

watch(
  containerWidth,
  width => {
    if (width <= 0) return
    const next = computeLanes(width)
    if (lanesTimer !== null) {
      clearTimeout(lanesTimer)
      lanesTimer = null
    }
    if (next === lanes.value) return
    lanesTimer = setTimeout(() => {
      lanesTimer = null
      lanes.value = next
    }, 120)
  },
  { immediate: true }
)

onScopeDispose(() => {
  if (lanesTimer !== null) clearTimeout(lanesTimer)
})

const checkedSet = computed(() => new Set(props.checkedIds))
</script>

<template>
  <div ref="containerRef" class="w-full min-w-0">
    <WindowMasonry
      :data="resources"
      :lanes="lanes"
      :gap="GAP"
      :item-size="260"
      :buffer-size="320"
      @scroll="emit('masonryScroll')"
    >
      <template #default="{ item }">
        <GalleryCard
          :key="item.id"
          :resource="item"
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
