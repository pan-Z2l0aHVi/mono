<script setup lang="ts">
import type { WebUiEvent, WebUiLayout } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { System } from '@wailsio/runtime'
import { storeToRefs } from 'pinia'
import { computed, defineAsyncComponent, onScopeDispose, ref, watch } from 'vue'
import { RouterView, useRouter } from 'vue-router'

import AppNav from '@/app/components/app-layout/components/app-nav/index.vue'
import RouteProgressBar from '@/app/components/app-layout/components/route-progress-bar/index.vue'
import WindowsTitleBar from '@/app/components/app-layout/components/windows-title-bar/index.vue'
import {
  MENU_ADD_RESOURCE_EVENT,
  MENU_FOCUS_SEARCH_EVENT,
  MENU_IMPORT_FROM_CLIPBOARD_EVENT,
  MENU_IMPORT_FROM_LINK_EVENT
} from '@/composables/menu-actions'
import {
  captureEditMenuState,
  hasEditableFocus,
  insertTextAtFocus,
  readSelectionText
} from '@/composables/plain-text-clipboard'
import { canGoBack, canGoForward } from '@/composables/use-history-nav'
import {
  useMcpUiFilterSync,
  type McpSettingsLibrarySubPage,
  type McpSettingsTab
} from '@/composables/use-mcp-ui-filter-sync'
import { useReplaceResourceHost } from '@/composables/use-replace-resource-host'
import { commitAllPending, hasPendingUndo, undoLatest, type UndoToastScope } from '@/composables/use-undo-toast'
import { queueWindowFileDrop, queueWindowURLDrop } from '@/composables/window-file-drop'
import { localeReady, webUiLayoutAriaLabels } from '@/i18n'
import { createLibraryRuntime } from '@/services/library'
import { onMenuCommand } from '@/services/menu'
import { createMenuStateReporter, createMenuStateRuntime } from '@/services/menu/state'
import { isPrimaryModifier } from '@/services/runtime'
import { useExtensionsStore } from '@/stores/extensions'
import { useLibraryStore } from '@/stores/library'
import { useSettingsStore } from '@/stores/settings'
import { SIDEBAR_COLLAPSED_WIDTH, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH, useUiStore } from '@/stores/ui'

const ReplaceResourceDialog = defineAsyncComponent(
  () => import('@/app/components/app-layout/components/replace-resource-dialog/index.vue')
)
const SettingsDialog = defineAsyncComponent(
  () => import('@/app/components/app-layout/components/settings-dialog/index.vue')
)

const router = useRouter()
const ui = useUiStore()
onScopeDispose(ui.bindViewport())
const { mobile, sidebarCollapsed, sidebarOpen, sidebarWidth, navCollapsed } = storeToRefs(ui)
const extensionsStore = useExtensionsStore()
const libraryStore = useLibraryStore()
const settings = useSettingsStore()
const libraryRuntime = createLibraryRuntime()
const replaceHost = useReplaceResourceHost()

const stopWindowFileDrop = libraryRuntime.events.onFilesDropped(paths => {
  if (!paths.length) return
  queueWindowFileDrop(paths)
  if (router.currentRoute.value.path !== '/library') void router.push('/library')
})
const stopWindowURLDrop = libraryRuntime.events.onURLsDropped(urls => {
  if (!urls.length) return
  queueWindowURLDrop(urls)
  if (router.currentRoute.value.path !== '/library') void router.push('/library')
})
const stopExtensionsEvents = extensionsStore.bindEvents()
void extensionsStore.ensureLoaded()
onScopeDispose(() => {
  stopWindowFileDrop()
  stopWindowURLDrop()
  stopExtensionsEvents()
})

const isMapRoute = computed(() => router.currentRoute.value.path === '/map')
const settingsOpen = ref(false)
const settingsTab = ref<McpSettingsTab>('general')
const settingsLibrarySubPage = ref<McpSettingsLibrarySubPage>('root')
const settingsNavigation = ref<{
  seq: number
  tab: McpSettingsTab
  librarySubPage: McpSettingsLibrarySubPage
} | null>(null)
let settingsNavSeq = 0

function openSettingsManually() {
  if (settingsOpen.value) return
  settingsNavigation.value = null
  settingsTab.value = 'general'
  settingsLibrarySubPage.value = 'root'
  settingsOpen.value = true
}

