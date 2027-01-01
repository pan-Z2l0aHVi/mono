<script setup lang="ts">
import { lucideArrowRight } from '@greypan/icons/lucide'
import type { WebUiEditableText, WebUiEvent, WebUiTextarea } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { useElementSize } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onActivated,
  onDeactivated,
  onMounted,
  onScopeDispose,
  ref,
  watch,
  type ComponentPublicInstance
} from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'

import ConvergeButton from '@/components/converge-button/index.vue'
import DetailDrawer from '@/components/detail-drawer/index.vue'
import PreviewDrawer from '@/components/preview-drawer/index.vue'
import ResourceAdvancedFilterDrawer from '@/components/resource-advanced-filter-drawer/index.vue'
import { createLibraryEventSync } from '@/composables/library-event-sync'
import { useBatchTagsDialog } from '@/composables/use-batch-tags-dialog'
import { useDeferredResourceDelete } from '@/composables/use-deferred-resource-delete'
import { useDelayedLoading } from '@/composables/use-delayed-loading'
import { selectLitEditor } from '@/composables/use-editor-focus-restore'
import { useGalleryAudioController, useVideoHoverController } from '@/composables/use-gallery-media-controllers'
import { canGoBack, canGoForward } from '@/composables/use-history-nav'
import { useLibrarySelection } from '@/composables/use-library-selection'
import {
  mcpUiDrawerState,
  registerMcpUiDrawerController,
  setMcpUiDrawerState
} from '@/composables/use-mcp-ui-drawer-bridge'
import { openConvertToLocalConflict } from '@/composables/use-replace-resource-host'
import { useResourceActions } from '@/composables/use-resource-actions'
import { useRestoreDialogHost } from '@/composables/use-restore-dialog-host'
import { useWebPreviewSync } from '@/composables/use-web-preview-sync'
import GalleryMasonry from '@/pages/gallery/-components/gallery-masonry/index.vue'
import GalleryToolbar from '@/pages/gallery/-components/gallery-toolbar/index.vue'
import { createLibraryRuntime, type LibraryRuntime } from '@/services/library'
import { useGalleryStore } from '@/stores/gallery'
import { useLibraryStore, type ResourceSourceView, type ResourceView } from '@/stores/library'
import { useUiStore } from '@/stores/ui'
import { resolveWebPreviewTarget } from '@/utils/library/preview'
import {
  createOptimisticRename,
  DRAWER_TITLE_EDITOR_KEY,
  normalizeRenameTitle,
  type NameEditorRef
} from '@/utils/library/rename'

definePage({
  meta: { keepAlive: true }
})

const props = defineProps<{
  runtime?: LibraryRuntime
}>()

const BatchTagsDialog = defineAsyncComponent(() => import('@/components/batch-tags-dialog/index.vue'))
const EditTagsDialog = defineAsyncComponent(() => import('@/components/edit-tags-dialog/index.vue'))
const RestoreDialog = defineAsyncComponent(() => import('@/components/restore-dialog/index.vue'))

const router = useRouter()
const ui = useUiStore()
const { mobile } = storeToRefs(ui)
const libraryStore = useLibraryStore()
const galleryStore = useGalleryStore()
const runtime = props.runtime ?? createLibraryRuntime()

const {
  pendingResourceIds,
  replacingSourceIds,
  convertingResourceIds,
  fileManagerIconUrl,
  openExternal,
  openWebPreview,
  openResource,
  showInFileManager,
  copyResource,
  copyLocation: copyResourceLocation,
  downloadResource,
  convertResourceToLocalFile,
  setWallpaper: setWallpaperFor,
  saveSourceThumbnail,
  resolveDefaultOpenWith,
  resolveDefaultOpenWithIcon,
  renameResource,
  updateResourceNote,
  saveTags,
  batchAddTags,
  batchRemoveTags,
  deleteResources,
  replaceResourceSource,
  replaceScannedFileSource,
  restoreSources,
  probeURLSourceOnOpen,
  probeURLSourceOnPlaybackError,
  reportError
} = useResourceActions(runtime)

const eventSync = createLibraryEventSync(runtime, libraryStore, { reportError })
const { isLoading, loadResources } = eventSync
const showGalleryLoadingSpinner = useDelayedLoading(isLoading)
onScopeDispose(() => {
  eventSync.dispose()
})

