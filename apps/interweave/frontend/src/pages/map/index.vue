<script setup lang="ts">
import type { WebUiContextMenu, WebUiEditableText, WebUiEvent, WebUiTextarea } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui'
import { lucideArrowRight } from '@greypan/web-ui/icons'
import { storeToRefs } from 'pinia'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import ConvergeButton from '@/components/ConvergeButton.vue'
import ConfirmDialog from '@/components/library/ConfirmDialog.vue'
import DetailDrawer from '@/components/library/DetailDrawer.vue'
import EditTagsDialog from '@/components/library/EditTagsDialog.vue'
import { wallpaperCapableResource } from '@/components/library/presentation'
import PreviewDrawer from '@/components/library/PreviewDrawer.vue'
import { DRAWER_TITLE_EDITOR_KEY } from '@/components/library/rename'
import ResourceContextMenuItems from '@/components/library/ResourceContextMenuItems.vue'
import type { UniverseFocusTarget } from '@/components/map/engine'
import MapCanvas from '@/components/map/MapCanvas.vue'
import MapHeader from '@/components/map/MapHeader.vue'
import MapResourceDrawer from '@/components/map/MapResourceDrawer.vue'
import { useMapSession, type MapSearchCandidate } from '@/components/map/mapSession'
import { hasEditableFocus } from '@/composables/plainTextClipboard'
import { canGoBack, canGoForward } from '@/composables/useHistoryNav'
import { useResourceActions } from '@/composables/useResourceActions'
import { createLibraryRuntime, type LibraryRuntime, type UniverseDTO } from '@/services/library'
import { userMessage as userErrorMessage } from '@/services/library/userMessage'
import { copyShortcutHint as getCopyShortcutHint, isPrimaryModifier } from '@/services/runtime'
import { toResourceView, useLibraryStore, type ResourceView, type TagColor } from '@/stores/library'
import { useUiStore } from '@/stores/ui'

const goToLibraryLabel = computed(() => '前往资源库导入')

const props = defineProps<{
  runtime?: LibraryRuntime
}>()

const router = useRouter()
const store = useLibraryStore()
const { mobile } = storeToRefs(useUiStore())
const rt = props.runtime ?? createLibraryRuntime()
const actions = useResourceActions(rt)
const {
  fileManagerIconUrl,
  openExternal,
  openResource: handleOpenDefault,
  showInFileManager: handleShowInFileManager,
  copyResource: handleCopyResource,
  copyLocation: handleCopyLocation,
  resolveDefaultOpenWith,
  resolveDefaultOpenWithIcon,
  setWallpaper,
  saveSourceThumbnail
} = actions

const headerRef = ref<HTMLElement | null>(null)
const headerHeight = ref(60)
const headerCompRef = ref<InstanceType<typeof MapHeader> | null>(null)
const canvasCompRef = ref<InstanceType<typeof MapCanvas> | null>(null)

const searchPreviewIds = ref<ReadonlySet<string>>(new Set())
const prefersReducedMotion =
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const motionEnabled = ref(!prefersReducedMotion)
const thumbVersion = ref(0)

// ==================== 资源叠层与交互状态 ====================
const previewResource = ref<ResourceView | null>(null)
const previewOpen = ref(false)
const detailResource = ref<ResourceView | null>(null)
const detailOpen = ref(false)
const detailEditingKey = ref<string | null>(null)
const editTagsTarget = ref<ResourceView | null>(null)
const editTagsOpen = ref(false)
const editTagsBusy = ref(false)

const deleteTarget = ref<ResourceView | null>(null)
const deleteDialogOpen = ref(false)
const deleteBusy = ref(false)

const selectedResourceId = ref<string | null>(null)
const contextMenuRef = ref<WebUiContextMenu | null>(null)
const contextResource = ref<ResourceView | null>(null)
const defaultOpenWithName = ref<string | null>(null)
const defaultOpenWithIconUrl = ref<string | null>(null)
let contextMenuOpenVersion = 0

const copyShortcutHint = computed(() => getCopyShortcutHint())

