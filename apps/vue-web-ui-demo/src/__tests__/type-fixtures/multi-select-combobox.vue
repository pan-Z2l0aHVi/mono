<script setup lang="ts">
import type {
  TokenSelectionAriaLabels,
  WebUiCombobox,
  WebUiEvent,
  WebUiEventName,
  WebUiMultiSelect
} from '@greypan/web-ui'
import { ref } from 'vue'

const multiSelectRef = ref<WebUiMultiSelect>()
const comboboxRef = ref<WebUiCombobox>()
const selected = ref<string[]>(['a'])
const query = ref('')
const labels: TokenSelectionAriaLabels = {
  clear: 'Clear all',
  removeToken: 'Remove {label}'
}

const comboboxEventName: WebUiEventName<WebUiCombobox> = 'input-value-change'
void comboboxEventName

function onMultiSelectChange(event: WebUiEvent<WebUiMultiSelect, 'change'>) {
  const next: string[] = event.currentTarget.value
  selected.value = next
}

function onComboboxInputValueChange(event: WebUiEvent<WebUiCombobox, 'input-value-change'>) {
  const next: string = event.detail.value
  query.value = next
}
</script>

<template>
  <web-ui-multi-select
    ref="multiSelectRef"
    :value="selected"
    :max-tags="2"
    clearable
    :aria-labels="labels"
    @change="onMultiSelectChange"
  >
    <web-ui-option value="a" label="Alpha" />
  </web-ui-multi-select>

  <web-ui-combobox
    ref="comboboxRef"
    :value="selected"
    :input-value="query"
    filter="contains"
    filter-selected
    allow-custom-value
    clearable
    :aria-labels="labels"
    @change="selected = $event.currentTarget.value"
    @input-value-change="onComboboxInputValueChange"
  >
    <web-ui-option value="a" label="Alpha" />
  </web-ui-combobox>
</template>
