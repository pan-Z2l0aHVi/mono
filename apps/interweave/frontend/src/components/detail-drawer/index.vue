<script setup lang="ts">
import { copyToClipboard } from '@greypan/browser-kit'
import { akarIconsPlay } from '@greypan/icons/akar-icons'
import { codiconEye } from '@greypan/icons/codicon'
import { icOutlineContentCopy } from '@greypan/icons/ic'
import {
  lucideArrowDownToLine,
  lucideDownload,
  lucideExternalLink,
  lucidePenLine,
  lucideRefreshCw,
  lucideTriangleAlert
} from '@greypan/icons/lucide'
import type { WebUiDrawer, WebUiDropdown, WebUiEditableText, WebUiEvent, WebUiTextarea } from '@greypan/web-ui'
import { computed, onScopeDispose, ref, watch } from 'vue'

import { MONO_DIGITS_CLASS, MonoDigits } from '@/components/mono-digits'
import { useCopiedState } from '@/composables/use-copied-state'
import { useEditorFocusRestore } from '@/composables/use-editor-focus-restore'
import { useLingering } from '@/composables/use-lingering'
import type { ResourceSourceView, ResourceView } from '@/stores/library'
import { arrowUpRight } from '@/utils/library/icons'
import { useDefaultOpenWith } from '@/utils/library/open-with'
import {
  availableFileSource,
  canCopyResource,
  convertibleUrlSource,
  downloadableUrlSource,
  fileManagerIcon,
  fileManagerLabel,
  formatSize,
  formatDate,
  isEmptySource,
  primarySource,
  resourceKindLabel,
  sourceTypeDisplayLabel,
  unavailableResourceSource
} from '@/utils/library/presentation'
import { DRAWER_TITLE_EDITOR_KEY, type NameEditorRef } from '@/utils/library/rename'

import CopyIconButton from '../copy-icon-button/index.vue'
import ResourceTag from '../resource-tag/index.vue'
import ResourceThumbnail from '../resource-thumbnail/index.vue'
import SystemAppIcon from '../system-app-icon/index.vue'

const props = withDefaults(
  defineProps<{
    open: boolean
    resource: ResourceView | null
    mobile: boolean
    editingNameKey: string | null
    editorRef: NameEditorRef
    replacingSourceIds: string[]
    convertingResourceIds?: string[]
    resolveDefaultOpenWith: (resource: ResourceView) => Promise<string>
    /** 「打开方式」菜单项的真实应用图标（PNG data URL）；null 时回落抽象图标。 */
    resolveDefaultOpenWithIcon: (resource: ResourceView) => Promise<string | null>
    /** 系统文件管理器的真实图标（PNG data URL）；null 时回落抽象图标。 */
    fileManagerIconUrl: string | null
    /** 是否展示「找回资源」入口（图谱页未挂载找回弹窗时传 false）。 */
    showRecover?: boolean
  }>(),
  {
    convertingResourceIds: () => [],
    showRecover: true
  }
)
const defaultOpenWithAppLabel = computed(() => '系统默认应用')

const emit = defineEmits<{
  'update:open': [value: boolean]
  startRename: [resource: ResourceView]
  renameChange: [resource: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>]
  cancelRename: []
  noteChange: [resource: ResourceView, note: string, editor: WebUiTextarea | null]
  editTags: [resource: ResourceView]
  delete: [resource: ResourceView]
  preview: [resource: ResourceView]
  recover: [source: ResourceSourceView]
  replaceSource: [source: ResourceSourceView]
  openDefault: [resource: ResourceView]
  showInFileManager: [source: ResourceSourceView]
  copy: [resource: ResourceView]
  download: [resource: ResourceView]
  convertToLocal: [resource: ResourceView]
}>()
const placement = computed(() => (props.mobile ? 'bottom' : 'right'))
const renderedResource = useLingering(() => props.resource)
const unavailableSource = computed(() => unavailableResourceSource(renderedResource.value))
const allSourcesEmpty = computed(() => {
  const sources = renderedResource.value?.sources ?? []
  return sources.length > 0 && sources.every(source => isEmptySource(source))
})
const primaryResourceSource = computed(() => (renderedResource.value ? primarySource(renderedResource.value) : null))
const convertToLocalSource = computed(() => convertibleUrlSource(renderedResource.value))
const isConvertDisabled = computed(
  () =>
    Boolean(renderedResource.value && props.convertingResourceIds.includes(renderedResource.value.id)) ||
    Boolean(convertToLocalSource.value && props.replacingSourceIds.includes(convertToLocalSource.value.id))
)
const editingTitle = computed(() => props.editingNameKey === DRAWER_TITLE_EDITOR_KEY)
const renameButtonRef = ref<HTMLElement>()
const openWithDropdownRef = ref<WebUiDropdown | null>(null)

