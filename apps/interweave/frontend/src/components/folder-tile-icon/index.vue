<script setup lang="ts">
import { lucideFolder } from '@greypan/web-ui/icons'

defineProps<{
  disabled?: boolean
}>()
</script>

<template>
  <span
    class="grid size-8 shrink-0 place-items-center rounded-[9px] text-white shadow-sm"
    :class="
      disabled
        ? 'bg-linear-to-b from-[#c4c4cc] to-[#a9a9b2] dark:from-[#5a5a62] dark:to-[#46464d]'
        : 'bg-linear-to-b from-[#4aa8ff] to-[#0a7aff]'
    "
  >
    <web-ui-icon :icon="lucideFolder" :size="17" />
  </span>
</template>
