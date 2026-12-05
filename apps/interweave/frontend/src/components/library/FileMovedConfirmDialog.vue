<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { copyToClipboard } from '@greypan/browser-kit'
import type { WebUiDialog, WebUiEvent } from '@greypan/web-ui'
import { lucideArrowRight, lucideTriangleAlert } from '@greypan/web-ui/icons'
import { useForm } from '@tanstack/vue-form'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { z } from 'zod'

import { MonoDigits } from '@/components/mono-digits'
import { useLingering } from '@/composables/useLingering'
import type { FileMovedEventDTO } from '@/services/library/types'

import CopyIconButton from '../CopyIconButton.vue'

const props = defineProps<{
  open: boolean
  items: FileMovedEventDTO[]
  busy?: boolean
}>()

const emit = defineEmits<{
  confirm: [selectedSourceIds: string[]]
  cancel: []
}>()

const renderedItems = useLingering(() => (props.items.length > 0 ? props.items : null))
const activeItems = computed(() => renderedItems.value ?? [])
const isBatch = computed(() => activeItems.value.length > 1)
const singleItem = computed(() => (activeItems.value.length === 1 ? activeItems.value[0]! : null))

const copiedKey = ref<string | null>(null)
let copiedRevertTimer: ReturnType<typeof setTimeout> | undefined

const fileMovedSchema = z.object({
  selectedSourceIds: z.array(z.string())
})

const form = useForm({
  defaultValues: {
    selectedSourceIds: [] as string[]
  },
  validators: {
    onSubmit: fileMovedSchema
  },
  onSubmit: ({ value }) => {
    if (props.busy) return
    if (!isBatch.value) {
      const item = singleItem.value
      emit('confirm', item ? [item.source_id] : [])
      return
    }
    emit('confirm', [...value.selectedSourceIds])
  }
})

const selectedSourceIds = form.useSelector(state => state.values.selectedSourceIds)
const selectedIds = computed(() => new Set(selectedSourceIds.value))

watch(
  () => props.items,
  next => {
    form.reset({ selectedSourceIds: next.map(item => item.source_id) })
  },
  { immediate: true }
)

const selectedCount = computed(() => selectedIds.value.size)

function toggleSelected(sourceId: string, checked: boolean) {
  const next = new Set(selectedIds.value)
  if (checked) next.add(sourceId)
  else next.delete(sourceId)
  form.setFieldValue('selectedSourceIds', [...next])
}

function clearCopiedState() {
  clearTimeout(copiedRevertTimer)
  copiedKey.value = null
}

function copyPath(key: string, path: string) {
  void copyToClipboard(path)
  copiedKey.value = key
  clearTimeout(copiedRevertTimer)
  copiedRevertTimer = setTimeout(() => {
    copiedKey.value = null
  }, 1200)
}

watch(
  () => props.open,
  open => {
    if (!open) clearCopiedState()
  }
)

onScopeDispose(clearCopiedState)

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open && !props.busy) emit('cancel')
}

function handleConfirm() {
  void form.handleSubmit()
}
</script>