const headerRef = ref<HTMLElement>()
const contentRef = ref<HTMLElement | null>(null)
const { height: headerHeight } = useElementSize(headerRef)

const filterOpen = computed({
  get: () => ui.galleryFilterOpen,
  set: open => ui.setGalleryFilterOpen(open)
})
const searchOpen = ref(Boolean(galleryStore.searchQuery.trim()))

const activeResourceId = ref<string | null>(null)
const detailOpen = ref(false)
const previewOpen = ref(false)
const advancedFilterOpen = ref(false)
const tagsOpen = ref(false)
const tagTargetId = ref<string | null>(null)
const editingNameKey = ref<string | null>(null)
const resourceNameEditors = ref<Record<string, WebUiEditableText | null>>({})
const nameEditorRefCallbacks = new Map<string, NameEditorRef>()

function setNameEditorRef(id: string): NameEditorRef {
  let callback = nameEditorRefCallbacks.get(id)
  if (!callback) {
    callback = (element: Element | ComponentPublicInstance | null) => {
      resourceNameEditors.value[id] = element instanceof Element ? (element as WebUiEditableText) : null
    }
    nameEditorRefCallbacks.set(id, callback)
  }
  return callback
}

function stopResourceRename() {
  editingNameKey.value = null
}

const allGalleryResources = computed(() => galleryStore.allGalleryResources)
const visibleResources = computed(() => galleryStore.filteredResources)
const allTagNames = computed(() => galleryStore.allMediaTagNames)
const availableFormats = computed(() => galleryStore.availableFormats)

const {
  selectionMode,
  checkedIds,
  allVisibleSelected,
  selectedResources,
  toggleSelectionMode,
  toggleChecked,
  setResourceChecked,
  toggleCheckAll,
  exitSelectionMode
} = useLibrarySelection({
  visibleResources,
  resources: allGalleryResources,
  detailOpen,
  stopResourceRename,
  canExitOnEscape: () =>
    !(
      detailOpen.value ||
      previewOpen.value ||
      tagsOpen.value ||
      batchTagsDialog.open.value ||
      advancedFilterOpen.value ||
      restoreSession.open.value ||
      searchOpen.value
    )
})

const batchTagsDialog = useBatchTagsDialog({
  selectedResources,
  visibleResources,
  selectionMode,
  batchAddTags,
  batchRemoveTags,
  upsertResources: resources => libraryStore.upsertResources(resources)
})

const selectedResource = computed(
  () => libraryStore.activeResources.find(resource => resource.id === activeResourceId.value) ?? null
)
const activeTagTarget = computed(
  () => libraryStore.activeResources.find(resource => resource.id === tagTargetId.value) ?? null
)

// ==================== 多媒体播放与悬停控制器 ====================
const { activeHoverVideoId, scheduleHover, cancelHover } = useVideoHoverController()

const audioController = useGalleryAudioController({
  onMetadata: (sourceId, durationMs) => {
    handleMediaMetaObserved(sourceId, 0, 0, durationMs)
  }
})

function handleMediaMetaObserved(sourceId: string, width: number, height: number, durationMs: number) {
  const source = libraryStore.activeResources.flatMap(item => item.sources).find(item => item.id === sourceId)
  const needsBackfill =
    Boolean(source) &&
    ((width > 0 && (source?.width ?? 0) <= 0) ||
      (height > 0 && (source?.height ?? 0) <= 0) ||
      (durationMs > 0 && (source?.durationMs ?? 0) <= 0))
  libraryStore.updateSourceMediaMeta(sourceId, width, height, durationMs)
  if (!source?.location || !needsBackfill) return
  void runtime.sources.reportSourceMediaMeta?.(sourceId, source.location, width, height, durationMs).catch(() => {
    // 懒回写失败不阻断界面展示
  })
}

useWebPreviewSync({
  closeTriggers: [previewOpen, detailOpen, selectionMode]
})

watch(
  previewOpen,
  open => {
    if (open) {
      cancelHover()
      audioController.stop()
      stopResourceRename()
    }
  },
  { flush: 'sync' }
)

watch(detailOpen, open => {
  if (open) {
    cancelHover()
    if (editingNameKey.value && editingNameKey.value !== DRAWER_TITLE_EDITOR_KEY) {
      stopResourceRename()
    }
  }
})

watch(advancedFilterOpen, open => {
  if (open) {
    cancelHover()
    stopResourceRename()
  }
})

