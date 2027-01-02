<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { fluentArrowReset20Filled } from '@greypan/icons/fluent'
import {
  lucideArrowLeft,
  lucideChevronRight,
  lucideFolderSync,
  lucidePuzzle,
  lucideRefreshCw,
  lucideRss
} from '@greypan/icons/lucide'
import type {
  WebUiDialog,
  WebUiEvent,
  WebUiInputNumber,
  WebUiSegmented,
  WebUiSelect,
  WebUiSlider,
  WebUiSwitch
} from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { OverlayScrollbarsComponent, type OverlayScrollbarsComponentRef } from 'overlayscrollbars-vue'
import { storeToRefs } from 'pinia'
import { computed, onScopeDispose, reactive, ref, shallowRef, watch } from 'vue'

import RssSubscriptionsSettings from '@/app/components/app-layout/components/settings-dialog/components/rss-subscriptions-settings/index.vue'
import SyncFoldersSettings from '@/app/components/app-layout/components/settings-dialog/components/sync-folders-settings/index.vue'
import CopyIconButton from '@/components/copy-icon-button/index.vue'
import ExtensionSlot from '@/components/extension-slot/index.vue'
import HelpTooltip from '@/components/help-tooltip/index.vue'
import { useCopiedState } from '@/composables/use-copied-state'
import { currentLocale, webUiCloseLabel } from '@/i18n'
import {
  createExtensionsRuntime,
  EXTENSION_THEME_TOKENS,
  resolveExtensionLogoUrl,
  resolveExtensionManifestText,
  type ExtensionHost,
  type ExtensionState
} from '@/services/extensions'
import { createLibraryRuntime } from '@/services/library'
import { PLACEHOLDER_SNAPSHOT } from '@/services/settings'
import { useExtensionsStore } from '@/stores/extensions'
import {
  onAccentFor,
  useSettingsStore,
  type LocalePreference,
  type SettingsResetSection,
  type ThemeAppearance
} from '@/stores/settings'

type SettingsTab = 'general' | 'appearance' | 'library'
type LibrarySubPage = 'root' | 'sync' | 'rss' | 'extension'

const props = withDefaults(
  defineProps<{
    open: boolean
    tab?: SettingsTab
    librarySubPage?: LibrarySubPage
    libraryExtensionId?: string
  }>(),
  {
    tab: 'general',
    librarySubPage: 'root',
    libraryExtensionId: ''
  }
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  'update:tab': [value: SettingsTab]
  'update:librarySubPage': [value: LibrarySubPage]
  'update:libraryExtensionId': [value: string]
}>()

const settings = useSettingsStore()
const extensionsStore = useExtensionsStore()
const extensionsRuntime = createExtensionsRuntime()
const libraryRuntime = createLibraryRuntime()
const failedExtensionLogos = reactive<Record<string, boolean>>({})
const {
  locale,
  appearance,
  accent,
  reducedMotion,
  videoThumbnailRandomFrame,
  minimizeToTrayOnClose,
  autoLaunch,
  autoCheckUpdates,
  mcpEnabled,
  mcpPort,
  mcpStatus,
  presets,
  zoom,
  uiFontSize,
  codeFontSize,
  zoomPresets
} = storeToRefs(settings)
const settingsGroupClass = 'mb-3 overflow-hidden rounded-[18px] bg-(--wui-color-surface) last:mb-0'
const settingsCaptionClass = 'mx-3.5 mt-3 mb-1.5 text-xs text-(--wui-color-text-secondary) first:mt-1'
const settingsRowDividerClass =
  "not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--interweave-divider)"
const settingsCollapseRowDividerClass =
  "before:content-[''] before:absolute before:top-0 before:inset-x-4 before:h-px before:bg-(--interweave-divider)"
const settingsRowClass = `relative box-border flex min-h-10 items-center justify-between gap-4 px-4 py-1 ${settingsRowDividerClass}`
const settingsResetButtonClass =
  'mb-3 self-start [--wui-button-px:14px] [--wui-button-color:var(--wui-color-text-secondary)] last:mb-0'

const activeTab = computed<SettingsTab>(() => props.tab)
const currentLibrarySubPage = computed<LibrarySubPage>(() =>
  activeTab.value === 'library' ? props.librarySubPage : 'root'
)
const isLibrarySubpage = computed(() => activeTab.value === 'library' && currentLibrarySubPage.value !== 'root')

const librarySettingsExtensions = computed<ExtensionState[]>(() =>
  extensionsStore.items.filter(
    ext => ext.installed && ext.enabled && ext.manifest.frontend?.settings?.section === 'library'
  )
)

const activeSettingsExtension = computed<ExtensionState | null>(() => {
  if (currentLibrarySubPage.value !== 'extension' || !props.libraryExtensionId) return null
  return librarySettingsExtensions.value.find(ext => ext.manifest.id === props.libraryExtensionId) ?? null
})

const activeSettingsExtensionText = computed(() => {
  const ext = activeSettingsExtension.value
  if (!ext) return { name: '', summary: '', description: '' }
  return resolveExtensionManifestText(ext.manifest, currentLocale.value)
})

