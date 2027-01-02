<script setup lang="ts">
import type { WebUiContextMenu, WebUiEditableText, WebUiEvent } from '@greypan/web-ui'
import { WindowVirtualizer } from 'virtua/vue'
import { computed, ref } from 'vue'

import ResourceContextMenuItems from '@/components/resource-context-menu-items/index.vue'
import ResourceRow from '@/components/resource-row/index.vue'
import { getResourceDownloadProgress } from '@/composables/download-progress'
import { useDelayedLoading } from '@/composables/use-delayed-loading'
import { copyShortcutHint as getCopyShortcutHint } from '@/services/runtime'
import type { ResourceSourceView, ResourceView } from '@/stores/library'
import type { NameEditorRef } from '@/utils/library/rename'

import { CONTEXT_MENU_LONG_PRESS_MS } from './utils/resource-context-menu'
import { useResourceListInteractions } from './utils/use-resource-list-interactions'
import { useResourceListKeyboard } from './utils/use-resource-list-keyboard'
import { useResourceListViewport } from './utils/use-resource-list-viewport'

const props = defineProps<{
  resources: ResourceView[]
  activeResourceId: string | null
  checkedIds: string[]
  batchAvailableCount?: number
  selectionMode: boolean
  editingNameKey: string | null
  editorRef: (id: string) => NameEditorRef
  loading: boolean
  runtimeAvailable: boolean
  emptyTitle?: string
  emptyDescription: string
  resolveDefaultOpenWith: (resource: ResourceView) => Promise<string>
  /** 「打开方式」默认应用的真实图标（PNG data URL）；null 时回落抽象图标。 */
  resolveDefaultOpenWithIcon: (resource: ResourceView | null) => Promise<string | null>
  /** 系统文件管理器的真实图标（PNG data URL）；null 时回落抽象图标。 */
  fileManagerIconUrl: string | null
  convertingResourceIds?: string[]
  replacingSourceIds?: string[]
  headerHeight?: number
}>()

const emit = defineEmits<{
  select: [resource: ResourceView]
  modifierSelect: [resource: ResourceView]
  /** 行缩略图点击图像资源的高清预览；由父级开 web-ui imagePreview。 */
  thumbnailPreview: [resource: ResourceView]
  detail: [resource: ResourceView]
  startRename: [resource: ResourceView]
  editTags: [resource: ResourceView]
  batchAddTags: []
  batchRemoveTags: []
  delete: [resource: ResourceView]
  deleteSelected: []
  recover: [source: ResourceSourceView]
  replaceSource: [source: ResourceSourceView]
  toggle: [resourceId: string]
  setChecked: [resourceId: string, checked: boolean]
  selectAll: []
  exitSelection: []
  renameChange: [resource: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>]
  cancelRename: []
  /** 用系统默认应用打开该资源；由父级经由 runtime 交给操作系统。 */
  openDefault: [resource: ResourceView]
  showInFileManager: [source: ResourceSourceView]
  /** 把资源复制到系统剪贴板（本地文件复制文件对象；快捷键下网络链接复制 URL）。 */
  copy: [resource: ResourceView]
  /** 将网络链接资源下载到本地文件。 */
  download: [resource: ResourceView]
  /** 将网络链接资源下载并转换为本地文件来源。 */
  convertToLocal: [resource: ResourceView]
  /** 把首选可用来源的文件路径或链接地址文本复制到剪贴板。 */
  copyLocation: [source: ResourceSourceView]
  /** 设为桌面壁纸；由父级经 runtime 交后端（URL 先下载缓存）。 */
  setWallpaper: [resource: ResourceView]
  /** 键盘导航/context menu 请求激活某一行：由父级把 activeResourceId 置为该行资源的 id。 */
  activate: [resource: ResourceView]
}>()

const ROW_ESTIMATE = 64
const VIRTUAL_BUFFER = 256

const contextMenuRef = ref<WebUiContextMenu>()
const rowsRef = ref<HTMLElement | null>(null)
const listSizerRef = ref<HTMLElement | null>(null)
const showLoadingSpinner = useDelayedLoading(() => props.loading)
const virtualizerRef = ref<InstanceType<typeof WindowVirtualizer> | null>(null)

const emptyTitle = computed(
  () => props.emptyTitle ?? (props.runtimeAvailable ? '资源库还是空的' : '暂时无法打开资源库')
)
const checkedSet = computed(() => new Set(props.checkedIds))
const copyShortcutHint = computed(() => getCopyShortcutHint())

