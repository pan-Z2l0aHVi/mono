<script setup lang="ts">
import { lucideArrowRight } from '@greypan/icons/lucide'
import type { WebUiContextMenu, WebUiEditableText, WebUiEvent, WebUiTextarea } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { storeToRefs } from 'pinia'
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import ConvergeButton from '@/components/converge-button/index.vue'
import DetailDrawer from '@/components/detail-drawer/index.vue'
import PreviewDrawer from '@/components/preview-drawer/index.vue'
import ResourceContextMenuItems from '@/components/resource-context-menu-items/index.vue'
import { hasEditableFocus } from '@/composables/plain-text-clipboard'
import { useDeferredResourceDelete } from '@/composables/use-deferred-resource-delete'
import { canGoBack, canGoForward } from '@/composables/use-history-nav'
import {
  mcpUiDrawerState,
  registerMcpUiDrawerController,
  setMcpUiDrawerState
} from '@/composables/use-mcp-ui-drawer-bridge'
import {
  openReplaceResource,
  openConvertToLocalConflict,
  useReplaceResourceHost
} from '@/composables/use-replace-resource-host'
import { useResourceActions } from '@/composables/use-resource-actions'
import { useWebPreviewSync } from '@/composables/use-web-preview-sync'
import MapCanvas from '@/pages/map/-components/map-canvas/index.vue'
import MapHeader from '@/pages/map/-components/map-header/index.vue'
import MapResourceDrawer from '@/pages/map/-components/map-resource-drawer/index.vue'
import { useMapSession, type MapSearchCandidate } from '@/pages/map/-utils/map-session'
import { useReducedMotion } from '@/pages/map/-utils/use-reduced-motion'
import { createLibraryRuntime, type LibraryRuntime, type UniverseDTO } from '@/services/library'
import { userMessage as userErrorMessage } from '@/services/library/user-message'
import { isPrimaryModifier } from '@/services/runtime'
import {
  onPendingDeleteCommitted,
  toResourceView,
  useLibraryStore,
  type ResourceView,
  type TagColor
} from '@/stores/library'
import { SIDEBAR_COLLAPSED_WIDTH, useUiStore } from '@/stores/ui'
import { wallpaperCapableResource } from '@/utils/library/presentation'
import { resolveWebPreviewTarget } from '@/utils/library/preview'
import { createOptimisticRename, DRAWER_TITLE_EDITOR_KEY, normalizeRenameTitle } from '@/utils/library/rename'
import type { UniverseFocusTarget } from '@/utils/map-engine'
import { MAP_PALETTES } from '@/utils/map-engine/palette'

const EditTagsDialog = defineAsyncComponent(() => import('@/components/edit-tags-dialog/index.vue'))

const goToLibraryLabel = computed(() => '前往资源库导入')

const props = defineProps<{
  runtime?: LibraryRuntime
}>()

