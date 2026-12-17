<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import type { ImagePreviewHandle, WebUiDialog, WebUiEvent, WebUiSwitch } from '@greypan/web-ui'
import { imagePreview } from '@greypan/web-ui/components/image-preview'
import {
  akarIconsCircleCheck,
  andrsrxnCheckBadge,
  emojioneMonotoneStopButton,
  lucideChevronRight,
  lucideFile,
  wordpressDashboard
} from '@greypan/web-ui/icons'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { Virtualizer } from 'virtua/vue'
import { computed, onBeforeUnmount, watch } from 'vue'

import { MONO_DIGITS_CLASS, MonoDigits } from '@/components/mono-digits'
import { useLingering } from '@/composables/use-lingering'
import { useOverlayScrollbarsViewport } from '@/composables/use-overlay-scrollbars-viewport'
import { currentLocale, formatLocalizedNumber } from '@/i18n'
import { doubleArrowRight } from '@/utils/library/icons'
import { formatBatchTimeEstimate, formatDate, formatListJoin, formatSize } from '@/utils/library/presentation'
import {
  resourceDialogColumnClass,
  resourceDialogQueueClass,
  resourceDialogScrollbarFocusClass
} from '@/utils/library/resource-dialog-styles'
import type { LibraryRestoreQueueItem } from '@/utils/library/restore'
import { formatMatchReason, type RestoreSession } from '@/utils/library/restore-session'

import ResourceLinkDialog from '../resource-link-dialog/index.vue'

import RestoreRow from './components/restore-row/index.vue'

const props = defineProps<{
  open: boolean
  mobile: boolean
  session: RestoreSession
}>()
const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const {
  queue,
  busy,
  activeItemId,
  scanChoiceOpen,
  includeOtherUnavailable,
  otherUnavailableFiles,
  candidateItem,
  candidates,
  scanProgress,
  scanning,
  stopping,
  scanIncomplete,
  prepared,
  editingUrlItem,
  urlDraft,
  conflictPrompt,
  previews,
  pendingItems,
  readyItems,
  locked,
  canClose
} = props.session

const scanTargetCount = computed(
  () =>
    queue.value.filter(item => item.kind === 'file').length +
    (includeOtherUnavailable.value ? otherUnavailableFiles.value.length : 0)
)
const scanTimeEstimate = computed(() => formatBatchTimeEstimate(scanTargetCount.value))
const stopScanButtonLabel = computed(() => (stopping.value ? '正在停止' : '停止扫描'))
const scanScopeDescription = computed(() => '选择要查找的位置，包含其中所有子文件夹')
const scanScopeEstimateSeparator = computed(() => (currentLocale.value === 'en' ? '. ' : '，'))
const otherUnavailableFilesLabel = computed(() => `同时查找其他 ${otherUnavailableFiles.value.length} 条失效文件`)
function columnItemCountLabel(count: number) {
  return `${count} 项`
}
function candidateFilename(path: string) {
  return path.split(/[\\/]/).pop() || path
}
const renderedCandidateItem = useLingering(candidateItem)
const pendingColumnScroll = useOverlayScrollbarsViewport()
const readyColumnScroll = useOverlayScrollbarsViewport()

function columnScrollState(column: 'pending' | 'ready') {
  return column === 'pending' ? pendingColumnScroll : readyColumnScroll
}

/*
 * 已找到的图像资源行：缩略图点开 web-ui imagePreview 看高清图（与导入弹窗同一组件）。
 * 预览是顶层模态，弹窗关闭/组件卸载时必须随手收掉，避免孤儿浮层留在页面上。
 * 声明要放在下方 props.open 的 immediate watch 之前——watch 首跑就会引用 closeRowImagePreview。
 */
let rowImagePreview: ImagePreviewHandle | null = null

function closeRowImagePreview() {
  const handle = rowImagePreview
  rowImagePreview = null
  handle?.close()
}

