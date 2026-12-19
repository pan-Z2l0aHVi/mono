<template>
  <web-ui-multi-select
    aria-label="Custom styled tags"
    class="[--wui-input-width:260px] [--wui-token-bg:color-mix(in_srgb,var(--wui-color-accent)_12%,transparent)] [--wui-token-color:var(--wui-color-accent)]"
    :value="tags"
    :max-tags="2"
    clearable
    @change="tags = $event.currentTarget.value"
  >
    <web-ui-option value="design" label="Design"></web-ui-option>
    <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    <web-ui-option value="a11y" label="Accessibility"></web-ui-option>
  </web-ui-multi-select>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const tags = ref<string[]>(['design', 'frontend', 'a11y'])
</script>