function navigateSettings(tab: McpSettingsTab, librarySubPage: McpSettingsLibrarySubPage) {
  settingsNavSeq += 1
  settingsTab.value = tab
  settingsLibrarySubPage.value = tab === 'library' ? librarySubPage : 'root'
  settingsNavigation.value = {
    seq: settingsNavSeq,
    tab,
    librarySubPage: settingsLibrarySubPage.value
  }
  settingsOpen.value = true
}

useMcpUiFilterSync({
  router,
  runtime: libraryRuntime,
  settingsOpen,
  settingsTab,
  settingsLibrarySubPage,
  navigateSettings
})
const sidebarMinWidthCss = `${SIDEBAR_MIN_WIDTH}px`
const sidebarMaxWidthCss = `${SIDEBAR_MAX_WIDTH}px`

/* 首次渲染已等过 runtime core 注入（见 main.ts 的启动序），这里读到的平台就是终值。 */
const isMac = System.IsMac()
const isWindows = System.IsWindows()

/** 与 web-ui-layout 的 collapsedWidth 一致：收窄后 aside 的宽度，拖动条与它同宽。 */
const COLLAPSED_SIDEBAR_WIDTH = `${SIDEBAR_COLLAPSED_WIDTH}px`

/*
 * macOS 侧边栏与红绿灯的关系随展开/收起切换：
 * - 展开态（含移动端 Drawer）：侧边栏卡片使用默认 8px 悬浮顶边距，高度贴顶以容纳左上角红绿灯，
 *   导航项通过 AppNav 的 trafficLightInset 在红绿灯下方起始；
 * - 桌面收起态（60px 宽，放不下红绿灯）：侧边栏卡片顶部留出 40px 间隙以绕开红绿灯。
 */
const macCollapsedSidebarGap = computed(() => isMac && sidebarCollapsed.value && !mobile.value)
const macExpandedTrafficLightInset = computed(() => isMac && !navCollapsed.value)

function updateSidebarCollapsed(event: WebUiEvent<WebUiLayout, 'sidebar-collapsed-change'>) {
  ui.setSidebarCollapsed(event.detail.collapsed)
}

function updateSidebarOpen(event: WebUiEvent<WebUiLayout, 'sidebar-open-change'>) {
  ui.setSidebarOpen(event.detail.open)
}

function updateSidebarWidth(event: WebUiEvent<WebUiLayout, 'sidebar-width-change'>) {
  ui.setSidebarWidth(event.detail.width)
}

/*
 * 菜单命令在这里分发而不是在页面里：菜单是应用级的，页面会被切走。
 * 落在资源库页上的动作跨页面时先切过去，由页面自己订阅事件执行——壳层不复制页面的
 * 领域逻辑。后退/前进与剪贴板动作在壳层就地完成。
 */
const stopMenuCommands = onMenuCommand({
  addResource() {
    void openLibraryThen(() => dispatchMenuAction(MENU_ADD_RESOURCE_EVENT))
  },
  importFromClipboard() {
    void openLibraryThen(() => dispatchMenuAction(MENU_IMPORT_FROM_CLIPBOARD_EVENT))
  },
  importFromLink() {
    void openLibraryThen(() => dispatchMenuAction(MENU_IMPORT_FROM_LINK_EVENT))
  },
  toggleSidebar: ui.toggleSidebar,
  toggleFilterBar() {
    if (router.currentRoute.value.path === '/gallery') {
      ui.toggleGalleryFilterOpen()
      return
    }
    void openLibraryThen(() => ui.toggleLibraryFilterOpen())
  },
  focusSearch() {
    void openLibraryThen(() => dispatchMenuAction(MENU_FOCUS_SEARCH_EVENT))
  },
  navigateBack() {
    if (canGoBack.value) router.back()
  },
  navigateForward() {
    if (canGoForward.value) router.forward()
  },
  openSettings() {
    openSettingsManually()
  },
  openExtensions() {
    if (router.currentRoute.value.path !== '/extensions') void router.push('/extensions')
  },
  openDocumentation() {
    void libraryRuntime.system.openExternal(DOCUMENTATION_URL).catch(() => toast.warning('无法打开文档链接'))
  },
  copyAsPlainText() {
    void copySelectionAsPlainText()
  },
  pasteAsPlainText() {
    void pasteClipboardAsPlainText()
  }
})
onScopeDispose(stopMenuCommands)