watch(selectionMode, entering => {
  if (entering) {
    cancelHover()
    advancedFilterOpen.value = false
  }
})

watch(
  () => libraryStore.activeResources,
  resources => {
    const idSet = new Set(resources.map(item => item.id))
    if (activeResourceId.value && !idSet.has(activeResourceId.value)) {
      detailOpen.value = false
      previewOpen.value = false
      activeResourceId.value = null
    }
    if (tagTargetId.value && !idSet.has(tagTargetId.value)) {
      tagsOpen.value = false
      tagTargetId.value = null
    }
    if (editingNameKey.value && editingNameKey.value !== DRAWER_TITLE_EDITOR_KEY && !idSet.has(editingNameKey.value)) {
      stopResourceRename()
    }
  }
)

// 记住画廊整页滚动位置：仅在页面处于激活态时记录 window.scrollY，
// 离开前锁定位置（早于 KeepAlive 摘除 DOM 导致短页把 scrollY 归零），再次激活或重挂后恢复。
let isGalleryActive = true
let restoreScrollFrame = 0
let restoreScrollToken = 0

function recordGalleryScroll() {
  if (!isGalleryActive) return
  galleryStore.scrollY = window.scrollY
}

function scheduleRestoreGalleryScroll() {
  const token = ++restoreScrollToken
  if (restoreScrollFrame) {
    cancelAnimationFrame(restoreScrollFrame)
    restoreScrollFrame = 0
  }
  const targetY = galleryStore.scrollY
  if (targetY <= 0) return
  void nextTick(() => {
    if (!isGalleryActive || token !== restoreScrollToken) return
    window.scrollTo({ top: targetY, behavior: 'instant' })
    // 瀑布流虚拟列表激活首帧后总高可能经 ResizeObserver 校准，下一帧再核对一次避免被夹短。
    restoreScrollFrame = requestAnimationFrame(() => {
      restoreScrollFrame = 0
      if (!isGalleryActive || token !== restoreScrollToken) return
      if (Math.abs(window.scrollY - targetY) > 1) {
        window.scrollTo({ top: targetY, behavior: 'instant' })
      }
    })
  })
}

function resetOnPageLeave() {
  cancelHover()
  audioController.stop()
  stopResourceRename()
  advancedFilterOpen.value = false
  batchTagsDialog.closeOnLeave()
  exitSelectionMode()
}

onBeforeRouteLeave(() => {
  if (isGalleryActive) galleryStore.scrollY = window.scrollY
  isGalleryActive = false
  resetOnPageLeave()
})

onDeactivated(() => {
  isGalleryActive = false
  restoreScrollToken++
  resetOnPageLeave()
  if (restoreScrollFrame) {
    cancelAnimationFrame(restoreScrollFrame)
    restoreScrollFrame = 0
  }
})

onActivated(() => {
  isGalleryActive = true
  scheduleRestoreGalleryScroll()
})

onScopeDispose(() => {
  window.removeEventListener('scroll', recordGalleryScroll)
  restoreScrollToken++
  if (restoreScrollFrame) {
    cancelAnimationFrame(restoreScrollFrame)
    restoreScrollFrame = 0
  }
})

onMounted(() => {
  window.addEventListener('scroll', recordGalleryScroll, { passive: true })
  if (!libraryStore.hasLoaded) {
    void loadResources()
  }
})

// ==================== 交互动作 ====================
function openPreview(resource: ResourceView) {
  activeResourceId.value = resource.id
  detailOpen.value = false
  advancedFilterOpen.value = false
  const webTarget = resolveWebPreviewTarget(resource)
  if (webTarget) {
    previewOpen.value = false
    setMcpUiDrawerState('web_preview', resource.id)
    void openWebPreview(webTarget.url, webTarget.title)
    return
  }
  previewOpen.value = true
}

function openResourceDetail(resource: ResourceView) {
  activeResourceId.value = resource.id
  previewOpen.value = false
  advancedFilterOpen.value = false
  detailOpen.value = true
  void probeURLSourceOnOpen(resource.preferred, resource.kind).then(updated => {
    if (updated) libraryStore.upsertResource(updated)
  })
}

function handleMediaPlaybackError(resource: ResourceView) {
  void probeURLSourceOnPlaybackError(resource.preferred).then(updated => {
    if (updated) libraryStore.upsertResource(updated)
  })
}

function openAdvancedFilter() {
  detailOpen.value = false
  previewOpen.value = false
  advancedFilterOpen.value = true
}

