<template>
  <web-ui-popover placement="bottom-start">
    <web-ui-button slot="trigger" variant="secondary">
      <web-ui-icon slot="prefix" :size="14" :icon="lucideSparkles"></web-ui-icon>
      Release v2.4
    </web-ui-button>
    <div class="flex w-64 flex-col gap-2.5 p-1 text-sm">
      <div class="flex items-center justify-between gap-2">
        <span class="font-semibold text-(--wui-color-text)">Release v2.4.0</span>
        <span
          class="rounded-full bg-(--wui-color-state-layer-hover) px-2 py-0.5 text-xs text-(--wui-color-text-secondary)"
        >
          Dec 16
        </span>
      </div>
      <p class="m-0 text-(--wui-color-text-secondary)">
        Refined glass overlay depth, smoother spring exit curves, and tighter keyboard focus restoration.
      </p>
      <div class="flex items-center gap-2 pt-1 text-xs text-(--wui-color-text-secondary)">
        <span>3 components updated</span>
        <span>·</span>
        <span>Zero breaking changes</span>
      </div>
    </div>
  </web-ui-popover>
</template>

<script setup lang="ts">
import { lucideSparkles } from '@greypan/web-ui/icons'
</script>
