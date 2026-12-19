<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-multi-select
      aria-label="前端框架"
      :value="frameworks"
      placeholder="选择框架"
      clearable
      @change="frameworks = $event.currentTarget.value"
    >
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="svelte" label="Svelte"></web-ui-option>
      <web-ui-option value="solid" label="Solid"></web-ui-option>
    </web-ui-multi-select>
    <output class="text-sm text-(--wui-color-text-secondary)">
      已选：{{ frameworks.length ? frameworks.join(', ') : '（空）' }}
    </output>
    <web-ui-multi-select aria-label="禁用示例" placeholder="禁用状态" disabled>
      <web-ui-option value="vue" label="Vue"></web-ui-option>
    </web-ui-multi-select>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const frameworks = ref<string[]>(['vue', 'react'])
</script>
