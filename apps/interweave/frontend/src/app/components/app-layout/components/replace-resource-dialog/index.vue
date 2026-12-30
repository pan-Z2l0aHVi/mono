<script setup lang="ts">
import {
  lucideClipboardPaste,
  lucideFile,
  lucideFolderOpen,
  lucideLink,
  lucideTriangleAlert
} from '@greypan/icons/lucide'
import type {
  ImagePreviewHandle,
  WebUiDialog,
  WebUiEditableText,
  WebUiEvent,
  WebUiSegmented,
  WebUiTextarea
} from '@greypan/web-ui'
import { imagePreview } from '@greypan/web-ui/components/image-preview'
import { toast } from '@greypan/web-ui/components/toast'
import { useForm } from '@tanstack/vue-form'
import { computed, defineAsyncComponent, nextTick, onScopeDispose, ref, watch, type ComponentPublicInstance } from 'vue'
import { z } from 'zod'

import HelpTooltip from '@/components/help-tooltip/index.vue'
import QueueResourceItem from '@/components/queue-resource-item/index.vue'
import { selectLitEditor, useEditorFocusRestore } from '@/composables/use-editor-focus-restore'
import type { LibraryQueueItem, SourceLocationConflictDTO } from '@/services/library'
import type { ResourceSourceView, ResourceView, TagColor } from '@/stores/library'
import { inferResourceKindFromPath, inferResourceKindFromURL } from '@/utils/library/presentation'
import type { PreviewLease } from '@/utils/library/preview-lease'
import { normalizeLibraryURL } from '@/utils/library/restore'

import {
  ResourceKind,
  SourceType
} from '../../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

const EditTagsDialog = defineAsyncComponent(() => import('@/components/edit-tags-dialog/index.vue'))

const TEXTAREA_MAX_HEIGHT_3_ROWS = 63
const PREVIEW_LEASE_KEY = 'replace-preview'
const PREVIEW_PREPARE_DEBOUNCE_MS = 180
const segmentedTriggerLabelClass = 'inline-flex items-center justify-center gap-1.5'
const suffixActionButtonClass = '-my-[3.5px] -mr-2 shrink-0 [--wui-button-width:40px]'

const props = withDefaults(
  defineProps<{
    open: boolean
    resource: ResourceView | null
    source: ResourceSourceView | null
    busy: boolean
    conflicts: SourceLocationConflictDTO[]
    initialTargetType?: SourceType
    initialLocation?: string
    chooseFilePath: () => Promise<string | null>
    readClipboardText?: () => Promise<string>
    previewLease?: PreviewLease
    allTagNames?: string[]
    tagColors?: Record<string, TagColor>
  }>(),
  {
    initialTargetType: undefined,
    initialLocation: undefined,
    readClipboardText: undefined,
    previewLease: undefined,
    allTagNames: () => [],
    tagColors: () => ({})
  }
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  submit: [
    payload: {
      targetType: SourceType
      location: string
      forceTakeover: boolean
      title?: string
      tags?: string[]
    }
  ]
  clearConflicts: []
}>()

const replaceResourceSchema = z.object({
  targetType: z.enum([SourceType.SourceTypeFile, SourceType.SourceTypeURL]),
  filePath: z.string(),
  urlDraft: z.string(),
  titleDraft: z.string(),
  tagsDraft: z.array(z.string())
})

let pendingForceTakeover = false
const form = useForm({
  defaultValues: {
    targetType: SourceType.SourceTypeFile as SourceType,
    filePath: '',
    urlDraft: '',
    titleDraft: '',
    tagsDraft: [] as string[]
  },
  validators: {
    onSubmit: replaceResourceSchema
  },
  onSubmit: ({ value }) => {
    const fileMode = value.targetType === SourceType.SourceTypeFile
    const normalized = normalizeLibraryURL(value.urlDraft)
    const location = fileMode ? value.filePath.trim() : normalized
    if (!location) {
      if (!fileMode) toast.error('请输入有效的 http:// 或 https:// 链接', { position: 'top-center' })
      return
    }
    const trimmedTitle = value.titleDraft.trim()
    const titleOverride = trimmedTitle && trimmedTitle !== props.resource?.title ? trimmedTitle : undefined
    const tagsOverride = tagsChanged() ? [...value.tagsDraft] : undefined
    emit('submit', {
      targetType: value.targetType,
      location,
      forceTakeover: pendingForceTakeover,
      ...(titleOverride !== undefined ? { title: titleOverride } : {}),
      ...(tagsOverride !== undefined ? { tags: tagsOverride } : {})
    })
  }
})