function setDetailOpen(open: boolean) {
  detailOpen.value = open
  if (!open && editingNameKey.value === DRAWER_TITLE_EDITOR_KEY) stopResourceRename()
}

watch([previewOpen, detailOpen, activeResourceId], ([preview, detail, id]) => {
  const currentPath = router?.currentRoute?.value?.path
  if (currentPath && currentPath !== '/gallery') return
  if (detail && id) {
    setMcpUiDrawerState('detail', id)
  } else if (preview && id) {
    setMcpUiDrawerState('preview', id)
  } else if (mcpUiDrawerState.kind !== 'web_preview') {
    setMcpUiDrawerState('none')
  }
})

registerMcpUiDrawerController('gallery', {
  canHandleResource(resourceId: string) {
    const target = libraryStore.activeResources.find(item => item.id === resourceId)
    return Boolean(target && (target.kind === 'image' || target.kind === 'video' || target.kind === 'audio'))
  },
  openPreview(resourceId: string) {
    const resource = libraryStore.activeResources.find(item => item.id === resourceId)
    if (!resource) return
    if (detailOpen.value) setDetailOpen(false)
    if (mcpUiDrawerState.kind === 'web_preview' && !resolveWebPreviewTarget(resource)) {
      setMcpUiDrawerState('none')
      void runtime.system.closeWebPreview?.()?.catch(() => {})
    }
    openPreview(resource)
  },
  openDetail(resourceId: string) {
    const resource = libraryStore.activeResources.find(item => item.id === resourceId)
    if (!resource) return
    previewOpen.value = false
    if (mcpUiDrawerState.kind === 'web_preview') {
      setMcpUiDrawerState('none')
    }
    void runtime.system.closeWebPreview?.()?.catch(() => {})
    openResourceDetail(resource)
  },
  closePreview() {
    previewOpen.value = false
    if (mcpUiDrawerState.kind === 'preview' || mcpUiDrawerState.kind === 'web_preview') {
      setMcpUiDrawerState('none')
    }
    void runtime.system.closeWebPreview?.()?.catch(() => {})
  },
  closeDetail() {
    setDetailOpen(false)
  }
})

function startResourceRename(resource: ResourceView, surface: 'card' | 'drawer' = 'card') {
  if (surface === 'card') {
    cancelHover()
  }
  const key = surface === 'drawer' ? DRAWER_TITLE_EDITOR_KEY : resource.id
  editingNameKey.value = key
  // 编辑器实例要等本轮渲染挂上；selectLitEditor 负责 updateComplete + WebKit 单帧等待。
  void nextTick(() => {
    const editor = resourceNameEditors.value[key]
    void selectLitEditor(editor, () => editingNameKey.value === key && resourceNameEditors.value[key] === editor)
  })
}

const commitResourceRename = createOptimisticRename<Awaited<ReturnType<typeof renameResource>>>()

async function handleResourceNameChange(
  resource: ResourceView,
  event: WebUiEvent<WebUiEditableText, 'change'>,
  surface: 'card' | 'drawer' = 'card'
) {
  const nextTitle = normalizeRenameTitle(event.currentTarget, resource.title)
  const expectedKey = surface === 'drawer' ? DRAWER_TITLE_EDITOR_KEY : resource.id
  if (editingNameKey.value === expectedKey) {
    stopResourceRename()
  }
  if (nextTitle === resource.title) return
  await commitResourceRename({
    id: resource.id,
    previousTitle: resource.title,
    nextTitle,
    applyTitle: value => libraryStore.patchResourceTitle(resource.id, value),
    persist: () => renameResource(resource.id, nextTitle),
    onSuccess: updated => {
      if (updated) libraryStore.upsertResource(updated)
    }
  })
}

async function handleResourceNoteChange(resource: ResourceView, note: string, editor: WebUiTextarea | null) {
  if (note === resource.note) return
  try {
    const updated = await updateResourceNote(resource.id, note)
    if (updated) libraryStore.upsertResource(updated)
  } catch {
    const current = selectedResource.value
    if (!editor || current?.id !== resource.id) return
    if (editor.value !== current.note) editor.value = current.note
  }
}

function editResourceTags(resource: ResourceView) {
  tagTargetId.value = resource.id
  tagsOpen.value = true
}

