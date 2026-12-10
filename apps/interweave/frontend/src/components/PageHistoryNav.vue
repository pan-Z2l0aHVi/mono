<script setup lang="ts">
import { lucideChevronLeft, lucideChevronRight } from '@greypan/web-ui/icons'

defineProps<{
  canGoBack: boolean
  canGoForward: boolean
  backTestId?: string
  forwardTestId?: string
}>()

const emit = defineEmits<{
  back: []
  forward: []
}>()
</script>

<template>
  <web-ui-button-group aria-label="页面导航">
    <web-ui-tooltip content="后退" portal>
      <web-ui-button
        icon
        variant="glass"
        aria-label="后退"
        :data-testid="backTestId"
        :disabled="!canGoBack"
        @click="emit('back')"
      >
        <web-ui-icon :icon="lucideChevronLeft" />
      </web-ui-button>
    </web-ui-tooltip>
    <web-ui-tooltip content="前进" portal>
      <web-ui-button
        icon
        variant="glass"
        aria-label="前进"
        :data-testid="forwardTestId"
        :disabled="!canGoForward"
        @click="emit('forward')"
      >
        <web-ui-icon :icon="lucideChevronRight" />
      </web-ui-button>
    </web-ui-tooltip>
  </web-ui-button-group>
</template>