const targetType = form.useSelector(state => state.values.targetType)
const filePath = form.useSelector(state => state.values.filePath)
const urlDraft = form.useSelector(state => state.values.urlDraft)
const pickingFile = ref(false)
const titleDraft = form.useSelector(state => state.values.titleDraft)
const tagsDraft = form.useSelector(state => state.values.tagsDraft)
const editingTitle = ref(false)
const editTagsOpen = ref(false)
// 关闭动画期间冻结冲突列表快照：打开态实时跟随 props.conflicts（确保「返回修改」立即生效），
// 关闭瞬间若宿主同步清空 conflicts，退场帧仍保留原提示块与按钮文案，直至 @closed 释放。
const closingConflictsSnapshot = ref<SourceLocationConflictDTO[]>([])

let nameEditorEl: WebUiEditableText | null = null
let renameButtonEl: HTMLElement | null = null
let pendingImagePreview: ImagePreviewHandle | null = null
let previewPrepareTimer: ReturnType<typeof setTimeout> | null = null

useEditorFocusRestore(() => (editingTitle.value ? PREVIEW_LEASE_KEY : null), {
  heldFocus: () => Boolean(nameEditorEl) && document.activeElement === nameEditorEl,
  target: () => renameButtonEl
})

function clearPreviewTimer() {
  if (previewPrepareTimer !== null) {
    clearTimeout(previewPrepareTimer)
    previewPrepareTimer = null
  }
}

function closePendingImagePreview() {
  const handle = pendingImagePreview
  pendingImagePreview = null
  handle?.close()
}

watch(
  () => props.conflicts,
  next => {
    if (props.open) closingConflictsSnapshot.value = next
  },
  { immediate: true }
)

watch(
  () => [props.open, props.source?.id] as const,
  ([isOpen]) => {
    if (!isOpen) {
      clearPreviewTimer()
      closePendingImagePreview()
      return
    }
    closingConflictsSnapshot.value = props.conflicts
    const src = props.source
    const resolvedType =
      props.initialTargetType ?? (src?.type === 'url' ? SourceType.SourceTypeURL : SourceType.SourceTypeFile)
    const prefilled = props.initialLocation?.trim() ?? ''
    form.reset({
      targetType: resolvedType,
      filePath: resolvedType === SourceType.SourceTypeFile ? prefilled : '',
      urlDraft: resolvedType === SourceType.SourceTypeURL ? prefilled : '',
      titleDraft: props.resource?.title ?? '',
      tagsDraft: (props.resource?.tags ?? []).map(tag => tag.name)
    })
    editingTitle.value = false
    editTagsOpen.value = false
  },
  { immediate: true }
)

const isFileMode = computed(() => targetType.value === SourceType.SourceTypeFile)
const normalizedUrl = computed(() => normalizeLibraryURL(urlDraft.value))
const activeLocation = computed(() => (isFileMode.value ? filePath.value.trim() : normalizedUrl.value) || null)

watch(
  [() => props.open, activeLocation],
  ([isOpen, location]) => {
    clearPreviewTimer()
    if (!props.previewLease || !isOpen) return
    if (!location) {
      void props.previewLease.revoke(PREVIEW_LEASE_KEY)
      return
    }
    const currentEntry = props.previewLease.entries.value[PREVIEW_LEASE_KEY]
    if (currentEntry?.path === location) return
    const lease = props.previewLease
    previewPrepareTimer = setTimeout(() => {
      previewPrepareTimer = null
      void lease.prepare(PREVIEW_LEASE_KEY, location, () => props.open && activeLocation.value === location)
    }, PREVIEW_PREPARE_DEBOUNCE_MS)
  },
  { immediate: true }
)

