<template>
  <web-ui-context-menu class="w-full max-w-sm" long-press :long-press-delay="600">
    <div
      class="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-3.5 shadow-xs"
    >
      <div
        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-(--wui-color-state-layer-hover) text-(--wui-color-text-secondary)"
      >
        <web-ui-icon :icon="lucideFileText" :size="18"></web-ui-icon>
      </div>
      <div class="flex flex-col gap-0.5">
        <span class="text-sm font-medium text-(--wui-color-text)">Quarterly Notes.md</span>
        <span class="text-xs text-(--wui-color-text-secondary)"
          >Press and hold for 600 ms on touch, or right-click</span
        >
      </div>
    </div>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucidePencil"></web-ui-icon>Rename
    </web-ui-dropdown-item>
    <web-ui-dropdown-item>
      <web-ui-icon slot="prefix" :size="14" :icon="lucideFolder"></web-ui-icon>Move to folder
    </web-ui-dropdown-item>
  </web-ui-context-menu>
</template>

<script setup lang="ts">
import { lucideFileText, lucideFolder, lucidePencil } from '@greypan/web-ui/icons'
</script>