const hasExternalModalOpen = computed(
  () => deleteDialogOpen.value || editTagsOpen.value || detailOpen.value || previewOpen.value
)

function snapshotContainsResource(snapshot: UniverseDTO, resourceId: string): boolean {
  return (
    snapshot.planets.some(p => p.resource_id === resourceId) || snapshot.comets.some(c => c.resource_id === resourceId)
  )
}

const session = useMapSession(rt, {
  hasOpenOverlays: () => hasExternalModalOpen.value,
  reportError: (cause, fallback) => {
    toast.error(userErrorMessage(cause, fallback))
  },
  onSnapshotFetched: snapshot => {
    // 正在预览或查看详情的资源被外部删除时自动关闭对应抽屉并轻提示
    if (previewOpen.value && previewResource.value && !snapshotContainsResource(snapshot, previewResource.value.id)) {
      previewOpen.value = false
      previewResource.value = null
      toast.info('当前预览的资源已被移除')
    }
    if (detailOpen.value && detailResource.value && !snapshotContainsResource(snapshot, detailResource.value.id)) {
      detailOpen.value = false
      detailResource.value = null
      toast.info('当前查看的资源已被移除')
    }
  }
})

const {
  loading,
  hasLoadedOnce,
  focusedTarget,
  stars,
  totalResourceCount,
  renderUniverse,
  searchCandidates,
  drawerOpen,
  drawerMode,
  drawerLoading,
  drawerResources,
  drawerTotal,
  drawerCooccurring,
  focusTarget,
  clearFocus,
  openStarDrawer,
  openGravityLinkDrawer
} = session

const hasAnyModalOpen = computed(() => hasExternalModalOpen.value || drawerOpen.value)

const allTagNames = computed(() => {
  const names = new Set<string>(store.allTagNames)
  for (const s of stars.value) names.add(s.name)
  return [...names].sort()
})

const tagColorsMap = computed<Record<string, TagColor>>(() => {
  const map: Record<string, TagColor> = { ...store.tagColors }
  for (const s of stars.value) map[s.name] = s.color
  return map
})

watch(drawerOpen, open => {
  if (!open) {
    selectedResourceId.value = null
    contextMenuOpenVersion++
    contextMenuRef.value?.close?.()
  }
})

/**
 * 解析完整 ResourceView：优先命中前端 libraryStore，未命中再调用 ResourceService.GetResource 懒加载。
 */
async function resolveResourceView(resourceId: string): Promise<ResourceView | null> {
  const fromStore = store.resources.find(r => r.id === resourceId)
  if (fromStore) return fromStore
  const fromDrawer = drawerResources.value.find(r => r.id === resourceId)
  if (fromDrawer) return fromDrawer
  if (!rt.isAvailable) return null
  try {
    const dto = await rt.resources.get(resourceId)
    if (store.hasLoaded) store.upsertResource(dto)
    return toResourceView(dto)
  } catch (cause) {
    toast.error(userErrorMessage(cause, '加载资源详情失败'))
    return null
  }
}

function handleSwitchTag(tagId: string) {
  const target: UniverseFocusTarget = { kind: 'star', id: tagId }
  focusTarget(target)
  canvasCompRef.value?.flyToTarget(target)
  openStarDrawer(tagId)
}

function handleCommitSearchCandidate(candidate: MapSearchCandidate) {
  const target: UniverseFocusTarget =
    candidate.kind === 'star'
      ? { kind: 'star', id: candidate.id }
      : candidate.kind === 'planet'
        ? { kind: 'planet', id: candidate.id }
        : { kind: 'comet', id: candidate.id }
  focusTarget(target)
  canvasCompRef.value?.flyToTarget(target)
}

function handleOpenInLibrary(tagName: string) {
  store.resetFilters()
  store.filterTag = tagName
  void router.push('/library')
}

// ==================== 资源操作（复用资源库叠层抽屉与弹窗） ====================
function openPreview(resource: ResourceView) {
  selectedResourceId.value = resource.id
  previewResource.value = resource
  if (previewOpen.value && detailOpen.value) {
    detailOpen.value = false
    return
  }
  previewOpen.value = true
}

