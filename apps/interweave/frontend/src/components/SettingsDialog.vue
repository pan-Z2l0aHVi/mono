<script setup lang="ts">
import type {
  WebUiDialog,
  WebUiEvent,
  WebUiInput,
  WebUiSegmented,
  WebUiSelect,
  WebUiSlider,
  WebUiSwitch
} from '@greypan/web-ui'
import { toast } from '@greypan/web-ui'
import { akarIconsCircleCheck, lucideCopy, lucideInfo, lucideRefreshCw } from '@greypan/web-ui/icons'
import { storeToRefs } from 'pinia'
import { computed, onScopeDispose, ref, watch } from 'vue'

import { metadataLabelClass } from '@/components/library/presentation'
import PressDrawIcon from '@/components/PressDrawIcon.vue'
import SyncFoldersSettings from '@/components/SyncFoldersSettings.vue'
import { webUiCloseLabel } from '@/i18n'
import { createLibraryRuntime } from '@/services/library'
import { useSettingsStore, type LocalePreference, type ThemeAppearance } from '@/stores/settings'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const settings = useSettingsStore()
const libraryRuntime = createLibraryRuntime()
const {
  locale,
  appearance,
  accent,
  reducedMotion,
  minimizeToTrayOnClose,
  mcpEnabled,
  mcpPort,
  mcpStatus,
  presets,
  zoom,
  zoomPresets
} = storeToRefs(settings)
const settingsRowClass = 'flex min-w-0 items-center justify-between gap-4 py-2'

type SettingsTab = 'general' | 'appearance' | 'library'

/** panel 选择在会话内保持，不入存储：重开设置回到「常规」才是预期的落点。 */
const activeTab = ref<SettingsTab>('general')

/** MCP 端口输入框的编辑草稿；持久化与合法性校验统一归 Go，提交后回落到真实值。 */
const mcpPortDraft = ref(String(mcpPort.value))
const mcpEndpointCopied = ref(false)
const mcpRetrying = ref(false)
let copyResetTimer: ReturnType<typeof setTimeout> | null = null

function clearCopyTimer() {
  if (copyResetTimer !== null) {
    clearTimeout(copyResetTimer)
    copyResetTimer = null
  }
}

onScopeDispose(clearCopyTimer)

watch(mcpPort, port => {
  mcpPortDraft.value = String(port)
})

watch(
  () => props.open,
  open => {
    if (open) {
      activeTab.value = 'general'
      mcpPortDraft.value = String(mcpPort.value)
      void settings.loadMCPStatus()
    } else {
      clearCopyTimer()
      mcpEndpointCopied.value = false
    }
  },
  { flush: 'sync' }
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

/** 始终展示 127.0.0.1 地址，避免客户端把 localhost 解析为 IPv6 ::1 导致连接失败（ADR-0027）。 */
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
    return mcpStatus.value.lastError ? 'bg-(--wui-color-warning,#e69500)' : 'bg-(--wui-color-success,#18895e)'
  }
  if (mcpStatus.value.state === 'error') return 'bg-(--wui-color-danger,#e43535)'
  return 'bg-(--wui-color-text-tertiary,#9c9ca6)'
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
  if (isSettingsTab(next)) activeTab.value = next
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

function handleMinimizeToTrayOnCloseChange(event: Event) {
  void settings.setMinimizeToTrayOnClose((event.currentTarget as WebUiSwitch).checked)
}

function handleMCPEnabledChange(event: Event) {
  void settings.setMCPEnabled((event.currentTarget as WebUiSwitch).checked)
}

function handleMCPPortInput(event: Event) {
  mcpPortDraft.value = (event.currentTarget as WebUiInput).value
}

async function commitMCPPort(rawValue: string) {
  const trimmed = rawValue.trim()
  if (trimmed === String(mcpPort.value)) {
    mcpPortDraft.value = String(mcpPort.value)
    return
  }
  const parsed = /^\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : 0
  await settings.setMCPPort(parsed)
  mcpPortDraft.value = String(mcpPort.value)
}

function handleMCPPortChange(event: Event) {
  void commitMCPPort((event.currentTarget as WebUiInput).value)
}

function handleMCPPortKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter') return
  void commitMCPPort((event.currentTarget as WebUiInput).value)
}

