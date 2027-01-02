<script setup lang="ts">
import { copyToClipboard } from '@greypan/browser-kit'
import { lucidePuzzle, lucideRefreshCw, lucideSettings, lucideUpload } from '@greypan/icons/lucide'
import type { WebUiDrawer, WebUiEvent } from '@greypan/web-ui'
import { computed, ref, watch } from 'vue'

import CopyIconButton from '@/components/copy-icon-button/index.vue'
import { useCopiedState } from '@/composables/use-copied-state'
import { useLingering } from '@/composables/use-lingering'
import { currentLocale } from '@/i18n'
import {
  resolveExtensionManifestText,
  type ExtensionInstallProgressPayload,
  type ExtensionState
} from '@/services/extensions'

const MAX_COLLAPSED_FORMATS = 12

const props = defineProps<{
  open: boolean
  extension: ExtensionState | null
  mobile: boolean
  logoUrl: string | null
  sizeText: string | null
  installing: boolean
  updating: boolean
  hasUpdate: boolean
  installProgress: ExtensionInstallProgressPayload
  installProgressText: string
  uninstalling: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  install: [extension: ExtensionState]
  uninstall: [extension: ExtensionState]
  update: [extension: ExtensionState]
  export: [extension: ExtensionState]
  'open-settings': [extension: ExtensionState]
  logoError: [extensionId: string]
}>()

const placement = computed(() => (props.mobile ? 'bottom' : 'right'))
const renderedExtension = useLingering(() => props.extension)
const formatsExpanded = ref(false)

watch(
  () => props.extension?.manifest.id,
  () => {
    formatsExpanded.value = false
  }
)

const localized = computed(() => {
  const ext = renderedExtension.value
  if (!ext) {
    return { name: '', summary: '', description: '' }
  }
  return resolveExtensionManifestText(ext.manifest, currentLocale.value)
})

const sourceLabel = computed(() => {
  const ext = renderedExtension.value
  if (!ext) return ''
  return ext.source === 'builtin' ? '内置' : '三方'
})

const connectivityLabel = computed(() => {
  const ext = renderedExtension.value
  if (!ext) return ''
  return ext.manifest.connectivity === 'online' ? '联网' : '离线'
})

const canOpenSettings = computed(() => {
  const ext = renderedExtension.value
  return Boolean(ext && ext.installed && ext.enabled && ext.manifest.frontend?.settings)
})

const quickActionsGridClass = computed(() => {
  let count = 1 // 导出
  if (renderedExtension.value?.source === 'builtin' && props.hasUpdate) count += 1
  if (canOpenSettings.value) count += 1
  if (count >= 3) return 'grid-cols-3'
  if (count === 2) return 'grid-cols-2'
  return 'grid-cols-1'
})

const statusLabel = computed(() => {
  const ext = renderedExtension.value
  if (!ext) return ''
  if (props.updating) return '更新中'
  if (props.installing) return '下载中'
  return ext.installed ? '已安装' : '未安装'
})

interface CapabilitySlotView {
  slot: string
  label: string
  formats: string[]
}

function slotDisplayLabel(slot: string): string {
  if (slot === 'preview') return '文件预览与编辑'
  if (slot === 'settings') return '设置页面'
  return slot
}

const capabilitySlots = computed<CapabilitySlotView[]>(() => {
  const frontend = renderedExtension.value?.manifest.frontend
  if (!frontend) return []
  const result: CapabilitySlotView[] = []
  if (frontend.preview) {
    const formats = Array.isArray(frontend.preview.fileExtensions)
      ? frontend.preview.fileExtensions.filter(
          (item): item is string => typeof item === 'string' && item.trim().length > 0
        )
      : []
    result.push({
      slot: 'preview',
      label: slotDisplayLabel('preview'),
      formats
    })
  }
  if (frontend.settings) {
    result.push({
      slot: 'settings',
      label: slotDisplayLabel('settings'),
      formats: []
    })
  }
  return result
})

const { copiedKey: copiedId, markCopied } = useCopiedState(1200)

function copyExtensionId(id: string) {
  void copyToClipboard(id)
  markCopied(id)
}

function handleOpenChange(event: WebUiEvent<WebUiDrawer, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  emit('update:open', event.detail.open)
}