const activeIndex = computed(() => {
  if (!props.activeResourceId) return 0
  const found = props.resources.findIndex(resource => resource.id === props.activeResourceId)
  return found >= 0 ? found : 0
})

const { scrollIndexIntoView } = useResourceListViewport({
  rowsRef,
  listSizerRef,
  virtualizerRef,
  resources: () => props.resources,
  editingNameKey: () => props.editingNameKey,
  headerHeight: () => props.headerHeight ?? 0
})

const { navigator, rowElementAt, resourceForRow, focusNearest, handleRowsKeydown } = useResourceListKeyboard({
  rowsRef,
  resources: () => props.resources,
  activeResourceId: () => props.activeResourceId,
  selectionMode: () => props.selectionMode,
  checkedSet,
  scrollIndexIntoView,
  onActivate: resource => emit('activate', resource),
  onSelect: resource => emit('select', resource),
  onThumbnailPreview: resource => emit('thumbnailPreview', resource),
  onSelectAll: () => emit('selectAll'),
  onExitSelection: () => emit('exitSelection'),
  onCopy: resource => interactions.handleCopy(resource)
})

const interactions = useResourceListInteractions({
  rowsRef,
  contextMenuRef,
  resources: () => props.resources,
  activeResourceId: () => props.activeResourceId,
  activeIndex,
  checkedIds: () => props.checkedIds,
  checkedSet,
  selectionMode: () => props.selectionMode,
  navigator,
  rowElementAt,
  resourceForRow,
  resolveDefaultOpenWith: props.resolveDefaultOpenWith,
  resolveDefaultOpenWithIcon: props.resolveDefaultOpenWithIcon,
  onActivate: resource => emit('activate', resource),
  onSelect: resource => emit('select', resource),
  onModifierSelect: resource => emit('modifierSelect', resource),
  onSetChecked: (resourceId, checked) => emit('setChecked', resourceId, checked),
  onOpenDefault: resource => emit('openDefault', resource),
  onShowInFileManager: source => emit('showInFileManager', source),
  onCopy: resource => emit('copy', resource),
  onDownload: resource => emit('download', resource),
  onConvertToLocal: resource => emit('convertToLocal', resource),
  onCopyLocation: source => emit('copyLocation', source),
  onSetWallpaper: resource => emit('setWallpaper', resource),
  onStartRename: resource => emit('startRename', resource),
  onEditTags: resource => emit('editTags', resource),
  onBatchAddTags: () => emit('batchAddTags'),
  onBatchRemoveTags: () => emit('batchRemoveTags'),
  onDelete: resource => emit('delete', resource),
  onDeleteSelected: () => emit('deleteSelected'),
  onDetail: resource => emit('detail', resource),
  onRecover: source => emit('recover', source),
  onReplaceSource: source => emit('replaceSource', source)
})

const {
  contextResource,
  defaultOpenWithName,
  defaultOpenWithIconUrl,
  openContextMenu,
  handleRowsFocusin,
  batchContextCount,
  handleSweepStart,
  handlePointerMove,
  handlePointerUp,
  handlePointerCancel,
  handleBlankContextMenu,
  onRowSelect,
  handleOpenDefault,
  handleShowInFileManager,
  handleCopy,
  handleDownload,
  handleConvertToLocal,
  handleCopyLocation,
  handleSetWallpaper,
  handleStartRename,
  handleTags,
  handleBatchAddTags,
  handleBatchRemoveTags,
  handleDelete,
  handleDetail,
  handleRecover,
  handleReplaceSource
} = interactions

defineExpose({ focusNearest })

// 列表行紧挨着排布，没有行间距。选中态要连成一片，就得由相邻两行各自交出一个直角：
// 这里只报告「上下邻居是否也选中」，是否真的改成直角由 ResourceRow 结合自身 checked 决定。
function checkedAbove(index: number) {
  const previous = props.resources[index - 1]
  return !!previous && checkedSet.value.has(previous.id)
}

function checkedBelow(index: number) {
  const next = props.resources[index + 1]
  return !!next && checkedSet.value.has(next.id)
}

function editorRefFor(id: string) {
  return props.editorRef(id)
}

function handleRenameChange(resource: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>) {
  emit('renameChange', resource, event)
}
</script>

