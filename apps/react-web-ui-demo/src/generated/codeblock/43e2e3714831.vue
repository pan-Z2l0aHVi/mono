<template>
  <div class="flex w-full max-w-md flex-col items-start gap-3">
    <web-ui-context-menu
      class="w-full"
      :disabled="disabled || undefined"
      @open-change="last = $event.detail.open ? 'true' : 'false'"
    >
      <div
        class="flex items-center justify-between rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) px-4 py-3.5 text-sm text-(--wui-color-text)"
      >
        <span>{{ disabled ? 'Menu disabled — right-click is suppressed' : 'Right-click this card' }}</span>
      </div>
      <web-ui-dropdown-item>Edit</web-ui-dropdown-item>
      <web-ui-dropdown-item>Copy</web-ui-dropdown-item>
    </web-ui-context-menu>
    <div class="flex flex-wrap items-center gap-3">
      <web-ui-button variant="secondary" @click="disabled = !disabled">
        {{ disabled ? 'Enable menu' : 'Disable menu' }}
      </web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">open-change: detail.open = {{ last }}</output>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const disabled = ref(false)
const last = ref('—')
</script>
