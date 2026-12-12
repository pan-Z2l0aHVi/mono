<script setup lang="ts">
import type { WebUiDialog, WebUiEvent, WebUiInput } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import {
  lucideClipboardPaste,
  lucideFile,
  lucideFolderOpen,
  lucideLink,
  lucideTriangleAlert
} from '@greypan/web-ui/icons'
import { computed, ref, watch } from 'vue'

import type { SourceLocationConflictDTO } from '@/services/library'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { SourceType } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

import { normalizeLibraryURL } from './restore'

const props = defineProps<{
  open: boolean
  resource: ResourceView | null
  source: ResourceSourceView | null
  busy: boolean
  conflicts: SourceLocationConflictDTO[]
  chooseFilePath: () => Promise<string | null>
  readClipboardText?: () => Promise<string>
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  submit: [payload: { targetType: SourceType; location: string; forceTakeover: boolean }]
  clearConflicts: []
}>()

const targetType = ref<SourceType>(SourceType.SourceTypeFile)
const filePath = ref('')
const urlDraft = ref('')
const pickingFile = ref(false)

watch(
  () => [props.open, props.source?.id] as const,
  ([isOpen]) => {
    if (!isOpen) return
    const src = props.source
    targetType.value = src?.type === 'url' ? SourceType.SourceTypeURL : SourceType.SourceTypeFile
    filePath.value = ''
    urlDraft.value = src?.type === 'url' && src.location ? src.location : ''
  },
  { immediate: true }
)

const isFileMode = computed(() => targetType.value === SourceType.SourceTypeFile)
const normalizedUrl = computed(() => normalizeLibraryURL(urlDraft.value))
const canSubmit = computed(() => {
  if (props.busy || pickingFile.value) return false
  if (isFileMode.value) return filePath.value.trim().length > 0
  return normalizedUrl.value !== null
})

