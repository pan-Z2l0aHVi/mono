import { toast } from '@greypan/web-ui/components/toast'
import { nextTick, onScopeDispose, watch, type Ref } from 'vue'
import type { Router } from 'vue-router'

import {
  getMcpUiDrawerController,
  mcpUiDrawerState,
  routePathToDrawerRoute,
  setMcpUiDrawerState,
  waitForMcpUiDrawerController
} from '@/composables/use-mcp-ui-drawer-bridge'
import type { LibraryRuntime, UIFilterCommandDTO, UIViewStateDTO } from '@/services/library/types'
import { useGalleryStore } from '@/stores/gallery'
import { useLibraryStore } from '@/stores/library'
import {
  galleryStateToMcpDTO,
  libraryStateToMcpDTO,
  mcpCriteriaToGalleryPatch,
  mcpCriteriaToLibraryPatch,
  routePathToActiveView
} from '@/utils/library/mcp-filter'

const STATE_REPORT_DEBOUNCE_MS = 120
const CONTROLLER_WAIT_TIMEOUT_MS = 3000

export type McpSettingsTab = 'general' | 'appearance' | 'library'
export type McpSettingsLibrarySubPage = 'root' | 'sync' | 'rss'

export interface UseMcpUiFilterSyncOptions {
  router: Router
  runtime: LibraryRuntime
  settingsOpen: Ref<boolean>
  settingsTab?: Ref<McpSettingsTab>
  settingsLibrarySubPage?: Ref<McpSettingsLibrarySubPage>
  navigateSettings?: (tab: McpSettingsTab, subPage: McpSettingsLibrarySubPage) => void
  debounceMs?: number
}

function scrollWindowToTop() {
  if (typeof window === 'undefined') return
  const run = () => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }
  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(run)
  } else {
    run()
  }
}

function normalizeSettingsTab(raw?: string): McpSettingsTab {
  if (raw === 'appearance' || raw === 'library') return raw
  return 'general'
}

function normalizeSettingsSubPage(tab: McpSettingsTab, raw?: string): McpSettingsLibrarySubPage {
  if (tab !== 'library') return 'root'
  if (raw === 'sync' || raw === 'rss') return raw
  return 'root'
}

