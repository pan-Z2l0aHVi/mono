<script setup lang="ts">
import type { WebUiIcon } from '@greypan/web-ui'

defineProps<{
  iconUrl?: string | null
  fallbackIcon: WebUiIcon['icon']
}>()
</script>

<template>
  <img
    v-if="iconUrl"
    slot="prefix"
    :src="iconUrl"
    alt=""
    width="18"
    height="18"
    style="width: 18px; height: 18px"
    class="shrink-0 rounded object-contain [-webkit-user-drag:none]"
    draggable="false"
  />
  <web-ui-icon v-else slot="prefix" :icon="fallbackIcon" :size="14" />
</template>
