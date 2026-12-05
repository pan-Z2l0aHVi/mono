<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { copyToClipboard } from '@greypan/browser-kit'
import type { WebUiDialog, WebUiEvent } from '@greypan/web-ui'
import { lucideTriangleAlert } from '@greypan/web-ui/icons'
import { useForm } from '@tanstack/vue-form'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { z } from 'zod'

import { MonoDigits } from '@/components/mono-digits'
import { useLingering } from '@/composables/useLingering'

import CopyIconButton from '../CopyIconButton.vue'

import type { LibraryDuplicatePrompt } from './addQueue'

const props = defineProps<{
  open: boolean
  prompt?: LibraryDuplicatePrompt | null
  prompts?: LibraryDuplicatePrompt[]
}>()

const emit = defineEmits<{
  accept: []
  acceptBatch: [locations: string[]]
  cancel: []
}>()

const incomingPrompts = computed<LibraryDuplicatePrompt[]>(() => {
  if (props.prompts && props.prompts.length > 0) return props.prompts
  return props.prompt ? [props.prompt] : []
})

const renderedPrompts = useLingering(() => (incomingPrompts.value.length > 0 ? incomingPrompts.value : null))
const activePrompts = computed(() => renderedPrompts.value ?? [])
const isBatch = computed(() => activePrompts.value.length > 1)
const renderedPrompt = computed(() => (activePrompts.value.length === 1 ? activePrompts.value[0]! : null))

const duplicateHeaderTitle = computed(() =>
  renderedPrompt.value?.kind === 'url' ? '资源库中已有这个链接' : '资源库中已有这个文件'
)

const copiedResourceId = ref<string | null>(null)
let copiedRevertTimer: ReturnType<typeof setTimeout> | undefined

const duplicateConfirmSchema = z.object({
  selectedLocations: z.array(z.string())
})

const form = useForm({
  defaultValues: {
    selectedLocations: [] as string[]
  },
  validators: {
    onSubmit: duplicateConfirmSchema
  },
  onSubmit: ({ value }) => {
    if (isBatch.value) {
      emit('acceptBatch', [...value.selectedLocations])
      return
    }
    emit('accept')
  }
})

const selectedLocationList = form.useSelector(state => state.values.selectedLocations)
const selectedLocations = computed(() => new Set(selectedLocationList.value))

watch(
  incomingPrompts,
  next => {
    form.reset({ selectedLocations: next.map(item => item.location) })
  },
  { immediate: true }
)

const selectedCount = computed(() => selectedLocations.value.size)

function toggleSelected(location: string, checked: boolean) {
  const next = new Set(selectedLocations.value)
  if (checked) next.add(location)
  else next.delete(location)
  form.setFieldValue('selectedLocations', [...next])
}

function clearCopiedState() {
  clearTimeout(copiedRevertTimer)
  copiedResourceId.value = null
}