function handleOpenDefault() {
  openWithDropdownRef.value?.hide?.()
  if (renderedResource.value) emit('openDefault', renderedResource.value)
}

function handleShowInFileManager() {
  openWithDropdownRef.value?.hide?.()
  const source = availableFileSource(renderedResource.value)
  if (source) emit('showInFileManager', source)
}

useEditorFocusRestore(() => (editingTitle.value ? DRAWER_TITLE_EDITOR_KEY : null), {
  // 焦点仍停在标题编辑器里才归还给改名按钮。
  heldFocus: () => {
    const active = document.activeElement
    return active instanceof Element && active.classList.contains('detail-title')
  },
  target: () => renameButtonRef.value
})

/*
 * 「打开方式」显示系统默认应用的真实名字。drawer 会切资源，异步查询用请求序号作废旧结果；
 * 名字只影响文案，查不到时回落通用文案，打开动作仍由父级交给系统默认关联。
 */
const { defaultOpenWithName, defaultOpenWithIconUrl } = useDefaultOpenWith(
  () => props.open,
  () => props.resource,
  res => props.resolveDefaultOpenWith(res),
  res => props.resolveDefaultOpenWithIcon(res)
)

function handleOpenChange(event: WebUiEvent<WebUiDrawer, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  emit('update:open', event.detail.open)
}

function handleTitleChange(event: WebUiEvent<WebUiEditableText, 'change'>) {
  if (props.resource) emit('renameChange', props.resource, event)
}

/*
 * 待存备注：null 表示没有未提交的输入。
 *
 * 关闭 drawer 时页面同步把 activeResourceId 清空，下一个 patch 就会移除仍在聚焦的
 * textarea；从文档里摘掉一个聚焦元素不会派发 blur，`@change` 永远不会来。所以这里
 * 在 input 时就把值留下来，卸载前用 watcher 补一次提交——不能用模板 ref，Vue 会在
 * pre-flush watcher 之前就把它清空（实测 hasEditor 已是 false）。鼠标路径（点 backdrop、
 * 点关闭、点工具栏）都先 blur，所以只有键盘会丢。
 */
const pendingNote = ref<string | null>(null)

function handleNoteInput(event: WebUiEvent<WebUiTextarea, 'input'>) {
  pendingNote.value = event.currentTarget.value
}

function handleNoteChange(event: WebUiEvent<WebUiTextarea, 'change'>) {
  if (!props.resource) return
  pendingNote.value = null
  emit('noteChange', props.resource, event.currentTarget.value, event.currentTarget)
}

watch(
  () => props.resource,
  (next, previous) => {
    if (!previous || pendingNote.value === null) return
    // 同一条资源被 store 回写（保存成功、打标签等）也会走到这里，那不是切换也不是关闭。
    if (next && next.id === previous.id) return
    const note = pendingNote.value
    pendingNote.value = null
    if (note === previous.note) return
    // 字段已随 patch 卸载，没有可写回的编辑器；失败由页面 toast 呈现。
    emit('noteChange', previous, note, null)
  },
  { flush: 'pre' }
)

function restoreResource() {
  if (unavailableSource.value) emit('recover', unavailableSource.value)
}

function replacePrimarySource() {
  if (primaryResourceSource.value) emit('replaceSource', primaryResourceSource.value)
}

const { copiedKey: copiedLocation, markCopied } = useCopiedState(1200)

