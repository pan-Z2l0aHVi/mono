import { toast } from '@greypan/web-ui/components/toast'
import { nextTick, onScopeDispose, watch, type Ref } from 'vue'
import type { Router } from 'vue-router'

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

export interface UseMcpUiFilterSyncOptions {
  router: Router
  runtime: LibraryRuntime
  settingsOpen: Ref<boolean>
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

export function useMcpUiFilterSync(options: UseMcpUiFilterSyncOptions) {
  const { router, runtime, settingsOpen, debounceMs = STATE_REPORT_DEBOUNCE_MS } = options
  const libraryStore = useLibraryStore()
  const galleryStore = useGalleryStore()

  let ackWindowGeneration = 0
  let ackCommandSeq = 0
  let reportTimer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  function buildSnapshot(): UIViewStateDTO {
    return {
      windowGeneration: ackWindowGeneration,
      commandSeq: ackCommandSeq,
      activeView: routePathToActiveView(router.currentRoute.value.path),
      library: libraryStateToMcpDTO(libraryStore),
      gallery: galleryStateToMcpDTO(galleryStore),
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
    if (disposed || !runtime.ui?.reportViewState) return
    clearScheduledReport()
    reportTimer = setTimeout(() => {
      reportTimer = null
      reportNow()
    }, debounceMs)
  }

  async function handleCommand(cmd: UIFilterCommandDTO) {
    if (disposed) return
    if (cmd.windowGeneration > 0) ackWindowGeneration = cmd.windowGeneration
    if (cmd.commandSeq > ackCommandSeq) ackCommandSeq = cmd.commandSeq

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
        reportNow()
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
        reportNow()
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
      reportNow()
      toast.info('已由 Agent 清空筛选条件', { position: 'top-center' })
    }
  }

  const stopCommandListener = runtime.events.onUIFilterCommand?.(cmd => {
    void handleCommand(cmd)
  })

  // 首次挂载与路由切换立即上报一次，确保后端尽快收到 stateSynced
  const stopRouteWatch = watch(
    () => router.currentRoute.value.path,
    () => {
      reportNow()
    },
    { immediate: true }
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
    stopFilterWatch()
  })

  return {
    reportNow
  }
}
