<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-button class="[--wui-button-px:28px] [--wui-button-gap:14px]" variant="secondary">
      <web-ui-icon slot="prefix" :icon="lucideUpload"></web-ui-icon>
      Wider padding and slot gap
    </web-ui-button>
    <web-ui-button :style="successOnly" variant="primary">Background only</web-ui-button>
    <web-ui-button :style="fourStates" variant="secondary">Four state colors</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import { lucideUpload } from '@greypan/web-ui/icons'
import type { CSSProperties } from 'vue'

const successOnly = {
  '--wui-button-color': '#09090b',
  '--wui-button-bg': 'var(--wui-color-success)'
} as CSSProperties

const fourStates = {
  '--wui-button-color': '#09090b',
  '--wui-button-bg': 'var(--wui-color-success)',
  '--wui-button-bg-hover': 'var(--wui-color-warning)',
  '--wui-button-bg-active': '#4ade80'
} as CSSProperties
</script>