function copyLocation(location: string) {
  void copyToClipboard(location)
  markCopied(location)
}

// .detail-quick 使用 3 列等宽网格，多行时每列按钮宽度严格一致（gap-2.5 = 10px）。
const quickItemClass = 'min-w-0'
const quickButtonClass =
  'detail-quick-button grid h-16 min-w-0 w-full box-border content-center justify-items-center gap-[3px] rounded-[18px] border-0 bg-(--wui-color-surface) py-2 text-(--wui-color-accent) [font:inherit] disabled:cursor-default disabled:opacity-40 enabled:hover:bg-[color-mix(in_srgb,var(--wui-color-text)_5%,var(--wui-color-surface))] enabled:active:bg-[color-mix(in_srgb,var(--wui-color-text)_10%,var(--wui-color-surface))]'
</script>

<template>
  <web-ui-drawer
    page-shift
    :open="open"
    :placement="placement"
    .ariaDialogLabel="'资源详情'"
    :draggable="mobile || undefined"
    fullable
    controlled
    class="[--wui-drawer-width:360px] [--wui-drawer-content-padding-top:0px] mobile:[--wui-drawer-height:85vh] mobile:[--wui-drawer-inset:0px]"
    @open-change="handleOpenChange"
  >
    <!-- 标题排版与 dialog header 带同源：18px/600/1.2，token 带兜底值（写法对齐本文件根容器既有的 font-size token 兜底写法）。 -->
    <div
      slot="header"
      class="detail-top min-w-0 truncate font-semibold text-[length:var(--wui-font-size-title,18px)] leading-[var(--wui-line-height-tight,1.2)] text-(--wui-color-text)"
    >
      资源详情
    </div>

    <div
      v-if="renderedResource"
      class="detail-drawer text-left text-[length:var(--wui-font-size,14px)] leading-[1.4] text-(--wui-color-text) [--detail-accent:var(--wui-color-accent)]"
    >
      <div class="detail-scroll">
        <div class="detail-profile flex items-center gap-4 pt-1 pb-3">
          <ResourceThumbnail
            class="!size-[76px] !rounded-[18px]"
            :kind="renderedResource.kind"
            detail
            :unavailable="!renderedResource.available"
            :source="renderedResource.preferred"
            :media-url="renderedResource.preferred?.mediaUrl ?? null"
            :thumbnail-url="renderedResource.preferred?.thumbnailUrl ?? null"
          />
          <div class="detail-profile-content grid min-w-0 gap-[5px]">
            <web-ui-editable-text
              :ref="editorRef"
              :value="renderedResource.title"
              :disabled="!editingTitle"
              class="detail-title text-base font-bold wrap-anywhere"
              :aria-label="`修改 ${renderedResource.title} 的标题`"
              @click.stop
              @change="handleTitleChange"
              @cancel="emit('cancelRename')"
            />
            <web-ui-button
              ref="renameButtonRef"
              class="detail-edit-name justify-self-start -ml-2 [--wui-button-color:var(--wui-color-accent)] [--wui-font-size:14px]"
              :class="{ invisible: editingTitle }"
              :aria-hidden="editingTitle ? 'true' : undefined"
              :inert="editingTitle ? true : undefined"
              variant="ghost"
              size="24"
              aria-label="重命名"
              @click="emit('startRename', renderedResource)"
            >
              <web-ui-icon slot="prefix" :icon="lucidePenLine" :size="14" />重命名
            </web-ui-button>
          </div>
        </div>
        <div class="detail-quick mb-3 grid grid-cols-3 gap-2.5">
          <template v-if="renderedResource.available">
            <button
              type="button"
              :class="[quickItemClass, quickButtonClass]"
              @click="emit('preview', renderedResource)"
            >
              <span class="grid size-[22px] place-items-center" aria-hidden="true">
                <web-ui-icon
                  :icon="
                    renderedResource.kind === 'audio' || renderedResource.kind === 'video' ? akarIconsPlay : codiconEye
                  "
                  :size="renderedResource.kind === 'audio' || renderedResource.kind === 'video' ? 19 : 23"
                />
              </span>
              <span>预览</span>
            </button>
            <web-ui-dropdown ref="openWithDropdownRef" class="detail-quick-dropdown block" :class="quickItemClass">
              <button slot="trigger" type="button" :class="quickButtonClass">
                <span class="grid size-[22px] place-items-center" aria-hidden="true">
                  <web-ui-icon :icon="arrowUpRight" :size="17" />
                </span>
                <span>打开</span>
              </button>
              <web-ui-dropdown-item @click="handleOpenDefault">
                <SystemAppIcon :icon-url="defaultOpenWithIconUrl" :fallback-icon="lucideExternalLink" />{{
                  defaultOpenWithName || defaultOpenWithAppLabel
                }}
              </web-ui-dropdown-item>
              <web-ui-dropdown-item v-if="availableFileSource(renderedResource)" @click="handleShowInFileManager">
                <SystemAppIcon :icon-url="fileManagerIconUrl" :fallback-icon="fileManagerIcon()" />{{
                  fileManagerLabel()
                }}
              </web-ui-dropdown-item>
            </web-ui-dropdown>
            <button
              v-if="downloadableUrlSource(renderedResource)"
              type="button"
              :class="[quickItemClass, quickButtonClass]"
              @click="emit('download', renderedResource)"
            >
              <span class="grid size-[22px] place-items-center" aria-hidden="true">
                <web-ui-icon :icon="lucideDownload" :size="17" />
              </span>
              <span>下载</span>
            </button>
            <button
              v-else-if="canCopyResource(renderedResource)"
              type="button"
              :class="[quickItemClass, quickButtonClass]"
              @click="emit('copy', renderedResource)"
            >
              <span class="grid size-[22px] place-items-center" aria-hidden="true">
                <web-ui-icon :icon="icOutlineContentCopy" :size="17" />
              </span>
              <span>拷贝</span>
            </button>
            <button
              v-if="convertToLocalSource"
              type="button"
              :class="[quickItemClass, quickButtonClass]"
              :disabled="isConvertDisabled"
              @click="emit('convertToLocal', renderedResource)"
            >
              <span class="grid size-[22px] place-items-center" aria-hidden="true">
                <web-ui-icon :icon="lucideArrowDownToLine" :size="17" />
              </span>
              <span>转本地</span>
            </button>
          </template>
          <button
            v-else-if="allSourcesEmpty || showRecover === false"
            type="button"
            :class="[quickItemClass, quickButtonClass]"
            :disabled="!primaryResourceSource || replacingSourceIds.includes(primaryResourceSource?.id ?? '')"
            @click="replacePrimarySource"
          >
            <span class="grid size-[22px] place-items-center" aria-hidden="true">
              <web-ui-icon :icon="lucideRefreshCw" :size="18" />
            </span>
            <span>更换资源</span>
          </button>
          <button
            v-else
            type="button"
            :class="[quickItemClass, quickButtonClass]"
            :disabled="!unavailableSource || replacingSourceIds.includes(unavailableSource?.id ?? '')"
            @click="restoreResource"
          >
            <span class="grid size-[22px] place-items-center" aria-hidden="true">
              <web-ui-icon :icon="lucideRefreshCw" :size="18" />
            </span>
            <span>找回资源</span>
          </button>
        </div>
        <div class="mx-3.5 mt-4 mb-1.5 flex items-center justify-between gap-2">
          <p class="detail-caption m-0 text-xs text-(--wui-color-text-secondary)">来源</p>
          <web-ui-button
            v-if="primaryResourceSource"
            class="detail-replace-source -mr-2 [--wui-button-color:var(--wui-color-accent)] [--wui-font-size:13px]"
            variant="ghost"
            size="24"
            :disabled="replacingSourceIds.includes(primaryResourceSource.id)"
            @click="replacePrimarySource"
          >
            更换资源
          </web-ui-button>
        </div>
        <div class="detail-group mb-3 overflow-hidden rounded-[18px] bg-(--wui-color-surface)">
          <div
            v-for="itemSource in renderedResource.sources"
            :key="itemSource.id"
            class="detail-source [&+.detail-source]:border-t [&+.detail-source]:border-(--interweave-divider)"
          >
            <div v-if="isEmptySource(itemSource)" data-testid="detail-empty-source" class="grid gap-2.5 px-4 py-3">
              <div class="flex items-center justify-between gap-2">
                <div class="flex min-w-0 items-center gap-2">
                  <span
                    class="grid size-6 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--wui-color-warning)_12%,transparent)] text-(--interweave-warning-text)"
                    aria-hidden="true"
                  >
                    <web-ui-icon :icon="lucideTriangleAlert" :size="13" />
                  </span>
                  <strong class="text-sm font-medium text-(--wui-color-text)">未关联来源</strong>
                </div>
                <web-ui-button
                  v-if="primaryResourceSource && itemSource.id !== primaryResourceSource.id"
                  class="detail-replace-source ml-auto -mr-2 [--wui-button-color:var(--wui-color-accent)] [--wui-font-size:13px]"
                  variant="ghost"
                  size="24"
                  :disabled="replacingSourceIds.includes(itemSource.id)"
                  @click="emit('replaceSource', itemSource)"
                >
                  更换
                </web-ui-button>
              </div>
              <p class="m-0 text-xs leading-5 text-(--wui-color-text-secondary)">
                该资源的来源已清空，可重新指定本地文件或网络链接，原有名称、标签与备注均会保留。
              </p>
            </div>
            <div v-else class="grid gap-1.5 px-4 py-2.5">
              <div class="flex items-center gap-2">
                <strong class="text-sm font-normal text-(--wui-color-text)">{{
                  sourceTypeDisplayLabel(itemSource)
                }}</strong>
                <em
                  class="text-xs not-italic"
                  :class="itemSource.available ? 'text-(--wui-color-success)' : 'text-(--wui-color-danger)'"
                  >{{ itemSource.available ? '正常' : '已失效' }}</em
                >
                <web-ui-button
                  v-if="primaryResourceSource && itemSource.id !== primaryResourceSource.id"
                  class="detail-replace-source ml-auto -mr-2 [--wui-button-color:var(--wui-color-accent)] [--wui-font-size:13px]"
                  variant="ghost"
                  size="24"
                  :disabled="replacingSourceIds.includes(itemSource.id)"
                  @click="emit('replaceSource', itemSource)"
                >
                  更换
                </web-ui-button>
              </div>
              <div class="grid grid-cols-[minmax(0,1fr)_36px] items-center gap-x-2">
                <small
                  class="min-w-0 wrap-anywhere text-xs text-(--wui-color-text-secondary)"
                  :class="{ 'text-(--wui-color-accent)! underline': itemSource.type === 'url' }"
                  >{{ itemSource.location }}</small
                >
                <CopyIconButton
                  class="justify-self-end"
                  button-class="detail-copy"
                  :copied="copiedLocation === itemSource.location"
                  :tooltip="
                    copiedLocation === itemSource.location
                      ? '已复制'
                      : itemSource.type === 'url'
                        ? '复制链接地址'
                        : '复制文件路径'
                  "
                  :label="
                    copiedLocation === itemSource.location
                      ? `已复制 ${itemSource.location}`
                      : `复制 ${itemSource.location}`
                  "
                  :icon-size="15"
                  :portal="false"
                  @copy="copyLocation(itemSource.location)"
                />
              </div>
            </div>
          </div>
        </div>
        <p class="detail-caption mx-3.5 mt-4 mb-1.5 text-xs text-(--wui-color-text-secondary)">详细信息</p>
        <div class="detail-group mb-3 overflow-hidden rounded-[18px] bg-(--wui-color-surface)">
          <div
            data-detail-row
            class="relative box-border flex min-h-10 items-center gap-2.5 px-4 py-2 text-xs not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--interweave-divider)"
          >
            <span class="flex-1 text-sm text-(--wui-color-text)">类型</span
            ><small class="text-right text-(--wui-color-text-secondary) [font-size:inherit]">{{
              resourceKindLabel(renderedResource.kind)
            }}</small>
          </div>
          <div
            v-if="renderedResource.sizeBytes !== null"
            data-detail-row
            class="relative box-border flex min-h-10 items-center gap-2.5 px-4 py-2 text-xs not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--interweave-divider)"
          >
            <span class="flex-1 text-sm text-(--wui-color-text)">大小</span
            ><small :class="['text-right text-(--wui-color-text-secondary) [font-size:inherit]', MONO_DIGITS_CLASS]">{{
              formatSize(renderedResource.sizeBytes)
            }}</small>
          </div>
          <div
            data-detail-row
            class="relative box-border flex min-h-10 items-center gap-2.5 px-4 py-2 text-xs not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--interweave-divider)"
          >
            <span class="flex-1 text-sm text-(--wui-color-text)">创建于</span
            ><small class="text-right text-(--wui-color-text-secondary) [font-size:inherit]"
              ><MonoDigits :text="formatDate(renderedResource.createdAt)"
            /></small>
          </div>
          <div
            data-detail-row
            class="relative box-border flex min-h-10 items-center gap-2.5 px-4 py-2 text-xs not-first:before:content-[''] not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-4 not-first:before:h-px not-first:before:bg-(--interweave-divider)"
          >
            <span class="flex-1 text-sm text-(--wui-color-text)">最后修改于</span
            ><small class="text-right text-(--wui-color-text-secondary) [font-size:inherit]"
              ><MonoDigits :text="formatDate(renderedResource.updatedAt)"
            /></small>
          </div>
        </div>
        <div class="mx-3.5 mt-4 mb-1.5 flex items-center justify-between gap-2">
          <p class="detail-caption m-0 text-xs text-(--wui-color-text-secondary)">标签</p>
          <web-ui-button
            class="detail-edit-tags -mr-2 [--wui-button-color:var(--wui-color-accent)] [--wui-font-size:13px]"
            variant="ghost"
            size="24"
            aria-label="编辑标签"
            @click="emit('editTags', renderedResource)"
          >
            编辑
          </web-ui-button>
        </div>
        <div
          class="detail-group mb-3 overflow-hidden rounded-[18px] bg-(--wui-color-surface) detail-tags flex min-h-10 box-border items-center px-4 py-2.5"
        >
          <div class="detail-tags-list flex min-w-0 flex-1 flex-wrap gap-x-2.5 gap-y-1.5">
            <span v-if="!renderedResource.tags.length" class="text-sm text-(--wui-color-text-secondary)"
              >暂未添加标签</span
            >
            <ResourceTag
              v-for="tag in renderedResource.tags"
              :key="tag.id"
              :name="tag.name"
              :color="tag.color"
              :locked="Boolean(tag.protected)"
            />
          </div>
        </div>
        <p class="detail-caption mx-3.5 mt-4 mb-1.5 text-xs text-(--wui-color-text-secondary)">备注</p>
        <web-ui-textarea
          class="mb-3 rounded-[18px] bg-(--wui-color-surface) [--wui-color-caret:var(--detail-accent,#0088fe)] transition-[background-color] duration-(--wui-duration-press) hover:bg-[color-mix(in_srgb,black_5%,var(--wui-color-surface))] dark:hover:bg-[color-mix(in_srgb,white_8%,var(--wui-color-surface))] [--wui-textarea-padding:7.5px_16px] [--wui-color-accent:transparent] [--wui-color-focus-ring:transparent]"
          variant="ghost"
          :value="renderedResource.note"
          :rows="2"
          autosize
          full
          placeholder="添加备注…"
          aria-label="备注"
          @input="handleNoteInput($event)"
          @change="handleNoteChange($event)"
        />
        <div class="detail-group mb-0 rounded-[18px] bg-(--wui-color-surface) detail-delete">
          <button
            type="button"
            class="min-h-10 w-full rounded-[18px] border-0 bg-transparent px-4 py-2 text-left text-(--interweave-ios-destructive) [font:inherit] hover:bg-(--wui-color-state-layer-hover) active:bg-(--wui-color-state-layer-active)"
            @click="emit('delete', renderedResource)"
          >
            删除资源
          </button>
        </div>
      </div>
    </div>
  </web-ui-drawer>
</template>