/*
 * 纯文本剪贴板。
 *
 * 选区为空时「复制为纯文本」什么都不写：往剪贴板写空串会把用户已有的内容清掉，
 * 那是比「没复制成功」更坏的失败。前端取选区（WebView 内的选区 Go 看不到），
 * 写入走 Go，避开 navigator.clipboard 在 Wails WebView 里的权限限制。
 */
async function copySelectionAsPlainText() {
  const selection = readSelectionText()
  // 只拿 trim 后的结果判空：写入的必须是用户选中的原文，缩进与首尾空白都属于选区内容。
  if (!selection.trim()) {
    toast.warning('没有可复制的选中文本')
    return
  }
  try {
    await libraryRuntime.system.writeClipboardText(selection)
  } catch {
    toast.warning('无法写入剪贴板，请重试')
  }
}

async function pasteClipboardAsPlainText() {
  if (!hasEditableFocus()) {
    toast.warning('请先把光标放到可输入的位置')
    return
  }
  try {
    const text = await libraryRuntime.system.readClipboardText()
    if (!text) {
      toast.warning('剪贴板中没有文本')
      return
    }
    if (!insertTextAtFocus(text)) toast.warning('当前输入位置无法插入文本')
  } catch {
    toast.warning('无法读取剪贴板，请重试')
  }
}

function dispatchMenuAction(eventName: string) {
  document.dispatchEvent(new CustomEvent(eventName))
}

/*
 * 菜单可用性上报：资源库页命令只在资源库页可用，后退/前进取决于历史栈。
 *
 * 菜单形状在 Go，判据在 Vue，所以由壳层把差集推上去；reporter 自己去重，
 * 避免同一集合在路由与历史的连续变化中反复重建菜单。首次上报放在挂载后：
 * 页面懒加载之前的历史栈此时已经由 installHistoryNav 记录过。
 */
const syncMenuState = createMenuStateReporter(disabled => createMenuStateRuntime().reportDisabled(disabled))
const initialEditState = captureEditMenuState()
const hasNonEmptySelection = ref(initialEditState.hasNonEmptySelection)
const editableFocusActive = ref(initialEditState.hasEditableFocus)
const hasBlockingModal = computed(() => settingsOpen.value || replaceHost.open.value)

let editMenuDisposed = false
function refreshEditMenuFlags() {
  if (editMenuDisposed) return
  const next = captureEditMenuState()
  if (hasNonEmptySelection.value !== next.hasNonEmptySelection) {
    hasNonEmptySelection.value = next.hasNonEmptySelection
  }
  if (editableFocusActive.value !== next.hasEditableFocus) {
    editableFocusActive.value = next.hasEditableFocus
  }
}

function handleEditFocusOut() {
  queueMicrotask(refreshEditMenuFlags)
}

function handleGlobalUndoKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.shiftKey || !isPrimaryModifier(event) || event.key.toLowerCase() !== 'z') {
    return
  }
  if (hasEditableFocus()) return
  let allowedScopes: readonly UndoToastScope[] | null = null
  if (!hasBlockingModal.value) {
    allowedScopes = ['global', 'settings-exclusions']
  } else if (settingsOpen.value && !replaceHost.open.value) {
    allowedScopes = ['settings-exclusions']
  }
  if (!allowedScopes || !hasPendingUndo(allowedScopes)) return
  event.preventDefault()
  undoLatest(allowedScopes)
}

function handleWindowUnload() {
  commitAllPending()
}

document.addEventListener('selectionchange', refreshEditMenuFlags)
document.addEventListener('focusin', refreshEditMenuFlags)
document.addEventListener('focusout', handleEditFocusOut)
document.addEventListener('select', refreshEditMenuFlags, { capture: true })
document.addEventListener('keyup', refreshEditMenuFlags, { capture: true })
document.addEventListener('mouseup', refreshEditMenuFlags, { capture: true })
window.addEventListener('keydown', handleGlobalUndoKeydown)
window.addEventListener('beforeunload', handleWindowUnload)
window.addEventListener('pagehide', handleWindowUnload)
onScopeDispose(() => {
  editMenuDisposed = true
  document.removeEventListener('selectionchange', refreshEditMenuFlags)
  document.removeEventListener('focusin', refreshEditMenuFlags)
  document.removeEventListener('focusout', handleEditFocusOut)
  document.removeEventListener('select', refreshEditMenuFlags, { capture: true })
  document.removeEventListener('keyup', refreshEditMenuFlags, { capture: true })
  document.removeEventListener('mouseup', refreshEditMenuFlags, { capture: true })
  window.removeEventListener('keydown', handleGlobalUndoKeydown)
  window.removeEventListener('beforeunload', handleWindowUnload)
  window.removeEventListener('pagehide', handleWindowUnload)
})

