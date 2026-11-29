<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { copyToClipboard } from '@greypan/browser-kit'
import type { WebUiDialog, WebUiEvent } from '@greypan/web-ui'
import { akarIconsCircleCheck, lucideCopy, lucideTriangleAlert } from '@greypan/web-ui/icons'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { computed, onScopeDispose, ref, watch } from 'vue'

import { useLingering } from '@/composables/useLingering'

import PressDrawIcon from '../PressDrawIcon.vue'

import type { LibraryDuplicatePrompt } from './addQueue'

const props = defineProps<{
  open: boolean
  prompt: LibraryDuplicatePrompt | null
}>()

const emit = defineEmits<{
  accept: []
  cancel: []
}>()

const renderedPrompt = useLingering(() => props.prompt)
const duplicateHeaderTitle = computed(() =>
  renderedPrompt.value?.kind === 'url' ? '资源库中已有这个链接' : '资源库中已有这个文件'
)
const copiedResourceId = ref<string | null>(null)
let copiedRevertTimer: ReturnType<typeof setTimeout> | undefined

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
</script>

<template>
  <web-ui-dialog
    :open="open"
    controlled
    no-backdrop-close
    class="[--wui-dialog-width:420px]"
    @open-change="handleOpenChange"
  >
    <span slot="header" class="flex items-center gap-2">
      <web-ui-icon :icon="lucideTriangleAlert" class="text-[#b45309] dark:text-[#fcd34d]" />
      {{ duplicateHeaderTitle }}
    </span>

    <p class="m-0 text-[14px] leading-6 text-[#5b5b66] dark:text-(--wui-color-text-secondary)">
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
          class="grid min-w-0 gap-0.5 px-3 py-2 not-last:border-b not-last:border-black/6 not-last:dark:border-white/8"
        >
          <span class="min-w-0 truncate text-[14px] leading-5 font-medium text-[#22212a] dark:text-(--wui-color-text)">
            {{ match.title }}
          </span>
          <span
            class="flex min-w-0 items-center gap-1 text-xs leading-5 text-[#6a6a70] dark:text-(--wui-color-text-secondary)"
            :title="match.location"
          >
            <web-ui-tooltip
              portal
              class="shrink-0"
              :content="copiedResourceId === match.resource_id ? '已复制' : '复制路径'"
            >
              <web-ui-button
                icon
                variant="ghost"
                size="20"
                :aria-label="
                  copiedResourceId === match.resource_id ? `已复制 ${match.location}` : `复制 ${match.location}`
                "
                @click="copyLocation(match.resource_id, match.location)"
              >
                <PressDrawIcon>
                  <web-ui-icon
                    v-if="copiedResourceId === match.resource_id"
                    :icon="akarIconsCircleCheck"
                    :size="12"
                    class="text-(--wui-color-success)"
                  />
                  <web-ui-icon v-else :icon="lucideCopy" :size="12" />
                </PressDrawIcon>
              </web-ui-button>
            </web-ui-tooltip>
            <span class="min-w-0 truncate">{{ match.location }}</span>
          </span>
        </li>
      </ul>
    </OverlayScrollbarsComponent>

    <div slot="footer" class="flex gap-3">
      <web-ui-button full variant="secondary" @click="emit('accept')">仍要导入</web-ui-button>
      <web-ui-button full variant="primary" @click="emit('cancel')">跳过</web-ui-button>
    </div>
  </web-ui-dialog>
</template>