function extensionEntryLogoUrl(ext: ExtensionState): string | null {
  if (failedExtensionLogos[ext.manifest.id]) return null
  return resolveExtensionLogoUrl(ext.manifest.id, ext.manifest.logo, extensionsStore.assetVersionMap[ext.manifest.id])
}

function extensionEntryText(ext: ExtensionState) {
  return resolveExtensionManifestText(ext.manifest, currentLocale.value)
}

function openExtensionSettingsSubPage(extensionId: string) {
  emit('update:libraryExtensionId', extensionId)
  emit('update:librarySubPage', 'extension')
}

function confirmExtensionAction(options: { title: string; message: string }): Promise<boolean> {
  if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
    return Promise.resolve(window.confirm(`${options.title}\n\n${options.message}`))
  }
  return Promise.resolve(true)
}

const settingsExtAbortController = shallowRef(new AbortController())

function resetSettingsExtAbortController() {
  settingsExtAbortController.value.abort()
  settingsExtAbortController.value = new AbortController()
}

watch(
  [
    () => props.open,
    currentLibrarySubPage,
    () => props.libraryExtensionId,
    () => activeSettingsExtension.value?.manifest.id ?? ''
  ] as const,
  ([open, subPage, _extId, activeExtId]) => {
    resetSettingsExtAbortController()
    if (open && subPage === 'extension' && !activeExtId) {
      emit('update:libraryExtensionId', '')
      emit('update:librarySubPage', 'root')
    }
  }
)

onScopeDispose(() => {
  settingsExtAbortController.value.abort()
})

const settingsExtensionHost = computed<ExtensionHost | null>(() => {
  const ext = activeSettingsExtension.value
  if (!ext) return null
  const extId = ext.manifest.id
  const hasCustomAccent = Boolean(accent.value && accent.value !== PLACEHOLDER_SNAPSHOT.accent)
  const customAccent = hasCustomAccent ? accent.value : ''
  const customOnAccent = hasCustomAccent ? onAccentFor(accent.value, presets.value) : ''
  const signal = settingsExtAbortController.value.signal
  return {
    context: {
      slot: 'settings',
      locale: currentLocale.value
    },
    fs: {
      readText: () => Promise.reject(new Error('fs.readText is not available in settings slot')),
      writeText: () => Promise.reject(new Error('fs.writeText is not available in settings slot'))
    },
    ui: {
      toast(message, type = 'info') {
        if (type === 'success') toast.success(message)
        else if (type === 'error') toast.error(message)
        else toast.info(message)
      },
      confirm: confirmExtensionAction,
      theme: {
        appearance: appearance.value,
        accent: customAccent,
        onAccent: customOnAccent,
        reducedMotion: Boolean(reducedMotion.value),
        tokens: EXTENSION_THEME_TOKENS
      }
    },
    invoke: (action, payload) => extensionsRuntime.invoke(extId, action, payload),
    onEvent: handler => extensionsStore.subscribeCustomEvent(extId, handler),
    setDirty(dirty) {
      if (activeSettingsExtension.value?.manifest.id !== extId || signal.aborted) return
      extensionsStore.markExtensionDirty(extId, Boolean(dirty))
    },
    signal
  }
})

/** MCP 端口数字输入的编辑值；持久化与合法性校验统一归 Go，提交后回落到真实值。 */
const mcpPortDraft = ref<number>(mcpPort.value)
const { isCopied: isMCPEndpointCopied, markCopied: markMCPEndpointCopied, reset: clearCopyTimer } = useCopiedState(2000)
const mcpEndpointCopied = computed(() => isMCPEndpointCopied('mcp-endpoint'))
const mcpRetrying = ref(false)
let portCommitTimer: ReturnType<typeof setTimeout> | null = null

function clearPortCommitTimer() {
  if (portCommitTimer !== null) {
    clearTimeout(portCommitTimer)
    portCommitTimer = null
  }
}

const scrollbarsRef = ref<OverlayScrollbarsComponentRef | null>(null)
const scrollContentRef = ref<HTMLElement | null>(null)

// web-ui-collapse 展开/收起发生在 Shadow DOM 内，OverlayScrollbars 默认的 light DOM 观察不会触发
// 高度重算；监听内容容器尺寸变化并强制更新滚动实例，保证动态展开 MCP 后即时可滚。
watch(
  scrollContentRef,
  (el, _prev, onCleanup) => {
    if (!el || typeof ResizeObserver === 'undefined') return
    let rafId: number | null = null
    const observer = new ResizeObserver(() => {
      if (rafId !== null) return
      rafId = requestAnimationFrame(() => {
        rafId = null
        scrollbarsRef.value?.osInstance()?.update(true)
      })
    })
    observer.observe(el)
    onCleanup(() => {
      observer.disconnect()
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
    })
  },
  { flush: 'post' }
)

onScopeDispose(() => {
  clearPortCommitTimer()
})

watch(mcpPort, port => {
  mcpPortDraft.value = port
})

watch(
  () => props.open,
  open => {
    if (open) {
      mcpPortDraft.value = mcpPort.value
      void settings.loadMCPStatus()
    } else {
      clearCopyTimer()
      clearPortCommitTimer()
    }
  }
)

const LOCALE_OPTIONS = computed((): readonly { value: LocalePreference; label: string }[] => [
  { value: 'system', label: '系统默认' },
  { value: 'zh-CN', label: '简体中文' },
  { value: 'en', label: 'English' }
])

