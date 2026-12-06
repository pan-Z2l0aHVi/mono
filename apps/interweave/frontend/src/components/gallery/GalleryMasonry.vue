<script setup lang="ts">
import type { WebUiContextMenu } from '@greypan/web-ui'
import { useElementSize } from '@vueuse/core'
import { WindowMasonry } from 'virtua/vue'
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from 'vue'

import ResourceContextMenuItems from '@/components/library/ResourceContextMenuItems.vue'
import { copyShortcutHint as getCopyShortcutHint } from '@/services/runtime'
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
  audioCurrentTimeMs?: number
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
  seekAudio: [resource: ResourceView, ratio: number]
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
  deleteSelected: []
  recover: [source: ResourceSourceView]
}>()

const GAP = 16
const SCROLL_HOVER_COOLDOWN_MS = 150

const containerRef = ref<HTMLElement>()
const contextMenuRef = ref<WebUiContextMenu>()
const { width: containerWidth } = useElementSize(containerRef)

function computeLanes(width: number, cardSize: GalleryCardSize): number {
  if (!width || width <= 0) return 3
  const minColWidth = GALLERY_CARD_SIZE_WIDTH[cardSize]
  if (width < minColWidth * 2 + GAP) return 2
  return Math.max(2, Math.floor((width + GAP) / (minColWidth + GAP)))
}

