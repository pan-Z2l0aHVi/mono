<script setup lang="ts">
import { lucideCircleQuestionMark } from '@greypan/web-ui/icons'

defineProps<{
  content: string
  label: string
}>()
</script>

<template>
  <!-- 脱离文档流定位在锚点右侧（约 26px）；调用方祖先容器需避免横向裁剪并预留右侧空间。 -->
  <span class="relative inline-flex max-w-full min-w-0 items-center">
    <slot />
    <web-ui-tooltip
      portal
      trigger="hover,focus"
      :content="content"
      class="absolute top-1/2 left-full ml-1 -translate-y-1/2"
    >
      <web-ui-button icon variant="ghost" size="22" :aria-label="label">
        <web-ui-icon :icon="lucideCircleQuestionMark" :size="14" class="text-(--wui-color-text-secondary)" />
      </web-ui-button>
    </web-ui-tooltip>
  </span>
</template>