const THEME_APPEARANCES = computed((): readonly { value: ThemeAppearance; label: string }[] => [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' }
])

const TABS = computed((): readonly { value: SettingsTab; label: string }[] => [
  { value: 'general', label: '常规' },
  { value: 'appearance', label: '外观' },
  { value: 'library', label: '资源库' }
])

/** 始终展示 127.0.0.1 地址，避免客户端把 localhost 解析为 IPv6 ::1 导致连接失败（ADR-0009）。 */
const mcpEndpointUrl = computed(() => {
  if (mcpStatus.value.state !== 'running' || !mcpStatus.value.listenAddr) return ''
  return `http://${mcpStatus.value.listenAddr}/mcp`
})

const mcpStatusLabel = computed(() => {
  if (mcpStatus.value.state === 'running') {
    return mcpStatus.value.lastError ? '运行中（端口切换失败）' : '运行中'
  }
  if (mcpStatus.value.state === 'error') return '启动失败'
  return '已停止'
})

const mcpStatusDotClass = computed(() => {
  if (mcpStatus.value.state === 'running') {
    return mcpStatus.value.lastError ? 'bg-(--wui-color-warning)' : 'bg-(--wui-color-success)'
  }
  if (mcpStatus.value.state === 'error') return 'bg-(--wui-color-danger)'
  return 'bg-(--wui-color-text-tertiary)'
})

function isLocalePreference(value: string): value is LocalePreference {
  return value === 'system' || value === 'zh-CN' || value === 'en'
}

function isSettingsTab(value: string): value is SettingsTab {
  return value === 'general' || value === 'appearance' || value === 'library'
}

function isThemeAppearance(value: string): value is ThemeAppearance {
  return value === 'light' || value === 'dark' || value === 'system'
}

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  emit('update:open', event.detail.open)
}

/*
 * web-ui-segmented 是纯受控组件：直接设 value 不派发事件，只有用户点中某个 trigger 才走
 * group controller 派一次 change。所以这两条路径都是「监听事件 → 读回新值 → 回写」，
 * 组件内部状态一概不碰。
 */
function handleTabChange(event: WebUiEvent<WebUiSegmented, 'change'>) {
  const next = event.currentTarget.value
  if (!isSettingsTab(next) || next === activeTab.value) return
  emit('update:tab', next)
  emit('update:librarySubPage', 'root')
  emit('update:libraryExtensionId', '')
}

/**
 * 已激活的 segmented trigger 再次激活时不会派发 change（组件只在值变化时派发），
 * 在 trigger 自身上监听 click 与 Enter/Space，补上「再点一次资源库 Tab 回到资源库列表」。
 */
function handleTabTriggerActivate(tab: SettingsTab) {
  if (tab === 'library' && activeTab.value === 'library' && currentLibrarySubPage.value !== 'root') {
    emit('update:librarySubPage', 'root')
    emit('update:libraryExtensionId', '')
  }
}

function handleTabTriggerKeydown(tab: SettingsTab, event: KeyboardEvent) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  handleTabTriggerActivate(tab)
}

function handleLocaleChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  const next = event.currentTarget.value
  if (isLocalePreference(next)) void settings.setLocale(next)
}

function handleAppearanceChange(event: WebUiEvent<WebUiSegmented, 'change'>) {
  const next = event.currentTarget.value
  if (isThemeAppearance(next)) void settings.setAppearance(next)
}

function handleReducedMotionChange(event: Event) {
  void settings.setReducedMotion((event.currentTarget as WebUiSwitch).checked)
}

function handleVideoThumbnailRandomFrameChange(event: Event) {
  void settings.setVideoThumbnailRandomFrame((event.currentTarget as WebUiSwitch).checked)
}

function handleMinimizeToTrayOnCloseChange(event: Event) {
  void settings.setMinimizeToTrayOnClose((event.currentTarget as WebUiSwitch).checked)
}

function handleAutoLaunchChange(event: Event) {
  void settings.setAutoLaunch((event.currentTarget as WebUiSwitch).checked)
}

function handleAutoCheckUpdatesChange(event: Event) {
  void settings.setAutoCheckUpdates((event.currentTarget as WebUiSwitch).checked)
}

function handleMCPEnabledChange(event: Event) {
  void settings.setMCPEnabled((event.currentTarget as WebUiSwitch).checked)
}

async function commitMCPPort(nextPort: number) {
  clearPortCommitTimer()
  if (!Number.isInteger(nextPort) || nextPort === mcpPort.value) {
    mcpPortDraft.value = mcpPort.value
    return
  }
  mcpPortDraft.value = nextPort
  await settings.setMCPPort(nextPort)
  mcpPortDraft.value = mcpPort.value
}

function handleMCPPortInput(event: Event) {
  const target = event.currentTarget as WebUiInputNumber
  mcpPortDraft.value = target.value
  // 步进按钮（-/+）只派发 input 不派发 change，且事件源是宿主而非内部 <input>；
  // 防抖提交避免连续点步进按钮时反复重启监听。
  if (event.composedPath()[0] === target) {
    clearPortCommitTimer()
    portCommitTimer = setTimeout(() => {
      portCommitTimer = null
      void commitMCPPort(target.value)
    }, 250)
  }
}

