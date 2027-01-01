<script setup lang="ts">
import { pepiconsPopHashCircle } from '@greypan/icons/pepicons-pop'
import { uixHashtagPlus } from '@greypan/icons/uix'
import type { WebUiCombobox, WebUiDialog, WebUiEvent } from '@greypan/web-ui'
import { useForm } from '@tanstack/vue-form'
import { computed, ref, watch } from 'vue'
import { z } from 'zod'

import ResourceTag from '@/components/resource-tag/index.vue'
import { webUiClearLabel } from '@/i18n'
import type { ResourceView, TagView } from '@/stores/library'
import {
  dedupeTagNamesExact,
  normalizeTagName,
  type BatchTagsMode,
  type BatchTagsSubmitPayload
} from '@/utils/library/tags'

const props = withDefaults(
  defineProps<{
    open: boolean
    mode: BatchTagsMode
    selectedResources: ResourceView[]
    hiddenSelectedCount?: number
    allTagNames: string[]
    busy: boolean
  }>(),
  {
    hiddenSelectedCount: 0
  }
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  submit: [payload: BatchTagsSubmitPayload]
}>()

const comboboxField = ref<WebUiCombobox | null>(null)

const availableResources = computed(() => props.selectedResources.filter(resource => resource.available))
const availableCount = computed(() => availableResources.value.length)
const unavailableCount = computed(() => props.selectedResources.length - availableCount.value)