async function handlePreviewResourceById(resourceId: string) {
  const resource = await resolveResourceView(resourceId)
  if (resource) openPreview(resource)
}

async function handleCanvasContextMenuResource(resourceId: string, event: MouseEvent) {
  const resource = await resolveResourceView(resourceId)
  if (resource) {
    await handleRowContextMenu(resource, event)
  }
}

function syncUpdatedResourceToStore(saved: Parameters<typeof toResourceView>[0]) {
  if (store.hasLoaded) store.upsertResource(saved)
  syncUpdatedResourceLocally(toResourceView(saved))
}

function openDetail(resource: ResourceView) {
  detailResource.value = resource
  detailEditingKey.value = null
  void actions.probeURLSourceOnOpen(resource.preferred, resource.kind).then(updated => {
    if (updated) syncUpdatedResourceToStore(updated)
  })
  if (detailOpen.value && previewOpen.value) {
    previewOpen.value = false
    return
  }
  detailOpen.value = true
}

function openEditTags(resource: ResourceView) {
  editTagsTarget.value = resource
  editTagsOpen.value = true
}

function openDeleteConfirm(resource: ResourceView) {
  deleteTarget.value = resource
  deleteDialogOpen.value = true
}

function closeContextMenu() {
  contextMenuRef.value?.close?.()
}

function runContextAction(action: () => void) {
  action()
  closeContextMenu()
}

function handleSetWallpaperFromContext(resource: ResourceView) {
  const target = wallpaperCapableResource(resource)
  if (target) void setWallpaper(target)
  closeContextMenu()
}

function startRenameFromContext(resource: ResourceView) {
  detailResource.value = resource
  detailEditingKey.value = DRAWER_TITLE_EDITOR_KEY
  if (detailOpen.value && previewOpen.value) {
    previewOpen.value = false
  } else {
    detailOpen.value = true
  }
  closeContextMenu()
}

async function handleRowContextMenu(resource: ResourceView, event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
  selectedResourceId.value = resource.id
  const { clientX, clientY } = event
  const version = ++contextMenuOpenVersion
  contextResource.value = resource
  defaultOpenWithName.value = null
  defaultOpenWithIconUrl.value = null
  if (resource.available) {
    void resolveDefaultOpenWith(resource).then(name => {
      if (version === contextMenuOpenVersion) defaultOpenWithName.value = name
    })
    void resolveDefaultOpenWithIcon(resource).then(iconUrl => {
      if (version === contextMenuOpenVersion) defaultOpenWithIconUrl.value = iconUrl
    })
  }
  await nextTick()
  requestAnimationFrame(() => {
    if (version === contextMenuOpenVersion) {
      contextMenuRef.value?.openAt?.(clientX, clientY)
    }
  })
}

function syncUpdatedResourceLocally(updated: ResourceView) {
  session.patchDrawerResource(updated)
  if (previewResource.value?.id === updated.id) previewResource.value = updated
  if (detailResource.value?.id === updated.id) detailResource.value = updated
  if (editTagsTarget.value?.id === updated.id) editTagsTarget.value = updated
}

async function handleSaveTags(resourceId: string, tagNames: string[]) {
  editTagsBusy.value = true
  try {
    const saved = await actions.saveTags(resourceId, tagNames)
    syncUpdatedResourceToStore(saved)
    editTagsOpen.value = false
    await session.refreshAllSilent()
  } catch {
    // 错误已由 actions.reportError 统一呈现。
  } finally {
    editTagsBusy.value = false
  }
}

async function handleRenameChange(resource: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>) {
  const nextTitle = event.target.value.trim()
  detailEditingKey.value = null
  if (!nextTitle || nextTitle === resource.title) return
  try {
    const saved = await actions.renameResource(resource.id, nextTitle)
    syncUpdatedResourceToStore(saved)
    await session.refreshAllSilent()
  } catch {
    // 错误已由 actions.reportError 统一呈现。
  }
}