function handleMCPPortChange(event: Event) {
  void commitMCPPort((event.currentTarget as WebUiInputNumber).value)
}

function handleResetSection(section: SettingsResetSection) {
  void settings.resetSettings([section])
}

function copyMCPEndpoint() {
  const url = mcpEndpointUrl.value
  if (!url) return
  markMCPEndpointCopied('mcp-endpoint')
  void libraryRuntime.system.writeClipboardText(url).catch(() => {
    clearCopyTimer()
    toast.warning('无法写入剪贴板，请重试')
  })
}

async function handleRetryMCP() {
  if (mcpRetrying.value) return
  mcpRetrying.value = true
  try {
    await settings.retryMCP()
  } finally {
    mcpRetrying.value = false
  }
}

function pickAccent(value: string) {
  void settings.setAccent(value)
}

/*
 * slider 的 min / max / step 由 Go 下发的档位推导，前端不另写一份 90–120 的契约。
 * 刻度文案就是档位名，所以刻度下只展示文字，不出现百分比数字。
 */
const zoomMin = computed(() => zoomPresets.value[0]?.value ?? 100)
const zoomMax = computed(() => zoomPresets.value.at(-1)?.value ?? zoomMin.value)
const zoomStep = computed(() => (zoomPresets.value[1]?.value ?? zoomMin.value) - zoomMin.value)

/** 刻度文案以刻度点中心对齐；两端文案会越出轨道半个字宽，由控件列的左右留白容纳。 */
function zoomTickStyle(value: number): Record<string, string> {
  const percent =
    zoomMax.value === zoomMin.value ? 0 : ((value - zoomMin.value) / (zoomMax.value - zoomMin.value)) * 100
  return { left: `${percent}%`, transform: 'translateX(-50%)' }
}

function handleZoomChange(event: WebUiEvent<WebUiSlider, 'change'>) {
  void settings.setZoom(event.currentTarget.value)
}

function handleUIFontSizeInput(event: WebUiEvent<WebUiInputNumber, 'input'>) {
  const next = Number(event.currentTarget.value)
  if (Number.isInteger(next) && next >= 12 && next <= 18 && next !== uiFontSize.value) {
    void settings.setUIFontSize(next)
  }
}

function handleUIFontSizeChange(event: WebUiEvent<WebUiInputNumber, 'change'>) {
  const next = Number(event.currentTarget.value)
  if (Number.isFinite(next)) void settings.setUIFontSize(Math.round(Math.min(18, Math.max(12, next))))
}

function handleCodeFontSizeInput(event: WebUiEvent<WebUiInputNumber, 'input'>) {
  const next = Number(event.currentTarget.value)
  if (Number.isInteger(next) && next >= 12 && next <= 18 && next !== codeFontSize.value) {
    void settings.setCodeFontSize(next)
  }
}

function handleCodeFontSizeChange(event: WebUiEvent<WebUiInputNumber, 'change'>) {
  const next = Number(event.currentTarget.value)
  if (Number.isFinite(next)) void settings.setCodeFontSize(Math.round(Math.min(18, Math.max(12, next))))
}
</script>

