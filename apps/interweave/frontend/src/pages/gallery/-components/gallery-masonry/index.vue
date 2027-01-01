<script setup lang="ts">
import type { WebUiContextMenu, WebUiEditableText, WebUiEvent } from '@greypan/web-ui'
import { useElementSize } from '@vueuse/core'
import { WindowMasonry } from 'virtua/vue'
import { computed, nextTick, onActivated, onDeactivated, onMounted, onScopeDispose, ref, watch } from 'vue'

import ResourceContextMenuItems from '@/components/resource-context-menu-items/index.vue'
import { getResourceDownloadProgress } from '@/composables/download-progress'
import { SweepScrollController } from '@/composables/sweep-scroll'
import { useEditorFocusRestore } from '@/composables/use-editor-focus-restore'
import { GALLERY_CARD_SIZE_WIDTH, type GalleryCardSize } from '@/stores/gallery'
import type { ResourceSourceView, ResourceView } from '@/stores/library'
import type { NameEditorRef } from '@/utils/library/rename'

import GalleryCard from './components/gallery-card/index.vue'

const props = defineProps<{
  resources: ResourceView[]
  cardSize: GalleryCardSize
  selectionMode: boolean
  checkedIds: string[]
  batchAvailableCount?: number
  activeHoverVideoId: string | null
  playingAudioId: string | null
  audioPlaying: boolean
  audioProgress: number
  audioCurrentTimeMs?: number
  resolveDefaultOpenWith: (resource: ResourceView) => Promise<string>
  resolveDefaultOpenWithIcon: (resource: ResourceView) => Promise<string | null>
  fileManagerIconUrl: string | null
  editingNameKey?: string | null
  editorRef?: (id: string) => NameEditorRef
  convertingResourceIds?: string[]
  replacingSourceIds?: string[]
}>()

const emit = defineEmits<{
  openPreview: [resource: ResourceView]
  toggleChecked: [resource: ResourceView]
  setChecked: [resourceId: string, checked: boolean]
  hoverEnter: [resourceId: string]
  hoverLeave: [resourceId: string]
  masonryScroll: []
  toggleAudio: [resource: ResourceView]
  seekAudio: [resource: ResourceView, ratio: number]
  mediaMetaObserved: [sourceId: string, width: number, height: number, durationMs: number]
  mediaPlaybackError: [resource: ResourceView]
  openDefault: [resource: ResourceView]
  showInFileManager: [source: ResourceSourceView]
  copy: [resource: ResourceView]
  download: [resource: ResourceView]
  convertToLocal: [resource: ResourceView]
  copyLocation: [source: ResourceSourceView]
  setWallpaper: [resource: ResourceView]
  detail: [resource: ResourceView]
  startRename: [resource: ResourceView]
  renameChange: [resource: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>]
  cancelRename: []
  editTags: [resource: ResourceView]
  batchAddTags: []
  batchRemoveTags: []
  delete: [resource: ResourceView]
  deleteSelected: []
  recover: [source: ResourceSourceView]
  replaceSource: [source: ResourceSourceView]
}>()

const GAP = 16
const SCROLL_HOVER_COOLDOWN_MS = 150

const containerRef = ref<HTMLElement>()
const contextMenuRef = ref<WebUiContextMenu>()
const { width: containerWidth } = useElementSize(containerRef)

function computeLanes(width: number, cardSize: GalleryCardSize): number {
  if (!width || width <= 0) return 3
  const minColWidth = GALLERY_CARD_SIZE_WIDTH[cardSize]
  return Math.max(1, Math.floor((width + GAP) / (minColWidth + GAP)))
}

const lanes = ref<number | null>(null)
let lanesTimer: ReturnType<typeof setTimeout> | null = null

