<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { Window } from '@wailsio/runtime'
import { useOverlayScrollbars } from 'overlayscrollbars-vue'
import { computed, onMounted, onScopeDispose, watch } from 'vue'

import AppLayout from '@/app/components/app-layout/index.vue'
import { useStartupRevealSuppression } from '@/app/utils/use-startup-reveal-suppression'
import { applyLocale, localeReady } from '@/i18n'
import { hasWailsRuntime, isLinuxPlatform } from '@/services/runtime'
import { createSettingsRuntime, PLACEHOLDER_SNAPSHOT } from '@/services/settings'
import { onAccentFor, useSettingsStore } from '@/stores/settings'

const settings = useSettingsStore()
const settingsRuntime = createSettingsRuntime()

// 设置由 Go 拥有：启动先拉一次全量快照，之后由 settings:changed 事件覆盖。
// 拉取失败不阻塞启动，store 会保留默认快照并把原因写进 error。
void settings.load(settingsRuntime)
const stopSettingsChanges = settingsRuntime.onChanged(snapshot => settings.applySnapshot(snapshot))
onScopeDispose(stopSettingsChanges)

// 内嵌 MCP 服务的运行态同样由 Go 推送：启动拉一次当前态，之后订阅 mcp:status-changed。
void settings.loadMCPStatus(settingsRuntime)
const stopMCPStatusChanges = settingsRuntime.onMCPStatusChanged(status => settings.applyMCPStatus(status))
onScopeDispose(stopMCPStatusChanges)

// 跟随 Go 下发的生效语种加载并提交 catalog、同步 document.documentElement.lang。
// 启动期等首个快照到达并完成对应 catalog 提交后，启动层才退场，避免首屏先闪中文再切英文。
watch(
  () => [settings.loadSettled, settings.resolvedLocale] as const,
  ([loadSettled, resolvedLocale]) => {
    if (!loadSettled) return
    void applyLocale(resolvedLocale).catch(cause => {
      console.error('[i18n] failed to apply locale:', cause)
    })
  },
  { immediate: true }
)

// 启动层退场与启动期揭示压制都由 useStartupRevealSuppression 编排；绑定的
// 「存在/移除」契约与摘除条件见它的 docblock。
const { suppressed } = useStartupRevealSuppression(() => settings.loadSettled && localeReady.value, {
  onTimeout: () => {
    if (localeReady.value) return
    void applyLocale(PLACEHOLDER_SNAPSHOT.resolvedLocale).catch(cause => {
      console.error('[i18n] failed to apply fallback locale:', cause)
    })
  }
})

// 整页 scrollbar 接管的是 document 的滚动元素，不是某个 DOM 容器，所以没有可渲染的宿主元素，
// 只能直接初始化 body。资源库列表的 virtua WindowVirtualizer 读的是 document.scrollingElement
// 的滚动位置，这个模式下它仍是 html（documentElement），窗口滚动语义保持原生，不受影响。
const [initPageScrollbars] = useOverlayScrollbars({ options: appScrollbarsOptions })

// 部分桌面 WebView（如 macOS WKWebView）首次激活窗口时会自动把焦点与 :focus-visible 环
// 落到文档首个可聚焦元素（即侧边栏导航按钮）。仅在用户尚未发生任何键鼠交互的启动窗口内
// 清除该默认焦点，保留正常的 Tab 键盘顺序与聚焦环。
let userInteracted = false
const markInteracted = () => {
  userInteracted = true
  window.removeEventListener('keydown', markInteracted, true)
  window.removeEventListener('pointerdown', markInteracted, true)
}
const clearInitialNavFocus = () => {
  if (userInteracted) return
  const active = document.activeElement
  if (active instanceof HTMLElement && active.closest('[data-app-nav]')) {
    active.blur()
  }
}
let stopRevealWatch: (() => void) | undefined
onScopeDispose(() => {
  window.removeEventListener('keydown', markInteracted, true)
  window.removeEventListener('pointerdown', markInteracted, true)
  stopRevealWatch?.()
})

