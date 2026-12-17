<template>
  <div class="grid w-full gap-3 sm:grid-cols-2">
    <web-ui-context-menu class="w-full">
      <div
        class="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-4 shadow-xs"
      >
        <web-ui-icon :icon="lucideFile" :size="18" class="text-(--wui-color-text-secondary)"></web-ui-icon>
        <div class="flex flex-col gap-0.5">
          <span class="text-sm font-medium text-(--wui-color-text)">Quick actions</span>
          <span class="text-xs text-(--wui-color-text-secondary)">Right-click · compact menu</span>
        </div>
      </div>
      <web-ui-dropdown-item>Rename</web-ui-dropdown-item>
      <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
      <web-ui-dropdown-item>Delete</web-ui-dropdown-item>
    </web-ui-context-menu>

    <web-ui-context-menu class="w-full">
      <div
        class="flex items-center gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) p-4 shadow-xs"
      >
        <web-ui-icon :icon="lucideFolder" :size="18" class="text-(--wui-color-text-secondary)"></web-ui-icon>
        <div class="flex flex-col gap-0.5">
          <span class="text-sm font-medium text-(--wui-color-text)">Workspace folder</span>
          <span class="text-xs text-(--wui-color-text-secondary)">Right-click · scrolls past 280px</span>
        </div>
      </div>
      <web-ui-dropdown-item v-for="action in actions" :key="action">{{ action }}</web-ui-dropdown-item>
    </web-ui-context-menu>
  </div>
</template>

<script setup lang="ts">
import { lucideFile, lucideFolder } from '@greypan/web-ui/icons'

const actions = [
  'New File',
  'New Folder',
  'Rename',
  'Copy Path',
  'Copy Relative Path',
  'Reveal in Finder',
  'Open in Terminal',
  'Cut',
  'Copy',
  'Paste',
  'Format Document',
  'Find All References',
  'Open Timeline',
  'Delete'
]
</script>
