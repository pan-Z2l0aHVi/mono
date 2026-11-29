<script setup lang="ts">
import { copyToClipboard } from '@greypan/browser-kit'
import type { WebUiDrawer, WebUiEditableText, WebUiEvent, WebUiTextarea } from '@greypan/web-ui'
import {
  akarIconsCircleCheck,
  akarIconsPlay,
  codiconEye,
  lucideCopy,
  lucideExternalLink,
  lucidePenLine,
  lucideRefreshCw
} from '@greypan/web-ui/icons'
import { computed, onScopeDispose, ref, watch } from 'vue'

import { MONO_DIGITS_CLASS, MonoDigits } from '@/components/mono-digits'
import { useEditorFocusRestore } from '@/composables/useEditorFocusRestore'
import { useLingering } from '@/composables/useLingering'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import PressDrawIcon from '../PressDrawIcon.vue'

import { arrowUpRight } from './icons'
import {
  availableFileSource,
  fileManagerIcon,
  fileManagerLabel,
  formatSize,
  formatDate,
  resourceKindLabel,
  sourceTypeDisplayLabel
} from './presentation'
import { DRAWER_TITLE_EDITOR_KEY, type NameEditorRef } from './rename'
import ResourceTag from './ResourceTag.vue'
import ResourceThumbnail from './ResourceThumbnail.vue'

const props = defineProps<{
  open: boolean
  resource: ResourceView | null
  mobile: boolean
  editingNameKey: string | null
  editorRef: NameEditorRef
  replacingSourceIds: string[]
  resolveDefaultOpenWith: (resource: ResourceView) => Promise<string>
  /** 「打开方式」菜单项的真实应用图标（PNG data URL）；null 时回落抽象图标。 */
  resolveDefaultOpenWithIcon: (resource: ResourceView) => Promise<string | null>
  /** 系统文件管理器的真实图标（PNG data URL）；null 时回落抽象图标。 */
  fileManagerIconUrl: string | null
}>()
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
  openDefault: [resource: ResourceView]
  showInFileManager: [source: ResourceSourceView]
  copy: [resource: ResourceView]
}>()
const placement = computed(() => (props.mobile ? 'bottom' : 'right'))
const renderedResource = useLingering(() => props.resource)
const unavailableSource = computed(() => renderedResource.value?.sources.find(source => !source.available) ?? null)
const editingTitle = computed(() => props.editingNameKey === DRAWER_TITLE_EDITOR_KEY)
const renameButtonRef = ref<HTMLElement>()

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
const defaultOpenWithName = ref('')
const defaultOpenWithIconUrl = ref<string | null>(null)
let defaultOpenWithRequest = 0

