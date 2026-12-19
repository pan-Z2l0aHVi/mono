<template>
  <web-ui-combobox
    aria-label="Tags"
    class="[--wui-input-width:260px]"
    :value="tags"
    filter-selected
    clearable
    @change="tags = $event.currentTarget.value"
  >
    <web-ui-option value="design" label="Design"></web-ui-option>
    <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    <web-ui-option value="a11y" label="Accessibility"></web-ui-option>
  </web-ui-combobox>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const tags = ref<string[]>(['design'])
</script>