async function handleSaveTags(resourceId: string, names: string[]) {
  const target = libraryStore.activeResources.find(item => item.id === resourceId)
  if (!target) return
  const updated = await saveTags(target.id, names)
  if (updated) {
    libraryStore.upsertResource(updated)
    tagsOpen.value = false
  }
}

const { restoreSession, combinedReplacingSourceIds, handleReplaceSource, handleRecoverSource } = useRestoreDialogHost({
  runtime,
  replacingSourceIds,
  replaceResourceSource,
  replaceScannedFileSource,
  restoreSources,
  reportError
})

async function handleConvertToLocalFile(resource: ResourceView) {
  const result = await convertResourceToLocalFile(resource)
  if (result.status === 'converted') {
    libraryStore.upsertResource(result.resource)
    for (const displaced of result.displacedResources) {
      libraryStore.upsertResource(displaced)
    }
    return
  }
  if (result.status === 'conflict') {
    openConvertToLocalConflict(result)
  }
}

// ==================== 延迟删除与撤销 ====================
const { scheduleDeleteResources } = useDeferredResourceDelete({ deleteResources })

function finishDelete(acceptedIds: string[]) {
  if (activeResourceId.value && acceptedIds.includes(activeResourceId.value)) {
    detailOpen.value = false
    previewOpen.value = false
    activeResourceId.value = null
  }
}

function requestDeleteResource(resource: ResourceView) {
  scheduleDeleteResources({
    resources: [resource],
    onAfterHide: finishDelete
  })
}

function requestDeleteSelected() {
  if (selectedResources.value.length === 0) return
  const targets = [...selectedResources.value]
  scheduleDeleteResources({
    resources: targets,
    onAfterHide: acceptedIds => {
      finishDelete(acceptedIds)
      exitSelectionMode()
    }
  })
}

function handleToggleChecked(resource: ResourceView) {
  toggleChecked(resource.id)
}

function goBack() {
  router.back()
}

function goForward() {
  router.forward()
}
</script>

