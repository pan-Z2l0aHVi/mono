<script setup lang="ts">
import { akarIconsCircleCheck } from '@greypan/icons/akar-icons'
import { icOutlineContentCopy } from '@greypan/icons/ic'

import PressDrawIcon from '@/components/press-draw-icon/index.vue'

withDefaults(
  defineProps<{
    copied: boolean
    tooltip?: string
    label: string
    buttonClass?: string
    size?: string | number
    iconSize?: number
    portal?: boolean
  }>(),
  {
    tooltip: '',
    buttonClass: '',
    size: 24,
    iconSize: 14,
    portal: true
  }
)

const emit = defineEmits<{
  copy: []
}>()
</script>

<template>
  <web-ui-tooltip :portal="portal" :content="tooltip || undefined">
    <web-ui-button
      :class="buttonClass || undefined"
      icon
      variant="ghost"
      :size="String(size)"
      :aria-label="label"
      @click="emit('copy')"
    >
      <PressDrawIcon>
        <web-ui-icon v-if="copied" :icon="akarIconsCircleCheck" :size="iconSize" class="text-(--wui-color-success)" />
        <web-ui-icon v-else :icon="icOutlineContentCopy" :size="iconSize" />
      </PressDrawIcon>
    </web-ui-button>
  </web-ui-tooltip>
</template>
