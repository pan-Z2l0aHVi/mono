import '@/locales/main.loader.js'
import '@/locales/ts.loader.js'

import { readonly, ref } from 'vue'
import { commitLocale, loadLocale } from 'wuchale/load-utils'

import type { ResolvedLocale } from '@/services/settings'

const activeLocale = ref<ResolvedLocale>('zh-CN')
const ready = ref(false)

let pendingLocale: ResolvedLocale | null = null
let inflight: Promise<void> | null = null

/** 当前已提交并生效的界面语种（由 Go 侧解析下发）。 */
export const currentLocale = readonly(activeLocale)

/** 首个生效语种的 catalog 是否已加载提交完毕；作为启动层退场判据之一以消除首屏闪动。 */
export const localeReady = readonly(ready)

function syncDocumentLang(locale: ResolvedLocale) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale
  }
}

/**
 * 串行切换并提交目标语种的 wuchale catalog，同时同步 document.documentElement.lang。
 * 并发多次调用会自动合并到最新目标，避免旧请求晚到覆盖新语种。
 * 若目标语种 catalog 加载失败，记录日志并保证 localeReady 仍会置位，避免启动层永久卡住。
 */
export async function applyLocale(locale: ResolvedLocale): Promise<void> {
  if (ready.value && activeLocale.value === locale && pendingLocale === null) {
    syncDocumentLang(locale)
    return
  }
  pendingLocale = locale
  if (!inflight) {
    inflight = (async () => {
      while (pendingLocale !== null) {
        const target = pendingLocale
        pendingLocale = null
        try {
          await loadLocale(target, false)
          commitLocale(target)
          activeLocale.value = target
          syncDocumentLang(target)
        } catch (cause) {
          console.error('[i18n] failed to load locale catalog:', target, cause)
        } finally {
          ready.value = true
        }
      }
    })().finally(() => {
      inflight = null
    })
  }
  await inflight
}

/**
 * 格式化数字，统一绑定当前生效语种。
 */
export function formatLocalizedNumber(value: number): string {
  return value.toLocaleString(activeLocale.value)
}

/**
 * 返回 `@greypan/web-ui` 常见内置无障碍标签的当前语种文案（web-ui 默认 fallback 固定英文）。
 */
export function webUiCloseLabel(): string {
  return activeLocale.value === 'en' ? 'Close' : '关闭'
}

export function webUiClearLabel(): string {
  return activeLocale.value === 'en' ? 'Clear' : '清空'
}

export function webUiTokenSelectionAriaLabels() {
  if (activeLocale.value === 'en') {
    return {
      clear: 'Clear',
      removeToken: 'Remove {label}',
      tokenFocused: '{label} selected, press Backspace or Delete to remove',
      tokenAdded: 'Added {label}',
      tokenRemoved: 'Removed {label}',
      tokensCleared: 'Cleared all selections',
      overflowTokens: '{count} more selected',
      selectedTokens: 'Selected items'
    }
  }
  return {
    clear: '清空',
    removeToken: '移除 {label}',
    tokenFocused: '已选中 {label}，按 Backspace 或 Delete 移除',
    tokenAdded: '已添加 {label}',
    tokenRemoved: '已移除 {label}',
    tokensCleared: '已清空全部选中项',
    overflowTokens: '另外 {count} 个已选项',
    selectedTokens: '已选项'
  }
}

export function webUiLayoutAriaLabels() {
  if (activeLocale.value === 'en') {
    return {
      collapseSidebar: 'Collapse sidebar',
      expandSidebar: 'Expand sidebar',
      resizeSidebar: 'Resize sidebar',
      openNavigationMenu: 'Open navigation menu',
      mainNavigation: 'Main navigation'
    }
  }
  return {
    collapseSidebar: '收起侧边栏',
    expandSidebar: '展开侧边栏',
    resizeSidebar: '调整侧边栏宽度',
    openNavigationMenu: '打开导航菜单',
    mainNavigation: '主导航'
  }
}