const router = useRouter()
const store = useLibraryStore()
const { mobile, sidebarCollapsed, desktopSidebarWidthPx } = storeToRefs(useUiStore())
const leftInsetPx = computed(() =>
  mobile.value ? 0 : sidebarCollapsed.value ? SIDEBAR_COLLAPSED_WIDTH : desktopSidebarWidthPx.value
)
const rt = props.runtime ?? createLibraryRuntime()
const actions = useResourceActions(rt)
const {
  convertingResourceIds,
  fileManagerIconUrl,
  openExternal,
  openWebPreview,
  openResource: handleOpenDefault,
  showInFileManager: handleShowInFileManager,
  copyResource: handleCopyResource,
  downloadResource: handleDownloadResource,
  convertResourceToLocalFile,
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
const reducedMotion = useReducedMotion()
const motionEnabled = ref(!reducedMotion.value)
watch(reducedMotion, reduced => {
  motionEnabled.value = !reduced
})
const thumbVersion = ref(0)
const canvasViewState = ref({ canZoomOut: true, canZoomIn: true, canFitView: true })

// ==================== 资源叠层与交互状态 ====================
const replaceHost = useReplaceResourceHost()
const combinedReplacingSourceIds = computed(() => [
  ...new Set([...actions.replacingSourceIds.value, ...replaceHost.replacingSourceIds.value])
])
const previewResource = ref<ResourceView | null>(null)
const previewOpen = ref(false)
const detailResource = ref<ResourceView | null>(null)

watch(
  () => ({
    preview: previewResource.value
      ? (store.activeResources.find(item => item.id === previewResource.value?.id) ?? null)
      : null,
    detail: detailResource.value
      ? (store.activeResources.find(item => item.id === detailResource.value?.id) ?? null)
      : null
  }),
  ({ preview, detail }) => {
    if (preview && preview !== previewResource.value) previewResource.value = preview
    if (detail && detail !== detailResource.value) detailResource.value = detail
  }
)
const detailOpen = ref(false)
const detailEditingKey = ref<string | null>(null)
const editTagsTarget = ref<ResourceView | null>(null)
const editTagsOpen = ref(false)
const editTagsBusy = ref(false)

const selectedResourceId = ref<string | null>(null)
const contextMenuRef = ref<WebUiContextMenu | null>(null)
const contextResource = ref<ResourceView | null>(null)
const defaultOpenWithName = ref<string | null>(null)
const defaultOpenWithIconUrl = ref<string | null>(null)
let contextMenuOpenVersion = 0

const hasExternalModalOpen = computed(() => editTagsOpen.value || detailOpen.value || previewOpen.value)

function snapshotContainsResource(snapshot: UniverseDTO, resourceId: string): boolean {
  return (
    snapshot.planets.some(p => p.resource_id === resourceId) || snapshot.comets.some(c => c.resource_id === resourceId)
  )
}

const session = useMapSession(rt, {
  hasOpenOverlays: () => hasExternalModalOpen.value,
  hiddenResourceIds: () => store.pendingDeleteIdSet,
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
const { scheduleDeleteResources } = useDeferredResourceDelete({ deleteResources: actions.deleteResources })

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
const hasCanvas = computed(() => hasLoadedOnce.value && totalResourceCount.value > 0)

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

const previewReturnFocusTarget = ref<UniverseFocusTarget | null>(null)

function resolveBodyTargetByResourceId(resourceId: string): UniverseFocusTarget | null {
  if (renderUniverse.value.planets.some(p => p.id === resourceId)) {
    return { kind: 'planet', id: resourceId }
  }
  if (renderUniverse.value.comets.some(c => c.id === resourceId)) {
    return { kind: 'comet', id: resourceId }
  }
  return null
}

function focusAndFlyToBody(resourceId: string) {
  const target = resolveBodyTargetByResourceId(resourceId)
  if (!target) return
  focusTarget(target)
  canvasCompRef.value?.flyToTarget(target)
}

function restorePreviewReturnFocus() {
  const restore = previewReturnFocusTarget.value
  if (!restore) return
  previewReturnFocusTarget.value = null
  focusTarget(restore)
  canvasCompRef.value?.flyToTarget(restore)
}

watch(drawerOpen, open => {
  if (!open) {
    selectedResourceId.value = null
    previewReturnFocusTarget.value = null
    contextMenuOpenVersion++
    contextMenuRef.value?.close?.()
  }
})

watch([previewOpen, detailOpen], ([pOpen, dOpen], [prevPOpen, prevDOpen]) => {
  if (!pOpen && !dOpen && (prevPOpen || prevDOpen)) {
    restorePreviewReturnFocus()
  }
})

/**
 * 解析完整 ResourceView：优先命中前端 libraryStore，未命中再调用 ResourceService.GetResource 懒加载。
 */
async function resolveResourceView(resourceId: string): Promise<ResourceView | null> {
  const fromStore = store.activeResources.find(r => r.id === resourceId)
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
  store.filterTags = tagName ? [tagName] : []
  void router.push('/library')
}

// ==================== 资源操作（复用资源库叠层抽屉与弹窗） ====================
useWebPreviewSync({
  closeTriggers: [previewOpen, detailOpen]
})

function openPreviewFromDrawer(resource: ResourceView) {
  const webTarget = resolveWebPreviewTarget(resource)
  if (!webTarget && !previewReturnFocusTarget.value) {
    const current = focusedTarget.value
    if (current && (current.kind === 'star' || current.kind === 'gravityLink')) {
      previewReturnFocusTarget.value = current
    }
  }
  focusAndFlyToBody(resource.id)
  openPreview(resource)
}

function openPreview(resource: ResourceView) {
  selectedResourceId.value = resource.id
  const webTarget = resolveWebPreviewTarget(resource)
  if (webTarget) {
    // 切换至独立网页预览窗时会关闭抽屉预览，提前清空返回目标，避免 watcher 抵消刚聚焦的新资源。
    previewReturnFocusTarget.value = null
    previewOpen.value = false
    detailOpen.value = false
    setMcpUiDrawerState('web_preview', resource.id)
    void openWebPreview(webTarget.url, webTarget.title)
    return
  }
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

async function handleConvertToLocalFile(resource: ResourceView) {
  const result = await convertResourceToLocalFile(resource)
  if (result.status === 'converted') {
    syncUpdatedResourceToStore(result.resource)
    for (const displaced of result.displacedResources) {
      syncUpdatedResourceToStore(displaced)
    }
    void session.refreshAllSilent()
    return
  }
  if (result.status === 'conflict') {
    openConvertToLocalConflict(result)
  }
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

watch(
  [previewOpen, detailOpen, () => previewResource.value?.id ?? '', () => detailResource.value?.id ?? ''],
  ([preview, detail, previewId, detailId]) => {
    const currentPath = router?.currentRoute?.value?.path
    if (currentPath && currentPath !== '/map') return
    if (detail && detailId) {
      setMcpUiDrawerState('detail', detailId)
    } else if (preview && previewId) {
      setMcpUiDrawerState('preview', previewId)
    } else if (mcpUiDrawerState.kind !== 'web_preview') {
      setMcpUiDrawerState('none')
    }
  }
)

registerMcpUiDrawerController('map', {
  async openPreview(resourceId: string) {
    const resource = await resolveResourceView(resourceId)
    if (!resource) return
    detailOpen.value = false
    if (mcpUiDrawerState.kind === 'web_preview' && !resolveWebPreviewTarget(resource)) {
      setMcpUiDrawerState('none')
      void rt.system.closeWebPreview?.()?.catch(() => {})
    }
    openPreview(resource)
  },
  async openDetail(resourceId: string) {
    const resource = await resolveResourceView(resourceId)
    if (!resource) return
    previewOpen.value = false
    if (mcpUiDrawerState.kind === 'web_preview') {
      setMcpUiDrawerState('none')
    }
    void rt.system.closeWebPreview?.()?.catch(() => {})
    openDetail(resource)
  },
  closePreview() {
    previewOpen.value = false
    if (mcpUiDrawerState.kind === 'preview' || mcpUiDrawerState.kind === 'web_preview') {
      setMcpUiDrawerState('none')
    }
    void rt.system.closeWebPreview?.()?.catch(() => {})
  },
  closeDetail() {
    detailOpen.value = false
  }
})

onBeforeRouteLeave(() => {
  previewOpen.value = false
  detailOpen.value = false
  if (mcpUiDrawerState.kind !== 'none') {
    setMcpUiDrawerState('none')
  }
})

function handleMediaPlaybackError(resource: ResourceView) {
  void actions.probeURLSourceOnPlaybackError(resource.preferred).then(updated => {
    if (updated) syncUpdatedResourceToStore(updated)
  })
}

function openEditTags(resource: ResourceView) {
  editTagsTarget.value = resource
  editTagsOpen.value = true
}

function requestDeleteResource(resource: ResourceView) {
  scheduleDeleteResources({
    resources: [resource],
    onAfterHide: acceptedIds => {
      const accepted = new Set(acceptedIds)
      if (previewResource.value && accepted.has(previewResource.value.id)) {
        previewOpen.value = false
        previewResource.value = null
      }
      if (detailResource.value && accepted.has(detailResource.value.id)) {
        detailOpen.value = false
        detailResource.value = null
      }
    }
  })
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

const commitResourceRename = createOptimisticRename<Awaited<ReturnType<typeof actions.renameResource>>>()

async function handleRenameChange(resource: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>) {
  const nextTitle = normalizeRenameTitle(event.currentTarget, resource.title)
  detailEditingKey.value = null
  if (nextTitle === resource.title) return
  await commitResourceRename({
    id: resource.id,
    previousTitle: resource.title,
    nextTitle,
    applyTitle: value => {
      if (store.hasLoaded) store.patchResourceTitle(resource.id, value)
      if (detailResource.value?.id === resource.id) {
        detailResource.value = { ...detailResource.value, title: value }
      }
    },
    persist: () => actions.renameResource(resource.id, nextTitle),
    onSuccess: saved => {
      syncUpdatedResourceToStore(saved)
      void session.refreshAllSilent()
    }
  })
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
const stopPendingDeleteCommitted = onPendingDeleteCommitted(ids => {
  session.pruneCommittedResources(ids)
})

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
  stopPendingDeleteCommitted()
  window.removeEventListener('keydown', handleWindowKeydown)
  headerObserver?.disconnect()
  session.dispose()
})

const noopEditorRef = () => {}
</script>

<template>
  <!-- 仅在真正渲染星图画布时套用星图专属暗色主题；空态/加载态直接继承外层全局主题。 -->
  <header ref="headerRef" slot="header" class="w-full">
    <component
      :is="hasCanvas ? 'web-ui-theme' : 'div'"
      v-bind="hasCanvas ? { appearance: 'dark', 'no-reveal': '' } : {}"
      class="contents"
    >
      <MapHeader
        ref="headerCompRef"
        :candidates="searchCandidates"
        :can-go-back="canGoBack"
        :can-go-forward="canGoForward"
        :motion-enabled="motionEnabled"
        :can-toggle-motion="hasCanvas"
        :can-zoom-out="hasCanvas && canvasViewState.canZoomOut"
        :can-zoom-in="hasCanvas && canvasViewState.canZoomIn"
        :can-fit-view="hasCanvas && canvasViewState.canFitView"
        :can-search="hasCanvas && searchCandidates.length > 0"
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
    </component>
  </header>

  <div
    data-map-viewport
    class="relative w-full overflow-hidden"
    :style="{
      marginTop: `-${headerHeight}px`,
      height: 'var(--wui-layout-viewport-height, 100dvh)',
      backgroundColor: hasCanvas ? MAP_PALETTES.dark.background : undefined
    }"
  >
    <component
      :is="hasCanvas ? 'web-ui-theme' : 'div'"
      v-bind="hasCanvas ? { appearance: 'dark', 'no-reveal': '' } : {}"
      class="contents"
    >
      <div
        v-if="loading && !hasLoadedOnce"
        class="grid h-full place-items-center"
        :style="{ paddingTop: `${headerHeight}px`, paddingLeft: 'var(--wui-layout-sidebar-inset, 0px)' }"
      >
        <span class="text-sm text-(--wui-color-text-secondary)">正在构建星图…</span>
      </div>

      <div
        v-else-if="hasLoadedOnce && totalResourceCount === 0"
        class="grid h-full place-items-center p-8 pl-[calc(var(--wui-layout-sidebar-inset,0px)+32px)] mobile:p-4 mobile:pl-[calc(var(--wui-layout-sidebar-inset,0px)+16px)]"
        :style="{ paddingTop: `${headerHeight}px` }"
      >
        <web-ui-empty
          title="星图还是空的"
          description="先在资源库中导入内容，标签与资源会在这里自动汇成星系。"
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
            {{ goToLibraryLabel }}
          </ConvergeButton>
        </web-ui-empty>
      </div>

      <template v-else-if="hasLoadedOnce">
        <MapCanvas
          ref="canvasCompRef"
          :universe="renderUniverse"
          :focused-target="focusedTarget"
          :search-preview-ids="searchPreviewIds"
          :motion-enabled="motionEnabled"
          :paused-by-overlay="hasAnyModalOpen"
          :thumb-version="thumbVersion"
          :top-inset="headerHeight"
          :left-inset="leftInsetPx"
          @focus-target="focusTarget($event)"
          @clear-focus="clearFocus()"
          @open-star-drawer="openStarDrawer"
          @open-gravity-link-drawer="openGravityLinkDrawer"
          @preview-resource="handlePreviewResourceById"
          @contextmenu-resource="handleCanvasContextMenuResource"
          @view-state-change="canvasViewState = $event"
        />

        <!-- 双层同心椭圆渐进景深（严格锁定 z-index: 5，低于 MapCanvas z-10 悬浮胶囊） -->
        <div aria-hidden="true" class="map-dof-layer map-dof-inner" />
        <div aria-hidden="true" class="map-dof-layer map-dof-outer" />
      </template>
    </component>

    <!-- 资源探索抽屉（继承全局 theme） -->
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
      @select-resource="openPreviewFromDrawer"
      @contextmenu-resource="handleRowContextMenu"
      @thumbnail-preview="openPreviewFromDrawer"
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
      :show-recover="false"
      @replace-source="source => previewResource && openReplaceResource(previewResource, source)"
      @detail="openDetail"
      @show-in-file-manager="handleShowInFileManager"
      @copy="handleCopyResource"
      @download="handleDownloadResource"
      @copy-location="handleCopyLocation"
      @media-playback-error="handleMediaPlaybackError"
      @open-extensions="
        () => {
          previewOpen = false
          void router.push('/extensions')
        }
      "
    />

    <!-- 叠层详情抽屉 -->
    <DetailDrawer
      v-model:open="detailOpen"
      :resource="detailResource"
      :mobile="mobile"
      :editing-name-key="detailEditingKey"
      :editor-ref="noopEditorRef"
      :replacing-source-ids="combinedReplacingSourceIds"
      :converting-resource-ids="convertingResourceIds"
      :resolve-default-open-with="resolveDefaultOpenWith"
      :resolve-default-open-with-icon="resolveDefaultOpenWithIcon"
      :file-manager-icon-url="fileManagerIconUrl"
      :show-recover="false"
      @replace-source="source => detailResource && openReplaceResource(detailResource, source)"
      @start-rename="detailEditingKey = DRAWER_TITLE_EDITOR_KEY"
      @rename-change="handleRenameChange"
      @cancel-rename="detailEditingKey = null"
      @note-change="handleNoteChange"
      @edit-tags="openEditTags"
      @delete="requestDeleteResource"
      @preview="openPreview"
      @open-default="handleOpenDefault"
      @show-in-file-manager="handleShowInFileManager"
      @copy="handleCopyResource"
      @download="handleDownloadResource"
      @convert-to-local="handleConvertToLocalFile"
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

    <!-- 资源右键菜单（行星/彗星与抽屉列表统一复用 ResourceContextMenuItems） -->
    <web-ui-context-menu ref="contextMenuRef">
      <ResourceContextMenuItems
        :resource="contextResource"
        :default-open-with-name="defaultOpenWithName"
        :default-open-with-icon-url="defaultOpenWithIconUrl"
        :file-manager-icon-url="fileManagerIconUrl"
        :converting-resource-ids="convertingResourceIds"
        :replacing-source-ids="combinedReplacingSourceIds"
        :show-recover="false"
        tags-test-id="map-context-tags"
        @detail="res => runContextAction(() => openDetail(res))"
        @open-default="res => runContextAction(() => handleOpenDefault(res))"
        @show-in-file-manager="source => runContextAction(() => handleShowInFileManager(source))"
        @copy="res => runContextAction(() => handleCopyResource(res))"
        @download="res => runContextAction(() => handleDownloadResource(res))"
        @convert-to-local="res => runContextAction(() => handleConvertToLocalFile(res))"
        @copy-location="source => runContextAction(() => handleCopyLocation(source))"
        @set-wallpaper="res => handleSetWallpaperFromContext(res)"
        @start-rename="res => startRenameFromContext(res)"
        @replace-source="
          source => contextResource && runContextAction(() => openReplaceResource(contextResource!, source))
        "
        @edit-tags="res => runContextAction(() => openEditTags(res))"
        @delete="res => res && runContextAction(() => requestDeleteResource(res))"
      />
    </web-ui-context-menu>
  </div>
</template>

<style scoped>
/*
 * 图谱周围渐进景深：双层同心椭圆反相遮罩。
 * 锁定 z-index: 5（低于 MapCanvas z-10 聚焦胶囊与悬停提示条）。
 */
.map-dof-layer {
  --map-dof-origin: calc(50% + var(--wui-layout-sidebar-inset, 0px) / 2) 52%;

  pointer-events: none;
  position: absolute;
  z-index: 5;
  inset: 0;
}

.map-dof-inner {
  backdrop-filter: blur(6px);
  mask-image: radial-gradient(
    ellipse 66% 62% at var(--map-dof-origin),
    transparent 56%,
    rgb(0 0 0 / 0.6) 76%,
    black 84%
  );
  mask-repeat: no-repeat;
  mask-size: 100% 100%;
}

.map-dof-outer {
  background: radial-gradient(
    ellipse 76% 72% at var(--map-dof-origin),
    transparent 62%,
    color-mix(in srgb, var(--wui-color-page) 42%, transparent) 86%,
    color-mix(in srgb, var(--wui-color-page) 84%, transparent) 100%
  );
  backdrop-filter: blur(18px);

  mask-image: radial-gradient(
    ellipse 74% 70% at var(--map-dof-origin),
    transparent 74%,
    rgb(0 0 0 / 0.72) 90%,
    black 100%
  );
  mask-repeat: no-repeat;
  mask-size: 100% 100%;
}
</style>