<template>
  <!--
    与 library/index.vue 一致的多根 fragment：header 根节点带 slot="header" 直接落进
    web-ui-layout 的 header slot，复用全局 header-glow；其余节点落进默认 slot。
  -->
  <header ref="headerRef" slot="header" class="w-full">
    <GalleryToolbar
      :selected-kind="galleryStore.selectedKind"
      :search-query="galleryStore.searchQuery"
      :include-tags="galleryStore.includeTags"
      :exclude-tags="galleryStore.excludeTags"
      :untagged-only="galleryStore.untaggedOnly"
      :filter-source="galleryStore.filterSource"
      :filter-ingestion-origins="galleryStore.filterIngestionOrigins"
      :selected-formats="galleryStore.selectedFormats"
      :sort="galleryStore.sort"
      :sort-direction="galleryStore.sortDirection"
      :card-size="galleryStore.cardSize"
      :has-active-filter="galleryStore.hasActiveFilter"
      :filter-open="filterOpen"
      :search-open="searchOpen"
      :selection-mode="selectionMode"
      :selected-count="checkedIds.length"
      :visible-count="visibleResources.length"
      :all-visible-selected="allVisibleSelected"
      :mobile="mobile"
      :can-go-back="canGoBack"
      :can-go-forward="canGoForward"
      :ai-filter="galleryStore.aiFilter"
      :use-ai-order="galleryStore.useAiOrder"
      :tag-colors="libraryStore.tagColors"
      :protected-tag-names="libraryStore.protectedTagNames"
      :filter-origin="galleryStore.filterOrigin"
      @update:selected-kind="galleryStore.setKind($event)"
      @update:search-query="(galleryStore.markUserFilterChange(), (galleryStore.searchQuery = $event))"
      @toggle-include-tag="galleryStore.toggleIncludeTag($event)"
      @toggle-exclude-tag="galleryStore.toggleExcludeTag($event)"
      @update:untagged-only="galleryStore.setUntaggedOnly($event)"
      @update:filter-source="(galleryStore.markUserFilterChange(), (galleryStore.filterSource = $event))"
      @update:filter-ingestion-origins="galleryStore.setFilterIngestionOrigins($event)"
      @toggle-format="galleryStore.toggleFormat($event)"
      @clear-ai-filter="galleryStore.clearAiFilter()"
      @update:sort="galleryStore.setSort($event)"
      @update:sort-direction="galleryStore.setSortDirection($event)"
      @update:card-size="galleryStore.cardSize = $event"
      @update:filter-open="filterOpen = $event"
      @update:search-open="searchOpen = $event"
      @open-advanced-filter="openAdvancedFilter"
      @select="toggleSelectionMode"
      @select-all="toggleCheckAll"
      @delete-selected="requestDeleteSelected"
      @reset="galleryStore.resetFilters()"
      @back="goBack"
      @forward="goForward"
    />
  </header>

  <div
    class="flex min-h-0 flex-1"
    :style="{ minHeight: `calc(var(--wui-layout-viewport-height, 100dvh) - ${headerHeight}px)` }"
  >
    <div
      ref="contentRef"
      data-gallery-content
      class="flex flex-col flex-1 min-w-0 px-8 mobile:px-3 pb-[max(24px,env(safe-area-inset-bottom))] pt-2"
      @contextmenu.prevent
    >
      <div v-if="isLoading && allGalleryResources.length === 0" class="flex-1 flex items-center justify-center py-20">
        <web-ui-spinner v-if="showGalleryLoadingSpinner" />
      </div>

      <div v-else-if="allGalleryResources.length === 0" class="grid flex-1 place-items-center py-12">
        <web-ui-empty
          title="画廊还是空的"
          description="暂无可展示的媒体文件，前往资源库添加图片、视频或音频后会自动出现在这里。"
          :size="72"
        >
          <ConvergeButton
            slot="action"
            variant="primary"
            class="[--wui-button-cursor:pointer]"
            @click="router.push('/library')"
          >
            <template #suffix>
              <web-ui-icon :icon="lucideArrowRight" />
            </template>
            前往资源库添加
          </ConvergeButton>
        </web-ui-empty>
      </div>

      <div v-else-if="visibleResources.length === 0" class="grid flex-1 place-items-center py-12">
        <web-ui-empty title="没有符合当前筛选条件的媒体" description="试试放宽标签、格式或类型筛选条件。" :size="64">
          <web-ui-button slot="action" @click="galleryStore.resetFilters()">重置筛选</web-ui-button>
        </web-ui-empty>
      </div>

      <GalleryMasonry
        v-else
        :resources="visibleResources"
        :card-size="galleryStore.cardSize"
        :selection-mode="selectionMode"
        :checked-ids="checkedIds"
        :batch-available-count="batchTagsDialog.batchAvailableCount.value"
        :active-hover-video-id="activeHoverVideoId"
        :playing-audio-id="audioController.playingAudioId.value"
        :audio-playing="audioController.isPlaying.value"
        :audio-progress="audioController.progress.value"
        :audio-current-time-ms="audioController.currentTimeMs.value"
        :resolve-default-open-with="resolveDefaultOpenWith"
        :resolve-default-open-with-icon="resolveDefaultOpenWithIcon"
        :file-manager-icon-url="fileManagerIconUrl"
        :editing-name-key="editingNameKey"
        :editor-ref="setNameEditorRef"
        :converting-resource-ids="convertingResourceIds"
        :replacing-source-ids="combinedReplacingSourceIds"
        @open-preview="openPreview"
        @toggle-checked="handleToggleChecked"
        @set-checked="setResourceChecked"
        @hover-enter="scheduleHover"
        @hover-leave="cancelHover"
        @masonry-scroll="cancelHover()"
        @toggle-audio="audioController.toggle($event)"
        @seek-audio="
          (resource, ratio) => resource.id === audioController.playingAudioId.value && audioController.seek(ratio)
        "
        @media-meta-observed="handleMediaMetaObserved"
        @media-playback-error="handleMediaPlaybackError"
        @open-default="openResource"
        @show-in-file-manager="showInFileManager"
        @copy="copyResource"
        @download="downloadResource"
        @convert-to-local="handleConvertToLocalFile"
        @copy-location="copyResourceLocation"
        @set-wallpaper="setWallpaperFor"
        @detail="openResourceDetail"
        @start-rename="resource => startResourceRename(resource, 'card')"
        @rename-change="(resource, event) => handleResourceNameChange(resource, event, 'card')"
        @cancel-rename="stopResourceRename"
        @edit-tags="editResourceTags"
        @batch-add-tags="batchTagsDialog.openBatchAddTags"
        @batch-remove-tags="batchTagsDialog.openBatchRemoveTags"
        @delete="requestDeleteResource"
        @delete-selected="requestDeleteSelected"
        @replace-source="handleReplaceSource"
        @recover="handleRecoverSource"
      />
    </div>

    <ResourceAdvancedFilterDrawer
      v-model:open="advancedFilterOpen"
      scope="gallery"
      :mobile="mobile"
      :include-tags="galleryStore.includeTags"
      :exclude-tags="galleryStore.excludeTags"
      :tag-match-mode="galleryStore.tagMatchMode"
      :untagged-only="galleryStore.untaggedOnly"
      :selected-formats="galleryStore.selectedFormats"
      :filter-ingestion-origins="galleryStore.filterIngestionOrigins"
      :all-tag-names="allTagNames"
      :tag-colors="libraryStore.tagColors"
      :protected-tag-names="libraryStore.protectedTagNames"
      :available-formats="availableFormats"
      :has-active-filter="galleryStore.hasActiveFilter"
      @update:tag-match-mode="(galleryStore.markUserFilterChange(), (galleryStore.tagMatchMode = $event))"
      @update:untagged-only="galleryStore.setUntaggedOnly($event)"
      @update:filter-ingestion-origins="galleryStore.setFilterIngestionOrigins($event)"
      @toggle-include-tag="galleryStore.toggleIncludeTag($event)"
      @toggle-exclude-tag="galleryStore.toggleExcludeTag($event)"
      @toggle-format="galleryStore.toggleFormat($event)"
      @reset="galleryStore.resetFilters()"
    />

    <DetailDrawer
      :open="detailOpen"
      :resource="selectedResource"
      :mobile="mobile"
      :editing-name-key="editingNameKey"
      :editor-ref="setNameEditorRef(DRAWER_TITLE_EDITOR_KEY)"
      :replacing-source-ids="combinedReplacingSourceIds"
      :converting-resource-ids="convertingResourceIds"
      :resolve-default-open-with="resolveDefaultOpenWith"
      :resolve-default-open-with-icon="resolveDefaultOpenWithIcon"
      :file-manager-icon-url="fileManagerIconUrl"
      @update:open="setDetailOpen"
      @open-default="openResource"
      @show-in-file-manager="showInFileManager"
      @copy="copyResource"
      @download="downloadResource"
      @convert-to-local="handleConvertToLocalFile"
      @start-rename="resource => startResourceRename(resource, 'drawer')"
      @rename-change="(resource, event) => handleResourceNameChange(resource, event, 'drawer')"
      @cancel-rename="stopResourceRename"
      @note-change="handleResourceNoteChange"
      @edit-tags="editResourceTags"
      @delete="requestDeleteResource"
      @preview="openPreview"
      @replace-source="handleReplaceSource"
      @recover="handleRecoverSource"
    />

    <PreviewDrawer
      v-model:open="previewOpen"
      :resource="selectedResource"
      :mobile="mobile"
      :open-external="openExternal"
      :save-thumbnail="saveSourceThumbnail"
      :resolve-default-open-with="resolveDefaultOpenWith"
      :resolve-default-open-with-icon="resolveDefaultOpenWithIcon"
      :file-manager-icon-url="fileManagerIconUrl"
      @replace-source="handleReplaceSource"
      @recover="handleRecoverSource"
      @detail="openResourceDetail"
      @show-in-file-manager="showInFileManager"
      @copy="copyResource"
      @download="downloadResource"
      @copy-location="copyResourceLocation"
      @media-playback-error="handleMediaPlaybackError"
      @open-extensions="
        () => {
          previewOpen = false
          void router.push('/extensions')
        }
      "
    />

    <EditTagsDialog
      v-model:open="tagsOpen"
      :target="activeTagTarget"
      :all-tag-names="allTagNames"
      :tag-colors="libraryStore.tagColors"
      :busy="pendingResourceIds.includes(activeTagTarget?.id ?? '')"
      @save="handleSaveTags"
    />

    <BatchTagsDialog
      v-model:open="batchTagsDialog.open.value"
      :mode="batchTagsDialog.mode.value"
      :selected-resources="selectedResources"
      :hidden-selected-count="batchTagsDialog.hiddenSelectedAvailableCount.value"
      :all-tag-names="libraryStore.allTagNames"
      :busy="batchTagsDialog.busy.value"
      @submit="batchTagsDialog.handleSubmit"
    />

    <RestoreDialog
      :open="restoreSession.open.value"
      :mobile="mobile"
      :session="restoreSession"
      @update:open="restoreSession.setOpen($event)"
    />
  </div>

  <web-ui-back-top />
</template>
