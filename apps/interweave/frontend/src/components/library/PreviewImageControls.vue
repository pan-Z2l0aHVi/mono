<script setup lang="ts">
import { lucideRotateCcw, lucideRotateCw, lucideUndo2, lucideZoomIn, lucideZoomOut } from '@greypan/web-ui/icons'

defineProps<{
  mobile: boolean
  canZoomOut: boolean
  canZoomIn: boolean
  pristine: boolean
}>()

const emit = defineEmits<{
  zoomOut: []
  zoomIn: []
  rotate: [delta: number]
  reset: []
}>()
</script>

<template>
  <!--
    图像资源的玻璃控制组：布局为 [缩小/放大] [逆时针/顺时针] [复原] 三段，均带 tooltip。
    缩放/旋转是视图变换，不落库不改变原文件；按钮与手势（滚轮/双指/双击）共用同一变换状态。
    pointer-events-none 外框让空隙透传给舞台手势，pointer-events-auto 只给按钮组。
    桌面贴右下角；移动端是底部抽屉，控制组水平居中贴底。
  -->
  <div
    data-preview-controls
    class="pointer-events-none absolute bottom-4 z-10 flex items-center gap-2"
    :class="mobile ? 'left-1/2 -translate-x-1/2' : 'right-15'"
  >
    <web-ui-button-group aria-label="缩放图像" class="pointer-events-auto">
      <web-ui-tooltip portal content="缩小">
        <web-ui-button icon aria-label="缩小" :disabled="!canZoomOut" @click="emit('zoomOut')">
          <web-ui-icon :icon="lucideZoomOut" :size="15" />
        </web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip portal content="放大">
        <web-ui-button icon aria-label="放大" :disabled="!canZoomIn" @click="emit('zoomIn')">
          <web-ui-icon :icon="lucideZoomIn" :size="15" />
        </web-ui-button>
      </web-ui-tooltip>
    </web-ui-button-group>
    <web-ui-button-group aria-label="旋转图像" class="pointer-events-auto">
      <web-ui-tooltip portal content="逆时针旋转">
        <web-ui-button icon aria-label="逆时针旋转" @click="emit('rotate', -90)">
          <web-ui-icon :icon="lucideRotateCcw" :size="15" />
        </web-ui-button>
      </web-ui-tooltip>
      <web-ui-tooltip portal content="顺时针旋转">
        <web-ui-button icon aria-label="顺时针旋转" @click="emit('rotate', 90)">
          <web-ui-icon :icon="lucideRotateCw" :size="15" />
        </web-ui-button>
      </web-ui-tooltip>
    </web-ui-button-group>
    <web-ui-button-group aria-label="复原视图" class="pointer-events-auto">
      <web-ui-tooltip portal content="复原">
        <web-ui-button icon aria-label="复原" :disabled="pristine" @click="emit('reset')">
          <web-ui-icon :icon="lucideUndo2" :size="15" />
        </web-ui-button>
      </web-ui-tooltip>
    </web-ui-button-group>
  </div>
</template>
