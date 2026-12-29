<script setup lang="ts">
import type { SafeMarkdownNode } from '@/utils/library/preview-session'

import { MarkdownNodeView } from './utils/markdown-node-view'

/*
 * Markdown 纯展示视图：解析与一次性安全清洗由 previewSession 完成；
 * 本组件只负责渲染已清洗的 SafeMarkdownNode 并在捕获阶段拦截受控外链点击。
 */
const props = defineProps<{
  nodes: readonly SafeMarkdownNode[]
  openLink: (href: string) => void
}>()

function handleRootClick(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0) return
  const target = event.target instanceof Element ? event.target.closest('a[data-md-href]') : null
  if (!target) return
  const href = target.getAttribute('data-md-href') ?? ''
  if (!href) return
  event.preventDefault()
  props.openLink(href)
}
</script>

<template>
  <section class="mdm-markdown preview-markdown min-h-full p-6" data-preview-markdown @click.capture="handleRootClick">
    <MarkdownNodeView v-for="(node, index) in nodes" :key="index" :node="node" />
  </section>
</template>

<style scoped>
/*
 * 预览抽屉的 Markdown 阅读排版：
 * 1. md-to-meta 的 .mdm-code 会复位 pre 的字体与背景（交给宿主包裹层承载），这里为
 *    .mdm-code-host 补回等宽字体、字号、行高、底色、圆角、内边距与滚动；
 * 2. 适度放宽正文行高与标题/段落/区块间距，避免中文混排显得局促。
 */
.preview-markdown {
  font-size: var(--interweave-text-font-size, 14px);
  line-height: 1.65;
}

.preview-markdown :deep(p) {
  margin: 10px 0;
}

.preview-markdown :deep(ul),
.preview-markdown :deep(ol) {
  margin: 8px 0;
}

.preview-markdown :deep(li) {
  margin: 4px 0;
}

.preview-markdown :deep(blockquote) {
  margin: 12px 0;
  padding: 2px 0 2px 14px;
  border-left-color: var(--wui-color-border, rgb(27 27 48 / 0.14));
  color: var(--wui-color-text-secondary);
}

.preview-markdown :deep(h1.mdm-heading) {
  margin: 24px 0 12px;
  line-height: 1.3;
}

.preview-markdown :deep(h2.mdm-heading) {
  margin: 24px 0 10px;
  line-height: 1.35;
}

.preview-markdown :deep(h3.mdm-heading) {
  margin: 20px 0 8px;
  line-height: 1.4;
}

.preview-markdown :deep(h4.mdm-heading),
.preview-markdown :deep(h5.mdm-heading),
.preview-markdown :deep(h6.mdm-heading) {
  margin: 16px 0 6px;
  line-height: 1.45;
}

.preview-markdown :deep(> :first-child) {
  margin-top: 0;
}

.preview-markdown :deep(> :last-child) {
  margin-bottom: 0;
}

.preview-markdown :deep(.mdm-code-host) {
  overflow-x: auto;

  margin: 12px 0;
  padding: 14px 16px;
  border-radius: 10px;

  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
  font-size: var(--interweave-code-font-size, 12px);
  line-height: 1.6;

  background-color: var(--wui-color-surface-raised, #f2f2f7);
}
</style>
