<script setup lang="ts">
import { computed } from 'vue'

import { MONO_DIGITS_CLASS, splitNumericSegments } from './utils/segments'

const props = defineProps<{
  /** 需要渲染的动态文案或纯数值；默认自动切分其中的数字片段应用等宽数字字体。 */
  text: string | number | null | undefined
  /**
   * 为 true 时把整段文本视为单一数值（例如文件大小 `"2 MB"`、计数 `"12"` 或进度 `"1 / 3"`），
   * 不拆分子片段，直接作为单个等宽数字 `<span>` 渲染。
   */
  whole?: boolean
}>()

const normalizedText = computed(() => (props.text === null || props.text === undefined ? '' : String(props.text)))
const segments = computed(() => (props.whole ? [] : splitNumericSegments(normalizedText.value)))
</script>

<template>
  <span v-if="whole && normalizedText" :class="MONO_DIGITS_CLASS">{{ normalizedText }}</span>
  <template v-else-if="normalizedText">
    <template v-for="(segment, index) in segments" :key="index"
      ><span v-if="segment.numeric" :class="MONO_DIGITS_CLASS">{{ segment.text }}</span
      ><template v-else>{{ segment.text }}</template></template
    >
  </template>
</template>