const protectedTags = computed<TagView[]>(() => {
  if (props.mode !== 'remove') return []
  const byId = new Map<string, TagView>()
  for (const resource of availableResources.value) {
    for (const tag of resource.tags) {
      if (tag.protected && !byId.has(tag.id)) {
        byId.set(tag.id, tag)
      }
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
})

interface RemovableTagOption {
  name: string
  count: number
}

const removableTagOptions = computed<RemovableTagOption[]>(() => {
  if (props.mode !== 'remove') return []
  const counts = new Map<string, number>()
  for (const resource of availableResources.value) {
    const seenInResource = new Set<string>()
    for (const tag of resource.tags) {
      if (tag.protected || seenInResource.has(tag.name)) continue
      seenInResource.add(tag.name)
      counts.set(tag.name, (counts.get(tag.name) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
})

const removableTagNameSet = computed(() => new Set(removableTagOptions.value.map(option => option.name)))

const batchTagsSchema = z.object({
  tags: z.array(z.string()),
  inputValue: z.string()
})

const form = useForm({
  defaultValues: {
    tags: [] as string[],
    inputValue: ''
  },
  validators: {
    onSubmit: batchTagsSchema
  },
  onSubmit: ({ value }) => {
    const targetIds = availableResources.value.map(resource => resource.id)
    if (targetIds.length === 0) return

    let finalTags = dedupeTagNamesExact(value.tags)
    if (props.mode === 'remove') {
      finalTags = finalTags.filter(tag => removableTagNameSet.value.has(tag))
    }
    if (finalTags.length === 0) return

    emit('submit', {
      mode: props.mode,
      resourceIds: targetIds,
      tagNames: finalTags
    })
  }
})

const draft = form.useSelector(state => state.values.tags)
const inputValue = form.useSelector(state => state.values.inputValue)

const canSubmit = computed(() => {
  if (props.busy || availableCount.value === 0) return false
  if (props.mode === 'add') {
    return draft.value.length > 0 || normalizeTagName(inputValue.value).length > 0
  }
  if (removableTagOptions.value.length === 0) return false
  return draft.value.some(tag => removableTagNameSet.value.has(tag))
})

const dialogTitle = computed(() => (props.mode === 'add' ? '批量添加标签' : '批量移除标签'))
const fieldLabel = computed(() => (props.mode === 'add' ? '添加标签' : '移除标签'))
const fieldPlaceholder = computed(() => (props.mode === 'add' ? '添加标签…' : '选择要移除的标签…'))
const confirmLabel = computed(() => (props.mode === 'add' ? '添加标签' : '移除标签'))

function resetCombobox() {
  if (!comboboxField.value) return
  comboboxField.value.open = false
  comboboxField.value.value = []
  comboboxField.value.inputValue = ''
}

watch(
  () => [props.open, props.mode] as const,
  ([open]) => {
    form.reset({ tags: [], inputValue: '' })
    resetCombobox()
    if (!open) return
  },
  { immediate: true }
)

// 移除模式下可用资源可能因后台事件动态变化，及时剔除已失效的草稿标签并同步 Lit combobox 内部态。
watch(removableTagNameSet, allowed => {
  if (props.mode !== 'remove' || !props.open) return
  const current = draft.value
  const filtered = current.filter(tag => allowed.has(tag))
  if (filtered.length !== current.length) {
    form.setFieldValue('tags', filtered)
    if (comboboxField.value) {
      comboboxField.value.value = filtered
    }
  }
})

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open && props.busy) return
  emit('update:open', event.detail.open)
}

function handleTagsChange(event: WebUiEvent<WebUiCombobox, 'change'>) {
  const raw = event.target.value
  let next = dedupeTagNamesExact(raw)
  if (props.mode === 'remove') {
    next = next.filter(tag => removableTagNameSet.value.has(tag))
  }
  form.setFieldValue('tags', next)
  if (comboboxField.value && (next.length !== raw.length || next.some((tag, i) => tag !== raw[i]))) {
    comboboxField.value.value = next
  }
}

function handleInputValueChange(event: CustomEvent<{ value: string }>) {
  form.setFieldValue('inputValue', event.detail.value)
}

function commit() {
  if (props.busy || availableCount.value === 0) return

  if (props.mode === 'add') {
    const pending = normalizeTagName(comboboxField.value?.inputValue ?? inputValue.value)
    if (pending) {
      const merged = dedupeTagNamesExact([...draft.value, pending])
      form.setFieldValue('tags', merged)
      if (comboboxField.value) {
        comboboxField.value.value = merged
        comboboxField.value.inputValue = ''
      }
    } else if (comboboxField.value) {
      comboboxField.value.inputValue = ''
    }
    form.setFieldValue('inputValue', '')
  } else {
    const filtered = dedupeTagNamesExact(draft.value).filter(tag => removableTagNameSet.value.has(tag))
    form.setFieldValue('tags', filtered)
    if (comboboxField.value) {
      comboboxField.value.value = filtered
      comboboxField.value.inputValue = ''
    }
    form.setFieldValue('inputValue', '')
  }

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
    <span slot="header">{{ dialogTitle }}</span>

    <div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
      <div
        data-batch-tags-summary
        class="grid gap-1 rounded-[14px] bg-(--wui-color-surface-secondary) px-3 py-2 text-xs text-(--wui-color-text-secondary)"
      >
        <p class="m-0 font-medium text-(--wui-color-text) tabular-nums">
          <template v-if="mode === 'add'">将为 {{ availableCount }} 个资源添加标签</template>
          <template v-else>将从 {{ availableCount }} 个资源移除标签</template>
        </p>
        <p v-if="unavailableCount > 0" data-batch-tags-unavailable-hint class="m-0 tabular-nums">
          已自动跳过 {{ unavailableCount }} 个不可用资源
        </p>
        <p v-if="hiddenSelectedCount > 0" data-batch-tags-hidden-hint class="m-0 tabular-nums">
          含 {{ hiddenSelectedCount }} 个当前筛选未显示的可用已选资源
        </p>
      </div>

      <div v-if="mode === 'remove' && protectedTags.length > 0" data-batch-tags-protected class="grid gap-1.5">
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

      <div
        v-if="mode === 'add' || removableTagOptions.length > 0"
        class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5"
      >
        <span class="text-sm font-medium text-(--wui-color-text-secondary)">{{ fieldLabel }}</span>
        <web-ui-combobox
          ref="comboboxField"
          .value="draft"
          .inputValue="inputValue"
          .ariaLabels="{ clear: webUiClearLabel() }"
          :allow-custom-value="mode === 'add' ? true : undefined"
          portal
          clearable
          :disabled="busy || availableCount === 0"
          :placeholder="fieldPlaceholder"
          :aria-label="fieldLabel"
          class="block w-full min-w-0 [--wui-combobox-max-width:100%] [--wui-input-width:100%]"
          @change="handleTagsChange"
          @input-value-change="handleInputValueChange"
        >
          <web-ui-icon slot="prefix" :icon="mode === 'add' ? uixHashtagPlus : pepiconsPopHashCircle" />
          <template v-if="mode === 'add'">
            <web-ui-option v-for="tag in allTagNames" :key="tag" :value="tag" :label="tag">{{ tag }}</web-ui-option>
          </template>
          <template v-else>
            <web-ui-option
              v-for="option in removableTagOptions"
              :key="option.name"
              :value="option.name"
              :label="option.name"
            >
              <span class="flex w-full items-center justify-between gap-2">
                <span class="truncate">{{ option.name }}</span>
                <span class="shrink-0 text-xs text-(--wui-color-text-tertiary) tabular-nums">{{ option.count }}</span>
              </span>
            </web-ui-option>
          </template>
        </web-ui-combobox>
      </div>

      <p
        v-else
        data-batch-tags-empty
        class="m-0 rounded-[14px] bg-(--wui-color-surface-secondary) px-3 py-3 text-center text-sm text-(--wui-color-text-tertiary)"
      >
        所选可用资源暂无可移除标签
      </p>
    </div>

    <div slot="footer" class="grid gap-2">
      <web-ui-button full variant="primary" :disabled="!canSubmit" @click="commit">{{ confirmLabel }}</web-ui-button>
      <web-ui-button full variant="secondary" :disabled="busy" @click="emit('update:open', false)">取消</web-ui-button>
    </div>
  </web-ui-dialog>
</template>
