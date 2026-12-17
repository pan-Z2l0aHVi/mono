<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <div class="flex flex-wrap items-center gap-2">
      <web-ui-button variant="secondary" @click="addRow">加一行</web-ui-button>
      <web-ui-button variant="secondary" :disabled="rows.length === 1" @click="removeRow">删一行</web-ui-button>
      <output class="text-sm text-(--wui-color-text-secondary)">行数：{{ rows.length }}</output>
    </div>

    <web-ui-collapse :open="open" @open-change="open = $event.detail.open">
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>展开着改内容</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">
          <p v-for="row in rows" :key="row" class="m-0">{{ row }}</p>
        </div>
      </div>
    </web-ui-collapse>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const open = ref(true)
const rows = ref(['第 1 行'])

function addRow() {
  rows.value = [...rows.value, `第 ${rows.value.length + 1} 行`]
}

function removeRow() {
  if (rows.value.length > 1) rows.value = rows.value.slice(0, -1)
}
</script>