onScopeDispose(() => {
  clearPreviewTimer()
  closePendingImagePreview()
  void props.previewLease?.clear()
})

const canSubmit = computed(() => {
  if (props.busy || pickingFile.value) return false
  if (isFileMode.value) return filePath.value.trim().length > 0
  return normalizedUrl.value !== null
})

const replaceHelpContent = computed(() => {
  const title = titleDraft.value.trim() || props.resource?.title
  if (!title) return '重新指定本地文件或网络链接。原有名称、标签、备注及星图关联均会保留，可按需一并调整。'
  return `为「${title}」重新指定本地文件或网络链接。原有名称、标签、备注及星图关联均会保留，可按需一并调整。`
})

const mergedTagColors = computed<Record<string, TagColor>>(() => {
  const map: Record<string, TagColor> = { ...props.tagColors }
  for (const tag of props.resource?.tags ?? []) {
    if (tag.color && !map[tag.name]) map[tag.name] = tag.color
  }
  return map
})

const mergedAllTagNames = computed(() => [...new Set([...props.allTagNames, ...tagsDraft.value])].sort())

const previewItem = computed(() => {
  const location = activeLocation.value
  if (!location) return null
  const sourceKind: 'file' | 'url' = isFileMode.value ? 'file' : 'url'
  const rawLeased = props.previewLease?.entries.value[PREVIEW_LEASE_KEY]
  const leased = rawLeased && rawLeased.path === location ? rawLeased : null
  const fallbackKind = sourceKind === 'file' ? inferResourceKindFromPath(location) : inferResourceKindFromURL(location)
  const resourceKind = leased?.kind ?? fallbackKind
  const mediaUrl = leased?.mediaUrl ?? null
  const thumbnailUrl = leased?.thumbnailUrl ?? null
  const source: ResourceSourceView = {
    id: `replace-preview-${sourceKind}`,
    type: sourceKind,
    location,
    available: true,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl,
    thumbnailUrl,
    metadata: null
  }
  return {
    title: titleDraft.value.trim() || props.resource?.title || location,
    location,
    sourceKind,
    resourceKind,
    source,
    mediaUrl,
    thumbnailUrl,
    imagePreviewable: resourceKind === ResourceKind.ResourceKindImage && Boolean(mediaUrl),
    tags: tagsDraft.value,
    tagColors: mergedTagColors.value
  }
})

const editTagsTarget = computed<LibraryQueueItem | null>(() => {
  if (!previewItem.value) return null
  const resourceKind =
    previewItem.value.resourceKind === 'unknown' ? ResourceKind.ResourceKindFile : previewItem.value.resourceKind
  return {
    id: props.resource?.id ?? PREVIEW_LEASE_KEY,
    kind: previewItem.value.sourceKind,
    location: previewItem.value.location,
    title: previewItem.value.title,
    resourceKind,
    previewToken: null,
    mediaUrl: previewItem.value.mediaUrl,
    thumbnailUrl: previewItem.value.thumbnailUrl,
    tags: [...tagsDraft.value],
    status: 'pending'
  }
})

const activeConflicts = computed(() => (props.open ? props.conflicts : closingConflictsSnapshot.value))

const deduplicatedConflicts = computed(() => {
  const seen = new Set<string>()
  const list: { resourceId: string; title: string; location: string }[] = []
  for (const item of activeConflicts.value) {
    if (seen.has(item.resource_id)) continue
    seen.add(item.resource_id)
    list.push({
      resourceId: item.resource_id,
      title: item.resource_title || item.location,
      location: item.location
    })
  }
  return list
})

const hasConflicts = computed(() => deduplicatedConflicts.value.length > 0)

function setNameEditorRef(el: Element | ComponentPublicInstance | null) {
  nameEditorEl = el instanceof HTMLElement ? (el as WebUiEditableText) : null
}

function setRenameButtonRef(el: Element | ComponentPublicInstance | null) {
  renameButtonEl = el instanceof HTMLElement ? el : null
}