watch(
  [containerWidth, () => props.cardSize],
  ([width, size], [, prevSize]) => {
    if (!Number.isFinite(width) || width <= 0) return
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

let isMasonryActive = true
const ACTIVATION_SCROLL_SUPPRESS_MS = 80
const isScrolling = ref(false)
let scrollIdleTimer: ReturnType<typeof setTimeout> | null = null
let suppressScrollMarkUntil = 0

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

function handleWindowScroll(event: Event) {
  if (!isMasonryActive || performance.now() < suppressScrollMarkUntil) return
  const target = event.target
  const isGalleryScroll =
    target === window ||
    target === document ||
    target === document.documentElement ||
    target === document.body ||
    (target instanceof Node && Boolean(containerRef.value?.contains(target)))
  if (!isGalleryScroll) return
  markScrolling()
}

// 共享单实例右键菜单（复用 ResourceContextMenuItems，对齐资源库多选批量删除交互并减少每卡 DOM 开销）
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
  if (!isMasonryActive) return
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

function cardIdAt(clientX: number, clientY: number) {
  const element = document.elementFromPoint(clientX, clientY)
  if (!(element instanceof Element)) return null
  const card = element.closest<HTMLElement>('[data-gallery-card]')
  return card?.dataset.resourceId ?? null
}

const sweep = new SweepScrollController({
  isEnabled: () => props.selectionMode,
  resolveTargetId: target => {
    if (target.closest('web-ui-checkbox, web-ui-button, web-ui-editable-text')) return null
    return target.closest<HTMLElement>('[data-gallery-card]')?.dataset.resourceId ?? null
  },
  hitTest: cardIdAt,
  isRowChecked: id => checkedSet.value.has(id),
  setChecked: (resourceId, checked) => emit('setChecked', resourceId, checked),
  viewport: {
    innerHeight: () => window.innerHeight,
    scrollY: () => window.scrollY,
    maxScrollY: () => Math.max(document.documentElement.scrollHeight - window.innerHeight, 0),
    scrollTo: top => window.scrollTo({ top })
  },
  scheduler: {
    requestFrame: callback => requestAnimationFrame(callback),
    cancelFrame: handle => cancelAnimationFrame(handle),
    setTimeout: (callback, delay) => window.setTimeout(callback, delay),
    clearTimeout: handle => window.clearTimeout(handle as number)
  },
  gestureTarget: window,
  blockerTarget: document
})

function handleCardToggleChecked(resource: ResourceView) {
  if (sweep.consumeRowClick()) return
  emit('toggleChecked', resource)
}

async function handleCardContextMenu(resource: ResourceView, event: MouseEvent) {
  if (sweep.isContextMenuSuppressed()) return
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

function runSingleContextAction(action: () => void) {
  if (!isBatchContextMenu.value) action()
  closeContextMenu()
}

function handleContextBatchAddTags() {
  if (!isBatchContextMenu.value) return
  emit('batchAddTags')
  closeContextMenu()
}

function handleContextBatchRemoveTags() {
  if (!isBatchContextMenu.value) return
  emit('batchRemoveTags')
  closeContextMenu()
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
  window.addEventListener('scroll', handleWindowScroll, { passive: true, capture: true })
  window.addEventListener('contextmenu', preventScrimContextMenu, true)
})

onActivated(() => {
  isMasonryActive = true
  suppressScrollMarkUntil = performance.now() + ACTIVATION_SCROLL_SUPPRESS_MS
})

onDeactivated(() => {
  isMasonryActive = false
  suppressScrollMarkUntil = 0
  if (scrollIdleTimer !== null) {
    clearTimeout(scrollIdleTimer)
    scrollIdleTimer = null
  }
  isScrolling.value = false
  closeContextMenu()
})

onScopeDispose(() => {
  sweep.dispose()
  if (lanesTimer !== null) clearTimeout(lanesTimer)
  if (scrollIdleTimer !== null) clearTimeout(scrollIdleTimer)
  window.removeEventListener('scroll', handleWindowScroll, { capture: true })
  window.removeEventListener('contextmenu', preventScrimContextMenu, true)
})

const checkedSet = computed(() => new Set(props.checkedIds))

function editorRefFor(id: string): NameEditorRef | undefined {
  return props.editorRef?.(id)
}

function handleRenameChange(resource: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>) {
  emit('renameChange', resource, event)
}

useEditorFocusRestore(() => props.editingNameKey ?? null, {
  heldFocus: key => {
    const active = document.activeElement
    if (!(active instanceof Element) || active.tagName !== 'WEB-UI-EDITABLE-TEXT') return false
    return active.closest<HTMLElement>('[data-gallery-card]')?.dataset.resourceId === key
  },
  target: key => {
    const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(key) : key
    return containerRef.value?.querySelector<HTMLElement>(
      `[data-gallery-card][data-resource-id="${escaped}"] [data-gallery-card-trigger]`
    )
  },
  selector: ''
})
</script>

<template>
  <web-ui-context-menu ref="contextMenuRef" class="block w-full min-w-0" @contextmenu.capture="handleHostContextMenu">
    <div
      ref="containerRef"
      class="w-full min-w-0"
      :class="{ 'pointer-events-none': isScrolling && !selectionMode && !editingNameKey }"
      @pointerdown="event => sweep.handlePointerDown(event)"
    >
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
            :download-progress="getResourceDownloadProgress(item.id)"
            :editing-name="editingNameKey === item.id"
            :editor-ref="editorRefFor(item.id)"
            @open-preview="emit('openPreview', $event)"
            @toggle-checked="handleCardToggleChecked"
            @hover-enter="emit('hoverEnter', $event)"
            @hover-leave="emit('hoverLeave', $event)"
            @toggle-audio="emit('toggleAudio', $event)"
            @seek-audio="(res, ratio) => emit('seekAudio', res, ratio)"
            @media-meta-observed="(sid, w, h, dur) => emit('mediaMetaObserved', sid, w, h, dur)"
            @media-playback-error="emit('mediaPlaybackError', $event)"
            @card-context-menu="handleCardContextMenu"
            @rename-change="handleRenameChange"
            @cancel-rename="emit('cancelRename')"
          />
        </template>
      </WindowMasonry>
    </div>

    <ResourceContextMenuItems
      :resource="contextResource"
      :batch-count="batchContextCount"
      :batch-available-count="batchAvailableCount"
      :default-open-with-name="defaultOpenWithName"
      :default-open-with-icon-url="defaultOpenWithIconUrl"
      :file-manager-icon-url="fileManagerIconUrl"
      :converting-resource-ids="convertingResourceIds"
      :replacing-source-ids="replacingSourceIds"
      @detail="resource => runSingleContextAction(() => emit('detail', resource))"
      @open-default="resource => runSingleContextAction(() => emit('openDefault', resource))"
      @show-in-file-manager="source => runSingleContextAction(() => emit('showInFileManager', source))"
      @copy="resource => runSingleContextAction(() => emit('copy', resource))"
      @download="resource => runSingleContextAction(() => emit('download', resource))"
      @convert-to-local="resource => runSingleContextAction(() => emit('convertToLocal', resource))"
      @copy-location="source => runSingleContextAction(() => emit('copyLocation', source))"
      @set-wallpaper="resource => runSingleContextAction(() => emit('setWallpaper', resource))"
      @start-rename="resource => runSingleContextAction(() => emit('startRename', resource))"
      @replace-source="source => runSingleContextAction(() => emit('replaceSource', source))"
      @recover="source => runSingleContextAction(() => emit('recover', source))"
      @edit-tags="resource => runSingleContextAction(() => emit('editTags', resource))"
      @batch-add-tags="handleContextBatchAddTags"
      @batch-remove-tags="handleContextBatchRemoveTags"
      @delete="handleContextDelete"
    />
  </web-ui-context-menu>
</template>