function openRowImagePreview(item: LibraryRestoreQueueItem) {
  const preview = previews.value[item.id]
  if (!preview || preview.kind !== 'image' || !preview.mediaUrl) return
  closeRowImagePreview()
  const handle = imagePreview({
    images: [{ src: preview.mediaUrl, alt: item.resourceTitle }],
    index: 0,
    toolbar: !props.mobile,
    swipe: props.mobile
  })
  rowImagePreview = handle
  void handle.closed.then(() => {
    if (rowImagePreview === handle) rowImagePreview = null
  })
}

watch(
  () => props.open,
  open => {
    if (open) renderedCandidateItem.value = null
    else closeRowImagePreview()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  closeRowImagePreview()
})

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget || !canClose.value) return
  emit('update:open', event.detail.open)
}
</script>

<template>
  <web-ui-dialog
    :open="open"
    controlled
    no-backdrop-close
    .noEscapeClose="!canClose"
    footer-orientation="horizontal"
    :style="{
      '--wui-dialog-footer-justify': mobile ? undefined : 'flex-end',
      '--wui-dialog-max-height': mobile ? 'calc(min(90vh, 700px) - 130px)' : 'calc(min(82vh, 560px) - 130px)',
      '--wui-dialog-title-gap': '8px'
    }"
    class="[--wui-dialog-width:min(90vw,880px)]"
    @open-change="handleOpenChange"
  >
    <span slot="header">找回资源</span>
    <div class="flex h-(--wui-dialog-max-height) min-h-0 flex-col">
      <div
        class="grid min-h-0 flex-1"
        :class="
          mobile
            ? 'grid-cols-1 grid-rows-[minmax(0,1fr)_20px_minmax(0,1fr)]'
            : 'grid-cols-[minmax(0,1fr)_36px_minmax(0,1fr)]'
        "
      >
        <template v-for="column in ['pending', 'ready']" :key="column">
          <section :class="resourceDialogColumnClass" :aria-label="column === 'pending' ? '待找回' : '已找到'">
            <div class="flex h-7 min-w-0 items-center justify-between gap-2">
              <h3 class="m-0 text-base leading-6 font-semibold text-(--wui-color-text)">
                {{ column === 'pending' ? '待找回' : '已找到' }}
              </h3>
              <span class="text-xs text-(--wui-color-text-secondary)"
                ><MonoDigits :text="columnItemCountLabel((column === 'pending' ? pendingItems : readyItems).length)"
              /></span>
            </div>
            <div
              v-if="!(column === 'pending' ? pendingItems : readyItems).length"
              class="grid h-full min-h-0 place-items-center rounded-[18px] bg-white p-4 dark:bg-(--wui-color-surface-raised)"
            >
              <web-ui-empty
                :size="40"
                :title="
                  column === 'pending'
                    ? readyItems.length
                      ? '待找回资源已全部匹配'
                      : '暂无失效资源'
                    : '尚未匹配到新位置'
                "
                :description="
                  column === 'pending'
                    ? readyItems.length
                      ? '请在右侧核对新位置，点击「确认找回」完成更新。'
                      : '当前所有资源均可正常访问，关闭窗口即可返回资源库。'
                    : '点击左侧条目手动找回，或使用左下角「一键扫描」批量查找。'
                "
                class="[--wui-empty-min-height:0] [--wui-empty-padding:0]"
              >
                <web-ui-icon
                  v-if="column === 'pending' && readyItems.length"
                  slot="icon"
                  :icon="andrsrxnCheckBadge"
                  :size="40"
                />
              </web-ui-empty>
            </div>
            <OverlayScrollbarsComponent
              v-else
              :options="appScrollbarsOptions"
              :class="[resourceDialogQueueClass, resourceDialogScrollbarFocusClass]"
              @os-initialized="columnScrollState(column).onInitialized"
              @os-destroyed="columnScrollState(column).onDestroyed"
            >
              <Virtualizer
                :key="columnScrollState(column).viewport.value ? 'os-viewport' : 'fallback'"
                :data="column === 'pending' ? pendingItems : readyItems"
                as="ol"
                item="li"
                :item-size="64"
                :buffer-size="256"
                :ssr-count="16"
                :scroll-ref="columnScrollState(column).viewport.value"
                class="m-0 list-none p-0"
              >
                <template #default="{ item, index }">
                  <RestoreRow
                    :key="item.id"
                    :item="item"
                    :pending="column === 'pending'"
                    :location="prepared[item.id] ?? ''"
                    :preview="previews[item.id]"
                    :source="session.previewSource(item.id)"
                    :locked="locked"
                    :active="activeItemId === item.id"
                    :is-last="index === (column === 'pending' ? pendingItems.length : readyItems.length) - 1"
                    @prepare="session.prepare(item)"
                    @cancel-prepare="session.cancelPrepare(item)"
                    @choose-candidates="session.openCandidates(item)"
                    :candidate-count="candidates[item.id]?.length ?? 0"
                    :match-reasons="session.matchReasonsFor(item.id)"
                    @preview-thumbnail="openRowImagePreview(item)"
                  />
                </template>
              </Virtualizer>
            </OverlayScrollbarsComponent>
          </section>
          <div
            v-if="column === 'pending'"
            class="grid place-items-center text-(--wui-color-text-secondary)"
            aria-hidden="true"
          >
            <web-ui-icon :icon="doubleArrowRight" :size="24" :class="{ 'rotate-90': mobile }" />
          </div>
        </template>
      </div>
      <div
        v-if="scanning || scanProgress || scanIncomplete"
        role="status"
        class="scan-status relative mt-4 shrink-0 items-center gap-4 overflow-hidden rounded-[18px] bg-(--wui-color-surface-secondary) p-3"
        :class="[mobile ? 'block' : 'flex', { 'scan-status-active': scanning, 'motion-reduced': !scanning }]"
      >
        <div class="flex min-w-0 flex-1 items-center gap-2">
          <web-ui-spinner v-if="scanning" :size="16" class="shrink-0" />
          <div class="min-w-0 flex-1">
            <div class="font-semibold text-(--wui-color-text)">
              {{ scanning ? '正在扫描文件' : scanIncomplete ? '扫描未完成' : '扫描完成' }}
            </div>
            <div
              v-if="scanning && scanProgress?.currentDirectory"
              class="truncate text-xs text-(--wui-color-text-secondary)"
            >
              正在检查 {{ scanProgress.currentDirectory }}
            </div>
          </div>
        </div>
        <div
          class="scan-stats flex shrink-0 gap-4 text-xs text-(--wui-color-text-secondary)"
          :class="{ 'mt-2': mobile }"
        >
          <span class="grid gap-0.5 whitespace-nowrap">
            <strong class="text-sm text-(--wui-color-text)" :class="MONO_DIGITS_CLASS">{{
              formatLocalizedNumber(scanProgress?.checked ?? 0)
            }}</strong>
            <span>已检查</span>
          </span>
          <span class="grid gap-0.5 whitespace-nowrap">
            <strong class="text-sm text-(--wui-color-text)" :class="MONO_DIGITS_CLASS">{{
              scanProgress?.skipped ?? 0
            }}</strong>
            <span>已跳过</span>
          </span>
          <span class="grid gap-0.5 whitespace-nowrap">
            <strong class="text-sm text-(--wui-color-accent)" :class="MONO_DIGITS_CLASS">{{
              Object.values(candidates).filter(items => items.length).length
            }}</strong>
            <span>已找到</span>
          </span>
        </div>
      </div>
    </div>
    <web-ui-button
      v-if="!scanning"
      slot="footer"
      variant="ghost"
      class="mr-auto shrink-0 [--wui-button-color:var(--wui-color-accent)]"
      :disabled="locked"
      @click="session.openScanChoice()"
    >
      <web-ui-icon slot="prefix" :icon="wordpressDashboard" :size="20" />一键扫描
    </web-ui-button>
    <web-ui-button
      v-if="scanning"
      slot="footer"
      variant="ghost"
      class="mr-auto shrink-0 [--wui-button-color:var(--wui-color-danger)]"
      :disabled="stopping"
      @click="session.requestStopScan()"
      ><web-ui-icon slot="prefix" :icon="emojioneMonotoneStopButton" />{{ stopScanButtonLabel }}</web-ui-button
    >
    <web-ui-button
      slot="footer"
      :full="mobile"
      variant="secondary"
      class="[--wui-button-width:76px]"
      :disabled="!canClose"
      @click="emit('update:open', false)"
      >取消</web-ui-button
    >
    <web-ui-button
      slot="footer"
      :full="mobile"
      variant="primary"
      :loading="busy"
      :disabled="!canClose || readyItems.length === 0"
      @click="void session.submit()"
    >
      <web-ui-icon slot="prefix" :icon="akarIconsCircleCheck" />确认找回
    </web-ui-button>
  </web-ui-dialog>
  <web-ui-dialog
    :open="scanChoiceOpen"
    controlled
    no-backdrop-close
    class="[--wui-dialog-desc-focus-padding:20px]"
    @open-change="scanChoiceOpen = $event.detail.open"
  >
    <span slot="header">扫描范围</span>
    <p class="m-0">
      {{ scanScopeDescription
      }}<template v-if="scanTimeEstimate"
        >{{ scanScopeEstimateSeparator }}<MonoDigits :text="scanTimeEstimate"
      /></template>
    </p>
    <div v-if="otherUnavailableFiles.length" class="mt-4 flex items-center justify-between gap-3">
      <span class="text-sm text-(--wui-color-text)"><MonoDigits :text="otherUnavailableFilesLabel" /></span>
      <web-ui-switch
        :checked="includeOtherUnavailable"
        aria-label="同时查找其他失效文件"
        @change="includeOtherUnavailable = ($event.currentTarget as WebUiSwitch).checked"
      />
    </div>
    <web-ui-button slot="footer" full variant="primary" @click="session.chooseScanDirectory()"
      >扫描选定文件夹</web-ui-button
    >
    <web-ui-button slot="footer" full variant="secondary" @click="session.scanAllDisks()">扫描全盘</web-ui-button>
    <web-ui-button slot="footer" full variant="secondary" @click="session.closeScanChoice()">取消</web-ui-button>
  </web-ui-dialog>
  <web-ui-dialog
    :open="candidateItem !== null"
    controlled
    no-backdrop-close
    @open-change="!$event.detail.open && session.closeCandidates()"
  >
    <span slot="header">选择找回的文件</span>
    <p v-if="renderedCandidateItem" class="mt-0 mb-3 min-w-0 wrap-anywhere text-xs text-(--wui-color-text-secondary)">
      为「{{ renderedCandidateItem.resourceTitle }}」选择匹配的文件
    </p>
    <ul v-if="renderedCandidateItem" class="m-0 flex list-none flex-col gap-2 p-0">
      <li v-for="candidate in candidates[renderedCandidateItem.id]" :key="candidate.path">
        <button
          type="button"
          class="candidate-option flex w-full cursor-pointer items-center gap-3 rounded-xl border-0 bg-(--wui-color-surface-raised) p-3 text-left text-(--wui-color-text) hover:bg-[color-mix(in_srgb,var(--wui-color-accent)_10%,var(--wui-color-surface-raised))] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-(--wui-color-focus-ring)"
          @click="session.chooseCandidate(candidate)"
        >
          <span
            class="candidate-icon grid size-9 shrink-0 place-items-center rounded-[9px] bg-[color-mix(in_srgb,var(--wui-color-accent)_14%,transparent)] text-(--wui-color-accent)"
            ><web-ui-icon :icon="lucideFile" :size="18"
          /></span>
          <span class="min-w-0 flex-1">
            <strong class="flex min-w-0 items-center gap-1.5 text-sm">
              <web-ui-middle-ellipsis
                class="min-w-0"
                :text="candidateFilename(candidate.path)"
                :aria-label="candidateFilename(candidate.path)"
                role="text"
              />
              <span
                v-if="prepared[renderedCandidateItem.id] === candidate.path"
                class="shrink-0 rounded-full bg-[color-mix(in_srgb,var(--wui-color-accent)_14%,transparent)] px-1.5 py-0.5 text-xs font-medium text-(--wui-color-accent)"
                >当前</span
              >
            </strong>
            <span class="block wrap-anywhere text-xs text-(--wui-color-text-secondary)">{{ candidate.path }}</span>
            <span class="block min-w-0 wrap-anywhere text-xs text-(--wui-color-text-secondary)"
              ><MonoDigits :text="formatSize(candidate.size)" whole /> ·
              <span><MonoDigits :text="formatDate(candidate.modifiedAt)" /></span>
              · {{ formatListJoin(candidate.matchReasons.map(formatMatchReason)) }}</span
            >
          </span>
          <web-ui-icon :icon="lucideChevronRight" class="shrink-0 text-(--wui-color-text-secondary)" />
        </button>
      </li>
    </ul>
    <web-ui-button slot="footer" full variant="secondary" @click="session.closeCandidates()">取消</web-ui-button>
  </web-ui-dialog>
  <ResourceLinkDialog
    :open="editingUrlItem !== null"
    :initial-value="urlDraft"
    mode="restore"
    @update:open="
      value => {
        if (!value) session.closeUrlEditor()
      }
    "
    @submit="session.completeUrl($event[0] ?? '')"
  />
  <web-ui-dialog
    :open="conflictPrompt !== null"
    controlled
    no-backdrop-close
    .noEscapeClose="busy"
    class="[--wui-dialog-width:420px]"
    @open-change="!$event.detail.open && !busy && session.dismissConflictPrompt()"
  >
    <span slot="header">目标位置已被其他资源占用</span>
    <div v-if="conflictPrompt" class="grid gap-2.5 text-sm leading-6 text-(--wui-color-text-secondary)">
      <p class="m-0">
        确认接管后，以下资源中的冲突来源将被清空或移除（仅单来源的资源会变为未关联来源占位，名称、标签与备注保留）：
      </p>
      <ul
        class="m-0 list-none rounded-xl bg-[color-mix(in_srgb,var(--wui-color-text)_4%,transparent)] p-2.5 text-xs text-(--wui-color-text)"
      >
        <li
          v-for="conflict in conflictPrompt.conflicts"
          :key="conflict.source_id"
          class="min-w-0 py-1 wrap-anywhere not-last:border-b not-last:border-(--interweave-divider)"
        >
          {{ conflict.resource_title || conflict.location }}
        </li>
      </ul>
    </div>
    <div slot="footer" class="flex justify-end gap-2">
      <web-ui-button variant="secondary" :disabled="busy" @click="session.dismissConflictPrompt()">取消</web-ui-button>
      <web-ui-button variant="primary" :loading="busy" @click="session.confirmConflictTakeover()"
        >仍要接管</web-ui-button
      >
    </div>
  </web-ui-dialog>
</template>

<style scoped>
.scan-status-active::after {
  pointer-events: none;
  content: '';

  position: absolute;
  inset: 0;

  border-radius: inherit;

  background: linear-gradient(105deg, transparent 25%, rgb(255 255 255 / 0.55) 50%, transparent 75%);

  animation: scan-shimmer 1.1s linear infinite;
}

:global(web-ui-theme[resolved-appearance='dark'] .scan-status-active::after) {
  background: linear-gradient(105deg, transparent 25%, rgb(255 255 255 / 0.14) 50%, transparent 75%);
}

@keyframes scan-shimmer {
  from {
    transform: translateX(-100%);
  }

  to {
    transform: translateX(100%);
  }
}

:global(web-ui-theme[motion='reduced'] .scan-status-active::after) {
  content: none;
  animation: none;
}

@media (prefers-reduced-motion: reduce) {
  .scan-status-active::after {
    content: none;
    animation: none;
  }
}
</style>