function openImagePreview(event: MouseEvent) {
  const item = previewItem.value
  if (!item?.imagePreviewable || !item.mediaUrl) return
  closePendingImagePreview()
  const handle = imagePreview({
    images: [{ src: item.mediaUrl, alt: item.title, ...(item.thumbnailUrl ? { placeholder: item.thumbnailUrl } : {}) }],
    index: 0,
    target: event.currentTarget instanceof Element ? event.currentTarget : undefined
  })
  pendingImagePreview = handle
  void handle.closed.then(() => {
    if (pendingImagePreview === handle) pendingImagePreview = null
  })
}

function startRename() {
  if (props.busy) return
  editingTitle.value = true
  void nextTick(() => selectLitEditor(nameEditorEl, () => editingTitle.value))
}

function stopRename() {
  editingTitle.value = false
}

function handleRenameChange(event: WebUiEvent<WebUiEditableText, 'change'>) {
  const editor = event.currentTarget
  const trimmed = editor.value.trim()
  const shown = previewItem.value?.title ?? ''
  const nextTitle = trimmed || shown
  if (editor.value !== nextTitle) editor.value = nextTitle
  if (trimmed) form.setFieldValue('titleDraft', trimmed)
  stopRename()
}

function handleSaveTags(_id: string, nextTags: string[]) {
  form.setFieldValue('tagsDraft', [...nextTags])
  editTagsOpen.value = false
}

function handleClearSelection() {
  if (props.busy) return
  editingTitle.value = false
  if (isFileMode.value) {
    form.setFieldValue('filePath', '')
  } else {
    form.setFieldValue('urlDraft', '')
  }
  if (props.conflicts.length > 0) emit('clearConflicts')
}

function switchMode(next: SourceType) {
  if (props.busy || targetType.value === next) return
  editingTitle.value = false
  form.setFieldValue('targetType', next)
  if (props.conflicts.length > 0) emit('clearConflicts')
}

function handleModeChange(event: WebUiEvent<WebUiSegmented, 'change'>) {
  const next = event.target.value
  if (next === SourceType.SourceTypeFile || next === SourceType.SourceTypeURL) {
    switchMode(next)
  }
}

async function handlePickFile() {
  if (props.busy || pickingFile.value) return
  pickingFile.value = true
  try {
    const chosen = await props.chooseFilePath()
    if (chosen) {
      form.setFieldValue('filePath', chosen)
      if (props.conflicts.length > 0) emit('clearConflicts')
    }
  } finally {
    pickingFile.value = false
  }
}

function handleFilePathInput(event: WebUiEvent<WebUiTextarea, 'input'>) {
  form.setFieldValue('filePath', event.target.value)
  if (props.conflicts.length > 0) emit('clearConflicts')
}

function handleUrlInput(event: WebUiEvent<WebUiTextarea, 'input'>) {
  form.setFieldValue('urlDraft', event.target.value)
  if (props.conflicts.length > 0) emit('clearConflicts')
}

async function handlePasteUrl() {
  if (!props.readClipboardText || props.busy) return
  const text = (await props.readClipboardText()).trim()
  if (!text) {
    toast.warning('剪贴板中没有文本', { position: 'top-center' })
    return
  }
  form.setFieldValue('urlDraft', text)
  if (props.conflicts.length > 0) emit('clearConflicts')
}

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open && !props.busy) emit('update:open', false)
}

function handleClosed() {
  if (props.open) return
  closingConflictsSnapshot.value = []
  void props.previewLease?.clear()
}

function tagsChanged(): boolean {
  const original = (props.resource?.tags ?? []).map(tag => tag.name)
  if (original.length !== tagsDraft.value.length) return true
  return original.some((name, idx) => name !== tagsDraft.value[idx])
}

function handleSubmit(forceTakeover: boolean) {
  if (!canSubmit.value) {
    if (!isFileMode.value) toast.error('请输入有效的 http:// 或 https:// 链接', { position: 'top-center' })
    return
  }
  pendingForceTakeover = forceTakeover
  void form.handleSubmit()
}

function handleSecondaryAction() {
  if (hasConflicts.value) emit('clearConflicts')
  else emit('update:open', false)
}
</script>