const quickButtonClass =
  'detail-quick-button grid h-16 min-w-0 w-full box-border content-center justify-items-center gap-[3px] rounded-[18px] border-0 bg-(--wui-color-surface) py-2 text-(--wui-color-accent) [font:inherit] disabled:cursor-default disabled:opacity-40 enabled:hover:bg-[color-mix(in_srgb,var(--wui-color-text)_5%,var(--wui-color-surface))] enabled:active:bg-[color-mix(in_srgb,var(--wui-color-text)_10%,var(--wui-color-surface))]'
</script>

<template>
  <web-ui-drawer
    page-shift
    data-extension-detail-drawer
    :open="open"
    :placement="placement"
    .ariaDialogLabel="'扩展详情'"
    :draggable="mobile || undefined"
    fullable
    controlled
    class="[--wui-drawer-width:360px] [--wui-drawer-content-padding-top:0px] mobile:[--wui-drawer-height:85vh] mobile:[--wui-drawer-inset:0px]"
    @open-change="handleOpenChange"
  >
    <div
      slot="header"
      class="min-w-0 truncate font-semibold text-[length:var(--wui-font-size-title,18px)] leading-[var(--wui-line-height-tight,1.2)] text-(--wui-color-text)"
    >
      扩展详情
    </div>

    <div
      v-if="renderedExtension"
      class="text-left text-[length:var(--wui-font-size,14px)] leading-[1.4] text-(--wui-color-text)"
    >
      <div>
        <div class="flex items-center gap-4 pt-1 pb-3">
          <div
            class="wui-no-select grid size-[68px] shrink-0 place-items-center overflow-hidden rounded-[22.37%] bg-(--wui-color-surface-control)"
          >
            <img
              v-if="logoUrl"
              :src="logoUrl"
              :alt="`${localized.name} 图标`"
              class="block size-full object-cover"
              @error="emit('logoError', renderedExtension.manifest.id)"
            />
            <web-ui-icon
              v-else
              :icon="lucidePuzzle"
              :size="32"
              class="text-(--wui-color-text-secondary)"
              aria-hidden="true"
            />
          </div>
          <div class="grid min-w-0 gap-1">
            <h2
              data-extension-detail-name
              class="m-0 text-base leading-snug font-bold wrap-anywhere text-(--wui-color-text)"
            >
              {{ localized.name }}
            </h2>
            <p class="m-0 flex flex-wrap items-center gap-1.5 text-xs text-(--wui-color-text-secondary)">
              <span>v{{ renderedExtension.manifest.version }}</span>
              <span aria-hidden="true">·</span>
              <span>{{ sourceLabel }}</span>
              <span aria-hidden="true">·</span>
              <span>{{ connectivityLabel }}</span>
            </p>
          </div>
        </div>

        <div v-if="renderedExtension.installed" class="mb-3">
          <div
            v-if="updating"
            data-extension-detail-update-progress
            class="flex items-center justify-between gap-3 rounded-[18px] bg-(--wui-color-surface) px-4 py-3"
          >
            <span class="text-sm text-(--wui-color-text)">正在更新…</span>
            <div class="inline-flex shrink-0 items-center gap-2">
              <web-ui-progress-circle
                v-if="installProgress.total > 0"
                variant="ring"
                value-placement="left"
                :value="installProgress.percent"
                :max="100"
                class="[--wui-progress-circle-size:18px] [--wui-progress-circle-stroke-width:14] gap-1.5 text-xs font-medium text-(--wui-color-text-secondary)"
              >
                {{ installProgressText }}
              </web-ui-progress-circle>
              <template v-else>
                <span class="text-xs font-medium text-(--wui-color-text-secondary)">
                  {{ installProgressText }}
                </span>
                <web-ui-spinner :size="14" />
              </template>
            </div>
          </div>
          <div v-else class="grid gap-2.5" :class="quickActionsGridClass">
            <button
              v-if="renderedExtension.source === 'builtin' && hasUpdate"
              type="button"
              data-extension-detail-update-button
              :class="quickButtonClass"
              @click="emit('update', renderedExtension)"
            >
              <span class="grid size-[22px] place-items-center" aria-hidden="true">
                <web-ui-icon :icon="lucideRefreshCw" :size="18" />
              </span>
              <span>更新</span>
            </button>
            <button
              v-if="canOpenSettings"
              type="button"
              data-extension-detail-open-settings-button
              :class="quickButtonClass"
              @click="emit('open-settings', renderedExtension)"
            >
              <span class="grid size-[22px] place-items-center" aria-hidden="true">
                <web-ui-icon :icon="lucideSettings" :size="18" />
              </span>
              <span>打开设置</span>
            </button>
            <button type="button" :class="quickButtonClass" @click="emit('export', renderedExtension)">
              <span class="grid size-[22px] place-items-center" aria-hidden="true">
                <web-ui-icon :icon="lucideUpload" :size="18" />
              </span>
              <span>导出</span>
            </button>
          </div>
        </div>
        <div v-else class="mb-3">
          <div
            v-if="installing"
            data-extension-detail-install-progress
            class="flex items-center justify-between gap-3 rounded-[18px] bg-(--wui-color-surface) px-4 py-3"
          >
            <span class="text-sm text-(--wui-color-text)">正在下载…</span>
            <div class="inline-flex shrink-0 items-center gap-2">
              <web-ui-progress-circle
                v-if="installProgress.total > 0"
                variant="ring"
                value-placement="left"
                :value="installProgress.percent"
                :max="100"
                class="[--wui-progress-circle-size:18px] [--wui-progress-circle-stroke-width:14] gap-1.5 text-xs font-medium text-(--wui-color-text-secondary)"
              >
                {{ installProgressText }}
              </web-ui-progress-circle>
              <template v-else>
                <span class="text-xs font-medium text-(--wui-color-text-secondary)">
                  {{ installProgressText }}
                </span>
                <web-ui-spinner :size="14" />
              </template>
            </div>
          </div>
          <web-ui-button
            v-else
            data-extension-detail-install-button
            variant="secondary"
            size="36"
            full
            class="[--wui-button-color:var(--wui-color-accent)]"
            @click="emit('install', renderedExtension)"
          >
            安装
          </web-ui-button>
        </div>

        <p class="mx-3.5 mt-4 mb-1.5 text-xs text-(--wui-color-text-secondary)">简介</p>
        <div class="mb-3 overflow-hidden rounded-[18px] bg-(--wui-color-surface) px-4 py-3">
          <p
            data-extension-detail-description
            class="wui-selectable m-0 text-sm leading-relaxed break-words text-(--wui-color-text)"
          >
            {{ localized.description }}
          </p>
        </div>

        <template v-if="capabilitySlots.length > 0">
          <p class="mx-3.5 mt-4 mb-1.5 text-xs text-(--wui-color-text-secondary)">支持能力</p>
          <div class="mb-3 overflow-hidden rounded-[18px] bg-(--wui-color-surface)">
            <div
              v-for="cap in capabilitySlots"
              :key="cap.slot"
              class="relative grid gap-2.5 px-4 py-3 not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--interweave-divider)"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="text-sm font-medium text-(--wui-color-text)">{{ cap.label }}</span>
                <span v-if="cap.formats.length > 0" class="text-xs text-(--wui-color-text-secondary)">
                  {{ cap.formats.length }} 种格式
                </span>
              </div>
              <div v-if="cap.formats.length > 0" data-extension-detail-formats class="flex flex-wrap gap-1.5">
                <span
                  v-for="extName in formatsExpanded ? cap.formats : cap.formats.slice(0, MAX_COLLAPSED_FORMATS)"
                  :key="extName"
                  class="rounded-full bg-(--wui-color-surface-control) px-2 py-0.5 font-mono text-xs text-(--wui-color-text-secondary)"
                >
                  {{ extName }}
                </span>
              </div>
              <web-ui-button
                v-if="cap.formats.length > MAX_COLLAPSED_FORMATS"
                data-extension-detail-toggle-formats
                class="justify-self-start -ml-2 [--wui-button-color:var(--wui-color-accent)] [--wui-font-size:13px]"
                variant="ghost"
                size="24"
                @click="formatsExpanded = !formatsExpanded"
              >
                {{ formatsExpanded ? '收起' : '展开全部' }}
              </web-ui-button>
            </div>
          </div>
        </template>

        <p class="mx-3.5 mt-4 mb-1.5 text-xs text-(--wui-color-text-secondary)">详细信息</p>
        <div
          data-extension-detail-info
          class="overflow-hidden rounded-[18px] bg-(--wui-color-surface)"
          :class="renderedExtension.installed ? 'mb-3' : ''"
        >
          <div
            data-extension-detail-row="status"
            class="relative box-border flex min-h-10 items-center gap-2.5 px-4 py-2 text-xs not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--interweave-divider)"
          >
            <span class="flex-1 text-sm text-(--wui-color-text)">状态</span>
            <small class="text-right text-(--wui-color-text-secondary) [font-size:inherit]">{{ statusLabel }}</small>
          </div>
          <div
            data-extension-detail-row="source"
            class="relative box-border flex min-h-10 items-center gap-2.5 px-4 py-2 text-xs not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--interweave-divider)"
          >
            <span class="flex-1 text-sm text-(--wui-color-text)">来源</span>
            <small class="text-right text-(--wui-color-text-secondary) [font-size:inherit]">{{ sourceLabel }}</small>
          </div>
          <div
            data-extension-detail-row="version"
            class="relative box-border flex min-h-10 items-center gap-2.5 px-4 py-2 text-xs not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--interweave-divider)"
          >
            <span class="flex-1 text-sm text-(--wui-color-text)">版本</span>
            <small class="text-right text-(--wui-color-text-secondary) [font-size:inherit]">
              v{{ renderedExtension.manifest.version }}
            </small>
          </div>
          <div
            v-if="sizeText"
            data-extension-detail-row="size"
            class="relative box-border flex min-h-10 items-center gap-2.5 px-4 py-2 text-xs not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--interweave-divider)"
          >
            <span class="flex-1 text-sm text-(--wui-color-text)">大小</span>
            <small class="text-right text-(--wui-color-text-secondary) [font-size:inherit]">
              {{ sizeText }}
            </small>
          </div>
          <div
            data-extension-detail-row="connectivity"
            class="relative box-border flex min-h-10 items-center gap-2.5 px-4 py-2 text-xs not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--interweave-divider)"
          >
            <span class="flex-1 text-sm text-(--wui-color-text)">运行方式</span>
            <small class="text-right text-(--wui-color-text-secondary) [font-size:inherit]">{{
              connectivityLabel
            }}</small>
          </div>
          <div
            data-extension-detail-row="id"
            class="relative box-border grid gap-1 px-4 py-2.5 text-xs not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--interweave-divider)"
          >
            <span class="text-sm text-(--wui-color-text)">扩展 ID</span>
            <div class="grid grid-cols-[minmax(0,1fr)_36px] items-center gap-x-2">
              <small class="wui-selectable min-w-0 font-mono wrap-anywhere text-xs text-(--wui-color-text-secondary)">
                {{ renderedExtension.manifest.id }}
              </small>
              <CopyIconButton
                class="justify-self-end"
                :copied="copiedId === renderedExtension.manifest.id"
                :tooltip="copiedId === renderedExtension.manifest.id ? '已复制' : '复制扩展 ID'"
                :label="
                  copiedId === renderedExtension.manifest.id
                    ? `已复制 ${renderedExtension.manifest.id}`
                    : `复制 ${renderedExtension.manifest.id}`
                "
                :icon-size="15"
                :portal="false"
                @copy="copyExtensionId(renderedExtension.manifest.id)"
              />
            </div>
          </div>
        </div>

        <div v-if="renderedExtension.installed" class="rounded-[18px] bg-(--wui-color-surface)">
          <button
            type="button"
            data-extension-detail-uninstall-button
            :disabled="uninstalling"
            class="min-h-10 w-full rounded-[18px] border-0 bg-transparent px-4 py-2 text-left text-(--interweave-ios-destructive) [font:inherit] disabled:cursor-default disabled:opacity-50 enabled:hover:bg-(--wui-color-state-layer-hover) enabled:active:bg-(--wui-color-state-layer-active)"
            @click="emit('uninstall', renderedExtension)"
          >
            {{ uninstalling ? '正在卸载…' : '卸载扩展' }}
          </button>
        </div>
      </div>
    </div>
  </web-ui-drawer>
</template>
