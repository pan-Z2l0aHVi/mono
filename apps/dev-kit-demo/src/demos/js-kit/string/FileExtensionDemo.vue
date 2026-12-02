<script setup lang="ts">
import { getFileExtension } from '@greypan/js-kit'
import { computed, ref } from 'vue'

const filename = ref('archive.tar.gz')
const extensionState = computed(() => {
  try {
    return { ok: true as const, value: getFileExtension(filename.value) }
  } catch (error) {
    return {
      ok: false as const,
      message: error instanceof Error ? error.message : String(error)
    }
  }
})
</script>

<template>
  <div class="flex flex-wrap items-center gap-3 text-sm">
    <input
      v-model="filename"
      type="text"
      aria-label="文件名"
      class="min-w-56 rounded border border-(--wui-color-border) px-3 py-1.5 font-mono text-xs"
    />
    <span v-if="extensionState.ok" class="font-mono text-xs">
      getFileExtension → {{ JSON.stringify(extensionState.value) }}
    </span>
    <span
      v-else
      role="alert"
      class="rounded border border-red-500/40 bg-red-500/10 px-3 py-1 font-mono text-xs text-red-600 dark:text-red-400"
    >
      {{ extensionState.message }}
    </span>
  </div>
</template>