watch(
  () => [props.open, props.resource?.id] as const,
  ([open]) => {
    const request = ++defaultOpenWithRequest
    const resource = props.resource
    if (!open || !resource) return
    defaultOpenWithName.value = ''
    defaultOpenWithIconUrl.value = null
    void props.resolveDefaultOpenWith(resource).then(name => {
      if (request !== defaultOpenWithRequest) return
      defaultOpenWithName.value = name
    })
    void props.resolveDefaultOpenWithIcon(resource).then(icon => {
      if (request !== defaultOpenWithRequest) return
      defaultOpenWithIconUrl.value = icon
    })
  },
  { immediate: true }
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

const copiedLocation = ref<string | null>(null)
let copiedRevertTimer: ReturnType<typeof setTimeout> | undefined

function copyLocation(location: string) {
  void copyToClipboard(location)
  copiedLocation.value = location
  // 同一个来源连点时不能让旧的 timer 提前把勾收回，连点不同来源时以最后一次为准。
  clearTimeout(copiedRevertTimer)
  copiedRevertTimer = setTimeout(() => {
    copiedLocation.value = null
  }, 1200)
}

onScopeDispose(() => clearTimeout(copiedRevertTimer))
</script>

<template>
  <web-ui-drawer
    page-shift
    :open="open"
    :placement="placement"
    aria-dialog-label="资源详情"
    :draggable="mobile || undefined"
    fullable
    controlled
    class="[--wui-drawer-width:360px] mobile:[--wui-drawer-height:85vh] mobile:[--wui-drawer-inset:0px]"
    @open-change="handleOpenChange"
  >
    <div
      v-if="renderedResource"
      class="detail-drawer text-left font-[system-ui,sans-serif] text-[length:var(--wui-font-size,14px)] leading-[1.4] text-(--wui-color-text,#1c1c1e) [--detail-accent:var(--wui-color-accent,#08f)]"
    >
      <!-- 标题排版与 dialog header 带同源：18px/600/1.2，token 带兜底值（写法对齐本文件根容器既有的 font-size token 兜底写法）。 -->
      <div
        class="detail-top font-semibold text-[length:var(--wui-font-size-title,18px)] leading-[var(--wui-line-height-tight,1.2)]"
      >
        资源详情
      </div>
      <div class="detail-scroll pb-4">
        <div class="detail-profile flex items-center gap-[15px] py-3">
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
              class="detail-quick-button grid h-16 w-full flex-1 cursor-pointer box-border content-center justify-items-center gap-[3px] rounded-[18px] border-0 bg-(--wui-color-surface,#fff) p-2 text-(--wui-color-accent) [font:inherit] disabled:cursor-default disabled:opacity-40 enabled:hover:bg-[color-mix(in_srgb,var(--wui-color-text,#1c1c1e)_5%,var(--wui-color-surface,#fff))] enabled:active:bg-[color-mix(in_srgb,var(--wui-color-text,#1c1c1e)_10%,var(--wui-color-surface,#fff))]"
              @click="emit('preview', renderedResource)"
            >
              <span class="grid size-[22px] place-items-center" aria-hidden="true">
                <web-ui-icon
                  :icon="
                    renderedResource.kind === 'audio' || renderedResource.kind === 'video' ? akarIconsPlay : codiconEye
                  "
                  :size="renderedResource.kind === 'audio' || renderedResource.kind === 'video' ? 19 : 25"
                />
              </span>
              <span>预览</span>
            </button>
            <web-ui-dropdown class="detail-quick-dropdown min-w-0" placement="bottom-start">
              <button
                slot="trigger"
                type="button"
                class="detail-quick-button grid h-16 w-full flex-1 cursor-pointer box-border content-center justify-items-center gap-[3px] rounded-[18px] border-0 bg-(--wui-color-surface,#fff) p-2 text-(--wui-color-accent) [font:inherit] disabled:cursor-default disabled:opacity-40 enabled:hover:bg-[color-mix(in_srgb,var(--wui-color-text,#1c1c1e)_5%,var(--wui-color-surface,#fff))] enabled:active:bg-[color-mix(in_srgb,var(--wui-color-text,#1c1c1e)_10%,var(--wui-color-surface,#fff))]"
              >
                <span class="grid size-[22px] place-items-center" aria-hidden="true">
                  <web-ui-icon :icon="arrowUpRight" :size="17" />
                </span>
                <span>打开</span>
              </button>
              <web-ui-dropdown-item @click="emit('openDefault', renderedResource)">
                <img
                  v-if="defaultOpenWithIconUrl"
                  slot="prefix"
                  :src="defaultOpenWithIconUrl"
                  alt=""
                  width="18"
                  height="18"
                  style="width: 18px; height: 18px"
                  class="shrink-0 rounded object-contain [-webkit-user-drag:none]"
                  draggable="false"
                />
                <web-ui-icon v-else slot="prefix" :icon="lucideExternalLink" :size="14" />{{
                  defaultOpenWithName || defaultOpenWithAppLabel
                }}
              </web-ui-dropdown-item>
              <web-ui-dropdown-item
                v-if="availableFileSource(renderedResource)"
                @click="emit('showInFileManager', availableFileSource(renderedResource)!)"
              >
                <img
                  v-if="fileManagerIconUrl"
                  slot="prefix"
                  :src="fileManagerIconUrl"
                  alt=""
                  width="18"
                  height="18"
                  style="width: 18px; height: 18px"
                  class="shrink-0 rounded object-contain [-webkit-user-drag:none]"
                  draggable="false"
                />
                <web-ui-icon v-else slot="prefix" :icon="fileManagerIcon()" :size="14" />{{ fileManagerLabel() }}
              </web-ui-dropdown-item>
            </web-ui-dropdown>
            <button
              type="button"
              class="detail-quick-button grid h-16 w-full flex-1 cursor-pointer box-border content-center justify-items-center gap-[3px] rounded-[18px] border-0 bg-(--wui-color-surface,#fff) p-2 text-(--wui-color-accent) [font:inherit] disabled:cursor-default disabled:opacity-40 enabled:hover:bg-[color-mix(in_srgb,var(--wui-color-text,#1c1c1e)_5%,var(--wui-color-surface,#fff))] enabled:active:bg-[color-mix(in_srgb,var(--wui-color-text,#1c1c1e)_10%,var(--wui-color-surface,#fff))]"
              @click="emit('copy', renderedResource)"
            >
              <span class="grid size-[22px] place-items-center" aria-hidden="true">
                <web-ui-icon :icon="lucideCopy" :size="17" />
              </span>
              <span>拷贝</span>
            </button>
          </template>
          <button
            v-else
            type="button"
            class="detail-quick-button grid h-16 w-full flex-1 cursor-pointer box-border content-center justify-items-center gap-[3px] rounded-[18px] border-0 bg-(--wui-color-surface,#fff) p-2 text-(--wui-color-accent) [font:inherit] disabled:cursor-default disabled:opacity-40 enabled:hover:bg-[color-mix(in_srgb,var(--wui-color-text,#1c1c1e)_5%,var(--wui-color-surface,#fff))] enabled:active:bg-[color-mix(in_srgb,var(--wui-color-text,#1c1c1e)_10%,var(--wui-color-surface,#fff))] col-span-full"
            :disabled="!unavailableSource || replacingSourceIds.includes(unavailableSource?.id ?? '')"
            @click="restoreResource"
          >
            <span class="grid size-[22px] place-items-center" aria-hidden="true">
              <web-ui-icon :icon="lucideRefreshCw" :size="18" />
            </span>
            <span>找回资源</span>
          </button>
        </div>
        <p class="detail-caption mx-3.5 mt-4 mb-1.5 text-xs text-[#777780]">来源</p>
        <div class="detail-group mb-3 overflow-hidden rounded-[18px] bg-(--wui-color-surface,#fff)">
          <div
            v-for="itemSource in renderedResource.sources"
            :key="itemSource.id"
            class="detail-source grid grid-cols-[minmax(0,1fr)_36px] items-center gap-x-2 gap-y-[5px] px-[15px] py-2.5 [&+.detail-source]:border-t [&+.detail-source]:border-(--wui-color-border,rgba(0,0,0,0.1))"
          >
            <strong class="text-sm font-normal">{{ sourceTypeDisplayLabel(itemSource) }}</strong>
            <em
              class="justify-self-center text-xs not-italic"
              :class="itemSource.available ? 'text-[#18895e]' : 'text-(--wui-color-danger,#e43535)'"
              >{{ itemSource.available ? '正常' : '已失效' }}</em
            >
            <small
              class="min-w-0 wrap-anywhere text-[#777780]"
              :class="{ 'text-(--wui-color-accent)! underline': itemSource.type === 'url' }"
              >{{ itemSource.location }}</small
            >
            <web-ui-tooltip
              v-if="itemSource.location"
              class="justify-self-end"
              :content="copiedLocation === itemSource.location ? '已复制' : '复制路径'"
            >
              <web-ui-button
                class="detail-copy"
                icon
                variant="ghost"
                size="24"
                :aria-label="
                  copiedLocation === itemSource.location
                    ? `已复制 ${itemSource.location}`
                    : `复制 ${itemSource.location}`
                "
                @click="copyLocation(itemSource.location)"
              >
                <PressDrawIcon>
                  <web-ui-icon
                    v-if="copiedLocation === itemSource.location"
                    :icon="akarIconsCircleCheck"
                    :size="15"
                    class="text-(--wui-color-success)"
                  />
                  <web-ui-icon v-else :icon="lucideCopy" :size="15" />
                </PressDrawIcon>
              </web-ui-button>
            </web-ui-tooltip>
          </div>
        </div>
        <p class="detail-caption mx-3.5 mt-4 mb-1.5 text-xs text-[#777780]">详细信息</p>
        <div class="detail-group mb-3 overflow-hidden rounded-[18px] bg-(--wui-color-surface,#fff)">
          <div class="detail-row relative box-border flex min-h-9 items-center gap-2.5 px-[15px] py-[7px] text-xs">
            <span class="flex-1 text-sm">类型</span
            ><small class="text-right text-[#8a8a94] [font-size:inherit]">{{
              resourceKindLabel(renderedResource.kind)
            }}</small>
          </div>
          <div
            v-if="renderedResource.sizeBytes !== null"
            class="detail-row relative box-border flex min-h-9 items-center gap-2.5 px-[15px] py-[7px] text-xs"
          >
            <span class="flex-1 text-sm">大小</span
            ><small :class="['text-right text-[#8a8a94] [font-size:inherit]', MONO_DIGITS_CLASS]">{{
              formatSize(renderedResource.sizeBytes)
            }}</small>
          </div>
          <div class="detail-row relative box-border flex min-h-9 items-center gap-2.5 px-[15px] py-[7px] text-xs">
            <span class="flex-1 text-sm">创建于</span
            ><small class="text-right text-[#8a8a94] [font-size:inherit]"
              ><MonoDigits :text="formatDate(renderedResource.createdAt)"
            /></small>
          </div>
          <div class="detail-row relative box-border flex min-h-9 items-center gap-2.5 px-[15px] py-[7px] text-xs">
            <span class="flex-1 text-sm">最后修改于</span
            ><small class="text-right text-[#8a8a94] [font-size:inherit]"
              ><MonoDigits :text="formatDate(renderedResource.updatedAt)"
            /></small>
          </div>
        </div>
        <p class="detail-caption mx-3.5 mt-4 mb-1.5 text-xs text-[#777780]">标签</p>
        <div
          class="detail-group mb-3 overflow-hidden rounded-[18px] bg-(--wui-color-surface,#fff) detail-tags flex min-h-9 box-border items-center gap-1.5 px-[15px] py-1"
        >
          <div class="detail-tags-list flex min-w-0 flex-1 flex-wrap gap-1.5">
            <span v-if="!renderedResource.tags.length" class="text-sm text-(--wui-color-text-secondary)"
              >暂未添加标签</span
            >
            <ResourceTag v-for="tag in renderedResource.tags" :key="tag.id" :name="tag.name" :color="tag.color" />
          </div>
          <web-ui-button
            class="detail-edit-tags -mr-2 [--wui-button-color:var(--wui-color-accent)] [--wui-font-size:14px]"
            variant="ghost"
            size="24"
            aria-label="编辑标签"
            @click="emit('editTags', renderedResource)"
            >编辑</web-ui-button
          >
        </div>
        <p class="detail-caption mx-3.5 mt-4 mb-1.5 text-xs text-[#777780]">备注</p>
        <web-ui-textarea
          class="mb-3 rounded-[18px] bg-(--wui-color-surface,#fff) caret-(--detail-accent) [--wui-space-3:15px] [--wui-shadow-glass:0_0_0_transparent] [--wui-color-accent:transparent] [--wui-color-focus-ring:transparent] [--wui-color-glass-ring:transparent] [--wui-color-glass-ring-shade:transparent] [--wui-color-glass-ring-sheen:transparent] [--wui-color-glass-highlight:transparent]"
          borderless
          :value="renderedResource.note"
          :rows="2"
          autosize
          full
          placeholder="添加备注"
          aria-label="备注"
          @input="handleNoteInput($event)"
          @change="handleNoteChange($event)"
        />
        <div class="detail-group mb-3 rounded-[18px] bg-(--wui-color-surface,#fff) detail-delete">
          <button
            type="button"
            class="h-9 w-full cursor-pointer rounded-[18px] border-0 bg-transparent px-[15px] text-left text-[#e43535] [font:inherit] hover:bg-black/5 active:bg-black/10"
            @click="emit('delete', renderedResource)"
          >
            删除资源
          </button>
        </div>
      </div>
    </div>
  </web-ui-drawer>
</template>

<style scoped>
.detail-row + .detail-row::before {
  content: '';

  position: absolute;
  top: 0;
  right: 15px;
  left: 15px;

  height: 1px;

  background: color-mix(in srgb, var(--wui-color-border, rgb(0 0 0 / 0.1)) 65%, transparent);
}
</style>
