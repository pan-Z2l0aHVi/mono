<script setup lang="ts">
import type { WebUiAutocomplete, WebUiDialog, WebUiEvent } from '@greypan/web-ui'
import { tablerTagPlus } from '@greypan/web-ui/icons'
import { useForm } from '@tanstack/vue-form'
import { computed, ref, watch } from 'vue'
import { z } from 'zod'

import type { LibraryQueueItem } from '@/services/library'
import type { ResourceView, TagColor } from '@/stores/library'

import ResourceTag from '../resource-tag/index.vue'

const props = defineProps<{
  open: boolean
  target: ResourceView | LibraryQueueItem | null
  allTagNames: string[]
  /**
   * 标签名 → 持久化颜色。草稿里可能有刚输入、尚未创建的名字（没有颜色，显示中性档），
   * 也可能是队列里尚未落库的标签，因此一律按名回查，而不是从 target 上取。
   */
  tagColors: Record<string, TagColor>
  busy: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  save: [resourceId: string, tagNames: string[]]
}>()

const initialTags = ref<string[]>([])
const autocompleteField = ref<WebUiAutocomplete | null>(null)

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
    emit('save', props.target.id, [...value.tags])
  }
})

const draft = form.useSelector(state => state.values.tags)
const inputValue = form.useSelector(state => state.values.inputValue)

const options = computed(() => {
  const selected = new Set(draft.value.map(tag => tag.toLowerCase()))
  return props.allTagNames.filter(tag => !selected.has(tag.toLowerCase()))
})
const hasChanges = computed(() => {
  const initial = new Set(initialTags.value)
  return draft.value.length !== initial.size || draft.value.some(tag => !initial.has(tag))
})

watch(
  () => [props.open, props.target?.id] as const,
  ([open, targetId]) => {
    if (!open || !targetId || !props.target) return
    const nextTags = [...('tagNames' in props.target ? props.target.tagNames : props.target.tags)]
    initialTags.value = [...nextTags]
    form.reset({ tags: nextTags, inputValue: '' })
  },
  { immediate: true }
)

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open && props.busy) return
  emit('update:open', event.detail.open)
}

function handleInput(event: WebUiEvent<WebUiAutocomplete, 'input'>) {
  form.setFieldValue('inputValue', event.target.value)
}

// panel 打开时 Enter 归 autocomplete：只把高亮候选回写 input。真正的提交发生在 panel 关闭后
// 的 Enter 或确认 button 上，所以这里必须早于 autocomplete 内部的 keydown 读到 open。
function handleKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.isComposing) return
  if (autocompleteField.value?.open) return
  addTag()
}

function commit() {
  if (!props.target) return
  addTag()
  void form.handleSubmit()
}

function addTag(field?: WebUiAutocomplete | null) {
  const tag = (field?.value ?? inputValue.value).trim().replace(/\s+/g, ' ')
  if (tag && !draft.value.some(item => item.toLowerCase() === tag.toLowerCase())) {
    form.setFieldValue('tags', [...draft.value, tag])
  }
  if (field) field.value = ''
  form.setFieldValue('inputValue', '')
}

function removeTag(tag: string) {
  form.setFieldValue(
    'tags',
    draft.value.filter(item => item !== tag)
  )
}
</script>

<template>
  <web-ui-dialog
    :open="open"
    controlled
    no-backdrop-close
    .noEscapeClose="busy"
    class="mobile:[--wui-dialog-desc-gap:22px] mobile:[--wui-dialog-footer-gap:12px] [--wui-dialog-width:320px]"
    @open-change="handleOpenChange"
  >
    <span slot="header">标签</span>

    <div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5">
        <span class="text-sm font-medium text-(--wui-color-text-secondary)">添加标签</span>
        <web-ui-autocomplete
          ref="autocompleteField"
          :value="inputValue"
          allow-custom-value
          portal
          placeholder="请输入标签"
          aria-label="添加标签"
          class="block w-full min-w-0 [--wui-autocomplete-max-width:100%] [--wui-input-width:100%]"
          @input="handleInput"
          @keydown="handleKeydown"
        >
          <web-ui-input slot="trigger" class="w-full min-w-0" placeholder="请输入标签" aria-label="添加标签">
            <!-- stop：委托层在 trigger 包装 div 上监听 click 打开 panel，确认添加不该顺带开 panel -->
            <!--
              28px + -mr-2 是算出来的等距，不是随手取值：input 的 .wui-input-inner 高
              36px、padding 0 12px。button 20px 时上下各留 8px、右侧 12px，本来就不等距。
              放大到 28px 后上下收成 (36-28)/2 = 4px，再用 -mr-2 把右边距从 12px 拉到
              4px，于是上、下、右三边间隙一致。改 input 的高度或 padding 会打破这个等式。
              宽度走 --wui-button-width 而不是 size：size 同时管 height 与 min-width，
              40px 宽配 28px 高只能分开设，只调宽度才不会动到上下间隙。
            -->
            <web-ui-button
              slot="suffix"
              class="-mr-2 shrink-0 [--wui-button-width:40px]"
              icon
              variant="secondary"
              size="28"
              :disabled="busy || !inputValue.trim()"
              aria-label="确认添加标签"
              @click.stop="addTag()"
            >
              <web-ui-icon :icon="tablerTagPlus" :size="18" />
            </web-ui-button>
          </web-ui-input>
          <web-ui-option v-for="tag in options" :key="tag" :value="tag" :label="tag">{{ tag }}</web-ui-option>
        </web-ui-autocomplete>
      </div>

      <div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
        <span class="text-sm font-medium text-(--wui-color-text-secondary)">{{
          hasChanges ? '未保存标签' : '当前标签'
        }}</span>
        <div
          v-if="draft.length"
          class="flex min-h-10 min-w-0 flex-wrap items-center gap-1.5 rounded-[18px] bg-white px-3 py-1.5 dark:bg-(--wui-color-surface-raised)"
        >
          <ResourceTag
            v-for="tag in draft"
            :key="tag"
            :name="tag"
            :color="props.tagColors[tag]"
            :disabled="busy"
            closable
            @close="removeTag(tag)"
          />
        </div>
        <div
          v-else
          class="flex min-h-10 items-center rounded-[18px] bg-white px-3 py-1.5 text-sm text-(--wui-color-text-secondary) dark:bg-(--wui-color-surface-raised)"
        >
          暂无标签
        </div>
      </div>
    </div>

    <div slot="footer" class="grid gap-2">
      <web-ui-button full variant="primary" :disabled="busy" @click="commit">更新标签</web-ui-button>
      <web-ui-button full variant="secondary" :disabled="busy" @click="emit('update:open', false)">取消</web-ui-button>
    </div>
  </web-ui-dialog>
</template>
