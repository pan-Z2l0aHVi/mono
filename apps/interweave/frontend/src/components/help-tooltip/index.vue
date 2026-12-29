<script setup lang="ts">
import { lucideCircleQuestionMark } from '@greypan/icons/lucide'
import { computed, type CSSProperties } from 'vue'

export type HelpTooltipSide = 'right' | 'left'
export type HelpTooltipAlign = 'center' | 'start' | 'end'

const props = withDefaults(
  defineProps<{
    content: string
    label: string
    /** 图标相对锚点容器的水平方位，默认位于右侧。 */
    side?: HelpTooltipSide
    /** 图标相对锚点容器的垂直对齐方式，默认垂直居中。 */
    align?: HelpTooltipAlign
    /** 图标与锚点容器边缘的水平间距（px），默认 4。 */
    offsetX?: number
    /** 图标的垂直微调偏移量（px，正值向下、负值向上），默认 0。 */
    offsetY?: number
    /** 传递给脱离文档流的 tooltip 定位容器的额外 class。 */
    triggerClass?: string
  }>(),
  {
    side: 'right',
    align: 'center',
    offsetX: 8,
    offsetY: 0,
    triggerClass: ''
  }
)

const tooltipStyle = computed<CSSProperties>(() => {
  const style: CSSProperties =
    props.side === 'left' ? { right: `calc(100% + ${props.offsetX}px)` } : { left: `calc(100% + ${props.offsetX}px)` }

  if (props.align === 'start') {
    style.top = '0'
    if (props.offsetY !== 0) {
      style.transform = `translateY(${props.offsetY}px)`
    }
  } else if (props.align === 'end') {
    style.bottom = '0'
    if (props.offsetY !== 0) {
      style.transform = `translateY(${props.offsetY}px)`
    }
  } else {
    style.top = '50%'
    style.transform = props.offsetY === 0 ? 'translateY(-50%)' : `translateY(calc(-50% + ${props.offsetY}px))`
  }

  return style
})
</script>

<template>
  <!-- 脱离文档流定位在锚点旁（默认右侧约 26px）；调用方祖先容器需避免横向裁剪并预留对应侧空间。 -->
  <span class="relative inline-flex max-w-full min-w-0 items-center">
    <slot />
    <web-ui-tooltip
      portal
      trigger="hover,focus"
      :content="content"
      class="absolute z-10 inline-flex items-center leading-none"
      :class="triggerClass"
      :style="tooltipStyle"
    >
      <web-ui-button icon variant="ghost" size="22" :aria-label="label">
        <web-ui-icon :icon="lucideCircleQuestionMark" :size="14" class="text-(--wui-color-text-secondary)" />
      </web-ui-button>
    </web-ui-tooltip>
  </span>
</template>
