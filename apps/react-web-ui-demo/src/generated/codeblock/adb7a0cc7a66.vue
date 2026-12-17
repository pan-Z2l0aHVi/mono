<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-tooltip>
      <web-ui-button icon variant="ghost" aria-label="查看快捷键">
        <web-ui-icon :icon="lucideInfo"></web-ui-icon>
      </web-ui-button>
      <div slot="content" class="flex flex-col gap-1 text-sm">
        <span class="font-semibold">快捷键</span>
        <span>
          按 <kbd class="rounded border border-(--wui-color-border) px-1 font-mono text-xs">⌘K</kbd> 打开命令面板
        </span>
      </div>
    </web-ui-tooltip>
    <span class="text-sm text-(--wui-color-text-secondary)">将指针悬停在图标按钮上</span>
  </div>
</template>

<script setup lang="ts">
import { lucideInfo } from '@greypan/web-ui/icons'
</script>
