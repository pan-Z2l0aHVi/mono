<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import { isMacPlatform, isPrimaryModifier } from '@/services/runtime'

import { createWailsWebPreviewBridge } from './bridge'
import {
  createEmptySnapshot,
  NoticeKind,
  TabStatus,
  WindowAction,
  type BrowserSnapshot,
  type TabState,
  type WebPreviewBridge
} from './types'

const props = defineProps<{
  bridge?: WebPreviewBridge
  platformMac?: boolean
}>()

const bridge = props.bridge ?? createWailsWebPreviewBridge()
const isMac = computed(() => (typeof props.platformMac === 'boolean' ? props.platformMac : isMacPlatform()))

const snapshot = ref<BrowserSnapshot>(createEmptySnapshot())
const copiedFeedback = ref(false)
const isMaximized = ref(false)
let maximizedSyncVersion = 0
let copiedTimer: ReturnType<typeof setTimeout> | null = null
let unsubscribeState: (() => void) | null = null
let mediaQuery: MediaQueryList | null = null

const activeTab = computed<TabState | null>(() => {
  const tabs = snapshot.value.tabs
  if (!tabs.length) return null
  return tabs.find(t => t.id === snapshot.value.activeTabId) ?? tabs[0] ?? null
})

const isLoading = computed(() => activeTab.value?.status === TabStatus.TabStatusLoading)
const isError = computed(() => activeTab.value?.status === TabStatus.TabStatusError)
const progressPercent = computed(() => {
  if (!activeTab.value || activeTab.value.status !== TabStatus.TabStatusLoading) return 0
  const clamped = Math.max(0.05, Math.min(1, activeTab.value.progress || 0.05))
  return Math.round(clamped * 100)
})

const parsedAddress = computed(() => {
  const raw = activeTab.value?.url ?? ''
  if (!raw) return { host: '', rest: '' }
  try {
    const u = new URL(raw)
    const rest = `${u.pathname === '/' ? '' : u.pathname}${u.search}${u.hash}`
    return { host: u.host, rest }
  } catch {
    return { host: activeTab.value?.displayHost || raw, rest: '' }
  }
})

function syncTheme(dark: boolean) {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', dark)
  }
  void bridge.setTheme(dark).catch(() => {})
}

function handleThemeChange(ev: MediaQueryListEvent) {
  syncTheme(ev.matches)
}

async function copyCurrentUrl() {
  const url = activeTab.value?.url
  if (!url) return
  await bridge.copyText(url)
  copiedFeedback.value = true
  if (copiedTimer) clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => {
    copiedFeedback.value = false
  }, 1400)
}

async function togglePin() {
  snapshot.value = await bridge.setPinned(!snapshot.value.pinned)
}

async function selectTab(tabId: string) {
  if (tabId === snapshot.value.activeTabId) return
  snapshot.value = await bridge.activateTab(tabId)
}

async function closeTab(tabId: string) {
  snapshot.value = await bridge.closeTab(tabId)
}

async function goBack() {
  if (!activeTab.value?.canGoBack) return
  await bridge.goBack(activeTab.value.id)
}

async function goForward() {
  if (!activeTab.value?.canGoForward) return
  await bridge.goForward(activeTab.value.id)
}

async function reloadOrStop() {
  if (!activeTab.value) return
  if (isLoading.value) {
    await bridge.stop(activeTab.value.id)
  } else {
    await bridge.reload(activeTab.value.id)
  }
}

async function retryActiveTab() {
  if (!activeTab.value) return
  await bridge.retryTab(activeTab.value.id)
}

async function openExternal() {
  if (!activeTab.value) return
  await bridge.openTabExternal(activeTab.value.id)
}

async function openNoticeExternal() {
  const target = snapshot.value.notice?.url || activeTab.value?.url
  if (target) {
    await bridge.openExternalUrl(target)
  }
  snapshot.value = await bridge.dismissNotice()
}

async function dismissNotice() {
  snapshot.value = await bridge.dismissNotice()
}

