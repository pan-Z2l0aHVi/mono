<script setup lang="ts">
import type { WebUiContextMenu, WebUiDialog, WebUiEditableText, WebUiEvent, WebUiTextarea } from '@greypan/web-ui'
import { shake, toast } from '@greypan/web-ui'
import {
  icOutlineContentCopy,
  lucideArrowRight,
  lucideExternalLink,
  lucideImage,
  lucideInfo,
  lucidePenLine,
  lucideTags,
  octiconTrash16
} from '@greypan/web-ui/icons'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'

import ConvergeButton from '@/components/ConvergeButton.vue'
import ConfirmDialog from '@/components/library/ConfirmDialog.vue'
import DetailDrawer from '@/components/library/DetailDrawer.vue'
import EditTagsDialog from '@/components/library/EditTagsDialog.vue'
import { arrowUpRight } from '@/components/library/icons'
import {
  availableFileSource,
  copyableSource,
  copyLocationLabel,
  fileManagerIcon,
  fileManagerLabel,
  primarySource
} from '@/components/library/presentation'
import PreviewDrawer from '@/components/library/PreviewDrawer.vue'
import { DRAWER_TITLE_EDITOR_KEY } from '@/components/library/rename'
import MapCanvas from '@/components/map/MapCanvas.vue'
import MapHeader from '@/components/map/MapHeader.vue'
import MapResourceDrawer from '@/components/map/MapResourceDrawer.vue'
import { useMapSession } from '@/components/map/mapSession'
import { hasEditableFocus } from '@/composables/plainTextClipboard'
import { useLayoutMobile } from '@/composables/useLayoutMobile'
import { useResourceActions } from '@/composables/useResourceActions'
import { createLibraryRuntime, type LibraryRuntime } from '@/services/library'
import { userMessage as userErrorMessage } from '@/services/library/userMessage'
import { wailsPlatformOS } from '@/services/runtime'
import { toResourceView, useLibraryStore, type ResourceView, type TagColor } from '@/stores/library'

const goToLibraryLabel = computed(() => '前往资源库导入')

const props = defineProps<{
  runtime?: LibraryRuntime
}>()

const router = useRouter()
const store = useLibraryStore()
const mobile = useLayoutMobile()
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

const copyShortcutHint = computed(() => {
  const platform = wailsPlatformOS()
  if (platform) return platform === 'darwin' ? '⌘C' : 'Ctrl+C'
  return /mac/i.test(navigator.platform) ? '⌘C' : 'Ctrl+C'
})

// 离开守卫弹窗 + 可重入锁 + 先整页 shake 再弹出
const leaveDialogOpen = ref(false)
const leaveDialogShaking = ref(false)
let isShakingBeforeLeave = false
let leaveGuardPromise: Promise<boolean> | null = null
let resolveLeaveGuard: ((allow: boolean) => void) | null = null
let shakeTimer: ReturnType<typeof setTimeout> | null = null

const hasExternalModalOpen = computed(
  () => leaveDialogOpen.value || deleteDialogOpen.value || editTagsOpen.value || detailOpen.value || previewOpen.value
)

const session = useMapSession(rt, {
  hasOpenOverlays: () => hasExternalModalOpen.value,
  reportError: (cause, fallback) => {
    toast.error(userErrorMessage(cause, fallback))
  }
})
const {
  actionStack,
  loading,
  hasLoadedOnce,
  rawNodes,
  unconnectedCount,
  totalResourceCount,
  renderEdges,
  renderNodes,
  searchCandidates,
  drawerOpen,
  drawerMode,
  drawerLoading,
  drawerLoadingMore,
  drawerResources,
  drawerTotal,
  drawerHasMore,
  drawerCooccurring,
  openNodeDrawer,
  openEdgeDrawer,
  openUnconnectedDrawer,
  loadMoreDrawer: handleLoadMore
} = session

const hasAnyModalOpen = computed(() => hasExternalModalOpen.value || drawerOpen.value)

const allTagNames = computed(() => {
  const names = new Set<string>(store.allTagNames)
  for (const n of rawNodes.value) names.add(n.name)
  return [...names].sort()
})

const tagColorsMap = computed<Record<string, TagColor>>(() => {
  const map: Record<string, TagColor> = { ...store.tagColors }
  for (const n of rawNodes.value) map[n.name] = n.color
  return map
})

