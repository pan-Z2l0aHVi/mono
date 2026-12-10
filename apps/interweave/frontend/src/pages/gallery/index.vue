<script setup lang="ts">
import type { WebUiDrawer, WebUiEditableText, WebUiEvent, WebUiTextarea } from '@greypan/web-ui'
import { lucideImage, lucideListRestart } from '@greypan/web-ui/icons'
import { useElementSize } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import { computed, nextTick, onDeactivated, onMounted, onScopeDispose, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'

import GalleryMasonry from '@/components/gallery/GalleryMasonry.vue'
import GalleryToolbar from '@/components/gallery/GalleryToolbar.vue'
import ConfirmDialog from '@/components/library/ConfirmDialog.vue'
import DetailDrawer from '@/components/library/DetailDrawer.vue'
import EditTagsDialog from '@/components/library/EditTagsDialog.vue'
import PreviewDrawer from '@/components/library/PreviewDrawer.vue'
import { DRAWER_TITLE_EDITOR_KEY, type NameEditorRef } from '@/components/library/rename'
import { createLibraryEventSync } from '@/composables/libraryEventSync'
import { useConfirmQueue } from '@/composables/useConfirmQueue'
import { selectLitEditor } from '@/composables/useEditorFocusRestore'
import { useGalleryAudioController, useVideoHoverController } from '@/composables/useGalleryMediaControllers'
import { canGoBack, canGoForward } from '@/composables/useHistoryNav'
import { useLibrarySelection } from '@/composables/useLibrarySelection'
import { useResourceActions } from '@/composables/useResourceActions'
import { createLibraryRuntime, type LibraryRuntime } from '@/services/library'
import { useGalleryStore } from '@/stores/gallery'
import { useLibraryStore, type ResourceSourceView, type ResourceView } from '@/stores/library'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{
  runtime?: LibraryRuntime
}>()

const router = useRouter()
const { mobile } = storeToRefs(useUiStore())
const libraryStore = useLibraryStore()
const galleryStore = useGalleryStore()
const runtime = props.runtime ?? createLibraryRuntime()

const {
  pendingResourceIds,
  replacingSourceIds,
  fileManagerIconUrl,
  openExternal,
  openResource,
  showInFileManager,
  copyResource,
  copyLocation: copyResourceLocation,
  setWallpaper: setWallpaperFor,
  saveSourceThumbnail,
  resolveDefaultOpenWith,
  resolveDefaultOpenWithIcon,
  renameResource,
  updateResourceNote,
  saveTags,
  deleteResources,
  refreshSource,
  reportError
} = useResourceActions(runtime)

const eventSync = createLibraryEventSync(runtime, libraryStore, { reportError })
const { isLoading, loadResources } = eventSync
onScopeDispose(() => {
  eventSync.dispose()
})

const headerRef = ref<HTMLElement>()
const { height: headerHeight } = useElementSize(headerRef)

const searchOpen = ref(Boolean(galleryStore.searchQuery.trim()))

const activeResourceId = ref<string | null>(null)
const detailOpen = ref(false)
const previewOpen = ref(false)
const advancedFilterOpen = ref(false)
const tagsOpen = ref(false)
const tagTargetId = ref<string | null>(null)
const editingNameKey = ref<string | null>(null)
const nameEditorRefs = new Map<string, NameEditorRef>()

function setNameEditorRef(key: string) {
  return (el: unknown) => {
    if (el) nameEditorRefs.set(key, el as NameEditorRef)
    else nameEditorRefs.delete(key)
  }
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
  stopResourceRename
})

const selectedResource = computed(
  () => libraryStore.resources.find(resource => resource.id === activeResourceId.value) ?? null
)
const activeTagTarget = computed(
  () => libraryStore.resources.find(resource => resource.id === tagTargetId.value) ?? null
)

// ==================== 多媒体播放与悬停控制器 ====================
const { activeHoverVideoId, scheduleHover, cancelHover } = useVideoHoverController()

const audioController = useGalleryAudioController({
  onMetadata: (sourceId, durationMs) => {
    handleMediaMetaObserved(sourceId, 0, 0, durationMs)
  }
})

