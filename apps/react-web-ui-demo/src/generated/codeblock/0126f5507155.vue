<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-combobox
      aria-label="Secondary variant"
      variant="secondary"
      :value="secondaryVal"
      @change="secondaryVal = $event.currentTarget.value"
    >
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    </web-ui-combobox>
    <web-ui-combobox
      aria-label="Ghost variant"
      variant="ghost"
      :value="ghostVal"
      @change="ghostVal = $event.currentTarget.value"
    >
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    </web-ui-combobox>
    <web-ui-combobox aria-label="Readonly example" :value="['design', 'frontend']" readonly>
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="frontend" label="Frontend"></web-ui-option>
    </web-ui-combobox>
    <web-ui-combobox aria-label="Disabled example" :value="['design']" disabled>
      <web-ui-option value="design" label="Design"></web-ui-option>
    </web-ui-combobox>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const secondaryVal = ref<string[]>(['design'])
const ghostVal = ref<string[]>(['frontend'])
</script>