<template>
  <web-ui-dialog
    :open="open"
    controlled
    .noBackdropClose="busy || activeConflicts.length > 0"
    .noEscapeClose="busy"
    class="[--wui-dialog-width:440px]"
    @open-change="handleOpenChange"
    @closed="handleClosed"
  >
    <div slot="header" class="flex items-center">
      <HelpTooltip :content="replaceHelpContent" label="替换资源说明">
        <span>替换资源</span>
      </HelpTooltip>
    </div>

    <div data-replace-dialog-body class="@container flex min-h-[268px] flex-col gap-3.5 text-left">
      <web-ui-segmented
        full
        class="shrink-0"
        :value="targetType"
        :disabled="busy"
        aria-label="新来源类型"
        @change="handleModeChange"
      >
        <web-ui-segmented-trigger :value="SourceType.SourceTypeFile">
          <span :class="segmentedTriggerLabelClass">
            <web-ui-icon :icon="lucideFile" :size="14" />
            <span>本地文件</span>
          </span>
        </web-ui-segmented-trigger>
        <web-ui-segmented-trigger :value="SourceType.SourceTypeURL">
          <span :class="segmentedTriggerLabelClass">
            <web-ui-icon :icon="lucideLink" :size="14" />
            <span>网络链接</span>
          </span>
        </web-ui-segmented-trigger>
      </web-ui-segmented>

      <div class="flex min-h-0 flex-1 flex-col gap-3">
        <div v-if="isFileMode" class="grid gap-2">
          <web-ui-textarea
            full
            autosize
            :rows="1"
            :max-height="TEXTAREA_MAX_HEIGHT_3_ROWS"
            :value="filePath"
            :disabled="busy || pickingFile"
            placeholder="文件路径…"
            aria-label="新本地文件路径"
            @input="handleFilePathInput"
            @keydown.enter.prevent="handleSubmit(false)"
          >
            <web-ui-tooltip slot="suffix" portal :content="filePath ? '重新选择文件' : '选择文件'">
              <web-ui-button
                :class="suffixActionButtonClass"
                icon
                variant="secondary"
                size="28"
                :disabled="busy || pickingFile"
                :aria-label="filePath ? '重新选择文件' : '选择文件'"
                @click.stop="handlePickFile"
              >
                <web-ui-icon :icon="lucideFolderOpen" :size="16" />
              </web-ui-button>
            </web-ui-tooltip>
          </web-ui-textarea>
          <p
            v-if="source?.type === 'file' && source.location"
            class="m-0 text-xs leading-4 break-all text-(--wui-color-text-tertiary)"
          >
            原路径：{{ source.location }}
          </p>
          <p v-else class="m-0 text-xs leading-4 text-(--wui-color-text-tertiary)">
            选择文件后，将自动识别类型并更新预览
          </p>
        </div>

        <div v-else class="grid gap-2">
          <web-ui-textarea
            full
            autosize
            :rows="1"
            :max-height="TEXTAREA_MAX_HEIGHT_3_ROWS"
            :value="urlDraft"
            :disabled="busy"
            placeholder="https://example.com"
            aria-label="新网络链接"
            @input="handleUrlInput"
            @keydown.enter.prevent="handleSubmit(false)"
          >
            <web-ui-tooltip v-if="readClipboardText" slot="suffix" portal content="从剪贴板粘贴">
              <web-ui-button
                :class="suffixActionButtonClass"
                icon
                variant="secondary"
                size="28"
                :disabled="busy"
                aria-label="粘贴链接"
                @click.stop="handlePasteUrl"
              >
                <web-ui-icon :icon="lucideClipboardPaste" :size="16" />
              </web-ui-button>
            </web-ui-tooltip>
          </web-ui-textarea>
          <p class="m-0 text-xs leading-4 text-(--wui-color-text-tertiary)">
            支持 http:// 与 https:// 链接，替换后自动更新类型与预览
          </p>
        </div>

        <div
          v-if="previewItem"
          data-replace-preview
          :data-preview-kind="previewItem.resourceKind"
          class="overflow-hidden rounded-[18px] border border-black/[0.06] bg-white dark:border-white/[0.08] dark:bg-(--wui-color-surface-raised)"
        >
          <div
            class="flex items-center justify-between gap-2 border-b border-(--interweave-divider) px-4 py-2 text-xs text-(--wui-color-text-secondary)"
          >
            <span class="inline-flex items-center gap-1.5 font-medium">
              <web-ui-icon :icon="isFileMode ? lucideFile : lucideLink" :size="13" />
              <span>{{ isFileMode ? '本地文件' : '网络链接' }}</span>
            </span>
          </div>
          <div>
            <QueueResourceItem
              :title="previewItem.title"
              :location="previewItem.location"
              :source-kind="previewItem.sourceKind"
              :resource-kind="previewItem.resourceKind"
              :source="previewItem.source"
              :media-url="previewItem.mediaUrl"
              :thumbnail-url="previewItem.thumbnailUrl"
              :image-previewable="previewItem.imagePreviewable"
              :tags="previewItem.tags"
              :tag-colors="previewItem.tagColors"
              editable
              :editing="editingTitle"
              :actions-disabled="busy"
              remove-label="清除已选来源"
              :set-name-editor-ref="setNameEditorRef"
              :set-rename-button-ref="setRenameButtonRef"
              last
              @preview-image="openImagePreview"
              @start-rename="startRename"
              @rename="handleRenameChange"
              @cancel-rename="stopRename"
              @edit-tags="editTagsOpen = true"
              @remove="handleClearSelection"
            />
          </div>
        </div>
        <div
          v-else
          data-replace-preview-empty
          class="flex min-h-[120px] flex-1 flex-col items-center justify-center gap-2.5 rounded-[18px] border border-dashed border-black/10 bg-white/70 px-5 py-5 text-center dark:border-white/12 dark:bg-(--wui-color-surface-raised)/60"
        >
          <span
            class="grid size-10 place-items-center rounded-full bg-black/[0.04] text-(--wui-color-text-tertiary) dark:bg-white/[0.06]"
            aria-hidden="true"
          >
            <web-ui-icon :icon="isFileMode ? lucideFile : lucideLink" :size="18" />
          </span>
          <span class="text-sm font-medium text-(--wui-color-text-secondary)">
            {{ isFileMode ? '选择文件后将在此预览替换结果' : '输入有效链接后将在此预览替换结果' }}
          </span>
        </div>

        <div
          v-if="hasConflicts"
          class="grid min-w-0 gap-2 rounded-xl border border-[color-mix(in_srgb,var(--wui-color-warning)_25%,transparent)] bg-[color-mix(in_srgb,var(--wui-color-warning)_8%,transparent)] p-3 text-xs leading-5"
          role="alert"
        >
          <div class="flex items-center gap-1.5 font-medium text-(--interweave-warning-text)">
            <web-ui-icon :icon="lucideTriangleAlert" :size="15" />
            <span>该来源已关联至其他资源</span>
          </div>
          <ul class="m-0 grid min-w-0 list-none gap-1 p-0 text-(--wui-color-text)">
            <li
              v-for="item in deduplicatedConflicts"
              :key="item.resourceId"
              class="min-w-0 truncate font-medium"
              :title="item.title"
            >
              · {{ item.title }}
            </li>
          </ul>
          <p class="m-0 text-(--wui-color-text-secondary)">
            继续替换会将该来源转移至当前资源，并从上述资源中解除关联（其名称、标签与备注不受影响）。
          </p>
        </div>
      </div>
    </div>

    <web-ui-button
      slot="footer"
      variant="primary"
      full
      :loading="busy"
      :disabled="!canSubmit"
      @click="handleSubmit(hasConflicts)"
    >
      {{ hasConflicts ? '仍要替换并接管' : '确认替换' }}
    </web-ui-button>
    <web-ui-button slot="footer" variant="secondary" full :disabled="busy" @click="handleSecondaryAction">
      {{ hasConflicts ? '返回修改' : '取消' }}
    </web-ui-button>
  </web-ui-dialog>
  <EditTagsDialog
    v-model:open="editTagsOpen"
    :target="editTagsTarget"
    :all-tag-names="mergedAllTagNames"
    :tag-colors="mergedTagColors"
    :busy="busy"
    @save="handleSaveTags"
  />
</template>
