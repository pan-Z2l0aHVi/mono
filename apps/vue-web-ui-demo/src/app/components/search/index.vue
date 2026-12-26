<script setup lang="ts">
import { createSearchController } from '@greypan/doc-demo-kit'
import { WEB_UI_SEARCH_ITEMS } from '@greypan/doc-demo-kit/web-ui-catalog'
import { lucideSearch } from '@greypan/icons/lucide'
import type { WebUiEvent, WebUiInput, WebUiPopover } from '@greypan/web-ui'
import { onMounted, onScopeDispose, onUpdated, ref, shallowRef, watch } from 'vue'
import { RouterLink } from 'vue-router'

import { DEMO_FOCUS_RING_INSET_CLASS } from '@/app/focus-ring'
import { currentLocale } from '@/i18n/locale'

const props = defineProps<{
  open: boolean
  /** 头部里收纳搜索框与同级控件的容器；搜索上下文以它为准。 */
  controls?: HTMLElement | null
}>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()

const input = ref<WebUiInput>()
const results = ref<HTMLDivElement>()
const popover = ref<WebUiPopover>()

const controller = createSearchController({
  items: WEB_UI_SEARCH_ITEMS,
  onOpenChange: next => emit('update:open', next)
})
const snapshot = shallowRef(controller.getSnapshot())
const unsubscribe = controller.subscribe(() => {
  snapshot.value = controller.getSnapshot()
})

function syncController() {
  controller.syncElements({
    controls: props.controls ?? null,
    input: props.open ? (input.value ?? null) : null,
    popover: props.open ? (popover.value ?? null) : null,
    results: props.open ? (results.value ?? null) : null
  })
  controller.syncOpen(props.open)
}

onMounted(syncController)
onUpdated(syncController)
watch([() => props.controls, () => props.open], syncController, { flush: 'post' })

onScopeDispose(() => {
  unsubscribe()
  controller.dispose()
})

function onInput(event: WebUiEvent<WebUiInput, 'input'>) {
  controller.setQuery(event.target.value)
}
</script>

<template>
  <div class="relative min-w-0" @keydown="controller.handleKeydown">
    <web-ui-tooltip v-if="!open" content="搜索" portal>
      <web-ui-button icon aria-label="搜索" @click="controller.openSearch()">
        <web-ui-icon :icon="lucideSearch" />
      </web-ui-button>
    </web-ui-tooltip>
    <web-ui-popover
      v-else
      ref="popover"
      trigger="none"
      placement="bottom-end"
      :open="snapshot.popoverOpen"
      class="[--demo-search-radius:18px] [--demo-search-padding:8px] [--wui-radius-menu:calc(var(--demo-search-radius)+var(--demo-search-padding))] [--wui-popover-padding:0px]"
    >
      <web-ui-input
        slot="trigger"
        ref="input"
        :value="snapshot.query"
        clearable
        autocomplete="off"
        placeholder="搜索页面和组件"
        aria-label="搜索页面和组件"
        class="w-60 min-w-0 max-w-full [--wui-input-width:100%]"
        @input="onInput"
      >
        <web-ui-icon slot="prefix" :icon="lucideSearch" />
      </web-ui-input>
      <div
        ref="results"
        class="overflow-auto w-60 max-w-[80vw] max-h-80 p-(--demo-search-padding) [scrollbar-width:thin] [scrollbar-color:var(--wui-scrollbar-handle,rgb(0_0_0/0.39))_transparent]"
        aria-label="搜索结果"
        aria-live="polite"
      >
        <template v-if="snapshot.matches.length">
          <RouterLink
            v-for="item in snapshot.matches"
            :key="item.path"
            :to="item.path"
            :tabindex="-1"
            :class="[
              'block rounded-(--demo-search-radius) px-3 py-2 text-sm [overflow-wrap:anywhere] hover:bg-(--wui-color-state-layer-hover) focus:bg-(--wui-color-state-layer-hover)',
              DEMO_FOCUS_RING_INSET_CLASS
            ]"
            @click="controller.handleResultClick"
            >{{ currentLocale === 'zh-CN' ? item.zh : item.en }}</RouterLink
          >
        </template>
        <div v-else class="grid min-h-30 place-items-center [--wui-empty-min-height:0px] [--wui-empty-padding:12px]">
          <web-ui-empty title="没有匹配结果" />
        </div>
      </div>
    </web-ui-popover>
  </div>
</template>
