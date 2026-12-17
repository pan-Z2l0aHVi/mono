<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { copyToClipboard } from '@greypan/browser-kit'
import type { WebUiDialog, WebUiEvent } from '@greypan/web-ui'
import { lucideTriangleAlert } from '@greypan/web-ui/icons'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { computed, watch } from 'vue'

import CopyIconButton from '@/components/copy-icon-button/index.vue'
import { MonoDigits } from '@/components/mono-digits'
import { useCopiedState } from '@/composables/use-copied-state'
import { useLingering } from '@/composables/use-lingering'
import type { LibraryDuplicatePrompt } from '@/utils/library/add-queue'
import { resourceDialogScrollbarFocusClass } from '@/utils/library/resource-dialog-styles'

const props = defineProps<{
  open: boolean
  prompt?: LibraryDuplicatePrompt | null
  prompts?: LibraryDuplicatePrompt[]
  canLocate?: boolean
}>()

const emit = defineEmits<{
  cancel: []
  locate: [resourceId: string]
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

const { copiedKey: copiedResourceId, markCopied, reset: clearCopiedState } = useCopiedState(1200)

function copyLocation(resourceId: string, location: string) {
  void copyToClipboard(location)
  markCopied(resourceId)
}

watch(
  () => props.open,
  open => {
    if (!open) clearCopiedState()
  }
)

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open) emit('cancel')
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
      <web-ui-icon :icon="lucideTriangleAlert" class="text-(--interweave-warning-text)" />
      <MonoDigits v-if="isBatch" :text="`资源库中已有 ${activePrompts.length} 个重复项`" />
      <template v-else>{{ duplicateHeaderTitle }}</template>
    </span>

    <template v-if="isBatch">
      <p class="m-0 text-sm leading-6 text-(--wui-color-text-secondary)">
        以下待导入项目在资源库中已存在，已自动跳过，避免重复导入同一来源。
      </p>

      <OverlayScrollbarsComponent
        :options="appScrollbarsOptions"
        :class="[
          'mt-3 max-h-64 overflow-y-auto rounded-xl bg-[color-mix(in_srgb,var(--wui-color-text)_4%,transparent)] [--app-scrollbar-padding-axis:8px]',
          resourceDialogScrollbarFocusClass
        ]"
      >
        <ul class="m-0 list-none p-0">
          <li
            v-for="item in activePrompts"
            :key="item.location"
            class="flex items-start gap-2.5 px-3 py-2.5 not-last:border-b not-last:border-(--interweave-divider)"
          >
            <div class="grid min-w-0 flex-1 gap-0.5">
              <web-ui-middle-ellipsis
                class="min-w-0 text-sm leading-5 font-medium text-(--wui-color-text)"
                :text="item.matches[0]?.title || item.location"
                :aria-label="item.matches[0]?.title || item.location"
                role="text"
              />
              <span
                class="flex min-w-0 items-center gap-1 text-xs leading-5 text-(--wui-color-text-secondary)"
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
      <p class="m-0 text-sm leading-6 text-(--wui-color-text-secondary)">
        资源库中已存在指向同一位置的条目，已自动跳过重复导入。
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
        :class="[
          'mt-3 max-h-56 overflow-y-auto rounded-xl bg-[color-mix(in_srgb,var(--wui-color-text)_4%,transparent)] [--app-scrollbar-padding-axis:8px]',
          resourceDialogScrollbarFocusClass
        ]"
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
              class="min-w-0 text-sm leading-5 font-medium text-(--wui-color-text)"
              :text="match.title"
              :aria-label="match.title"
              role="text"
            />
            <span
              class="flex min-w-0 items-center gap-1 text-xs leading-5 text-(--wui-color-text-secondary)"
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
      <web-ui-button
        v-if="!isBatch && canLocate && renderedPrompt?.matches[0]"
        variant="secondary"
        @click="emit('locate', renderedPrompt.matches[0].resource_id)"
      >
        定位已有资源
      </web-ui-button>
      <web-ui-button variant="primary" @click="emit('cancel')"> 知道了 </web-ui-button>
    </div>
  </web-ui-dialog>
</template>
