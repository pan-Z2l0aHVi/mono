<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-combobox
      aria-label="次要变体"
      variant="secondary"
      :value="secondaryVal"
      @change="secondaryVal = $event.currentTarget.value"
    >
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    </web-ui-combobox>
    <web-ui-combobox
      aria-label="幽灵变体"
      variant="ghost"
      :value="ghostVal"
      @change="ghostVal = $event.currentTarget.value"
    >
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    </web-ui-combobox>
    <web-ui-combobox aria-label="只读示例" :value="['design', 'frontend']" readonly>
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    </web-ui-combobox>
    <web-ui-combobox aria-label="禁用示例" :value="['design']" disabled>
      <web-ui-option value="design" label="Design"></web-ui-option>
    </web-ui-combobox>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const secondaryVal = ref<string[]>(['design'])
const ghostVal = ref<string[]>(['frontend'])
</script>