<template>
  <!--
    controlled：open 的唯一真相在宿主。Escape 与 backdrop 点击因此只派发关闭请求，由宿主回写 open
    才走退出动画——否则组件自行改 open，而 Vue 侧的 vdom 仍认为它是 true，两边就此分叉。

    挂载点是 AppLayout 里 web-ui-layout 的同级节点，不进它的 light DOM：未分配到任何 slot
    的 light 子节点在 shadow DOM 宿主下没有盒子，放进去反而不会渲染。侧边栏（含 ≤640px
    的 drawer）是 web-ui-layout 内部的子树，原生 dialog 提升进 top layer 后不受其 overflow、
    transform 与 aside 的 display:none 影响。

    closable：关闭 button 由组件渲染（绝对定位到卡片右上角的 26px icon button，偏移 20/20）。宿主不另画
    一条关闭入口——自绘那枚还得自己跟窄屏挤不挤、icon 尺寸对齐，整套几何归组件，宿主只留标题文字。
  -->
  <web-ui-dialog
    :open="open"
    controlled
    closable
    data-settings-dialog
    .ariaDialogLabel="'设置'"
    .ariaCloseLabel="webUiCloseLabel()"
    class="[--wui-dialog-width:min(90vw,480px)] [--wui-dialog-padding-top:20px] [--wui-dialog-padding-bottom:14px] [--wui-dialog-desc-focus-padding:6px] [--wui-dialog-desc-gap:6px] [--wui-dialog-max-height:max(0px,calc(min(90vh,520px)_-_114px))]"
    @open-change="handleOpenChange"
  >
    <div slot="header" data-settings-dialog-header class="flex h-7 min-h-7 min-w-0 flex-1 items-center gap-1">
      <web-ui-button
        v-if="isLibrarySubpage"
        variant="ghost"
        size="28"
        data-settings-library-back
        aria-label="返回上级"
        @click="
          () => {
            emit('update:librarySubPage', 'root')
            emit('update:libraryExtensionId', '')
          }
        "
      >
        <web-ui-icon slot="prefix" :icon="lucideArrowLeft" :size="16" />
        返回上级
      </web-ui-button>
      <h2
        v-else
        key="root"
        data-settings-dialog-title
        class="m-0 font-semibold text-(--wui-color-text) animate-dialog-title-in motion-reduce:animate-none"
      >
        设置
      </h2>
    </div>

    <div class="flex h-(--wui-dialog-max-height) min-h-0 min-w-0 flex-col gap-3">
      <web-ui-segmented full class="shrink-0" :value="activeTab" aria-label="设置分区" @change="handleTabChange">
        <web-ui-segmented-trigger
          v-for="tab in TABS"
          :key="tab.value"
          :value="tab.value"
          @click="handleTabTriggerActivate(tab.value)"
          @keydown="handleTabTriggerKeydown(tab.value, $event)"
        >
          {{ tab.label }}
        </web-ui-segmented-trigger>
      </web-ui-segmented>

      <OverlayScrollbarsComponent
        ref="scrollbarsRef"
        :options="appScrollbarsOptions"
        class="-mx-1.5 min-h-0 min-w-0 flex-1 overflow-y-auto [--app-scrollbar-padding-axis:12px]"
      >
        <!-- w-0 min-w-full：占位宽归零，避免英文长文案的 max-content 撑宽 dialog 的隐式网格列。 -->
        <div
          ref="scrollContentRef"
          :class="['flex w-0 min-w-full flex-col p-1.5 pb-0', isLibrarySubpage ? 'h-full' : 'min-h-full']"
        >
          <!-- 通用：「语言」放在首位，其下为托盘行为与可折叠的本地 MCP 服务配置。 -->
          <div v-if="activeTab === 'general'" class="flex flex-col">
            <p :class="settingsCaptionClass">通用</p>
            <div :class="settingsGroupClass">
              <div data-settings-card-row :class="settingsRowClass">
                <span class="text-sm text-(--wui-color-text)">语言</span>
                <web-ui-select
                  portal
                  variant="ghost"
                  align="right"
                  placement="bottom-end"
                  :value="locale"
                  aria-label="语言"
                  class="[--wui-input-width:auto]"
                  @change="handleLocaleChange"
                >
                  <web-ui-option v-for="item in LOCALE_OPTIONS" :key="item.value" :value="item.value">
                    {{ item.label }}
                  </web-ui-option>
                </web-ui-select>
              </div>

              <div data-settings-card-row :class="settingsRowClass">
                <span class="text-sm text-(--wui-color-text)">关闭时最小化到托盘</span>
                <web-ui-switch
                  :checked="minimizeToTrayOnClose"
                  aria-label="关闭时最小化到托盘"
                  @change="handleMinimizeToTrayOnCloseChange"
                />
              </div>

              <div data-settings-card-row :class="settingsRowClass">
                <HelpTooltip
                  content="在 macOS 和 Windows 开机登录后自动启动应用；若已开启「关闭时最小化到托盘」，将以轻量模式在托盘后台启动，不打开主窗口"
                  label="开机自启说明"
                >
                  <span class="text-sm text-(--wui-color-text)">开机自启</span>
                </HelpTooltip>
                <web-ui-switch :checked="autoLaunch" aria-label="开机自启" @change="handleAutoLaunchChange" />
              </div>

              <div data-settings-card-row :class="settingsRowClass">
                <HelpTooltip content="仅在每次启动应用后自动检查是否存在新版本" label="自动检查更新说明">
                  <span class="text-sm text-(--wui-color-text)">自动检查更新</span>
                </HelpTooltip>
                <web-ui-switch
                  :checked="autoCheckUpdates"
                  aria-label="自动检查更新"
                  @change="handleAutoCheckUpdatesChange"
                />
              </div>
            </div>

            <p :class="settingsCaptionClass">MCP 服务</p>
            <div :class="settingsGroupClass">
              <div data-settings-card-row :class="settingsRowClass">
                <HelpTooltip
                  content="允许外部 AI 客户端通过本地 MCP 协议连接本 APP。仅建议在受信任的环境开启"
                  label="启用 MCP 服务说明"
                >
                  <span class="text-sm text-(--wui-color-text)">启用 MCP 服务</span>
                </HelpTooltip>
                <web-ui-switch :checked="mcpEnabled" aria-label="启用 MCP 服务" @change="handleMCPEnabledChange" />
              </div>

              <web-ui-collapse :open="mcpEnabled">
                <div slot="content" class="text-xs">
                  <div
                    data-settings-card-row
                    :class="[
                      'relative box-border flex min-h-10 min-w-0 flex-col justify-center gap-1.5 px-4 py-1.5',
                      settingsCollapseRowDividerClass
                    ]"
                  >
                    <div class="flex min-w-0 items-center justify-between gap-3">
                      <span class="text-sm text-(--wui-color-text)">服务状态</span>
                      <div class="flex min-w-0 items-center gap-2">
                        <span
                          class="inline-flex items-center gap-1.5 text-xs font-medium text-(--wui-color-text-secondary)"
                        >
                          <span
                            class="inline-block size-1.5 shrink-0 rounded-full"
                            :class="mcpStatusDotClass"
                            aria-hidden="true"
                          />
                          <span>{{ mcpStatusLabel }}</span>
                        </span>
                        <web-ui-button
                          v-if="mcpStatus.lastError"
                          variant="ghost"
                          size="24"
                          class="[--wui-font-size:12px]"
                          :loading="mcpRetrying"
                          aria-label="重试启动 MCP 服务"
                          @click="handleRetryMCP"
                        >
                          <web-ui-icon slot="prefix" :icon="lucideRefreshCw" :size="12" />
                          重试
                        </web-ui-button>
                      </div>
                    </div>
                    <p
                      v-if="mcpStatus.lastError"
                      class="m-0 min-w-0 break-all text-xs leading-4 text-(--wui-color-danger)"
                    >
                      {{ mcpStatus.lastError }}
                    </p>
                  </div>

                  <div
                    data-settings-card-row
                    :class="[
                      'relative box-border flex min-h-10 min-w-0 items-center justify-between gap-3 px-4 py-1',
                      settingsCollapseRowDividerClass
                    ]"
                  >
                    <span class="text-sm text-(--wui-color-text)">监听端口</span>
                    <web-ui-input-number
                      variant="ghost"
                      :value="mcpPortDraft"
                      :min="1024"
                      :max="65535"
                      aria-label="MCP 端口"
                      class="[--wui-input-number-width:136px]"
                      @input="handleMCPPortInput"
                      @change="handleMCPPortChange"
                    />
                  </div>

                  <div
                    v-if="mcpEndpointUrl"
                    data-settings-card-row
                    :class="[
                      'relative box-border flex min-h-10 min-w-0 items-center justify-between gap-3 px-4 py-1',
                      settingsCollapseRowDividerClass
                    ]"
                  >
                    <span class="shrink-0 text-sm text-(--wui-color-text)">服务地址</span>
                    <div class="flex min-w-0 items-center gap-1">
                      <code
                        class="min-w-0 truncate rounded-full bg-black/5 px-1 py-0 font-mono text-xs text-(--wui-color-text-secondary) dark:bg-white/8"
                        >{{ mcpEndpointUrl }}</code
                      >
                      <CopyIconButton
                        :copied="mcpEndpointCopied"
                        :tooltip="mcpEndpointCopied ? '已复制' : '复制地址'"
                        :label="mcpEndpointCopied ? '已复制 MCP 服务地址' : '复制 MCP 服务地址'"
                        @copy="copyMCPEndpoint"
                      />
                    </div>
                  </div>
                </div>
              </web-ui-collapse>
            </div>

            <web-ui-button
              variant="ghost"
              data-settings-reset-section="general"
              :class="settingsResetButtonClass"
              @click="handleResetSection('general')"
            >
              恢复默认
              <web-ui-icon slot="suffix" :icon="fluentArrowReset20Filled" :size="15" />
            </web-ui-button>
          </div>

          <div v-else-if="activeTab === 'appearance'" class="flex flex-col">
            <!--
          主题三态切到 system 时 web-ui-theme 走自己的圆形揭示过渡：那个动画跟着
          resolved appearance 的变化跑，宿主只改 appearance attribute，不绕过它。
        -->
            <p :class="settingsCaptionClass">显示</p>
            <div :class="settingsGroupClass">
              <div data-settings-card-row :class="settingsRowClass">
                <span class="text-sm text-(--wui-color-text)">主题</span>
                <web-ui-segmented
                  :value="appearance"
                  aria-label="主题模式"
                  variant="raised"
                  @change="handleAppearanceChange"
                >
                  <web-ui-segmented-trigger v-for="item in THEME_APPEARANCES" :key="item.value" :value="item.value">
                    {{ item.label }}
                  </web-ui-segmented-trigger>
                </web-ui-segmented>
              </div>

              <div
                data-settings-card-row
                role="radiogroup"
                aria-label="颜色"
                :class="[
                  'relative box-border m-0 flex min-h-10 flex-wrap items-center justify-between gap-3 border-0 px-4 py-1',
                  settingsRowDividerClass
                ]"
              >
                <span class="text-sm text-(--wui-color-text)" aria-hidden="true">颜色</span>
                <div class="flex flex-wrap items-center justify-end gap-2.5">
                  <label
                    v-for="preset in presets"
                    :key="preset.value"
                    class="relative grid size-[18px] shrink-0 place-items-center"
                  >
                    <input
                      type="radio"
                      name="accent"
                      :value="preset.value"
                      :checked="accent === preset.value"
                      :tabindex="accent === preset.value ? 0 : -1"
                      :aria-label="`强调色 ${preset.label}`"
                      class="peer absolute -inset-1 opacity-0"
                      @change="pickAccent(preset.value)"
                    />
                    <span
                      class="size-[18px] rounded-full peer-checked:outline-2 peer-checked:outline-offset-2 peer-checked:outline-(--wui-color-accent) peer-focus-visible:ring-3 peer-focus-visible:ring-(--wui-color-focus-ring) peer-focus-visible:ring-offset-4"
                      :style="{ backgroundColor: preset.value }"
                      aria-hidden="true"
                    />
                  </label>
                </div>
              </div>

              <!--
            与其它设置行同一布局：标题与轨道同行，控件在右侧。轨道宽 224px，右端从内容右缘
            左移 10px（文案半宽 12px 减去刻度点 2px 内缩），于是最后一个刻度文案的右缘正好
            落在内容右缘，与其它控件的右缘对齐。文案以刻度点中心对齐，与刻度点相隔 8px，
            只写档位名，悬停时不显示文本光标。
          -->
              <div
                data-settings-card-row
                :class="[
                  'relative box-border flex min-h-10 items-center justify-between gap-4 px-4 pt-2 pb-7',
                  settingsRowDividerClass
                ]"
              >
                <span class="text-sm text-(--wui-color-text)">界面缩放</span>
                <div class="relative mr-2.5 w-56 shrink-0">
                  <web-ui-slider
                    class="block [--wui-slider-width:100%]"
                    :min="zoomMin"
                    :max="zoomMax"
                    :step="zoomStep"
                    :value="zoom"
                    marks
                    aria-label="界面缩放"
                    @change="handleZoomChange"
                  />
                  <div
                    class="absolute inset-x-0.5 top-full mt-3.5 h-4 cursor-default text-xs text-(--wui-color-text-secondary)"
                  >
                    <span
                      v-for="preset in zoomPresets"
                      :key="preset.value"
                      class="absolute top-0 whitespace-nowrap"
                      :style="zoomTickStyle(preset.value)"
                      >{{ preset.label }}</span
                    >
                  </div>
                </div>
              </div>
            </div>

            <p :class="settingsCaptionClass">资源</p>
            <div :class="settingsGroupClass">
              <div data-settings-card-row :class="settingsRowClass">
                <span class="text-sm text-(--wui-color-text)">文字大小</span>
                <web-ui-input-number
                  variant="ghost"
                  class="[--wui-input-number-width:120px]"
                  :value="uiFontSize"
                  :min="12"
                  :max="18"
                  :step="1"
                  aria-label="文字大小"
                  @input="handleUIFontSizeInput"
                  @change="handleUIFontSizeChange"
                />
              </div>

              <div data-settings-card-row :class="settingsRowClass">
                <span class="text-sm text-(--wui-color-text)">代码大小</span>
                <web-ui-input-number
                  variant="ghost"
                  class="[--wui-input-number-width:120px]"
                  :value="codeFontSize"
                  :min="12"
                  :max="18"
                  :step="1"
                  aria-label="代码大小"
                  @input="handleCodeFontSizeInput"
                  @change="handleCodeFontSizeChange"
                />
              </div>

              <div data-settings-card-row :class="settingsRowClass">
                <HelpTooltip
                  content="开启后，视频缩略图将从视频中随机截取一帧作为预览缓存；关闭时默认截取开头画面"
                  label="视频缩略图随机截帧说明"
                >
                  <span class="text-sm text-(--wui-color-text)">视频缩略图随机截帧</span>
                </HelpTooltip>
                <web-ui-switch
                  :checked="videoThumbnailRandomFrame"
                  aria-label="视频缩略图随机截帧"
                  @change="handleVideoThumbnailRandomFrameChange"
                />
              </div>
            </div>

            <p :class="settingsCaptionClass">无障碍</p>
            <div :class="settingsGroupClass">
              <div data-settings-card-row :class="settingsRowClass">
                <span class="text-sm text-(--wui-color-text)">减少动画</span>
                <web-ui-switch :checked="reducedMotion" aria-label="减少动画" @change="handleReducedMotionChange" />
              </div>
            </div>

            <web-ui-button
              variant="ghost"
              data-settings-reset-section="appearance"
              :class="settingsResetButtonClass"
              @click="handleResetSection('appearance')"
            >
              恢复默认
              <web-ui-icon slot="suffix" :icon="fluentArrowReset20Filled" :size="15" />
            </web-ui-button>
          </div>

          <div v-else data-settings-library-panel class="flex min-h-0 min-w-0 flex-1 flex-col">
            <div v-if="currentLibrarySubPage === 'root'" data-settings-library-root class="min-w-0">
              <p :class="settingsCaptionClass">自动入库</p>
              <div :class="settingsGroupClass">
                <button
                  type="button"
                  data-settings-library-entry="sync"
                  :class="[
                    settingsRowClass,
                    'min-h-14 w-full min-w-0 rounded-t-[18px] border-0 bg-transparent py-2.5 text-left [font:inherit] hover:bg-(--wui-color-state-layer-hover) active:bg-(--wui-color-state-layer-active)'
                  ]"
                  @click="emit('update:librarySubPage', 'sync')"
                >
                  <div class="flex min-w-0 items-center gap-3">
                    <span
                      class="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-(--wui-color-surface-secondary) text-(--wui-color-accent)"
                    >
                      <web-ui-icon :icon="lucideFolderSync" :size="16" aria-hidden="true" />
                    </span>
                    <div class="flex min-w-0 flex-col gap-0.5">
                      <span class="truncate text-sm font-medium text-(--wui-color-text)">自动同步文件夹</span>
                      <span class="text-xs leading-4 text-(--wui-color-text-secondary)">
                        持续监听本地目录并同步新增与变更文件
                      </span>
                    </div>
                  </div>
                  <web-ui-icon
                    :icon="lucideChevronRight"
                    :size="16"
                    class="shrink-0 text-(--wui-color-text-tertiary)"
                    aria-hidden="true"
                  />
                </button>

                <button
                  type="button"
                  data-settings-library-entry="rss"
                  :class="[
                    settingsRowClass,
                    'min-h-14 w-full min-w-0 border-0 bg-transparent py-2.5 text-left [font:inherit] hover:bg-(--wui-color-state-layer-hover) active:bg-(--wui-color-state-layer-active)',
                    librarySettingsExtensions.length === 0 ? 'rounded-b-[18px]' : ''
                  ]"
                  @click="emit('update:librarySubPage', 'rss')"
                >
                  <div class="flex min-w-0 items-center gap-3">
                    <span
                      class="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-(--wui-color-surface-secondary) text-(--wui-color-accent)"
                    >
                      <web-ui-icon :icon="lucideRss" :size="16" aria-hidden="true" />
                    </span>
                    <div class="flex min-w-0 flex-col gap-0.5">
                      <span class="truncate text-sm font-medium text-(--wui-color-text)">RSS 订阅</span>
                      <span class="text-xs leading-4 text-(--wui-color-text-secondary)">
                        定时拉取 RSS / Atom / JSON Feed 并自动归档与打标签
                      </span>
                    </div>
                  </div>
                  <web-ui-icon
                    :icon="lucideChevronRight"
                    :size="16"
                    class="shrink-0 text-(--wui-color-text-tertiary)"
                    aria-hidden="true"
                  />
                </button>

                <button
                  v-for="(ext, idx) in librarySettingsExtensions"
                  :key="ext.manifest.id"
                  type="button"
                  data-settings-library-entry="extension"
                  :data-settings-library-extension-id="ext.manifest.id"
                  :class="[
                    settingsRowClass,
                    'min-h-14 w-full min-w-0 border-0 bg-transparent py-2.5 text-left [font:inherit] hover:bg-(--wui-color-state-layer-hover) active:bg-(--wui-color-state-layer-active)',
                    idx === librarySettingsExtensions.length - 1 ? 'rounded-b-[18px]' : ''
                  ]"
                  @click="openExtensionSettingsSubPage(ext.manifest.id)"
                >
                  <div class="flex min-w-0 items-center gap-3">
                    <span
                      class="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-(--wui-color-surface-secondary) text-(--wui-color-accent)"
                    >
                      <img
                        v-if="extensionEntryLogoUrl(ext)"
                        :src="extensionEntryLogoUrl(ext)!"
                        :alt="`${extensionEntryText(ext).name} 图标`"
                        class="block size-full object-cover"
                        @error="failedExtensionLogos[ext.manifest.id] = true"
                      />
                      <web-ui-icon v-else :icon="lucidePuzzle" :size="16" aria-hidden="true" />
                    </span>
                    <div class="flex min-w-0 flex-col gap-0.5">
                      <span class="truncate text-sm font-medium text-(--wui-color-text)">
                        {{ extensionEntryText(ext).name }}
                      </span>
                      <span
                        v-if="extensionEntryText(ext).summary"
                        class="truncate text-xs leading-4 text-(--wui-color-text-secondary)"
                      >
                        {{ extensionEntryText(ext).summary }}
                      </span>
                    </div>
                  </div>
                  <web-ui-icon
                    :icon="lucideChevronRight"
                    :size="16"
                    class="shrink-0 text-(--wui-color-text-tertiary)"
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>

            <div v-else data-settings-library-subpage class="flex min-h-0 min-w-0 flex-1 flex-col">
              <template v-if="currentLibrarySubPage === 'sync'">
                <div :class="['flex shrink-0 items-center', settingsCaptionClass]">
                  <HelpTooltip
                    content="单向监听本地目录变化，不会修改本地文件；目录不可用时会自动暂停，原路径恢复后自动继续同步。"
                    label="自动同步文件夹说明"
                  >
                    <span data-settings-dialog-title>自动同步文件夹</span>
                  </HelpTooltip>
                </div>
                <SyncFoldersSettings />
              </template>
              <template v-else-if="currentLibrarySubPage === 'rss'">
                <div :class="['flex shrink-0 items-center', settingsCaptionClass]">
                  <HelpTooltip
                    content="定时拉取 RSS / Atom / JSON Feed 中的文章与媒体，自动打上受保护标签并入库。"
                    label="RSS 订阅说明"
                  >
                    <span data-settings-dialog-title>RSS 订阅</span>
                  </HelpTooltip>
                </div>
                <RssSubscriptionsSettings />
              </template>
              <template
                v-else-if="currentLibrarySubPage === 'extension' && activeSettingsExtension && settingsExtensionHost"
              >
                <div :class="['flex shrink-0 items-center', settingsCaptionClass]">
                  <span data-settings-dialog-title>{{ activeSettingsExtensionText.name }}</span>
                </div>
                <div class="flex min-h-0 min-w-0 flex-1 flex-col">
                  <ExtensionSlot
                    slot-name="settings"
                    :extension="activeSettingsExtension"
                    :host="settingsExtensionHost"
                  />
                </div>
              </template>
            </div>
          </div>
        </div>
      </OverlayScrollbarsComponent>
    </div>
  </web-ui-dialog>
</template>