function copyLocation(resourceId: string, location: string) {
  void copyToClipboard(location)
  copiedResourceId.value = resourceId
  clearTimeout(copiedRevertTimer)
  copiedRevertTimer = setTimeout(() => {
    copiedResourceId.value = null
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
  if (!event.detail.open) emit('cancel')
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
    :class="isBatch ? '[--wui-dialog-width:460px]' : '[--wui-dialog-width:420px]'"
    @open-change="handleOpenChange"
  >
    <span slot="header" class="flex items-center gap-2">
      <web-ui-icon :icon="lucideTriangleAlert" class="text-[#b45309] dark:text-[#fcd34d]" />
      <MonoDigits v-if="isBatch" :text="`资源库中已有 ${activePrompts.length} 个重复项`" />
      <template v-else>{{ duplicateHeaderTitle }}</template>
    </span>

    <template v-if="isBatch">
      <p class="m-0 text-[14px] leading-6 text-(--wui-color-text-secondary)">
        以下待导入项目在资源库中已存在。勾选需要继续导入的条目，未勾选条目将被跳过。
      </p>

      <OverlayScrollbarsComponent
        :options="appScrollbarsOptions"
        class="mt-3 max-h-64 overflow-y-auto rounded-xl bg-[#1b1b20]/3 [&_[data-overlayscrollbars-viewport]:focus-visible]:outline-3 [&_[data-overlayscrollbars-viewport]:focus-visible]:outline-offset-2 [&_[data-overlayscrollbars-viewport]:focus-visible]:outline-(--wui-color-focus-ring,rgb(0_136_255/0.4)) dark:bg-white/5"
      >
        <ul class="m-0 list-none p-0">
          <li
            v-for="item in activePrompts"
            :key="item.location"
            class="flex items-start gap-2.5 px-3 py-2.5 not-last:border-b not-last:border-(--interweave-divider)"
          >
            <web-ui-checkbox
              class="mt-0.5 shrink-0"
              :checked="selectedLocations.has(item.location)"
              :aria-label="`继续导入 ${item.location}`"
              @change="toggleSelected(item.location, Boolean($event.target?.checked))"
            />
            <div class="grid min-w-0 flex-1 gap-0.5">
              <web-ui-middle-ellipsis
                class="min-w-0 text-[14px] leading-5 font-medium text-(--wui-color-text)"
                :text="item.matches[0]?.title || item.location"
                :aria-label="item.matches[0]?.title || item.location"
                role="text"
              />
              <span
                class="flex min-w-0 items-center gap-1 text-xs leading-5 text-(--interweave-text-tertiary)"
                :title="item.location"
              >
                <CopyIconButton
                  class="shrink-0"
                  :copied="copiedResourceId === item.location"
                  :tooltip="copiedResourceId === item.location ? '已复制' : '复制路径'"
                  :label="copiedResourceId === item.location ? `已复制 ${item.location}` : `复制 ${item.location}`"
                  :size="20"
                  :icon-size="12"
                  @copy="copyLocation(item.location, item.location)"
                />
                <span class="min-w-0 truncate">{{ item.location }}</span>
              </span>
            </div>
          </li>
        </ul>
      </OverlayScrollbarsComponent>
    </template>

    <template v-else>
      <p class="m-0 text-[14px] leading-6 text-(--wui-color-text-secondary)">
        继续导入会创建一条新的资源记录，库中将存在多个指向同一位置的条目。
      </p>

      <!--
        命中项多到需要滚动时，Chrome 会把滚动容器算作可聚焦元素，showModal() 的初始焦点
        就落在它上面——接管后那个元素是 OverlayScrollbars 生成的 viewport，不是外面这个宿主
        （宿主自己 overflow: hidden，不可聚焦）。焦点环因此画在 viewport 上，UA 默认的蓝色
        实心环换成 web-ui 统一的 focus ring。键盘用户仍可以靠这个焦点 + 方向键滚列表。
      -->
      <OverlayScrollbarsComponent
        v-if="renderedPrompt"
        :options="appScrollbarsOptions"
        class="mt-3 max-h-56 overflow-y-auto rounded-xl bg-[#1b1b20]/3 [&_[data-overlayscrollbars-viewport]:focus-visible]:outline-3 [&_[data-overlayscrollbars-viewport]:focus-visible]:outline-offset-2 [&_[data-overlayscrollbars-viewport]:focus-visible]:outline-(--wui-color-focus-ring,rgb(0_136_255/0.4)) dark:bg-white/5"
      >
        <!--
          scrollbar 接在宿主 div 上，列表留在它里面：OverlayScrollbars 会把宿主的子节点搬进自己
          生成的 viewport，而 <ul> 的内容模型只容得下 <li>——宿主若还是这个 <ul>，搬进去的
          viewport div 就落进列表里了。
        -->
        <ul class="m-0 list-none p-0">
          <li
            v-for="match in renderedPrompt.matches"
            :key="match.resource_id"
            class="grid min-w-0 gap-0.5 px-3 py-2 not-last:border-b not-last:border-(--interweave-divider)"
          >
            <web-ui-middle-ellipsis
              class="min-w-0 text-[14px] leading-5 font-medium text-(--wui-color-text)"
              :text="match.title"
              :aria-label="match.title"
              role="text"
            />
            <span
              class="flex min-w-0 items-center gap-1 text-xs leading-5 text-(--interweave-text-tertiary)"
              :title="match.location"
            >
              <CopyIconButton
                class="shrink-0"
                :copied="copiedResourceId === match.resource_id"
                :tooltip="copiedResourceId === match.resource_id ? '已复制' : '复制路径'"
                :label="copiedResourceId === match.resource_id ? `已复制 ${match.location}` : `复制 ${match.location}`"
                :size="20"
                :icon-size="12"
                @copy="copyLocation(match.resource_id, match.location)"
              />
              <span class="min-w-0 truncate">{{ match.location }}</span>
            </span>
          </li>
        </ul>
      </OverlayScrollbarsComponent>
    </template>

    <div slot="footer" class="flex justify-end gap-2">
      <web-ui-button variant="secondary" :disabled="isBatch && selectedCount === 0" @click="handleConfirm">
        <MonoDigits v-if="isBatch" :text="`仍要导入 (${selectedCount})`" />
        <template v-else>仍要导入</template>
      </web-ui-button>
      <web-ui-button variant="primary" @click="emit('cancel')">
        {{ isBatch ? '全部跳过' : '跳过' }}
      </web-ui-button>
    </div>
  </web-ui-dialog>
</template>
