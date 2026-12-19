<template>
  <div class="flex flex-wrap items-center gap-3">
    <web-ui-multi-select aria-label="Glass variant" :value="glassVal" @change="glassVal = $event.currentTarget.value">
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="lit" label="Lit"></web-ui-option>
    </web-ui-multi-select>
    <web-ui-multi-select
      aria-label="Secondary variant"
      variant="secondary"
      :value="secondaryVal"
      @change="secondaryVal = $event.currentTarget.value"
    >
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="lit" label="Lit"></web-ui-option>
    </web-ui-multi-select>
    <web-ui-multi-select
      aria-label="Ghost variant"
      variant="ghost"
      :value="ghostVal"
      @change="ghostVal = $event.currentTarget.value"
    >
      <web-ui-option value="vue" label="Vue"></web-ui-option>
      <web-ui-option value="react" label="React"></web-ui-option>
      <web-ui-option value="lit" label="Lit"></web-ui-option>
    </web-ui-multi-select>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const glassVal = ref<string[]>(['vue'])
const secondaryVal = ref<string[]>(['react'])
const ghostVal = ref<string[]>(['lit'])
</script>
