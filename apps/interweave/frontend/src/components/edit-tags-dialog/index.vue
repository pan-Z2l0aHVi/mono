<script setup lang="ts">
import { uixHashtagPlus } from '@greypan/icons/uix'
import type { WebUiCombobox, WebUiDialog, WebUiEvent } from '@greypan/web-ui'
import { useForm } from '@tanstack/vue-form'
import { computed, ref, watch } from 'vue'
import { z } from 'zod'

import ResourceTag from '@/components/resource-tag/index.vue'
import { webUiClearLabel } from '@/i18n'
import type { LibraryQueueItem } from '@/services/library'
import type { ResourceView, TagColor, TagView } from '@/stores/library'

const props = defineProps<{
  open: boolean
  target: ResourceView | LibraryQueueItem | null
  allTagNames: string[]
  /** 保留给调用方透传的标签色表；combobox 统一承载标签展示后不再单独渲染下方的 ResourceTag 卡片。 */
  tagColors?: Record<string, TagColor>
  busy: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  save: [resourceId: string, tagNames: string[]]
}>()

const comboboxField = ref<WebUiCombobox | null>(null)

function isResourceView(target: ResourceView | LibraryQueueItem | null): target is ResourceView {
  return Boolean(target && 'tagNames' in target)
}

const protectedTags = computed<TagView[]>(() => {
  if (!isResourceView(props.target)) return []
  return props.target.tags.filter(tag => Boolean(tag.protected))
})

const protectedTagKeySet = computed(() => new Set(protectedTags.value.map(tag => tag.name.toLowerCase())))

const editableAllTagNames = computed(() =>
  props.allTagNames.filter(tag => !protectedTagKeySet.value.has(tag.toLowerCase()))
)

const editTagsSchema = z.object({
  tags: z.array(z.string()),
  inputValue: z.string()
})

const form = useForm({
  defaultValues: {
    tags: [] as string[],
    inputValue: ''
  },
  validators: {
    onSubmit: editTagsSchema
  },
  onSubmit: ({ value }) => {
    if (!props.target) return
    const lockedNames = protectedTags.value.map(tag => tag.name)
    emit('save', props.target.id, dedupeTagsCaseInsensitive([...lockedNames, ...value.tags]))
  }
})

const draft = form.useSelector(state => state.values.tags)
const inputValue = form.useSelector(state => state.values.inputValue)

function normalizeTagName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ')
}

function dedupeTagsCaseInsensitive(tags: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of tags) {
    const tag = normalizeTagName(raw)
    if (!tag) continue
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(tag)
  }
  return result
}

watch(
  () => [props.open, props.target?.id] as const,
  ([open, targetId]) => {
    if (!open || !targetId || !props.target) {
      if (comboboxField.value) {
        comboboxField.value.open = false
        comboboxField.value.inputValue = ''
      }
      return
    }
    const rawTags = isResourceView(props.target) ? props.target.tagNames : props.target.tags
    const nextTags = rawTags.filter(tag => !protectedTagKeySet.value.has(tag.toLowerCase()))
    form.reset({ tags: [...nextTags], inputValue: '' })
    if (comboboxField.value) {
      comboboxField.value.open = false
      comboboxField.value.inputValue = ''
    }
  },
  { immediate: true }
)

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open && props.busy) return
  emit('update:open', event.detail.open)
}

function handleTagsChange(event: WebUiEvent<WebUiCombobox, 'change'>) {
  const raw = event.target.value
  const deduped = dedupeTagsCaseInsensitive(raw).filter(tag => !protectedTagKeySet.value.has(tag.toLowerCase()))
  form.setFieldValue('tags', deduped)
  if (comboboxField.value && (deduped.length !== raw.length || deduped.some((tag, i) => tag !== raw[i]))) {
    comboboxField.value.value = deduped
  }
}

function handleInputValueChange(event: CustomEvent<{ value: string }>) {
  form.setFieldValue('inputValue', event.detail.value)
}

function commit() {
  if (!props.target) return
  const pending = normalizeTagName(comboboxField.value?.inputValue ?? inputValue.value)
  if (pending && !protectedTagKeySet.value.has(pending.toLowerCase())) {
    const merged = dedupeTagsCaseInsensitive([...draft.value, pending])
    form.setFieldValue('tags', merged)
    if (comboboxField.value) {
      comboboxField.value.value = merged
      comboboxField.value.inputValue = ''
    }
  } else if (comboboxField.value) {
    comboboxField.value.inputValue = ''
  }
  form.setFieldValue('inputValue', '')
  void form.handleSubmit()
}
</script>

<template>
  <web-ui-dialog
    :open="open"
    controlled
    no-backdrop-close
    .noEscapeClose="busy"
    class="mobile:[--wui-dialog-desc-gap:22px] mobile:[--wui-dialog-footer-gap:12px] [--wui-dialog-width:360px]"
    @open-change="handleOpenChange"
  >
    <span slot="header">标签</span>

    <div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
      <div v-if="protectedTags.length > 0" data-edit-tags-protected class="grid gap-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-sm font-medium text-(--wui-color-text-secondary)">受保护标签</span>
          <span class="text-xs text-(--wui-color-text-tertiary)">来自 RSS 订阅，不可移除</span>
        </div>
        <div
          class="flex flex-wrap gap-2 rounded-[14px] bg-(--wui-color-surface-secondary) px-3 py-2"
          aria-label="受保护标签列表"
        >
          <ResourceTag v-for="tag in protectedTags" :key="tag.id" :name="tag.name" :color="tag.color" locked />
        </div>
      </div>

      <div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5">
        <span class="text-sm font-medium text-(--wui-color-text-secondary)">添加标签</span>
        <web-ui-combobox
          ref="comboboxField"
          .value="draft"
          .inputValue="inputValue"
          .ariaLabels="{ clear: webUiClearLabel() }"
          allow-custom-value
          portal
          clearable
          :disabled="busy"
          placeholder="添加标签…"
          aria-label="添加标签"
          class="block w-full min-w-0 [--wui-combobox-max-width:100%] [--wui-input-width:100%]"
          @change="handleTagsChange"
          @input-value-change="handleInputValueChange"
        >
          <web-ui-icon slot="prefix" :icon="uixHashtagPlus" />
          <web-ui-option v-for="tag in editableAllTagNames" :key="tag" :value="tag" :label="tag">{{
            tag
          }}</web-ui-option>
        </web-ui-combobox>
      </div>
    </div>

    <div slot="footer" class="grid gap-2">
      <web-ui-button full variant="primary" :disabled="busy" @click="commit">更新标签</web-ui-button>
      <web-ui-button full variant="secondary" :disabled="busy" @click="emit('update:open', false)">取消</web-ui-button>
    </div>
  </web-ui-dialog>
</template>
