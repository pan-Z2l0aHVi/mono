<script setup lang="ts">
import { DEFAULT_DURATION_MS, pointerOffset, renderTilt, resetTilt, tiltEnabled } from '@greypan/doc-demo-kit'
import type { WebUiTheme } from '@greypan/web-ui'
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'

import { DEMO_FOCUS_RING_OUTSET_CLASS } from '@/app/focus-ring'

const props = withDefaults(
  defineProps<{
    path: string
    label: string
    desc: string
    /** 关闭倾斜效果，链接本身仍可点击。 */
    disabled?: boolean
    /** 进入/离开的过渡时长，单位毫秒。 */
    duration?: number
    /** 使用线性缓动；默认走主题的 ease-out 曲线。 */
    linear?: boolean
  }>(),
  { disabled: false, duration: DEFAULT_DURATION_MS, linear: false }
)

const visualRef = ref<HTMLElement | null>(null)
let baseShadow = ''
let startedAt = 0
let tracking = false
let cleanupToken = 0

const visualClass = computed(() =>
  [
    'wui-glass isolate pointer-events-none flex h-full min-h-40 flex-col justify-between rounded-3xl bg-(--wui-color-surface) p-6 [backdrop-filter:none]',
    'transition-[transform,box-shadow]',
    props.linear ? 'ease-linear' : 'ease-(--wui-ease-enter)',
    '[--wui-glass-corner-radius:24px]'
  ].join(' ')
)

function getVisual() {
  const visual = visualRef.value
  if (!visual) return null
  if (!baseShadow) {
    baseShadow = getComputedStyle(visual).getPropertyValue('--wui-glass-shadow').trim()
  }
  return visual
}

function handlePointerEnter() {
  // 重新进入时从当前位置接上，第一段移动重新按过渡时长播放。
  startedAt = 0
  tracking = false
}

/**
 * 指针事件挂在没有 transform 的外层链接上，它的盒子是稳定的、命中区域不随倾斜变化；
 * 倾斜只作用于内层视觉元素，包围盒不会随倾斜变大、反过来推动倾斜形成抖动。
 *
 * 过渡交给 CSS：进入和离开各占 duration，进入后这段时间内指针的移动也走同一条过渡，
 * 之后改为 0s 直接跟手，既不截断起始动画、也不会持续拖尾。
 */
function handlePointerMove(event: PointerEvent) {
  if (event.pointerType !== 'mouse') return
  const visual = getVisual()
  if (!visual) return
  if (!tiltEnabled(props.disabled, visual.closest<WebUiTheme>('web-ui-theme')?.isReducedMotion())) {
    resetTilt(visual)
    return
  }

  cleanupToken += 1
  const now = performance.now()
  if (!startedAt) startedAt = now
  if (!tracking && now - startedAt >= props.duration) tracking = true
  visual.style.transitionDuration = tracking ? '0s' : props.duration + 'ms'

  const { x, y } = pointerOffset(
    (event.currentTarget as HTMLElement).getBoundingClientRect(),
    event.clientX,
    event.clientY
  )
  renderTilt(visual, x, y, baseShadow)
}

function handlePointerLeave() {
  const visual = getVisual()
  if (!visual || !visual.style.transform) return
  if (!tiltEnabled(props.disabled, visual.closest<WebUiTheme>('web-ui-theme')?.isReducedMotion())) {
    resetTilt(visual)
    return
  }

  tracking = false
  visual.style.transitionDuration = props.duration + 'ms'
  renderTilt(visual, 0, 0, baseShadow)

  // 归位动画播完后再清掉内联样式，让卡片回到与未 hover 完全相同的状态。
  const token = cleanupToken + 1
  cleanupToken = token
  window.setTimeout(() => {
    if (cleanupToken !== token) return
    resetTilt(visual)
  }, props.duration)
}
</script>

<template>
  <RouterLink
    :to="path"
    data-quick-link-card
    :class="['group relative block h-full rounded-3xl text-left no-underline', DEMO_FOCUS_RING_OUTSET_CLASS]"
    @pointerenter="handlePointerEnter"
    @pointermove="handlePointerMove"
    @pointerleave="handlePointerLeave"
  >
    <div ref="visualRef" :class="visualClass">
      <div class="flex flex-col gap-2">
        <div
          class="text-[15px] font-semibold tracking-tight text-(--wui-color-text) transition-colors group-hover:text-(--wui-color-accent)"
        >
          {{ label }}
        </div>
        <p class="m-0 text-xs leading-relaxed text-(--wui-color-text-secondary) line-clamp-2">{{ desc }}</p>
      </div>

      <div class="mt-5 flex items-center justify-between border-t border-(--wui-color-border)/40 pt-3.5">
        <span class="text-xs font-medium text-(--wui-color-accent)">查看演示</span>
        <span
          aria-hidden="true"
          class="text-xs font-medium text-(--wui-color-accent) transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
        >
          →
        </span>
      </div>
    </div>
  </RouterLink>
</template>
