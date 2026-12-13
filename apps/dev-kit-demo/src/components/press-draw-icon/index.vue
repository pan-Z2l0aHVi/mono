<script setup lang="ts">
import type { WebUiIcon, WebUiSvgDrawLines } from '@greypan/web-ui'
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

const props = withDefaults(
  defineProps<{
    /**
     * 异步反馈场景（如沙箱重载）：click 当下不重绘旧图标，仅保留按压缩放手感，
     * 待外部状态切换后调用暴露的 `replay()` 统一播放弹起与描边，避免旧图标闪烁。
     */
    manual?: boolean
  }>(),
  { manual: false }
)

const lines = ref<WebUiSvgDrawLines | null>(null)
let trigger: Element | null = null
let animation: Animation | undefined
const reduced = () =>
  lines.value?.closest('web-ui-theme')?.getAttribute('motion') === 'reduced' ||
  window.matchMedia('(prefers-reduced-motion: reduce)').matches
function press() {
  animation?.cancel()
  if (lines.value && !reduced()) lines.value.style.transform = 'scale(.8)'
}
function cancel() {
  if (lines.value) lines.value.style.transform = ''
}
function playScaleBounce(el: WebUiSvgDrawLines) {
  const current = getComputedStyle(el).transform
  el.style.transform = ''
  if (!reduced()) {
    animation?.cancel()
    animation = el.animate(
      [{ transform: current }, { transform: 'scale(1.6)', offset: 0.4 }, { transform: 'scale(1)' }],
      { duration: 420, easing: 'cubic-bezier(.23,1,.32,1)' }
    )
  }
}
/*
 * 点击可能同时换掉 light DOM 里的 icon。replay 收集的是当下的几何，必须等宿主提交之后再跑：
 * 同一次点击里先排队的 microtask 可能还早于框架的提交，会画在即将被替换的旧 icon 上。
 * 下一帧再收集，新 icon 已经挂上；`updateComplete` 等它自己的 shadow SVG 就位。
 */
function replayNextFrame(el: WebUiSvgDrawLines) {
  requestAnimationFrame(() => {
    void (async () => {
      await Promise.all([...el.querySelectorAll<WebUiIcon>('web-ui-icon')].map(icon => icon.updateComplete))
      if (el.isConnected) void el.replay()
    })()
  })
}
/*
 * 手动触发模式在宿主改完响应式状态后立刻调用：经 `nextTick()` + `updateComplete` 在浏览器首帧绘制前
 * 同步启动描边动画，避免新图标先闪一帧完整描边再从头重绘。
 */
function replayBeforePaint(el: WebUiSvgDrawLines) {
  void (async () => {
    await nextTick()
    if (!el.isConnected) return
    await Promise.all([...el.querySelectorAll<WebUiIcon>('web-ui-icon')].map(icon => icon.updateComplete))
    if (el.isConnected) void el.replay()
  })()
}
function release() {
  if (props.manual) return
  const el = lines.value
  if (!el) return
  playScaleBounce(el)
  replayNextFrame(el)
}
onMounted(() => {
  trigger = lines.value?.closest('button,web-ui-button') ?? null
  trigger?.addEventListener('pointerdown', press)
  trigger?.addEventListener('pointercancel', cancel)
  trigger?.addEventListener('click', release)
  window.addEventListener('pointerup', cancel)
})
onBeforeUnmount(() => {
  trigger?.removeEventListener('pointerdown', press)
  trigger?.removeEventListener('pointercancel', cancel)
  trigger?.removeEventListener('click', release)
  window.removeEventListener('pointerup', cancel)
  animation?.cancel()
})

defineExpose({
  replay: () => {
    const el = lines.value
    if (!el) return
    playScaleBounce(el)
    replayBeforePaint(el)
  }
})
</script>

<template>
  <web-ui-svg-draw-lines ref="lines" class="press-draw-icon" :duration="300" easing="ease-out" no-autoplay>
    <slot />
  </web-ui-svg-draw-lines>
</template>

<style scoped>
.press-draw-icon {
  display: inline-flex;
  transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1);
}

@media (prefers-reduced-motion: reduce) {
  .press-draw-icon {
    transition: none;
  }
}
</style>