function onMinimize() {
  void bridge.windowAction(WindowAction.WindowActionMinimize)
}

async function syncMaximizedState() {
  if (!bridge.isWindowMaximized) return
  const version = ++maximizedSyncVersion
  try {
    const next = await bridge.isWindowMaximized()
    if (version !== maximizedSyncVersion) return
    isMaximized.value = next
  } catch {
    // 浏览器预览或窗口尚未就绪时忽略查询失败
  }
}

async function onToggleMaximize() {
  await bridge.windowAction(WindowAction.WindowActionToggleMaximize)
  await syncMaximizedState()
}

function onCloseWindow() {
  void bridge.windowAction(WindowAction.WindowActionClose)
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    onCloseWindow()
    return
  }
  if (isPrimaryModifier(event) && !event.shiftKey) {
    const key = event.key.toLowerCase()
    if (key === 'l') {
      event.preventDefault()
      void copyCurrentUrl()
    } else if (key === 'w' && activeTab.value) {
      event.preventDefault()
      void closeTab(activeTab.value.id)
    } else if (key === 'r' && activeTab.value) {
      event.preventDefault()
      void reloadOrStop()
    }
  }
}

onMounted(async () => {
  if (typeof window !== 'undefined' && window.matchMedia) {
    mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    syncTheme(mediaQuery.matches)
    mediaQuery.addEventListener('change', handleThemeChange)
  }

  unsubscribeState = bridge.subscribeState(next => {
    snapshot.value = next
  })

  try {
    snapshot.value = await bridge.getState()
  } catch {
    // 浏览器独立预览无 Wails 桥接时保持空态
  }

  await syncMaximizedState()
  window.addEventListener('resize', syncMaximizedState)
  window.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  maximizedSyncVersion++
  unsubscribeState?.()
  if (copiedTimer) clearTimeout(copiedTimer)
  mediaQuery?.removeEventListener('change', handleThemeChange)
  window.removeEventListener('resize', syncMaximizedState)
  window.removeEventListener('keydown', handleKeydown)
})

const navButtonClass =
  'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-neutral-600 transition-colors hover:bg-black/6 hover:text-neutral-900 disabled:cursor-default disabled:opacity-35 dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-white'

const captionButtonClass =
  'inline-flex h-9 w-[42px] shrink-0 items-center justify-center border-0 bg-transparent text-neutral-600 transition-colors hover:bg-black/7 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-white'
</script>

