<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'

/*
 * 代码纯展示视图：字节/行数阈值判定与 shiki 异步着色由 previewSession 统一完成。
 * highlightedHtml 为 null（含超大文件跳过高亮）时直接按纯文本 <pre> 展示，不额外弹窗或提示。
 */
defineProps<{
  code: string
  highlightedHtml: string | null
}>()
</script>

<template>
  <OverlayScrollbarsComponent
    :options="appScrollbarsOptions"
    class="h-full min-h-0 w-full [--app-scrollbar-padding-axis:20px] [&_[data-overlayscrollbars-viewport]]:outline-none"
  >
    <div class="w-max min-w-full">
      <pre
        v-if="highlightedHtml === null"
        class="m-0 p-4 pt-3 font-mono text-[length:var(--interweave-code-font-size,12px)] leading-[1.6] whitespace-pre"
        >{{ code }}</pre>
      <div
        v-else
        class="p-4 pt-3 font-mono text-[length:var(--interweave-code-font-size,12px)] leading-[1.6]"
        data-code
        v-html="highlightedHtml"
      ></div>
    </div>
  </OverlayScrollbarsComponent>
</template>