async function handleNoteChange(resource: ResourceView, note: string, editor: WebUiTextarea | null) {
  if (note === resource.note) return
  try {
    const saved = await actions.updateResourceNote(resource.id, note)
    syncUpdatedResourceToStore(saved)
  } catch {
    const current = detailResource.value
    if (editor && current?.id === resource.id && editor.value !== current.note) {
      editor.value = current.note
    }
  }
}

async function handleConfirmDelete() {
  const target = deleteTarget.value
  if (!target) return
  deleteBusy.value = true
  try {
    const { deletedIds, error } = await actions.deleteResources([target.id])
    if (deletedIds.length) {
      store.removeResources(deletedIds)
      session.removeDrawerResource(target.id)
      if (previewResource.value?.id === target.id) previewOpen.value = false
      if (detailResource.value?.id === target.id) detailOpen.value = false
      deleteDialogOpen.value = false
      await session.refreshAllSilent()
    }
    if (error) return
  } finally {
    deleteBusy.value = false
  }
}

async function handleSaveThumbnail(thumbnailUrl: string, jpeg: Blob) {
  await saveSourceThumbnail(thumbnailUrl, jpeg)
  thumbVersion.value += 1
}

// ==================== 键盘快捷键与 Esc 守卫 ====================
function isPrimaryMod(event: KeyboardEvent): boolean {
  return isPrimaryModifier(event, { allowAlt: true })
}

function handleWindowKeydown(event: KeyboardEvent) {
  if (event.isComposing) return

  if (event.key === 'Escape') {
    if (hasAnyModalOpen.value) return
    if (headerCompRef.value?.closeDropdown()) {
      event.preventDefault()
      return
    }
    if (focusedTarget.value) {
      event.preventDefault()
      clearFocus()
    }
    return
  }

  if (hasAnyModalOpen.value) return

  const key = event.key.toLowerCase()
  if (isPrimaryMod(event) && (key === 'k' || key === 'f')) {
    event.preventDefault()
    headerCompRef.value?.openSearch()
    return
  }

  if (hasEditableFocus()) return

  if (!event.metaKey && !event.ctrlKey && !event.altKey && event.key === '0') {
    event.preventDefault()
    canvasCompRef.value?.fitView(true)
  }
}

let headerObserver: ResizeObserver | null = null

onMounted(() => {
  session.start()

  if (headerRef.value) {
    headerHeight.value = Math.round(headerRef.value.getBoundingClientRect().height) || 60
    headerObserver = new ResizeObserver(entries => {
      const h = entries[0]?.contentRect.height
      if (h && h > 0) headerHeight.value = Math.round(h)
    })
    headerObserver.observe(headerRef.value)
  }

  window.addEventListener('keydown', handleWindowKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleWindowKeydown)
  headerObserver?.disconnect()
  session.dispose()
})

const noopEditorRef = () => {}
</script>