<template>
  <div
    data-web-preview-shell
    class="flex h-screen w-screen flex-col overflow-hidden bg-[#fcfcfd] text-neutral-900 select-none dark:bg-[#17171a] dark:text-neutral-100"
  >
    <!-- 固定 70px Chrome 合并顶栏（36px 窗口+Tab 栏 + 34px 紧凑导航地址栏 + 贴底 2px 进度条） -->
    <header
      data-web-preview-chrome
      class="relative z-10 flex h-[70px] w-full shrink-0 flex-col border-b border-black/10 bg-[#f1f2f5] dark:border-white/10 dark:bg-[#1e1f24]"
    >
      <!-- Row 1: 36px 窗口控制 + 标签栏合一 -->
      <div
        data-web-preview-tabbar
        class="relative flex h-9 w-full items-end gap-1"
        :class="isMac ? 'pl-19 pr-2' : 'pl-2 pr-0'"
      >
        <div data-window-drag aria-hidden="true" class="absolute inset-0 -z-10" @dblclick="onToggleMaximize" />

        <!-- 标签列表（横向平滑滚动，零向下溢出菜单） -->
        <div
          role="tablist"
          aria-label="标签页"
          class="flex h-full min-w-0 flex-1 items-end gap-0.5 overflow-x-auto pt-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <div
            v-for="tab in snapshot.tabs"
            :key="tab.id"
            role="tab"
            :aria-selected="tab.id === activeTab?.id"
            :data-tab-id="tab.id"
            data-contextmenu="web-preview-tab"
            :data-contextmenu-data="tab.id"
            class="group flex h-[30px] min-w-[72px] max-w-[200px] shrink-0 cursor-pointer items-center gap-1.5 rounded-t-lg px-2.5 text-xs transition-colors"
            :class="
              tab.id === activeTab?.id
                ? 'bg-[#fcfcfd] font-medium text-neutral-900 shadow-xs dark:bg-[#2a2b31] dark:text-white'
                : 'bg-transparent text-neutral-600 hover:bg-black/5 dark:text-neutral-400 dark:hover:bg-white/6'
            "
            @click="selectTab(tab.id)"
            @auxclick.middle.prevent="closeTab(tab.id)"
          >
            <span
              v-if="tab.status === TabStatus.TabStatusLoading"
              data-tab-loading
              class="h-2.5 w-2.5 shrink-0 animate-spin rounded-full border-[1.5px] border-current border-t-transparent opacity-80"
              aria-hidden="true"
            />
            <span v-else class="inline-flex h-3 w-3 shrink-0 items-center justify-center opacity-70" aria-hidden="true">
              <svg width="11" height="11" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="6.25" stroke="currentColor" stroke-width="1.3" />
                <path
                  d="M2 8h12M8 1.75c1.7 1.7 2.5 3.8 2.5 6.25S9.7 12.55 8 14.25M8 1.75C6.3 3.45 5.5 5.55 5.5 8S6.3 12.55 8 14.25"
                  stroke="currentColor"
                  stroke-width="1.1"
                />
              </svg>
            </span>
            <span class="min-w-0 flex-1 truncate">{{ tab.title || tab.displayHost || '网页预览' }}</span>
            <button
              type="button"
              data-tab-close
              aria-label="关闭标签页"
              class="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border-0 bg-transparent text-current opacity-60 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/15"
              @click.stop="closeTab(tab.id)"
            >
              <svg width="9" height="9" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <path d="M2 2l6 6M8 2L2 8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
              </svg>
            </button>
          </div>
        </div>

        <!-- 右侧 Pin 按钮（Pin 仅豁免自动关闭，不强制置顶） -->
        <div class="flex h-full shrink-0 items-center gap-0.5 pl-1">
          <button
            type="button"
            data-web-preview-pin
            :aria-pressed="snapshot.pinned"
            :title="snapshot.pinned ? '已固定（切换列表项不会自动关闭）' : '固定窗口（避免切换列表项时自动关闭）'"
            class="inline-flex h-6 items-center gap-1 rounded-md border-0 px-1.5 text-[11px] font-medium transition-colors"
            :class="
              snapshot.pinned
                ? 'bg-blue-600/15 text-blue-600 dark:bg-blue-400/20 dark:text-blue-300'
                : 'bg-transparent text-neutral-500 hover:bg-black/6 hover:text-neutral-800 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-neutral-100'
            "
            @click="togglePin"
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M9.8 2.2l4 4-1.2 1.2-1-.3-2.6 2.6.4 2.1-1.1 1.1-2.5-2.5L3 13.2 2.8 13l2.8-2.8-2.5-2.5 1.1-1.1 2.1.4 2.6-2.6-.3-1 1.2-1.2z"
                :fill="snapshot.pinned ? 'currentColor' : 'none'"
                stroke="currentColor"
                stroke-width="1.2"
                stroke-linejoin="round"
              />
            </svg>
            <span>{{ snapshot.pinned ? '已固定' : '固定' }}</span>
          </button>

          <!-- Windows / Linux 系统风格三键 -->
          <div v-if="!isMac" data-web-preview-window-controls class="flex h-9 items-center">
            <button type="button" :class="captionButtonClass" aria-label="最小化" @click="onMinimize">
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <path d="M1 5h8" stroke="currentColor" stroke-width="1" stroke-linecap="square" />
              </svg>
            </button>
            <button
              type="button"
              :class="captionButtonClass"
              style="--wails-non-client-region: maximize"
              :aria-label="isMaximized ? '还原' : '最大化'"
              @click="onToggleMaximize"
            >
              <svg v-if="isMaximized" width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <path
                  d="M3 3V1.5h5.5V7H7M1.5 3H7v5.5H1.5V3Z"
                  stroke="currentColor"
                  stroke-width="1"
                  stroke-linejoin="miter"
                />
              </svg>
              <svg v-else width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <rect x="1.5" y="1.5" width="7" height="7" stroke="currentColor" stroke-width="1" />
              </svg>
            </button>
            <button
              type="button"
              aria-label="关闭窗口"
              class="inline-flex h-9 w-[42px] shrink-0 items-center justify-center border-0 bg-transparent text-neutral-600 transition-colors hover:bg-[#c42b1c] hover:text-white dark:text-neutral-300"
              @click="onCloseWindow"
            >
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" stroke-width="1" stroke-linecap="square" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <!-- Row 2: 34px 紧凑导航地址栏（含只读地址胶囊 / 下载拦截内联提示） -->
      <div
        data-web-preview-navbar
        class="relative flex h-[34px] w-full items-center gap-1.5 bg-[#fcfcfd] px-2 dark:bg-[#2a2b31]"
      >
        <div class="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            data-nav-back
            :class="navButtonClass"
            :disabled="!activeTab?.canGoBack"
            aria-label="后退"
            @click="goBack"
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M10.5 3.5L6 8l4.5 4.5"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            data-nav-forward
            :class="navButtonClass"
            :disabled="!activeTab?.canGoForward"
            aria-label="前进"
            @click="goForward"
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M5.5 3.5L10 8l-4.5 4.5"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            data-nav-reload
            :class="navButtonClass"
            :disabled="!activeTab"
            :aria-label="isLoading ? '停止加载' : '刷新'"
            @click="reloadOrStop"
          >
            <svg v-if="isLoading" width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
            </svg>
            <svg v-else width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M13 8a5 5 0 1 1-1.35-3.42M13 2.5v2.75h-2.75"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
        </div>

        <!-- 下载拦截内联提示（严格留在 70px Chrome 区域内，零 Airspace 穿帮） -->
        <div
          v-if="snapshot.notice?.kind === NoticeKind.NoticeKindDownloadBlocked"
          data-web-preview-notice
          class="flex h-6 min-w-0 flex-1 items-center gap-2 rounded-full bg-amber-500/15 px-3 text-xs text-amber-800 dark:bg-amber-400/15 dark:text-amber-200"
        >
          <span class="min-w-0 flex-1 truncate">
            预览窗不支持直接下载{{ snapshot.notice.message ? `（${snapshot.notice.message}）` : '' }}
          </span>
          <button
            type="button"
            data-notice-open-external
            class="shrink-0 cursor-pointer rounded-sm border-0 bg-amber-600/20 px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-600/30 dark:text-amber-100"
            @click="openNoticeExternal"
          >
            外部打开
          </button>
          <button
            type="button"
            data-notice-dismiss
            aria-label="关闭提示"
            class="inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-current opacity-70 hover:opacity-100"
            @click="dismissNotice"
          >
            ×
          </button>
        </div>

        <!-- 标签数达上限自动淘汰提示（留在 70px Chrome 区域内） -->
        <div
          v-else-if="snapshot.notice?.kind === NoticeKind.NoticeKindTabEvicted"
          data-web-preview-notice
          class="flex h-6 min-w-0 flex-1 items-center gap-2 rounded-full bg-blue-500/12 px-3 text-xs text-blue-800 dark:bg-blue-400/15 dark:text-blue-200"
        >
          <span class="min-w-0 flex-1 truncate">
            标签页已达上限，已自动关闭最早标签{{ snapshot.notice.message ? `（${snapshot.notice.message}）` : '' }}
          </span>
          <button
            type="button"
            data-notice-dismiss
            aria-label="关闭提示"
            class="inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-current opacity-70 hover:opacity-100"
            @click="dismissNotice"
          >
            ×
          </button>
        </div>

        <!-- 24px 只读地址胶囊（点击一键复制链接） -->
        <button
          v-else
          type="button"
          data-web-preview-address
          :disabled="!activeTab?.url"
          :title="activeTab?.url ? '点击复制当前链接' : ''"
          class="flex h-6 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-black/5 px-3 text-left text-xs transition-colors hover:bg-black/8 dark:bg-white/7 dark:hover:bg-white/11"
          @click="copyCurrentUrl"
        >
          <svg
            v-if="activeTab?.isSecure"
            width="11"
            height="11"
            viewBox="0 0 16 16"
            fill="none"
            class="shrink-0 text-emerald-600 dark:text-emerald-400"
            aria-hidden="true"
          >
            <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" stroke="currentColor" stroke-width="1.3" />
            <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" stroke="currentColor" stroke-width="1.3" />
          </svg>
          <span v-if="copiedFeedback" data-copied-badge class="font-medium text-emerald-600 dark:text-emerald-400">
            已复制链接
          </span>
          <span v-else class="min-w-0 flex-1 truncate">
            <span class="font-medium text-neutral-900 dark:text-neutral-100">{{ parsedAddress.host }}</span>
            <span class="text-neutral-500 dark:text-neutral-400">{{ parsedAddress.rest }}</span>
          </span>
        </button>

        <!-- 右侧快捷操作 -->
        <div class="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            data-action-copy
            :class="navButtonClass"
            :disabled="!activeTab?.url"
            title="复制链接"
            aria-label="复制链接"
            @click="copyCurrentUrl"
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5" stroke="currentColor" stroke-width="1.3" />
              <path
                d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"
                stroke="currentColor"
                stroke-width="1.3"
              />
            </svg>
          </button>
          <button
            type="button"
            data-action-external
            :disabled="!activeTab?.url"
            title="在系统浏览器中打开"
            class="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-2 text-xs text-neutral-600 transition-colors hover:bg-black/6 hover:text-neutral-900 disabled:opacity-35 dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-white"
            @click="openExternal"
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M6.5 3.5H4A1.5 1.5 0 0 0 2.5 5v7A1.5 1.5 0 0 0 4 13.5h7a1.5 1.5 0 0 0 1.5-1.5V9.5M9.5 2.5h4v4M13.5 2.5L7.5 8.5"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span>外部打开</span>
          </button>
        </div>
      </div>

      <!-- 贴底 2px 真实加载进度条 -->
      <div
        v-if="isLoading"
        data-web-preview-progress
        class="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-transparent"
      >
        <div
          class="h-full bg-blue-500 transition-[width] duration-150 ease-out dark:bg-blue-400"
          :style="{ width: `${progressPercent}%` }"
        />
      </div>
    </header>

    <!-- 70px 下方区域：正常时由原生子 WebView 覆盖；错误态或空态时露出底层错误页 -->
    <main class="flex min-h-0 flex-1 items-center justify-center p-6">
      <div
        v-if="isError && activeTab?.error"
        data-web-preview-error
        class="flex w-full max-w-md min-w-0 flex-col items-center gap-3 text-center"
      >
        <h2 class="text-base font-semibold text-neutral-900 dark:text-neutral-100">无法加载此网页</h2>
        <p class="max-w-full wrap-anywhere text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          {{ activeTab.error.message }}
        </p>
        <p
          v-if="activeTab.error.failedUrl"
          class="max-w-full truncate text-[11px] text-neutral-400 dark:text-neutral-500"
        >
          {{ activeTab.error.failedUrl }}
        </p>
        <div class="mt-1 flex items-center gap-2">
          <button
            type="button"
            data-error-retry
            class="cursor-pointer rounded-md border-0 bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
            @click="retryActiveTab"
          >
            重试
          </button>
          <button
            type="button"
            data-error-external
            class="cursor-pointer rounded-md border border-black/15 bg-transparent px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-black/5 dark:border-white/15 dark:text-neutral-200 dark:hover:bg-white/10"
            @click="openExternal"
          >
            系统浏览器打开
          </button>
        </div>
      </div>
    </main>
  </div>
</template>