<template>
  <web-ui-dialog
    :open="open"
    controlled
    no-backdrop-close
    class="[--wui-dialog-width:460px]"
    @open-change="handleOpenChange"
  >
    <span slot="header" class="flex items-center gap-2">
      <web-ui-icon :icon="lucideTriangleAlert" class="text-[#b45309] dark:text-[#fcd34d]" />
      <MonoDigits v-if="isBatch" :text="`${activeItems.length} 个原文件已移动`" />
      <template v-else>原文件已移动</template>
    </span>

    <template v-if="singleItem">
      <p class="m-0 text-[14px] leading-6 text-(--wui-color-text-secondary)">
        「{{ singleItem.resource_title }}」的原文件位置已变更。更新路径后可继续使用，取消后该资源将立即失效。
      </p>

      <div class="mt-3 grid gap-2 rounded-xl bg-[#1b1b20]/3 p-3 dark:bg-white/5">
        <div class="grid gap-0.5">
          <span class="text-[11px] font-medium text-(--interweave-text-tertiary)">原路径</span>
          <span
            class="flex min-w-0 items-center gap-1 text-xs leading-5 text-(--wui-color-text-secondary)"
            :title="singleItem.old_location"
          >
            <CopyIconButton
              class="shrink-0"
              :copied="copiedKey === `old:${singleItem.source_id}`"
              :tooltip="copiedKey === `old:${singleItem.source_id}` ? '已复制' : '复制路径'"
              :label="
                copiedKey === `old:${singleItem.source_id}`
                  ? `已复制 ${singleItem.old_location}`
                  : `复制 ${singleItem.old_location}`
              "
              :size="20"
              :icon-size="12"
              @copy="copyPath(`old:${singleItem.source_id}`, singleItem.old_location)"
            />
            <span class="min-w-0 truncate">{{ singleItem.old_location }}</span>
          </span>
        </div>
        <div class="grid gap-0.5 border-t border-(--interweave-divider) pt-2">
          <span class="flex items-center gap-1 text-[11px] font-medium text-(--wui-color-primary)">
            <web-ui-icon :icon="lucideArrowRight" :size="12" />
            新路径
          </span>
          <span
            class="flex min-w-0 items-center gap-1 text-xs leading-5 text-(--wui-color-text)"
            :title="singleItem.new_location"
          >
            <CopyIconButton
              class="shrink-0"
              :copied="copiedKey === `new:${singleItem.source_id}`"
              :tooltip="copiedKey === `new:${singleItem.source_id}` ? '已复制' : '复制路径'"
              :label="
                copiedKey === `new:${singleItem.source_id}`
                  ? `已复制 ${singleItem.new_location}`
                  : `复制 ${singleItem.new_location}`
              "
              :size="20"
              :icon-size="12"
              @copy="copyPath(`new:${singleItem.source_id}`, singleItem.new_location)"
            />
            <span class="min-w-0 truncate">{{ singleItem.new_location }}</span>
          </span>
        </div>
      </div>
    </template>

    <template v-else-if="isBatch">
      <p class="m-0 text-[14px] leading-6 text-(--wui-color-text-secondary)">
        以下资源的原文件位置已变更。确认更新后将继续保持可用，未更新的条目将立即失效。
      </p>

      <OverlayScrollbarsComponent
        :options="appScrollbarsOptions"
        class="mt-3 max-h-64 overflow-y-auto rounded-xl bg-[#1b1b20]/3 [&_[data-overlayscrollbars-viewport]:focus-visible]:outline-3 [&_[data-overlayscrollbars-viewport]:focus-visible]:outline-offset-2 [&_[data-overlayscrollbars-viewport]:focus-visible]:outline-(--wui-color-focus-ring,rgb(0_136_255/0.4)) dark:bg-white/5"
      >
        <ul class="m-0 list-none p-0">
          <li
            v-for="item in activeItems"
            :key="item.source_id"
            class="flex items-start gap-2.5 px-3 py-2.5 not-last:border-b not-last:border-(--interweave-divider)"
          >
            <web-ui-checkbox
              class="mt-0.5 shrink-0"
              :checked="selectedIds.has(item.source_id)"
              :disabled="busy"
              :aria-label="`更新 ${item.resource_title} 的原文件路径`"
              @change="toggleSelected(item.source_id, Boolean($event.target?.checked))"
            />
            <div class="grid min-w-0 flex-1 gap-0.5">
              <web-ui-middle-ellipsis
                class="min-w-0 text-[14px] leading-5 font-medium text-(--wui-color-text)"
                :text="item.resource_title"
                :aria-label="item.resource_title"
                role="text"
              />
              <span
                class="min-w-0 truncate text-xs leading-5 text-(--interweave-text-tertiary) line-through"
                :title="item.old_location"
              >
                {{ item.old_location }}
              </span>
              <span
                class="flex min-w-0 items-center gap-1 text-xs leading-5 text-(--wui-color-text-secondary)"
                :title="item.new_location"
              >
                <web-ui-icon :icon="lucideArrowRight" :size="12" class="shrink-0 text-(--wui-color-primary)" />
                <span class="min-w-0 truncate">{{ item.new_location }}</span>
              </span>
            </div>
          </li>
        </ul>
      </OverlayScrollbarsComponent>
    </template>

    <div slot="footer" class="flex justify-end gap-2">
      <web-ui-button variant="secondary" :disabled="busy" @click="emit('cancel')">
        {{ isBatch ? '全部取消' : '取消' }}
      </web-ui-button>
      <web-ui-button
        variant="primary"
        :loading="busy"
        :disabled="busy || (isBatch && selectedCount === 0)"
        @click="handleConfirm"
      >
        <MonoDigits v-if="isBatch" :text="`更新路径 (${selectedCount})`" />
        <template v-else>更新路径</template>
      </web-ui-button>
    </div>
  </web-ui-dialog>
</template>