export function useMcpUiFilterSync(options: UseMcpUiFilterSyncOptions) {
  const {
    router,
    runtime,
    settingsOpen,
    settingsTab,
    settingsLibrarySubPage,
    navigateSettings,
    debounceMs = STATE_REPORT_DEBOUNCE_MS
  } = options
  const libraryStore = useLibraryStore()
  const galleryStore = useGalleryStore()

  let ackWindowGeneration = 0
  let ackCommandSeq = 0
  let reportTimer: ReturnType<typeof setTimeout> | null = null
  let disposed = false
  let executingCommand = false
  let commandQueue: Promise<void> = Promise.resolve()

  function buildSnapshot(): UIViewStateDTO {
    const activeTab = settingsTab?.value ?? 'general'
    const activeSubPage = settingsLibrarySubPage?.value ?? 'root'
    return {
      windowGeneration: ackWindowGeneration,
      commandSeq: ackCommandSeq,
      activeView: routePathToActiveView(router.currentRoute.value.path),
      library: libraryStateToMcpDTO(libraryStore),
      gallery: galleryStateToMcpDTO(galleryStore),
      settings: {
        open: settingsOpen.value,
        tab: activeTab,
        librarySubPage: activeSubPage
      },
      drawer: {
        kind: mcpUiDrawerState.kind,
        ...(mcpUiDrawerState.kind !== 'none' && mcpUiDrawerState.resourceId
          ? { resourceId: mcpUiDrawerState.resourceId }
          : {})
      },
      updatedAt: Date.now()
    }
  }

  function clearScheduledReport() {
    if (reportTimer !== null) {
      clearTimeout(reportTimer)
      reportTimer = null
    }
  }

  function reportNow() {
    if (disposed || !runtime.ui?.reportViewState) return
    clearScheduledReport()
    void runtime.ui.reportViewState(buildSnapshot()).catch(() => {})
  }

  function scheduleReport() {
    if (disposed || executingCommand || !runtime.ui?.reportViewState) return
    clearScheduledReport()
    reportTimer = setTimeout(() => {
      reportTimer = null
      reportNow()
    }, debounceMs)
  }

  async function executeCommand(cmd: UIFilterCommandDTO) {
    if (disposed) return

    if (cmd.action === 'apply') {
      if (settingsOpen.value) settingsOpen.value = false

      if (cmd.targetView === 'gallery') {
        const patch = mcpCriteriaToGalleryPatch(cmd.criteria)
        galleryStore.applyMcpFilter(patch)
        galleryStore.scrollY = 0
        if (router.currentRoute.value.path !== '/gallery') {
          await router.push('/gallery')
        }
        await nextTick()
        scrollWindowToTop()
        toast.info(patch.aiFilter ? '已按 AI 筛选条件更新画廊视图' : '已按 Agent 筛选条件更新画廊视图', {
          position: 'top-center'
        })
        return
      }

      if (cmd.targetView === 'library') {
        const patch = mcpCriteriaToLibraryPatch(cmd.criteria)
        libraryStore.applyMcpFilter(patch)
        libraryStore.scrollY = 0
        if (router.currentRoute.value.path !== '/library') {
          await router.push('/library')
        }
        await nextTick()
        scrollWindowToTop()
        toast.info(patch.aiFilter ? '已按 AI 筛选条件更新资源库视图' : '已按 Agent 筛选条件更新资源库视图', {
          position: 'top-center'
        })
      }
      return
    }

    if (cmd.action === 'clear') {
      if (cmd.targetView === 'library' || cmd.targetView === 'all') {
        libraryStore.clearMcpFilter()
      }
      if (cmd.targetView === 'gallery' || cmd.targetView === 'all') {
        galleryStore.clearMcpFilter(Boolean(cmd.resetKind))
      }
      toast.info('已由 Agent 清空筛选条件', { position: 'top-center' })
      return
    }

    if (cmd.action === 'navigate') {
      if (cmd.targetView === 'settings') {
        const tab = normalizeSettingsTab(cmd.settingsTab)
        const subPage = normalizeSettingsSubPage(tab, cmd.settingsSubPage)
        if (navigateSettings) {
          navigateSettings(tab, subPage)
        } else {
          if (settingsTab) settingsTab.value = tab
          if (settingsLibrarySubPage) settingsLibrarySubPage.value = subPage
          settingsOpen.value = true
        }
        await nextTick()
        return
      }

      if (settingsOpen.value) settingsOpen.value = false
      const targetPath =
        cmd.targetView === 'library'
          ? '/library'
          : cmd.targetView === 'gallery'
            ? '/gallery'
            : cmd.targetView === 'map'
              ? '/map'
              : cmd.targetView === 'extensions'
                ? '/extensions'
                : null
      if (targetPath && router.currentRoute.value.path !== targetPath) {
        await router.push(targetPath)
      }
      await nextTick()
      return
    }

    if (cmd.action === 'open_drawer') {
      const resourceId = (cmd.resourceId ?? '').trim()
      if (!resourceId) return
      if (settingsOpen.value) settingsOpen.value = false

      let drawerRoute = routePathToDrawerRoute(router.currentRoute.value.path)
      let controller = getMcpUiDrawerController(drawerRoute)
      if (!controller || (controller.canHandleResource && !controller.canHandleResource(resourceId))) {
        drawerRoute = 'library'
        if (router.currentRoute.value.path !== '/library') {
          await router.push('/library')
        }
        await nextTick()
        controller = await waitForMcpUiDrawerController('library', CONTROLLER_WAIT_TIMEOUT_MS)
      }
      if (!controller || disposed) return

      if (cmd.drawerKind === 'detail') {
        await controller.openDetail(resourceId)
      } else if (cmd.drawerKind === 'preview') {
        await controller.openPreview(resourceId)
      }
      await nextTick()
      return
    }

    if (cmd.action === 'close_drawer') {
      const kind = cmd.drawerKind || 'all'
      if (kind === 'settings' || kind === 'all') {
        settingsOpen.value = false
      }
      const drawerRoute = routePathToDrawerRoute(router.currentRoute.value.path)
      const controller = getMcpUiDrawerController(drawerRoute)
      if (kind === 'preview' || kind === 'all') {
        if (controller) {
          await controller.closePreview()
        } else {
          await runtime.system.closeWebPreview?.().catch(() => {})
        }
        if (mcpUiDrawerState.kind === 'preview' || mcpUiDrawerState.kind === 'web_preview') {
          setMcpUiDrawerState('none')
        }
      }
      if (kind === 'detail' || kind === 'all') {
        if (controller) {
          await controller.closeDetail()
        }
        if (mcpUiDrawerState.kind === 'detail') {
          setMcpUiDrawerState('none')
        }
      }
      await nextTick()
    }
  }

  function enqueueCommand(cmd: UIFilterCommandDTO) {
    commandQueue = commandQueue.then(async () => {
      if (disposed) return
      executingCommand = true
      clearScheduledReport()
      try {
        await executeCommand(cmd)
      } catch {
        // 单条命令异常不阻断后续队列消费
      } finally {
        if (cmd.windowGeneration > 0) ackWindowGeneration = cmd.windowGeneration
        if (cmd.commandSeq > ackCommandSeq) ackCommandSeq = cmd.commandSeq
        executingCommand = false
        if (!disposed) {
          reportNow()
        }
      }
    })
  }

  const stopCommandListener = runtime.events.onUIFilterCommand?.(cmd => {
    enqueueCommand(cmd)
  })

  // 首次挂载与路由切换立即上报一次，确保后端尽快收到 stateSynced；
  // 执行 MCP 命令期间由 router.push 触发的中间态不提前 ACK，待命令完成后统一上报。
  const stopRouteWatch = watch(
    () => router.currentRoute.value.path,
    (newPath, oldPath) => {
      if (oldPath !== undefined && newPath !== oldPath && mcpUiDrawerState.kind !== 'none') {
        setMcpUiDrawerState('none')
      }
      if (!executingCommand) reportNow()
    },
    { immediate: true }
  )

  const stopOverlayWatch = watch(
    () => [
      settingsOpen.value,
      settingsTab?.value ?? 'general',
      settingsLibrarySubPage?.value ?? 'root',
      mcpUiDrawerState.kind,
      mcpUiDrawerState.resourceId
    ],
    () => {
      if (!executingCommand) reportNow()
    }
  )

  // 筛选条件变更 120ms 防抖上报
  const stopFilterWatch = watch(
    () => [
      libraryStore.searchQuery,
      libraryStore.filterSource,
      libraryStore.filterIngestionOrigins.join('\0'),
      libraryStore.filterKinds.join('\0'),
      libraryStore.filterAvailability,
      libraryStore.filterTags.join('\0'),
      libraryStore.tagMatchMode,
      libraryStore.excludeTags.join('\0'),
      libraryStore.untaggedOnly,
      libraryStore.selectedFormats.join('\0'),
      libraryStore.aiFilter,
      libraryStore.aiFilter?.resourceIds.length ?? 0,
      libraryStore.aiFilter?.label ?? '',
      libraryStore.useAiOrder,
      libraryStore.sort,
      libraryStore.sortDirection,
      galleryStore.selectedKind,
      galleryStore.searchQuery,
      galleryStore.includeTags.join('\0'),
      galleryStore.tagMatchMode,
      galleryStore.excludeTags.join('\0'),
      galleryStore.untaggedOnly,
      galleryStore.filterSource,
      galleryStore.filterIngestionOrigins.join('\0'),
      galleryStore.selectedFormats.join('\0'),
      galleryStore.aiFilter,
      galleryStore.aiFilter?.resourceIds.length ?? 0,
      galleryStore.aiFilter?.label ?? '',
      galleryStore.useAiOrder,
      galleryStore.sort,
      galleryStore.sortDirection
    ],
    () => {
      scheduleReport()
    }
  )

  onScopeDispose(() => {
    disposed = true
    clearScheduledReport()
    stopCommandListener?.()
    stopRouteWatch()
    stopOverlayWatch()
    stopFilterWatch()
  })

  return {
    reportNow
  }
}