onScopeDispose(
  watch(
    () =>
      [
        router.currentRoute.value.path,
        canGoBack.value,
        canGoForward.value,
        hasNonEmptySelection.value,
        editableFocusActive.value,
        settingsOpen.value,
        hasBlockingModal.value
      ] as const,
    ([path, back, forward, selection, editable, settingsVisible, blocking]) => {
      // 上报失败只让菜单短暂停在旧状态：不打断界面，下一次状态变化会再报一次。
      // 错误不能再往里吞——reporter 靠 reject 判断这次没生效，才不会把失败记成已同步。
      syncMenuState({
        path,
        canGoBack: back,
        canGoForward: forward,
        hasNonEmptySelection: selection,
        hasEditableFocus: editable,
        settingsOpen: settingsVisible,
        hasBlockingModal: blocking
      }).catch(() => {})
    },
    { immediate: true }
  )
)

/**
 * 切到资源库页再执行页面域动作。
 *
 * 已经是资源库页时同一帧就执行；否则等路由落定。筛选栏展开态归 `useUiStore`
 * 直接命令，其余页面域动作仍走事件派发，避免壳层感知页面内部对话框或搜索栏实现。
 */
async function openLibraryThen(run: () => void) {
  if (router.currentRoute.value.path !== '/library') await router.push('/library')
  run()
}

/** 与 Go 侧 native/menu 的 Help 菜单一致。 */
const DOCUMENTATION_URL = 'https://github.com/pan-Z2l0aHVi/mono/tree/main/apps/interweave'

/*
 * 启动期一次性警告（设置文件损坏、字段被修正等）随首次快照到达。必须等 settings.load
 * 落定后再取：load 是异步的，挂载时就 takeWarnings 读到的是占位快照里的空数组，真正的
 * 警告会在 applySnapshot 时被一起换掉、永远没人提示。
 */
let warningsTaken = false
watch(
  () => settings.loaded && localeReady.value,
  ready => {
    if (!ready || warningsTaken) return
    warningsTaken = true
    const warnings = settings.takeWarnings()
    // 首参进 heading（单行、nowrap + ellipsis），逐条明细必须走 message 才能换行展示。
    if (warnings.length > 0) toast.warning('设置已回退到默认值', { message: warnings.join('\n') })
  },
  { immediate: true }
)

/*
 * 设置读写失败要让用户看见：各 setter 都是 void 调用，失败只落在 store.error 上，
 * 不集中提示就只剩「控件静默回滚」。提示一次后清空，下一次失败会再次触发。
 */
watch(
  () => [settings.error, localeReady.value] as const,
  ([, ready]) => {
    if (!ready) return
    const error = settings.takeError()
    if (error) toast.error(error)
  },
  { immediate: true }
)
</script>