async function copyMCPEndpoint() {
  const url = mcpEndpointUrl.value
  if (!url) return
  try {
    await libraryRuntime.system.writeClipboardText(url)
    mcpEndpointCopied.value = true
    clearCopyTimer()
    copyResetTimer = setTimeout(() => {
      mcpEndpointCopied.value = false
      copyResetTimer = null
    }, 2000)
  } catch {
    toast.warning('无法写入剪贴板，请重试')
  }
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
    aria-dialog-label="设置"
    :aria-close-label="webUiCloseLabel()"
    class="[--wui-dialog-width:min(90vw,480px)] [--wui-dialog-inline-padding:20px] [--wui-dialog-desc-focus-padding:24px] [--wui-dialog-max-height:max(0px,calc(min(90vh,408px)_-_160px))]"
    @open-change="handleOpenChange"
  >
    <div slot="header" class="-mr-[38px] flex w-[calc(100%+38px)] flex-col gap-4 font-normal">
      <h2 class="m-0 font-semibold text-(--wui-color-text)">设置</h2>
      <web-ui-segmented :value="activeTab" aria-label="设置分区" @change="handleTabChange">
        <web-ui-segmented-trigger v-for="tab in TABS" :key="tab.value" :value="tab.value">
          <span class="inline-block w-[calc((min(90vw,480px)_-_120px)/3)] text-center">{{ tab.label }}</span>
        </web-ui-segmented-trigger>
      </web-ui-segmented>
    </div>

    <div class="flex min-h-(--wui-dialog-max-height) flex-col">
      <!-- 通用：「界面语言」放在首位，其下为本地 MCP 服务配置与托盘行为。 -->
      <div v-if="activeTab === 'general'" class="flex flex-col">
        <div :class="settingsRowClass">
          <span class="text-sm text-(--wui-color-text)">界面语言</span>
          <web-ui-select
            portal
            :value="locale"
            aria-label="界面语言"
            class="[--wui-input-width:152px]"
            @change="handleLocaleChange"
          >
            <web-ui-option v-for="item in LOCALE_OPTIONS" :key="item.value" :value="item.value">
              {{ item.label }}
            </web-ui-option>
          </web-ui-select>
        </div>

        <div :class="settingsRowClass">
          <div class="flex min-w-0 flex-col gap-0.5">
            <div class="flex items-center gap-1">
              <span class="text-sm text-(--wui-color-text)">启用 MCP 服务</span>
              <web-ui-tooltip portal content="允许外部 AI 客户端通过本地 MCP 协议连接本 APP。仅建议在受信任的环境开启">
                <web-ui-button icon variant="ghost" size="22" aria-label="启用 MCP 服务说明">
                  <web-ui-icon :icon="lucideInfo" :size="14" class="text-(--wui-color-text-tertiary,#a0a0a6)" />
                </web-ui-button>
              </web-ui-tooltip>
            </div>
            <div class="flex items-center gap-1.5">
              <span class="inline-block size-1.5 shrink-0 rounded-full" :class="mcpStatusDotClass" aria-hidden="true" />
              <span :class="metadataLabelClass">{{ mcpStatusLabel }}</span>
            </div>
          </div>
          <web-ui-switch :checked="mcpEnabled" aria-label="启用 MCP 服务" @change="handleMCPEnabledChange" />
        </div>

        <div :class="settingsRowClass">
          <span class="text-sm text-(--wui-color-text)">MCP 端口</span>
          <web-ui-input
            :value="mcpPortDraft"
            inputmode="numeric"
            placeholder="1024–65535"
            aria-label="MCP 端口"
            class="[--wui-input-width:104px]"
            @input="handleMCPPortInput"
            @change="handleMCPPortChange"
            @keydown="handleMCPPortKeydown"
          />
        </div>

        <div v-if="mcpEndpointUrl" class="flex min-w-0 items-center justify-between gap-2 pb-1.5">
          <code
            class="min-w-0 truncate rounded bg-black/5 px-1.5 py-0.5 font-mono text-xs text-(--wui-color-text-secondary) dark:bg-white/8"
            >{{ mcpEndpointUrl }}</code
          >
          <web-ui-tooltip portal :content="mcpEndpointCopied ? '已复制' : '复制地址'">
            <web-ui-button
              icon
              variant="ghost"
              size="24"
              :aria-label="mcpEndpointCopied ? '已复制 MCP 服务地址' : '复制 MCP 服务地址'"
              @click="copyMCPEndpoint"
            >
              <PressDrawIcon>
                <web-ui-icon
                  v-if="mcpEndpointCopied"
                  :icon="akarIconsCircleCheck"
                  :size="14"
                  class="text-(--wui-color-success)"
                />
                <web-ui-icon v-else :icon="lucideCopy" :size="14" />
              </PressDrawIcon>
            </web-ui-button>
          </web-ui-tooltip>
        </div>

        <div
          v-if="mcpStatus.lastError"
          class="flex min-w-0 items-center justify-between gap-2 pb-1.5 text-xs text-(--wui-color-danger,#e43535)"
        >
          <span class="min-w-0 truncate" :title="mcpStatus.lastError">{{ mcpStatus.lastError }}</span>
          <web-ui-button
            variant="ghost"
            size="24"
            :loading="mcpRetrying"
            aria-label="重试启动 MCP 服务"
            @click="handleRetryMCP"
          >
            <web-ui-icon slot="prefix" :icon="lucideRefreshCw" :size="12" />
            重试
          </web-ui-button>
        </div>

        <div :class="settingsRowClass">
          <span class="text-sm text-(--wui-color-text)">关闭时最小化到托盘</span>
          <web-ui-switch
            :checked="minimizeToTrayOnClose"
            aria-label="关闭时最小化到托盘"
            @change="handleMinimizeToTrayOnCloseChange"
          />
        </div>
      </div>

      <div v-else-if="activeTab === 'appearance'" class="flex flex-col">
        <!--
          主题三态切到 system 时 web-ui-theme 走自己的圆形揭示过渡：那个动画跟着
          resolved appearance 的变化跑，宿主只改 appearance attribute，不绕过它。
        -->
        <div :class="settingsRowClass">
          <span class="text-sm text-(--wui-color-text)">主题</span>
          <web-ui-segmented :value="appearance" aria-label="主题模式" variant="raised" @change="handleAppearanceChange">
            <web-ui-segmented-trigger v-for="item in THEME_APPEARANCES" :key="item.value" :value="item.value">
              {{ item.label }}
            </web-ui-segmented-trigger>
          </web-ui-segmented>
        </div>

        <fieldset class="flex flex-wrap items-center justify-between gap-3 border-0 px-0 py-2">
          <legend class="sr-only">颜色</legend>
          <span class="text-sm text-(--wui-color-text)" aria-hidden="true">颜色</span>
          <div class="flex flex-wrap items-center justify-end">
            <label
              v-for="preset in presets"
              :key="preset.value"
              class="relative grid size-8 shrink-0 cursor-pointer place-items-center"
            >
              <input
                type="radio"
                name="accent"
                :value="preset.value"
                :checked="accent === preset.value"
                :tabindex="accent === preset.value ? 0 : -1"
                :aria-label="`强调色 ${preset.label}`"
                class="peer absolute inset-0 size-full cursor-pointer opacity-0"
                @change="pickAccent(preset.value)"
              />
              <span
                class="size-5 rounded-full peer-checked:outline-2 peer-checked:outline-offset-2 peer-checked:outline-(--wui-color-accent) peer-focus-visible:ring-3 peer-focus-visible:ring-(--wui-color-focus-ring) peer-focus-visible:ring-offset-4"
                :style="{ backgroundColor: preset.value }"
                aria-hidden="true"
              />
            </label>
          </div>
        </fieldset>

        <!--
          与其它设置行同一布局：标题与轨道同行，控件在右侧。轨道宽 224px，右端从内容右缘
          左移 10px（文案半宽 12px 减去刻度点 2px 内缩），于是最后一个刻度文案的右缘正好
          落在内容右缘，与其它控件的右缘对齐。文案以刻度点中心对齐，与刻度点相隔 8px，
          只写档位名，悬停时不显示文本光标。
        -->
        <div class="flex items-center justify-between gap-4 pt-2 pb-8">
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

        <div :class="settingsRowClass">
          <span class="text-sm text-(--wui-color-text)">削弱动画效果</span>
          <web-ui-switch :checked="reducedMotion" aria-label="削弱动画效果" @change="handleReducedMotionChange" />
        </div>
      </div>

      <SyncFoldersSettings v-else />
    </div>
  </web-ui-dialog>
</template>