<template>
  <header ref="headerRef" slot="header" class="w-full">
    <MapHeader
      ref="headerCompRef"
      :candidates="searchCandidates"
      :can-go-back="canGoBack"
      :can-go-forward="canGoForward"
      :motion-enabled="motionEnabled"
      :mobile="mobile"
      @go-back="router.back()"
      @go-forward="router.forward()"
      @toggle-motion="motionEnabled = !motionEnabled"
      @zoom-out="canvasCompRef?.zoomBy(0.8)"
      @zoom-in="canvasCompRef?.zoomBy(1.25)"
      @fit-view="canvasCompRef?.fitView(true)"
      @preview-change="searchPreviewIds = $event"
      @commit-candidate="handleCommitSearchCandidate"
    />
  </header>

  <div
    class="relative w-full overflow-hidden"
    :style="{
      marginTop: `-${headerHeight}px`,
      height: 'var(--wui-layout-viewport-height, 100dvh)',
      '--map-header-height': `${headerHeight}px`
    }"
  >
    <div
      v-if="loading && !hasLoadedOnce"
      class="grid h-full place-items-center"
      :style="{ paddingTop: `${headerHeight}px` }"
    >
      <span class="text-sm text-[#8a8a94] dark:text-(--wui-color-text-secondary)">正在构建星系图谱…</span>
    </div>

    <div
      v-else-if="hasLoadedOnce && totalResourceCount === 0"
      class="grid h-full place-items-center p-8 mobile:p-4"
      :style="{ paddingTop: `${headerHeight}px` }"
    >
      <web-ui-empty
        title="星系图谱还是空的"
        description="先在资源库中导入内容，标签与资源会在这里自动汇成星系。"
        :size="72"
      >
        <ConvergeButton slot="action" variant="primary" @click="router.push('/library')">
          <template #suffix>
            <web-ui-icon :icon="lucideArrowRight" :size="16" />
          </template>
          {{ goToLibraryLabel }}
        </ConvergeButton>
      </web-ui-empty>
    </div>

    <MapCanvas
      v-else
      ref="canvasCompRef"
      :universe="renderUniverse"
      :focused-target="focusedTarget"
      :search-preview-ids="searchPreviewIds"
      :motion-enabled="motionEnabled"
      :paused-by-overlay="hasAnyModalOpen"
      :thumb-version="thumbVersion"
      :top-inset="headerHeight"
      @focus-target="focusTarget($event)"
      @clear-focus="clearFocus()"
      @open-star-drawer="openStarDrawer"
      @open-gravity-link-drawer="openGravityLinkDrawer"
      @preview-resource="handlePreviewResourceById"
      @contextmenu-resource="handleCanvasContextMenuResource"
    />

    <!-- 四周半透明 glow 景深边框 -->
    <div aria-hidden="true" class="map-edge-glow map-edge-glow-top" />
    <div aria-hidden="true" class="map-edge-glow map-edge-glow-bottom" />
    <div aria-hidden="true" class="map-edge-glow map-edge-glow-left" />
    <div aria-hidden="true" class="map-edge-glow map-edge-glow-right" />

    <!-- 资源探索抽屉 -->
    <MapResourceDrawer
      v-model:open="drawerOpen"
      :mode="drawerMode"
      :mobile="mobile"
      :loading="drawerLoading"
      :resources="drawerResources"
      :total="drawerTotal"
      :cooccurring-tags="drawerCooccurring"
      :active-resource-id="
        previewOpen
          ? (previewResource?.id ?? null)
          : detailOpen
            ? (detailResource?.id ?? null)
            : editTagsOpen
              ? (editTagsTarget?.id ?? null)
              : selectedResourceId
      "
      @select-resource="openPreview"
      @contextmenu-resource="handleRowContextMenu"
      @thumbnail-preview="openPreview"
      @switch-tag="handleSwitchTag"
      @open-in-library="handleOpenInLibrary"
    />

    <!-- 叠层预览抽屉 -->
    <PreviewDrawer
      v-model:open="previewOpen"
      :resource="previewResource"
      :mobile="mobile"
      :open-external="openExternal"
      :save-thumbnail="handleSaveThumbnail"
      :resolve-default-open-with="resolveDefaultOpenWith"
      :resolve-default-open-with-icon="resolveDefaultOpenWithIcon"
      :file-manager-icon-url="fileManagerIconUrl"
      @detail="openDetail"
      @show-in-file-manager="handleShowInFileManager"
      @copy="handleCopyResource"
      @copy-location="handleCopyLocation"
    />

    <!-- 叠层详情抽屉 -->
    <DetailDrawer
      v-model:open="detailOpen"
      :resource="detailResource"
      :mobile="mobile"
      :editing-name-key="detailEditingKey"
      :editor-ref="noopEditorRef"
      :replacing-source-ids="[]"
      :resolve-default-open-with="resolveDefaultOpenWith"
      :resolve-default-open-with-icon="resolveDefaultOpenWithIcon"
      :file-manager-icon-url="fileManagerIconUrl"
      @start-rename="detailEditingKey = DRAWER_TITLE_EDITOR_KEY"
      @rename-change="handleRenameChange"
      @cancel-rename="detailEditingKey = null"
      @note-change="handleNoteChange"
      @edit-tags="openEditTags"
      @delete="openDeleteConfirm"
      @preview="openPreview"
      @open-default="handleOpenDefault"
      @show-in-file-manager="handleShowInFileManager"
      @copy="handleCopyResource"
    />

    <!-- 叠层编辑标签弹窗 -->
    <EditTagsDialog
      v-model:open="editTagsOpen"
      :target="editTagsTarget"
      :all-tag-names="allTagNames"
      :tag-colors="tagColorsMap"
      :busy="editTagsBusy"
      @save="handleSaveTags"
    />

    <!-- 删除确认弹窗 -->
    <ConfirmDialog
      :open="deleteDialogOpen"
      title="删除资源"
      :message="deleteTarget ? `确定删除「${deleteTarget.title}」吗？此操作无法撤销。` : ''"
      confirm-label="删除"
      :busy="deleteBusy"
      :danger="true"
      :compact="true"
      @confirm="handleConfirmDelete"
      @cancel="deleteDialogOpen = false"
      @closed="deleteTarget = null"
    />

    <!-- 资源右键菜单（行星/彗星与抽屉列表统一复用 ResourceContextMenuItems） -->
    <web-ui-context-menu ref="contextMenuRef">
      <ResourceContextMenuItems
        :resource="contextResource"
        :default-open-with-name="defaultOpenWithName"
        :default-open-with-icon-url="defaultOpenWithIconUrl"
        :file-manager-icon-url="fileManagerIconUrl"
        :copy-shortcut-hint="copyShortcutHint"
        :show-recover="false"
        tags-test-id="map-context-tags"
        @detail="res => runContextAction(() => openDetail(res))"
        @open-default="res => runContextAction(() => handleOpenDefault(res))"
        @show-in-file-manager="source => runContextAction(() => handleShowInFileManager(source))"
        @copy="res => runContextAction(() => handleCopyResource(res))"
        @copy-location="source => runContextAction(() => handleCopyLocation(source))"
        @set-wallpaper="res => handleSetWallpaperFromContext(res)"
        @start-rename="res => startRenameFromContext(res)"
        @edit-tags="res => runContextAction(() => openEditTags(res))"
        @delete="res => res && runContextAction(() => openDeleteConfirm(res))"
      />
    </web-ui-context-menu>
  </div>