<template>
  <!--
    disabled 绑在「没有条目」上，而不是绑在右键来源上：列表为空时禁用宿主 contextmenu。
    long-press 在选择模式传 undefined（removeAttribute），避免 Vue 把 false 写成 "false"
    导致 Lit Boolean converter 误判为 true。
  -->
  <web-ui-context-menu
    ref="contextMenuRef"
    :disabled="resources.length === 0"
    :long-press="selectionMode ? undefined : true"
    :long-press-delay="CONTEXT_MENU_LONG_PRESS_MS"
    class="block w-full flex-1 min-h-0"
  >
    <div
      ref="rowsRef"
      class="w-full h-full rounded-[14px]"
      :class="selectionMode ? 'select-none cursor-default [-webkit-touch-callout:none]' : ''"
      tabindex="0"
      role="list"
      :aria-busy="loading"
      :data-active-index="activeIndex"
      @keydown="handleRowsKeydown"
      @focusin="handleRowsFocusin"
      @pointerdown="handleSweepStart"
      @pointermove.capture="handlePointerMove"
      @pointerup.capture="handlePointerUp"
      @pointercancel.capture="handlePointerCancel"
      @contextmenu="handleBlankContextMenu"
    >
      <div v-if="loading" class="grid min-h-64 place-items-center" aria-live="polite">
        <div
          v-if="showLoadingSpinner"
          class="grid justify-items-center gap-3 text-sm text-(--wui-color-text-secondary)"
        >
          <web-ui-spinner :size="28" />
          <span>正在载入资源库</span>
        </div>
      </div>

      <div v-else-if="resources.length === 0" class="flex min-h-full flex-col items-center justify-center">
        <web-ui-empty :size="72" :title="emptyTitle" :description="emptyDescription" />
      </div>

      <div ref="listSizerRef" v-else class="w-full">
        <WindowVirtualizer
          ref="virtualizerRef"
          :data="resources"
          :item-size="ROW_ESTIMATE"
          :buffer-size="VIRTUAL_BUFFER"
        >
          <template #default="{ item: resource, index }">
            <div :key="resource.id" class="pointer-events-auto [contain:layout_style]">
              <ResourceRow
                :resource="resource"
                :media-url="resource.preferred?.mediaUrl ?? null"
                :thumbnail-url="resource.preferred?.thumbnailUrl ?? null"
                :index="index"
                :total="resources.length"
                :active="!selectionMode && activeResourceId === resource.id"
                :checked="checkedSet.has(resource.id)"
                :checked-above="checkedAbove(index)"
                :checked-below="checkedBelow(index)"
                :selection-mode="selectionMode"
                :editing-name-key="editingNameKey"
                :editor-ref="editorRefFor(resource.id)"
                :tabbable="index === activeIndex"
                :thumbnail-tabbable="false"
                :download-progress="getResourceDownloadProgress(resource.id)"
                @select="onRowSelect"
                @contextmenu="openContextMenu"
                @thumbnail-preview="emit('thumbnailPreview', $event)"
                @toggle="emit('toggle', $event)"
                @rename-change="handleRenameChange"
                @cancel-rename="emit('cancelRename')"
              />
            </div>
          </template>
        </WindowVirtualizer>
      </div>
    </div>

    <ResourceContextMenuItems
      :resource="contextResource"
      :batch-count="batchContextCount"
      :batch-available-count="batchAvailableCount"
      :default-open-with-name="defaultOpenWithName"
      :default-open-with-icon-url="defaultOpenWithIconUrl"
      :file-manager-icon-url="fileManagerIconUrl"
      :copy-shortcut-hint="copyShortcutHint"
      :converting-resource-ids="convertingResourceIds"
      :replacing-source-ids="replacingSourceIds"
      @detail="handleDetail"
      @open-default="handleOpenDefault"
      @show-in-file-manager="handleShowInFileManager"
      @copy="handleCopy"
      @download="handleDownload"
      @convert-to-local="handleConvertToLocal"
      @copy-location="handleCopyLocation"
      @set-wallpaper="handleSetWallpaper"
      @start-rename="handleStartRename"
      @replace-source="handleReplaceSource"
      @recover="handleRecover"
      @edit-tags="handleTags"
      @batch-add-tags="handleBatchAddTags"
      @batch-remove-tags="handleBatchRemoveTags"
      @delete="handleDelete"
    />
  </web-ui-context-menu>
</template>