const lanes = ref<number | null>(null)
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
    if (lanes.value === null || size !== prevSize) {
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

// 共享单实例右键菜单（复用 ResourceContextMenuItems，对齐资源库多选批量删除交互并减少每卡 DOM 开销）
const copyShortcutHint = computed(() => getCopyShortcutHint())
const contextResource = ref<ResourceView | null>(null)
const defaultOpenWithName = ref<string | null>(null)
const defaultOpenWithIconUrl = ref<string | null>(null)
let openMenuVersion = 0
let openWithRequest = 0

const isBatchContextMenu = computed(() => props.selectionMode && props.checkedIds.length > 0)
const batchContextCount = computed(() => (props.selectionMode ? props.checkedIds.length : 0))

watch(contextResource, resource => {
  const request = ++openWithRequest
  defaultOpenWithName.value = null
  defaultOpenWithIconUrl.value = null
  if (!resource) return
  void props
    .resolveDefaultOpenWith(resource)
    .then(name => {
      if (request !== openWithRequest) return
      defaultOpenWithName.value = name || null
    })
    .catch(() => {
      if (request === openWithRequest) defaultOpenWithName.value = null
    })
  void props
    .resolveDefaultOpenWithIcon(resource)
    .then(icon => {
      if (request !== openWithRequest) return
      defaultOpenWithIconUrl.value = icon
    })
    .catch(() => {
      if (request === openWithRequest) defaultOpenWithIconUrl.value = null
    })
})

// 菜单打开时透明遮罩挂在主题 overlay 中，不再属于相册 DOM 子树；拦截遮罩上的二次右键，禁用原生菜单。
function preventScrimContextMenu(event: MouseEvent) {
  if (event.composedPath().some(node => node instanceof Element && node.matches('[data-wui-menu-scrim]'))) {
    event.preventDefault()
  }
}

// 滚动冷却期（containerRef 为 pointer-events-none）或卡片间隙右键时，拦截事件避免落到
// web-ui-context-menu 宿主自身弹出无目标资源的空菜单，同时禁用原生菜单。
function handleHostContextMenu(event: MouseEvent) {
  if (!event.composedPath().some(node => node instanceof Element && node.matches('[data-gallery-card]'))) {
    event.preventDefault()
    event.stopImmediatePropagation()
    event.stopPropagation()
  }
}

function closeContextMenu() {
  openMenuVersion++
  contextMenuRef.value?.close()
}

async function handleCardContextMenu(resource: ResourceView, event: MouseEvent) {
  if (props.selectionMode && !checkedSet.value.has(resource.id)) {
    closeContextMenu()
    return
  }
  const { clientX, clientY } = event
  const version = ++openMenuVersion
  contextResource.value = resource
  await nextTick()
  requestAnimationFrame(() => {
    if (version === openMenuVersion) {
      contextMenuRef.value?.openAt(clientX, clientY)
    }
  })
}

function handleContextDelete(resource: ResourceView | null) {
  if (isBatchContextMenu.value) {
    emit('deleteSelected')
    closeContextMenu()
    return
  }
  if (resource) emit('delete', resource)
  closeContextMenu()
}

onMounted(() => {
  const initialWidth = containerRef.value?.clientWidth ?? 0
  if (initialWidth > 0 && lanes.value === null) {
    lanes.value = computeLanes(initialWidth, props.cardSize)
  }
  window.addEventListener('scroll', markScrolling, { passive: true, capture: true })
  window.addEventListener('contextmenu', preventScrimContextMenu, true)
})

onScopeDispose(() => {
  if (lanesTimer !== null) clearTimeout(lanesTimer)
  if (scrollIdleTimer !== null) clearTimeout(scrollIdleTimer)
  window.removeEventListener('scroll', markScrolling, { capture: true })
  window.removeEventListener('contextmenu', preventScrimContextMenu, true)
})

const checkedSet = computed(() => new Set(props.checkedIds))
</script>

<template>
  <web-ui-context-menu ref="contextMenuRef" class="block w-full min-w-0" @contextmenu.capture="handleHostContextMenu">
    <div ref="containerRef" class="w-full min-w-0" :class="{ 'pointer-events-none': isScrolling }">
      <WindowMasonry
        v-if="lanes !== null"
        :data="resources"
        :lanes="lanes"
        :gap="GAP"
        :buffer-size="320"
        @scroll="markScrolling"
      >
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
            :audio-current-time-ms="playingAudioId === item.id ? (audioCurrentTimeMs ?? 0) : 0"
            @open-preview="emit('openPreview', $event)"
            @toggle-checked="emit('toggleChecked', $event)"
            @hover-enter="emit('hoverEnter', $event)"
            @hover-leave="emit('hoverLeave', $event)"
            @toggle-audio="emit('toggleAudio', $event)"
            @seek-audio="(res, ratio) => emit('seekAudio', res, ratio)"
            @media-meta-observed="(sid, w, h, dur) => emit('mediaMetaObserved', sid, w, h, dur)"
            @card-context-menu="handleCardContextMenu"
          />
        </template>
      </WindowMasonry>
    </div>

    <ResourceContextMenuItems
      :resource="contextResource"
      :batch-count="batchContextCount"
      :default-open-with-name="defaultOpenWithName"
      :default-open-with-icon-url="defaultOpenWithIconUrl"
      :file-manager-icon-url="fileManagerIconUrl"
      :copy-shortcut-hint="copyShortcutHint"
      @detail="
        resource => {
          if (!isBatchContextMenu) emit('detail', resource)
          closeContextMenu()
        }
      "
      @open-default="
        resource => {
          if (!isBatchContextMenu) emit('openDefault', resource)
          closeContextMenu()
        }
      "
      @show-in-file-manager="
        source => {
          if (!isBatchContextMenu) emit('showInFileManager', source)
          closeContextMenu()
        }
      "
      @copy="
        resource => {
          if (!isBatchContextMenu) emit('copy', resource)
          closeContextMenu()
        }
      "
      @copy-location="
        source => {
          if (!isBatchContextMenu) emit('copyLocation', source)
          closeContextMenu()
        }
      "
      @set-wallpaper="
        resource => {
          if (!isBatchContextMenu) emit('setWallpaper', resource)
          closeContextMenu()
        }
      "
      @start-rename="
        resource => {
          if (!isBatchContextMenu) emit('startRename', resource)
          closeContextMenu()
        }
      "
      @recover="
        source => {
          if (!isBatchContextMenu) emit('recover', source)
          closeContextMenu()
        }
      "
      @edit-tags="
        resource => {
          if (!isBatchContextMenu) emit('editTags', resource)
          closeContextMenu()
        }
      "
      @delete="handleContextDelete"
    />
  </web-ui-context-menu>
</template>