watch(drawerOpen, open => {
  if (!open) {
    selectedResourceId.value = null
    contextMenuOpenVersion++
    contextMenuRef.value?.close?.()
  }
})

function handleSwitchTag(tagId: string) {
  actionStack.focusNode(tagId)
  canvasCompRef.value?.flyToNode(tagId)
  openNodeDrawer(tagId)
}

function handleCommitSearchTag(tagId: string) {
  actionStack.focusNode(tagId)
  canvasCompRef.value?.flyToNode(tagId)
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

function syncUpdatedResourceToStore(saved: Parameters<typeof toResourceView>[0]) {
  if (store.hasLoaded) store.upsertResource(saved)
  syncUpdatedResourceLocally(toResourceView(saved))
}

function openDetail(resource: ResourceView) {
  detailResource.value = resource
  detailEditingKey.value = null
  void actions.probeURLSourceOnOpen(resource.preferred).then(updated => {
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

function wallpaperCapableResource(resource: ResourceView | null): ResourceView | null {
  if (!resource || resource.kind !== 'image') return null
  const source = primarySource(resource)
  if (!source) return null
  if (source.type === 'url') return source.location ? resource : null
  return source.available ? resource : null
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

// ==================== 路由离开守卫（先 web-ui shake() 震完再弹确认弹窗） ====================
async function waitForPageShake(): Promise<void> {
  shake()
  const anim = document.documentElement.getAnimations?.().find(a => a.id === 'wui-shake')
  if (!anim) return
  try {
    await anim.finished
  } catch {
    // 动画被中断时直接继续弹出确认框
  }
}

function triggerLeaveDialogShake() {
  leaveDialogShaking.value = false
  if (shakeTimer) clearTimeout(shakeTimer)
  requestAnimationFrame(() => {
    leaveDialogShaking.value = true
    shakeTimer = setTimeout(() => {
      leaveDialogShaking.value = false
      shakeTimer = null
    }, 360)
  })
}

function handleSaveAndLeave() {
  actionStack.saveLayoutChanges()
  settleLeaveGuard(true)
}

function handleDiscardAndLeave() {
  actionStack.discardLayoutChanges()
  settleLeaveGuard(true)
}

function settleLeaveGuard(allow: boolean) {
  leaveDialogOpen.value = false
  const resolve = resolveLeaveGuard
  resolveLeaveGuard = null
  resolve?.(allow)
}

function handleLeaveDialogOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open) {
    settleLeaveGuard(false)
  }
}

onBeforeRouteLeave(async () => {
  if (!actionStack.hasLayoutChanges.value) return true
  if (leaveGuardPromise) {
    triggerLeaveDialogShake()
    return false
  }
  if (isShakingBeforeLeave) return false

  isShakingBeforeLeave = true
  try {
    await waitForPageShake()
  } finally {
    isShakingBeforeLeave = false
  }

  if (!actionStack.hasLayoutChanges.value) return true

  leaveDialogOpen.value = true
  leaveGuardPromise = new Promise<boolean>(resolve => {
    resolveLeaveGuard = resolve
  })
  try {
    return await leaveGuardPromise
  } finally {
    leaveGuardPromise = null
    resolveLeaveGuard = null
  }
})

// ==================== 键盘快捷键与 Esc 守卫 ====================
function isPrimaryMod(event: KeyboardEvent): boolean {
  const os = wailsPlatformOS()
  const isMac = os === 'darwin' || (!os && /Macintosh|Mac OS X/.test(navigator.userAgent))
  return isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}

function handleWindowKeydown(event: KeyboardEvent) {
  if (event.isComposing) return

  if (event.key === 'Escape') {
    if (hasAnyModalOpen.value) return
    if (headerCompRef.value?.closeDropdown()) {
      event.preventDefault()
      return
    }
    if (actionStack.focusedNodeId.value || actionStack.focusedEdgeId.value) {
      event.preventDefault()
      actionStack.clearFocus()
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

  if (isPrimaryMod(event) && key === 'z') {
    event.preventDefault()
    if (event.shiftKey) actionStack.redo()
    else actionStack.undo()
    return
  }
  if (isPrimaryMod(event) && key === 'y') {
    event.preventDefault()
    actionStack.redo()
    return
  }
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
  if (shakeTimer) clearTimeout(shakeTimer)
  if (resolveLeaveGuard) settleLeaveGuard(false)
})

const noopEditorRef = () => {}
</script>

<template>
  <header ref="headerRef" slot="header" class="w-full">
    <MapHeader
      ref="headerCompRef"
      :nodes="searchCandidates"
      :can-undo="actionStack.canUndo.value"
      :can-redo="actionStack.canRedo.value"
      :mobile="mobile"
      @undo="actionStack.undo()"
      @redo="actionStack.redo()"
      @zoom-out="canvasCompRef?.zoomBy(0.8)"
      @zoom-in="canvasCompRef?.zoomBy(1.25)"
      @fit-view="canvasCompRef?.fitView(true)"
      @preview-change="searchPreviewIds = $event"
      @commit-tag="handleCommitSearchTag"
    />
  </header>

  <!--
    画布向上延伸至 sticky header 下方；图谱页关闭 layout 自带的 header-glow，改由四周统一的
    半透明 glow 景深边缘包裹整个画布内容区。
  -->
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
      <span class="text-sm text-[#8a8a94] dark:text-(--wui-color-text-secondary)">正在构建关系图谱…</span>
    </div>

    <div
      v-else-if="hasLoadedOnce && renderNodes.length === 0"
      class="grid h-full place-items-center p-8 mobile:p-4"
      :style="{ paddingTop: `${headerHeight}px` }"
    >
      <web-ui-empty
        title="关系图谱还是空的"
        description="先在资源库中导入内容并打上标签，主题关联网络会在这里自动生成。"
        :size="72"
      >
        <ConvergeButton
          v-if="totalResourceCount === 0"
          slot="action"
          variant="primary"
          @click="router.push('/library')"
        >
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
      :nodes="renderNodes"
      :edges="renderEdges"
      :focused-node-id="actionStack.focusedNodeId.value"
      :focused-edge-id="actionStack.focusedEdgeId.value"
      :search-preview-ids="searchPreviewIds"
      :unconnected-count="unconnectedCount"
      :top-inset="headerHeight"
      @focus-node="actionStack.focusNode($event)"
      @focus-edge="actionStack.focusEdge($event)"
      @clear-focus="actionStack.clearFocus()"
      @open-node-drawer="openNodeDrawer"
      @open-edge-drawer="openEdgeDrawer"
      @open-unconnected-drawer="openUnconnectedDrawer"
      @move-node="(id, dx, dy) => actionStack.recordNodeMove(id, dx, dy)"
    />

    <!-- 四周半透明 glow 景深边框（仅视觉景深，不拦截画布与浮层控件交互） -->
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
      :loading-more="drawerLoadingMore"
      :resources="drawerResources"
      :total="drawerTotal"
      :has-more="drawerHasMore"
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
      @load-more="handleLoadMore"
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
      :save-thumbnail="saveSourceThumbnail"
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

    <!-- 资源行右键菜单（与资源库页列表顺序/分割线/图标对齐） -->
    <web-ui-context-menu ref="contextMenuRef">
      <div class="contents" slot="context-menu-hidden">
        <web-ui-dropdown-item v-if="contextResource" @click="runContextAction(() => openDetail(contextResource!))">
          <web-ui-icon slot="prefix" :icon="lucideInfo" :size="14" />
          详情
        </web-ui-dropdown-item>
        <web-ui-dropdown-item v-if="contextResource?.available" submenu>
          <web-ui-icon slot="prefix" :icon="arrowUpRight" :size="14" />
          打开方式
          <web-ui-dropdown-item @click="runContextAction(() => handleOpenDefault(contextResource!))">
            <img
              v-if="defaultOpenWithIconUrl"
              slot="prefix"
              :src="defaultOpenWithIconUrl"
              alt=""
              width="18"
              height="18"
              style="width: 18px; height: 18px"
              class="shrink-0 rounded object-contain [-webkit-user-drag:none]"
              draggable="false"
            />
            <web-ui-icon v-else slot="prefix" :icon="lucideExternalLink" :size="14" />
            {{ defaultOpenWithName || '系统默认应用' }}
          </web-ui-dropdown-item>
          <web-ui-dropdown-item
            v-if="availableFileSource(contextResource)"
            @click="runContextAction(() => handleShowInFileManager(availableFileSource(contextResource)!))"
          >
            <img
              v-if="fileManagerIconUrl"
              slot="prefix"
              :src="fileManagerIconUrl"
              alt=""
              width="18"
              height="18"
              style="width: 18px; height: 18px"
              class="shrink-0 rounded object-contain [-webkit-user-drag:none]"
              draggable="false"
            />
            <web-ui-icon v-else slot="prefix" :icon="fileManagerIcon()" :size="14" />
            {{ fileManagerLabel() }}
          </web-ui-dropdown-item>
        </web-ui-dropdown-item>
        <web-ui-dropdown-item
          v-if="contextResource?.available"
          @click="runContextAction(() => handleCopyResource(contextResource!))"
        >
          <web-ui-icon slot="prefix" :icon="icOutlineContentCopy" :size="14" />
          拷贝
          <span slot="suffix" class="text-xs text-(--wui-color-text-tertiary)">{{ copyShortcutHint }}</span>
        </web-ui-dropdown-item>
        <web-ui-dropdown-item
          v-if="copyableSource(contextResource)"
          @click="runContextAction(() => handleCopyLocation(copyableSource(contextResource)!))"
        >
          <web-ui-icon slot="prefix" :icon="icOutlineContentCopy" :size="14" />
          {{ copyLocationLabel(copyableSource(contextResource)!) }}
        </web-ui-dropdown-item>
        <web-ui-dropdown-item
          v-if="wallpaperCapableResource(contextResource)"
          @click="handleSetWallpaperFromContext(contextResource!)"
        >
          <web-ui-icon slot="prefix" :icon="lucideImage" :size="14" />
          设为桌面壁纸
        </web-ui-dropdown-item>
        <web-ui-dropdown-divider />
        <web-ui-dropdown-item v-if="contextResource" @click="startRenameFromContext(contextResource)">
          <web-ui-icon slot="prefix" :icon="lucidePenLine" :size="14" />
          重命名
        </web-ui-dropdown-item>
        <web-ui-dropdown-item
          v-if="contextResource?.available"
          data-testid="map-context-tags"
          @click="runContextAction(() => openEditTags(contextResource!))"
        >
          <web-ui-icon slot="prefix" :icon="lucideTags" :size="14" />
          标签
        </web-ui-dropdown-item>
        <web-ui-dropdown-divider />
        <web-ui-dropdown-item
          v-if="contextResource"
          style="--wui-icon-color: var(--wui-color-danger, #dc2626); color: var(--wui-color-danger, #dc2626)"
          @click="runContextAction(() => openDeleteConfirm(contextResource!))"
        >
          <web-ui-icon slot="prefix" class="[--wui-icon-color:var(--wui-color-danger)]" :icon="octiconTrash16" />
          删除
        </web-ui-dropdown-item>
      </div>
    </web-ui-context-menu>

    <!-- 离开图谱未保存布局确认弹窗（顶层模态 + 重复触发抖动反馈） -->
    <web-ui-dialog
      :open="leaveDialogOpen"
      controlled
      no-backdrop-close
      :class="['[--wui-dialog-width:340px]', { 'map-leave-dialog-shake': leaveDialogShaking }]"
      data-testid="map-leave-confirm-dialog"
      @open-change="handleLeaveDialogOpenChange"
    >
      <div slot="header">离开关系图谱？</div>
      <p class="m-0 text-sm leading-6 text-(--wui-color-text-secondary)">
        您刚手动调整了节点位置，是否在本会话内保留当前排布？（重启应用后将恢复默认布局）
      </p>
      <div slot="footer" class="flex w-full flex-col gap-2">
        <web-ui-button full variant="primary" data-testid="map-leave-save-btn" @click="handleSaveAndLeave">
          保存并离开
        </web-ui-button>
        <web-ui-button full variant="secondary" data-testid="map-leave-confirm-btn" @click="handleDiscardAndLeave">
          不保存并离开
        </web-ui-button>
        <web-ui-button full variant="secondary" data-testid="map-leave-cancel-btn" @click="settleLeaveGuard(false)">
          留在此页
        </web-ui-button>
      </div>
    </web-ui-dialog>
  </div>
</template>

<style scoped>
@keyframes map-dialog-shake {
  0%,
  100% {
    transform: translateX(0);
  }

  20% {
    transform: translateX(-6px);
  }

  40% {
    transform: translateX(6px);
  }

  60% {
    transform: translateX(-4px);
  }

  80% {
    transform: translateX(4px);
  }
}

.map-leave-dialog-shake {
  animation: map-dialog-shake 0.34s ease-in-out;
}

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