const deduplicatedConflicts = computed(() => {
  const seen = new Set<string>()
  const list: { resourceId: string; title: string; location: string }[] = []
  for (const item of props.conflicts) {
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

function switchMode(next: SourceType) {
  if (props.busy || targetType.value === next) return
  targetType.value = next
  if (props.conflicts.length > 0) emit('clearConflicts')
}

async function handlePickFile() {
  if (props.busy || pickingFile.value) return
  pickingFile.value = true
  try {
    const chosen = await props.chooseFilePath()
    if (chosen) {
      filePath.value = chosen
      if (props.conflicts.length > 0) emit('clearConflicts')
    }
  } finally {
    pickingFile.value = false
  }
}

function handleUrlInput(event: WebUiEvent<WebUiInput, 'input'>) {
  urlDraft.value = event.target.value
  if (props.conflicts.length > 0) emit('clearConflicts')
}

async function handlePasteUrl() {
  if (!props.readClipboardText || props.busy) return
  const text = (await props.readClipboardText()).trim()
  if (!text) {
    toast.warning('剪贴板中没有文本', { position: 'top-center' })
    return
  }
  urlDraft.value = text
  if (props.conflicts.length > 0) emit('clearConflicts')
}

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open && !props.busy) emit('update:open', false)
}

function handleSubmit(forceTakeover: boolean) {
  if (!canSubmit.value) {
    if (!isFileMode.value) toast.error('请输入有效的网络链接', { position: 'top-center' })
    return
  }
  const location = isFileMode.value ? filePath.value.trim() : normalizedUrl.value!
  emit('submit', {
    targetType: targetType.value,
    location,
    forceTakeover
  })
}
</script>

<template>
  <web-ui-dialog
    :open="open"
    controlled
    :no-backdrop-close="busy || conflicts.length > 0"
    class="[--wui-dialog-width:440px]"
    @open-change="handleOpenChange"
  >
    <span slot="header">更换资源</span>

    <div class="grid gap-3.5 text-left">
      <p v-if="resource" class="m-0 text-sm leading-5 text-(--wui-color-text-secondary)">
        为「<strong class="font-medium text-(--wui-color-text)">{{ resource.title }}</strong
        >」指定新的本地文件或网络链接。资源的名称、备注、标签和图谱关系将全部保留。
      </p>

      <div
        class="grid grid-cols-2 gap-1 rounded-xl bg-[#1b1b20]/5 p-1 dark:bg-white/6"
        role="tablist"
        aria-label="新来源类型"
      >
        <button
          type="button"
          role="tab"
          :aria-selected="isFileMode"
          :disabled="busy"
          class="flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border-0 text-sm font-medium transition-colors"
          :class="
            isFileMode
              ? 'bg-(--wui-color-surface) text-(--wui-color-text) shadow-xs'
              : 'bg-transparent text-(--wui-color-text-secondary) hover:text-(--wui-color-text)'
          "
          @click="switchMode(SourceType.SourceTypeFile)"
        >
          <web-ui-icon :icon="lucideFile" :size="14" />
          本地文件
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="!isFileMode"
          :disabled="busy"
          class="flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border-0 text-sm font-medium transition-colors"
          :class="
            !isFileMode
              ? 'bg-(--wui-color-surface) text-(--wui-color-text) shadow-xs'
              : 'bg-transparent text-(--wui-color-text-secondary) hover:text-(--wui-color-text)'
          "
          @click="switchMode(SourceType.SourceTypeURL)"
        >
          <web-ui-icon :icon="lucideLink" :size="14" />
          网络链接
        </button>
      </div>

      <div v-if="isFileMode" class="grid gap-2">
        <div
          class="flex min-h-11 items-center gap-2 rounded-xl border border-(--interweave-divider) bg-[#1b1b20]/[0.025] px-3 py-2 dark:bg-white/[0.04]"
        >
          <span
            class="min-w-0 flex-1 text-xs leading-5 break-all"
            :class="filePath ? 'text-(--wui-color-text)' : 'text-(--wui-color-text-tertiary)'"
          >
            {{ filePath || '请选择新的本地文件' }}
          </span>
          <web-ui-button
            variant="secondary"
            size="28"
            class="shrink-0"
            :disabled="busy || pickingFile"
            @click="handlePickFile"
          >
            <web-ui-icon slot="prefix" :icon="lucideFolderOpen" :size="14" />
            {{ filePath ? '重新选择' : '选择文件' }}
          </web-ui-button>
        </div>
        <p
          v-if="source?.type === 'file' && source.location"
          class="m-0 text-xs leading-4 break-all text-(--wui-color-text-tertiary)"
        >
          当前路径：{{ source.location }}
        </p>
      </div>

      <div v-else class="grid gap-2">
        <div class="flex items-center gap-2">
          <web-ui-input
            class="min-w-0 flex-1"
            :value="urlDraft"
            :disabled="busy"
            placeholder="https://example.com/resource"
            aria-label="新网络链接"
            @input="handleUrlInput"
            @keydown.enter.prevent="handleSubmit(false)"
          />
          <web-ui-button
            v-if="readClipboardText"
            variant="secondary"
            size="32"
            class="shrink-0"
            :disabled="busy"
            aria-label="粘贴链接"
            @click="handlePasteUrl"
          >
            <web-ui-icon slot="prefix" :icon="lucideClipboardPaste" :size="14" />
            粘贴
          </web-ui-button>
        </div>
        <p class="m-0 text-xs leading-4 text-(--wui-color-text-tertiary)">
          支持 http:// 或 https:// 链接，更换后将自动刷新资源类型与预览。
        </p>
      </div>

      <div
        v-if="deduplicatedConflicts.length > 0"
        class="grid gap-2 rounded-xl border border-[#b45309]/25 bg-[#b45309]/[0.07] p-3 text-xs leading-5 dark:border-[#fcd34d]/25 dark:bg-[#fcd34d]/[0.08]"
        role="alert"
      >
        <div class="flex items-center gap-1.5 font-medium text-[#92400e] dark:text-[#fcd34d]">
          <web-ui-icon :icon="lucideTriangleAlert" :size="15" />
          <span>该来源已被以下资源占用</span>
        </div>
        <ul class="m-0 grid list-none gap-1 p-0 text-(--wui-color-text)">
          <li
            v-for="item in deduplicatedConflicts"
            :key="item.resourceId"
            class="truncate font-medium"
            :title="item.title"
          >
            · {{ item.title }}
          </li>
        </ul>
        <p class="m-0 text-(--wui-color-text-secondary)">
          确认接管后，该来源将转移到当前资源；上述原资源的对应来源会被清空（单来源）或移除（多来源）。
        </p>
      </div>
    </div>

    <div slot="footer" class="flex justify-end gap-2">
      <template v-if="deduplicatedConflicts.length > 0">
        <web-ui-button variant="secondary" :disabled="busy" @click="emit('clearConflicts')"> 返回修改 </web-ui-button>
        <web-ui-button variant="primary" :loading="busy" :disabled="!canSubmit" @click="handleSubmit(true)">
          确认接管并更换
        </web-ui-button>
      </template>
      <template v-else>
        <web-ui-button variant="secondary" :disabled="busy" @click="emit('update:open', false)"> 取消 </web-ui-button>
        <web-ui-button variant="primary" :loading="busy" :disabled="!canSubmit" @click="handleSubmit(false)">
          确认更换
        </web-ui-button>
      </template>
    </div>
  </web-ui-dialog>
</template>
