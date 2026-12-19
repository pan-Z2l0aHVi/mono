<template>
  <web-ui-combobox
    aria-label="Project members"
    class="[--wui-input-width:280px] [--wui-token-bg:color-mix(in_srgb,var(--wui-color-accent)_12%,transparent)] [--wui-token-color:var(--wui-color-accent)]"
    :value="members"
    :max-tags="1"
    clearable
    @change="members = $event.currentTarget.value"
  >
    <web-ui-option value="juan" label="Juan Chavez">
      <web-ui-icon slot="prefix" :icon="lucideUser"></web-ui-icon>
    </web-ui-option>
    <web-ui-option value="design" label="Design">
      <web-ui-icon slot="prefix" :icon="lucidePalette"></web-ui-icon>
    </web-ui-option>
    <web-ui-option value="eng" label="Engineering">
      <web-ui-icon slot="prefix" :icon="lucideCode"></web-ui-icon>
    </web-ui-option>
  </web-ui-combobox>
</template>

<script setup lang="ts">
import { lucideCode, lucidePalette, lucideUser } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const members = ref<string[]>(['juan', 'design', 'eng'])
</script>