function handleMediaMetaObserved(sourceId: string, width: number, height: number, durationMs: number) {
  const source = libraryStore.resources.flatMap(item => item.sources).find(item => item.id === sourceId)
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

watch(previewOpen, open => {
  if (open) {
    cancelHover()
    audioController.stop()
  }
})

watch(detailOpen, open => {
  if (open) cancelHover()
})

watch(advancedFilterOpen, open => {
  if (open) cancelHover()
})

watch(selectionMode, entering => {
  if (entering) {
    cancelHover()
    advancedFilterOpen.value = false
  }
})

watch(
  () => libraryStore.resources,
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
  }
)

function resetOnPageLeave() {
  cancelHover()
  audioController.stop()
  advancedFilterOpen.value = false
  exitSelectionMode()
}

onBeforeRouteLeave(resetOnPageLeave)
onDeactivated(resetOnPageLeave)

onMounted(() => {
  if (!libraryStore.hasLoaded) {
    void loadResources()
  }
})

// ==================== 交互动作 ====================
function openPreview(resource: ResourceView) {
  activeResourceId.value = resource.id
  detailOpen.value = false
  advancedFilterOpen.value = false
  previewOpen.value = true
}

function openResourceDetail(resource: ResourceView) {
  activeResourceId.value = resource.id
  previewOpen.value = false
  advancedFilterOpen.value = false
  detailOpen.value = true
}

function openAdvancedFilter() {
  detailOpen.value = false
  previewOpen.value = false
  advancedFilterOpen.value = true
}

function setDetailOpen(open: boolean) {
  detailOpen.value = open
  if (!open) stopResourceRename()
}

function handleAdvancedFilterOpenChange(event: WebUiEvent<WebUiDrawer, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  advancedFilterOpen.value = event.detail.open
}

function startResourceRename(resource: ResourceView) {
  activeResourceId.value = resource.id
  previewOpen.value = false
  advancedFilterOpen.value = false
  detailOpen.value = true
  editingNameKey.value = DRAWER_TITLE_EDITOR_KEY
  void nextTick(() => {
    void selectLitEditor(
      nameEditorRefs.get(DRAWER_TITLE_EDITOR_KEY) as WebUiEditableText | undefined,
      () => editingNameKey.value === DRAWER_TITLE_EDITOR_KEY
    )
  })
}

async function handleResourceNameChange(resource: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>) {
  stopResourceRename()
  const editor = event.currentTarget
  const title = editor.value.trim()
  const nextTitle = title || resource.title
  if (editor.value !== nextTitle) editor.value = nextTitle
  if (nextTitle === resource.title) return
  try {
    const updated = await renameResource(resource.id, nextTitle)
    if (updated) libraryStore.upsertResource(updated)
  } catch {
    // 错误由 reportError 呈现，详情 drawer 保持当前 Resource。
  }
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
  const target = libraryStore.resources.find(item => item.id === resourceId)
  if (!target) return
  const updated = await saveTags(target.id, names)
  if (updated) {
    libraryStore.upsertResource(updated)
    tagsOpen.value = false
  }
}

async function handleRecoverSource(source: ResourceSourceView) {
  const updated = await refreshSource(source)
  if (updated) libraryStore.upsertResource(updated)
}

// ==================== 删除确认队列 ====================
const confirmQueue = useConfirmQueue({ reportError })
const { open: confirmOpen, busy: confirmBusy, request: confirmRequest, buttonLabel: confirmButtonLabel } = confirmQueue

function requestDeleteResource(resource: ResourceView) {
  confirmQueue.openDialog({
    title: `移除「${resource.title}」？`,
    busyTitle: '正在移除…',
    message: '仅从资源库移除记录，不会删除本地原文件。',
    confirmLabel: '移除',
    danger: true,
    compact: true,
    action: async () => {
      const { deletedIds } = await deleteResources([resource.id])
      if (deletedIds.length > 0) {
        libraryStore.removeResources(deletedIds)
        if (activeResourceId.value && deletedIds.includes(activeResourceId.value)) {
          detailOpen.value = false
          previewOpen.value = false
          activeResourceId.value = null
        }
      }
    }
  })
}