<template>
  <RouteProgressBar />
  <WindowsTitleBar v-if="isWindows" :mobile="mobile" />
  <!--
    shell 在这里，页面在 RouterView 里：web-ui-layout 与 AppNav 挂在 RouterView 之外，
    切路由只换默认 slot 的内容，不重建 sidebar。页面若要占 header slot，让自己的根节点带
    `slot="header"`（LibraryPage 就是这么做的），不需要自己再渲染一套 layout。

    工具条行的首行内边距是 12px，移动端那个浮动开关的 top token 跟着对齐，否则它与行内
    控件差 4px。左偏移别按平台各写一条：macOS 的窗口左上角是红绿灯，开关要右移到 96px 才
    不压在灯上，其余平台与行首内边距对齐用 12px——两条同时存在就只能靠样式表顺序决胜。
  -->
  <web-ui-layout
    .ariaLabels="webUiLayoutAriaLabels()"
    .headerGlow="!isMapRoute"
    .sidebarOverlay="isMapRoute"
    :collapsedWidth="COLLAPSED_SIDEBAR_WIDTH"
    sidebar-collapsible
    sidebarResizable
    :sidebarMinWidth="sidebarMinWidthCss"
    :sidebarMaxWidth="sidebarMaxWidthCss"
    mobile-header-full-width
    class="overflow-x-clip text-(--wui-color-text) bg-(--wui-color-page) mobile:[--wui-layout-mobile-toggle-top:12px] mobile:[--wui-layout-sidebar-content-padding:8px_20px_8px_8px] mobile:[--wui-layout-sidebar-radius:calc(18px_+_8px)]"
    :class="{
      'min-h-dvh': !isWindows,
      'min-h-[calc(100dvh-36px)] [--wui-layout-viewport-height:calc(100dvh_-_36px)] [--wui-layout-sticky-top:36px]':
        isWindows,
      '[--wui-layout-sidebar-padding-top:40px]': macCollapsedSidebarGap,
      'mobile:[--wui-layout-mobile-toggle-left:96px]': isMac,
      'mobile:[--wui-layout-mobile-toggle-left:12px]': !isMac
    }"
    :mobile="mobile"
    :sidebarCollapsed="sidebarCollapsed"
    :sidebarOpen="sidebarOpen"
    :sidebarWidth="sidebarWidth"
    @sidebar-collapsed-change="updateSidebarCollapsed"
    @sidebar-open-change="updateSidebarOpen"
    @sidebar-width-change="updateSidebarWidth"
  >
    <AppNav
      slot="sidebar"
      :collapsed="navCollapsed"
      :mobile="mobile"
      :traffic-light-inset="macExpandedTrafficLightInset"
      @navigate="ui.closeSidebar"
      @open-settings="openSettingsManually"
    />

    <RouterView v-slot="{ Component, route: currentRoute }">
      <KeepAlive>
        <component :is="Component" v-if="currentRoute.meta.keepAlive" :key="currentRoute.path" />
      </KeepAlive>
      <component :is="Component" v-if="!currentRoute.meta.keepAlive" :key="currentRoute.path" />
    </RouterView>
  </web-ui-layout>

  <!--
    macOS 上窗口左上角那条 40px 高的区域覆盖红绿灯所在带子（展开态落在侧边栏卡片顶部安全区，
    收起态对应 `--wui-layout-sidebar-padding-top` 的 40px 顶部间隙），web-ui-layout 的 shadow 里
    没有可挂载的元素，这里用一层透明覆盖把它声明成窗口拖动区：在任何页面都能拖窗口，与被拖动的
    header 相邻。宽度跟随 aside；不覆盖内容区，也放行红绿灯（那是原生 button，不在 web 层）。
  -->
  <div
    v-if="isMac && !mobile"
    data-window-drag
    aria-hidden="true"
    class="fixed top-0 left-0 z-[600] h-10 select-none"
    :style="{ width: sidebarCollapsed ? COLLAPSED_SIDEBAR_WIDTH : sidebarWidth }"
  />

  <!--
    dialog 是应用壳级 overlay，不是侧边栏的子节点：挂在 AppNav 内部会在 ≤640px 时随 aside 一起
    被 display:none 带走。放在 web-ui-layout 的同级位置，既躲开了那条规则，也让原生 dialog
    提升进 top layer 后不被侧边栏的 overflow 与任何祖先 transform 困住。
  -->
  <SettingsDialog
    :open="settingsOpen"
    :navigation="settingsNavigation"
    @update:open="settingsOpen = $event"
    @update:tab="settingsTab = $event"
    @update:library-sub-page="settingsLibrarySubPage = $event"
  />
  <ReplaceResourceDialog
    :open="replaceHost.open.value"
    :resource="replaceHost.target.value?.resource ?? null"
    :source="replaceHost.target.value?.source ?? null"
    :busy="replaceHost.busy.value"
    :conflicts="replaceHost.conflicts.value"
    :initial-target-type="replaceHost.initialState.value?.targetType"
    :initial-location="replaceHost.initialState.value?.location"
    :choose-file-path="replaceHost.chooseFilePath"
    :read-clipboard-text="replaceHost.readClipboardText"
    :preview-lease="replaceHost.previewLease"
    :all-tag-names="libraryStore.allTagNames"
    :tag-colors="libraryStore.tagColors"
    @update:open="value => !value && replaceHost.closeReplaceResource()"
    @submit="replaceHost.submitReplace"
    @clear-conflicts="replaceHost.clearReplaceResourceConflicts"
  />
</template>
