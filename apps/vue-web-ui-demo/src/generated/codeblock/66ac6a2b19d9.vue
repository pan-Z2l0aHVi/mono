<template>
  <div class="flex w-full max-w-full flex-col items-start gap-3">
    <web-ui-autocomplete ref="field" class="max-w-full" aria-label="多行自动完成" filter="none" trigger="click focus">
      <web-ui-textarea
        slot="trigger"
        :rows="3"
        class="max-w-full [--wui-textarea-width:320px]"
        aria-label="多行自动完成输入"
        placeholder="多行触发器：Enter 换行，Escape 或失焦关闭面板"
      ></web-ui-textarea>
      <web-ui-option value="bug" label="缺陷"></web-ui-option>
      <web-ui-option value="feature" label="需求"></web-ui-option>
    </web-ui-autocomplete>
    <web-ui-button @click="field?.focus()">聚焦 trigger</web-ui-button>
  </div>
</template>

<script setup lang="ts">
import type { WebUiAutocomplete } from '@greypan/web-ui'
import { useTemplateRef } from 'vue'

const field = useTemplateRef<WebUiAutocomplete>('field')
</script>