</template>

<style scoped>
/* 图谱内容区四周半透明 glow 景深边缘（模拟镜头景深过渡） */
.map-edge-glow {
  pointer-events: none;
  isolation: isolate;
  position: absolute;
  z-index: 5;
}

.map-edge-glow::before,
.map-edge-glow::after {
  pointer-events: none;
  content: '';
  position: absolute;
  inset: 0;
}

.map-edge-glow::before {
  background: linear-gradient(
    var(--map-glow-dir, to bottom),
    color-mix(in srgb, var(--wui-color-page, #fff) 92%, transparent) 0%,
    color-mix(in srgb, var(--wui-color-page, #fff) 54%, transparent) 44%,
    transparent 100%
  );
}

.map-edge-glow::after {
  backdrop-filter: blur(28px);
  mask-image: linear-gradient(
    var(--map-glow-dir, to bottom),
    black 0%,
    rgb(0 0 0 / 0.86) 30%,
    rgb(0 0 0 / 0.36) 66%,
    transparent 100%
  );
  mask-repeat: no-repeat;
  mask-size: 100% 100%;
}

.map-edge-glow-top {
  --map-glow-dir: to bottom;

  top: 0;
  right: 0;
  left: 0;
  height: calc(var(--map-header-height, 60px) + 72px);
}

.map-edge-glow-bottom {
  --map-glow-dir: to top;

  right: 0;
  bottom: 0;
  left: 0;
  height: 96px;
}

.map-edge-glow-left {
  --map-glow-dir: to right;

  top: 0;
  bottom: 0;
  left: 0;
  width: 96px;
}

.map-edge-glow-right {
  --map-glow-dir: to left;

  top: 0;
  right: 0;
  bottom: 0;
  width: 96px;
}
</style>