onMounted(() => {
  initPageScrollbars(document.body)

  window.addEventListener('keydown', markInteracted, { capture: true, once: true })
  window.addEventListener('pointerdown', markInteracted, { capture: true, once: true })

  requestAnimationFrame(() => {
    clearInitialNavFocus()
    if (!suppressed.value) markInteracted()
  })
  if (suppressed.value) {
    stopRevealWatch = watch(suppressed, isSuppressed => {
      if (isSuppressed) return
      stopRevealWatch?.()
      stopRevealWatch = undefined
      requestAnimationFrame(() => {
        clearInitialNavFocus()
        markInteracted()
      })
    })
  }
})

/*
 * appearance 必须始终作为 attribute 存在，不能在无值时整个省掉：web-ui-theme 靠它选 token
 * 分支，attribute 缺失会让整个 scope 的 token 掉光（theme/index.ts 会 dev warn）。
 * 三态里 system 由 theme 自己按 prefers-color-scheme 解析，宿主不存派生值。
 *
 * accent 只能靠覆盖 CSS 变量：theme 没有 accent 属性。写成内联 style 而不是 <style> 规则，
 * 是为了赢过 theme 自己那条 :host([appearance=...]) —— 内联样式优先级高于任何作者样式表规则，
 * 于是一处覆盖同时压住 light / dark / system 三个分支。
 *
 * 强调色背景的前景色由 Go 在快照里按对比度算好下发（presets[].onAccent），前端只查表：
 * 对比度规则是与 macOS 色板绑定的产品事实，不该在前端再实现一遍。
 */
const themeStyle = computed(() => {
  const style: Record<string, string> = {
    '--interweave-text-font-size': `${settings.uiFontSize}px`,
    '--interweave-code-font-size': `${settings.codeFontSize}px`
  }
  // 默认蓝交回 web-ui-theme 自身分档（浅色 #0088fe / 深色 #0a84ff），非默认色才显式覆写。
  if (settings.accent !== PLACEHOLDER_SNAPSHOT.accent) {
    style['--wui-color-accent'] = settings.accent
    style['--wui-color-on-accent'] = onAccentFor(settings.accent, settings.presets)
  }
  return style
})

/*
 * 界面缩放的档位由 Go 拥有（菜单改档、设置面板选档都走 settings service），窗口缩放只能经
 * Wails runtime 执行：快照里每出现一个新档位就把它落到窗口上。immediate 那一跳发生在占位
 * 快照（100%），真正的档位随首次读取到达，此时启动层还盖着，用户看不到未缩放的界面。
 */
watch(
  () => settings.zoom,
  zoom => {
    if (!hasWailsRuntime()) return
    void Window.SetZoom(zoom / 100)
  },
  { immediate: true }
)

watch(
  () => [settings.uiFontSize, settings.codeFontSize] as const,
  ([uiFontSize, codeFontSize]) => {
    if (typeof document === 'undefined') return
    const root = document.documentElement.style
    root.setProperty('--interweave-text-font-size', `${uiFontSize}px`)
    root.setProperty('--interweave-code-font-size', `${codeFontSize}px`)
  },
  { immediate: true }
)
</script>

<template>
  <!-- no-reveal 以「存在/移除」表达压制：`|| undefined` 不能省，直接绑 suppressed 会把
       false 序列化成 "false" 而恒真。Linux WebKitGTK + GTK4 下 document.startViewTransition
       会触发底层 SIGSEGV，因此在 Linux 桌面端常驻压制圆形揭示动画。 -->
  <web-ui-theme
    :appearance="settings.appearance"
    :motion="settings.reducedMotion ? 'reduced' : 'system'"
    :no-reveal="suppressed || isLinuxPlatform() || undefined"
    :style="themeStyle"
  >
    <!-- 等首个 locale catalog 提交完毕后再挂载主壳层，避免首帧与启动期提示露出 [i18n-404:*] 占位符。 -->
    <AppLayout v-if="localeReady" />
  </web-ui-theme>
</template>
