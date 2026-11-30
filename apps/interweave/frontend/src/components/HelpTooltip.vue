<script setup lang="ts">
import { lucideCircleQuestionMark } from '@greypan/web-ui/icons'

defineProps<{
  content: string
  label: string
}>()
</script>

<template>
  <web-ui-tooltip portal trigger="hover,focus" :content="content">
    <web-ui-button icon variant="ghost" size="22" :aria-label="label">
      <web-ui-icon :icon="lucideCircleQuestionMark" :size="14" class="text-(--interweave-text-tertiary)" />
    </web-ui-button>
  </web-ui-tooltip>
</template>