function requestDeleteSelected() {
  if (selectedResources.value.length === 0) return
  const targets = [...selectedResources.value]
  confirmQueue.openDialog({
    title: `移除选中的 ${targets.length} 项媒体？`,
    busyTitle: '正在批量移除…',
    message: '仅从资源库移除记录，不会删除本地原文件。',
    confirmLabel: '移除',
    danger: true,
    compact: true,
    action: async () => {
      const ids = targets.map(item => item.id)
      const { deletedIds } = await deleteResources(ids)
      if (deletedIds.length > 0) {
        libraryStore.removeResources(deletedIds)
        if (activeResourceId.value && deletedIds.includes(activeResourceId.value)) {
          detailOpen.value = false
          previewOpen.value = false
          activeResourceId.value = null
        }
        exitSelectionMode()
      }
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
      :selected-formats="galleryStore.selectedFormats"
      :sort="galleryStore.sort"
      :sort-direction="galleryStore.sortDirection"
      :card-size="galleryStore.cardSize"
      :has-active-filter="galleryStore.hasActiveFilter"
      :search-open="searchOpen"
      :selection-mode="selectionMode"
      :selected-count="checkedIds.length"
      :visible-count="visibleResources.length"
      :all-visible-selected="allVisibleSelected"
      :mobile="mobile"
      :can-go-back="canGoBack"
      :can-go-forward="canGoForward"
      @update:selected-kind="galleryStore.setKind($event)"
      @update:search-query="galleryStore.searchQuery = $event"
      @toggle-include-tag="galleryStore.toggleIncludeTag($event)"
      @toggle-exclude-tag="galleryStore.toggleExcludeTag($event)"
      @update:untagged-only="galleryStore.setUntaggedOnly($event)"
      @update:filter-source="galleryStore.filterSource = $event"
      @toggle-format="galleryStore.toggleFormat($event)"
      @update:sort="galleryStore.sort = $event"
      @update:sort-direction="galleryStore.sortDirection = $event"
      @update:card-size="galleryStore.cardSize = $event"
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
    <main
      class="flex flex-col flex-1 min-w-0 px-8 mobile:px-3 pb-[max(24px,env(safe-area-inset-bottom))] pt-2"
      @contextmenu.prevent
    >
      <div v-if="isLoading && allGalleryResources.length === 0" class="flex-1 flex items-center justify-center py-20">
        <web-ui-spinner />
      </div>

      <div
        v-else-if="allGalleryResources.length === 0"
        class="flex-1 flex flex-col items-center justify-center gap-3 py-20 text-center"
      >
        <web-ui-icon :icon="lucideImage" :size="40" class="text-(--wui-color-text-secondary)" />
        <p class="text-sm font-medium text-(--wui-color-text)">相册暂无有效多媒体资源</p>
        <p class="text-xs text-(--wui-color-text-secondary)">
          先去资源库添加有效且包含宽高信息的图像、视频或音频，相册会自动汇总展示。
        </p>
        <web-ui-button variant="primary" @click="router.push('/library')">前往资源库添加</web-ui-button>
      </div>

      <div
        v-else-if="visibleResources.length === 0"
        class="flex-1 flex flex-col items-center justify-center gap-3 py-20 text-center"
      >
        <web-ui-icon :icon="lucideListRestart" :size="36" class="text-(--wui-color-text-secondary)" />
        <p class="text-sm font-medium text-(--wui-color-text)">没有符合当前筛选条件的媒体</p>
        <web-ui-button @click="galleryStore.resetFilters()">清空筛选</web-ui-button>
      </div>

      <GalleryMasonry
        v-else
        :resources="visibleResources"
        :card-size="galleryStore.cardSize"
        :selection-mode="selectionMode"
        :checked-ids="checkedIds"
        :active-hover-video-id="activeHoverVideoId"
        :playing-audio-id="audioController.playingAudioId.value"
        :audio-playing="audioController.isPlaying.value"
        :audio-progress="audioController.progress.value"
        :audio-current-time-ms="audioController.currentTimeMs.value"
        :resolve-default-open-with="resolveDefaultOpenWith"
        :resolve-default-open-with-icon="resolveDefaultOpenWithIcon"
        :file-manager-icon-url="fileManagerIconUrl"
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
        @open-default="openResource"
        @show-in-file-manager="showInFileManager"
        @copy="copyResource"
        @copy-location="copyResourceLocation"
        @set-wallpaper="setWallpaperFor"
        @detail="openResourceDetail"
        @start-rename="startResourceRename"
        @edit-tags="editResourceTags"
        @delete="requestDeleteResource"
        @delete-selected="requestDeleteSelected"
        @recover="handleRecoverSource"
      />
    </main>

    <web-ui-drawer
      page-shift
      :open="advancedFilterOpen"
      :placement="mobile ? 'bottom' : 'right'"
      aria-dialog-label="高级筛选"
      :draggable="mobile || undefined"
      controlled
      data-gallery-advanced-filter-drawer
      class="[--wui-drawer-width:360px] mobile:[--wui-drawer-height:70vh] mobile:[--wui-drawer-inset:0px]"
      @open-change="handleAdvancedFilterOpenChange"
    >
      <div class="flex flex-col gap-5 text-left text-(--wui-color-text)">
        <div class="flex items-center justify-between gap-2 -mt-1">
          <div
            class="font-semibold text-[length:var(--wui-font-size-title,18px)] leading-[var(--wui-line-height-tight,1.2)]"
          >
            高级筛选
          </div>
          <button
            v-if="galleryStore.hasActiveFilter"
            type="button"
            class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs text-(--wui-color-text-secondary) hover:text-(--wui-color-text) cursor-pointer bg-transparent border-0"
            @click="galleryStore.resetFilters()"
          >
            <web-ui-icon :icon="lucideListRestart" :size="12" />
            <span>清空筛选</span>
          </button>
        </div>

        <section class="grid gap-2.5">
          <div class="flex flex-wrap items-center gap-2 text-xs text-(--wui-color-text-secondary)">
            <span class="text-sm font-medium text-(--wui-color-text) mr-auto">标签</span>
            <div class="inline-flex rounded-full bg-(--wui-color-surface-control) p-0.5">
              <button
                type="button"
                class="px-2 py-0.5 rounded-full text-[11px] cursor-pointer border-0"
                :class="
                  galleryStore.tagMatchMode === 'and'
                    ? 'bg-(--wui-color-surface) text-(--wui-color-text) shadow-xs'
                    : 'bg-transparent text-(--wui-color-text-secondary)'
                "
                @click="galleryStore.tagMatchMode = 'and'"
              >
                交集 (AND)
              </button>
              <button
                type="button"
                class="px-2 py-0.5 rounded-full text-[11px] cursor-pointer border-0"
                :class="
                  galleryStore.tagMatchMode === 'or'
                    ? 'bg-(--wui-color-surface) text-(--wui-color-text) shadow-xs'
                    : 'bg-transparent text-(--wui-color-text-secondary)'
                "
                @click="galleryStore.tagMatchMode = 'or'"
              >
                并集 (OR)
              </button>
            </div>
            <button
              type="button"
              class="px-2.5 py-0.5 rounded-full text-[11px] cursor-pointer border"
              :class="
                galleryStore.untaggedOnly
                  ? 'bg-(--wui-color-accent) text-(--wui-color-on-accent) border-transparent'
                  : 'bg-transparent text-(--wui-color-text-secondary) border-(--wui-color-border)'
              "
              @click="galleryStore.setUntaggedOnly(!galleryStore.untaggedOnly)"
            >
              仅未打标
            </button>
          </div>
          <p class="m-0 text-[11px] text-(--wui-color-text-secondary)">左键包含 / 右键排除</p>

          <div v-if="allTagNames.length > 0" class="flex flex-wrap gap-1.5">
            <button
              v-for="tag in allTagNames"
              :key="tag"
              type="button"
              class="px-2.5 py-1 rounded-full text-xs cursor-pointer border transition-colors"
              :class="
                galleryStore.includeTags.includes(tag)
                  ? 'bg-(--wui-color-accent) text-(--wui-color-on-accent) border-transparent'
                  : galleryStore.excludeTags.includes(tag)
                    ? 'bg-[color-mix(in_srgb,var(--wui-color-danger)_18%,transparent)] text-(--wui-color-danger) border-(--wui-color-danger)'
                    : 'bg-(--wui-color-surface-control) text-(--wui-color-text) border-transparent hover:border-(--wui-color-border)'
              "
              @click="galleryStore.toggleIncludeTag(tag)"
              @contextmenu.prevent="galleryStore.toggleExcludeTag(tag)"
            >
              {{ galleryStore.excludeTags.includes(tag) ? `− ${tag}` : `#${tag}` }}
            </button>
          </div>
          <span v-else class="text-xs text-(--wui-color-text-secondary)">暂无可用标签</span>
        </section>

        <section class="grid gap-2.5">
          <span class="text-sm font-medium text-(--wui-color-text)">格式</span>
          <div v-if="availableFormats.length > 0" class="flex flex-wrap gap-1.5">
            <button
              v-for="fmt in availableFormats"
              :key="fmt"
              type="button"
              class="px-2.5 py-1 rounded-full text-xs uppercase cursor-pointer border transition-colors"
              :class="
                galleryStore.selectedFormats.includes(fmt)
                  ? 'bg-(--wui-color-accent) text-(--wui-color-on-accent) border-transparent'
                  : 'bg-(--wui-color-surface-control) text-(--wui-color-text) border-transparent hover:border-(--wui-color-border)'
              "
              @click="galleryStore.toggleFormat(fmt)"
            >
              .{{ fmt }}
            </button>
          </div>
          <span v-else class="text-xs text-(--wui-color-text-secondary)">暂无可用格式</span>
        </section>
      </div>
    </web-ui-drawer>

    <DetailDrawer
      :open="detailOpen"
      :resource="selectedResource"
      :mobile="mobile"
      :editing-name-key="editingNameKey"
      :editor-ref="setNameEditorRef(DRAWER_TITLE_EDITOR_KEY)"
      :replacing-source-ids="replacingSourceIds"
      :resolve-default-open-with="resolveDefaultOpenWith"
      :resolve-default-open-with-icon="resolveDefaultOpenWithIcon"
      :file-manager-icon-url="fileManagerIconUrl"
      @update:open="setDetailOpen"
      @open-default="openResource"
      @show-in-file-manager="showInFileManager"
      @copy="copyResource"
      @start-rename="startResourceRename"
      @rename-change="handleResourceNameChange"
      @cancel-rename="stopResourceRename"
      @note-change="handleResourceNoteChange"
      @edit-tags="editResourceTags"
      @delete="requestDeleteResource"
      @preview="openPreview"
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
      @recover="handleRecoverSource"
      @detail="openResourceDetail"
      @show-in-file-manager="showInFileManager"
      @copy="copyResource"
      @copy-location="copyResourceLocation"
    />

    <EditTagsDialog
      v-model:open="tagsOpen"
      :target="activeTagTarget"
      :all-tag-names="allTagNames"
      :tag-colors="libraryStore.tagColors"
      :busy="pendingResourceIds.includes(activeTagTarget?.id ?? '')"
      @save="handleSaveTags"
    />

    <ConfirmDialog
      :open="confirmOpen"
      :title="confirmRequest?.title ?? ''"
      :busy-title="confirmRequest?.busyTitle"
      :message="confirmRequest?.message ?? ''"
      :confirm-label="confirmButtonLabel"
      :danger="confirmRequest?.danger ?? false"
      :busy="confirmBusy"
      :compact="confirmRequest?.compact ?? false"
      @confirm="confirmQueue.confirm()"
      @cancel="confirmQueue.cancel()"
    />
  </div>

  <web-ui-back-top />
</template>
