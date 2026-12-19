<template>
  <div class="flex flex-col items-start gap-3">
    <web-ui-combobox
      aria-label="Search team and topics"
      class="[--wui-input-width:280px]"
      :value="selected"
      :input-value="query"
      placeholder="Search or add..."
      clearable
      allow-custom-value
      @change="selected = $event.currentTarget.value"
      @input-value-change="query = $event.detail.value"
    >
      <web-ui-icon slot="prefix" :icon="lucideSearch"></web-ui-icon>
      <web-ui-option value="juan" label="Juan Chavez">
        <web-ui-icon slot="prefix" :icon="lucideUser"></web-ui-icon>
      </web-ui-option>
      <web-ui-option value="design" label="Design"></web-ui-option>
      <web-ui-option value="eng" label="Engineering"></web-ui-option>
    </web-ui-combobox>
    <output class="text-sm text-(--wui-color-text-secondary)">
      Tokens: {{ selected.join(', ') || '(empty)' }} · Query: {{ query || '(empty)' }}
    </output>
  </div>
</template>

<script setup lang="ts">
import { lucideSearch, lucideUser } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const selected = ref<string[]>(['juan'])
const query = ref('')
</script>
