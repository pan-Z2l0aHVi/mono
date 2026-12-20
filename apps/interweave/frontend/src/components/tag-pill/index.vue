<script setup lang="ts">
import { cooliconsHash, heroiconsXMark16Solid } from '@greypan/web-ui/icons'
import { computed } from 'vue'

export type TagPillState = 'default' | 'include' | 'exclude'
export type TagPillPrefixTone = 'accent' | 'danger' | 'muted'

const props = withDefaults(
  defineProps<{
    label: string
    prefix?: string
    prefixTone?: TagPillPrefixTone
    hash?: boolean
    hashClass?: string | null
    mono?: boolean
    count?: number
    closable?: boolean
    disabled?: boolean
    interactive?: boolean
    ghostHover?: boolean
    state?: TagPillState
    title?: string
    closeAriaLabel?: string
    ariaPressed?: 'true' | 'mixed' | 'false'
    ariaLabel?: string
  }>(),
  {
    prefix: '',
    prefixTone: undefined,
    hash: false,
    hashClass: null,
    mono: false,
    count: undefined,
    closable: false,
    disabled: false,
    interactive: false,
    ghostHover: false,
    state: 'default',
    title: undefined,
    closeAriaLabel: undefined,
    ariaPressed: undefined,
    ariaLabel: undefined
  }
)

const emit = defineEmits<{
  close: []
  click: [event: MouseEvent]
  contextmenu: [event: MouseEvent]
}>()

const resolvedTitle = computed(() => {
  if (props.title !== undefined) return props.title
  const core = props.hash ? `#${props.label}` : props.label
  return props.prefix ? `${props.prefix} ${core}` : core
})

const resolvedCloseAriaLabel = computed(() => props.closeAriaLabel ?? `移除 ${props.label}`)

const prefixClass = computed(() => {
  if (props.prefixTone === 'accent') return 'text-(--wui-color-accent)'
  if (props.prefixTone === 'danger') return 'text-(--wui-color-danger)'
  if (props.prefixTone === 'muted') return 'font-normal text-(--wui-color-text-secondary)'
  return ''
})

const showClose = computed(() => props.closable && !props.interactive)

/**
 * 方案 E（纯粹排版无框）风格：
 * - 普通标签与抽屉交互标签（无前缀、无关闭按钮）全程零底色、无边框，无需 hover / 激活胶囊；
 * - 仅筛选条与可关闭芯片（带 prefix 或 closable，以及非 # 格式筛选芯片）使用非常浅的无边框浅色胶囊。
 */
const isFramelessTag = computed(() => props.hash && !showClose.value && !props.prefix)

const SOFT_FILTER_PILL_BG = 'bg-[color-mix(in_srgb,var(--wui-color-surface-secondary)_55%,transparent)]'

const surfaceClass = computed(() => {
  if (isFramelessTag.value) {
    if (props.interactive && props.ghostHover) {
      if (props.state === 'include') {
        return 'bg-transparent font-semibold text-(--wui-color-accent) hover:bg-(--wui-color-state-layer-hover) active:bg-(--wui-color-state-layer-active)'
      }
      if (props.state === 'exclude') {
        return 'bg-transparent text-(--wui-color-danger) hover:bg-(--wui-color-state-layer-hover) active:bg-(--wui-color-state-layer-active)'
      }
      return 'bg-transparent text-(--wui-color-text-secondary) hover:bg-(--wui-color-state-layer-hover) hover:text-(--wui-color-text) active:bg-(--wui-color-state-layer-active)'
    }
    if (props.state === 'include') {
      return props.interactive
        ? 'bg-transparent font-semibold text-(--wui-color-accent) hover:opacity-85 active:opacity-70'
        : 'bg-transparent font-semibold text-(--wui-color-accent)'
    }
    if (props.state === 'exclude') {
      return props.interactive
        ? 'bg-transparent text-(--wui-color-danger) hover:opacity-85 active:opacity-70'
        : 'bg-transparent text-(--wui-color-danger)'
    }
    return props.interactive
      ? 'bg-transparent text-(--wui-color-text-secondary) hover:text-(--wui-color-text) active:opacity-70'
      : 'bg-transparent text-(--wui-color-text-secondary)'
  }

  if (props.state === 'include') {
    return props.interactive
      ? 'bg-[color-mix(in_srgb,var(--wui-color-accent)_10%,transparent)] text-(--wui-color-accent) hover:bg-[color-mix(in_srgb,var(--wui-color-accent)_15%,transparent)] active:opacity-80'
      : 'bg-[color-mix(in_srgb,var(--wui-color-accent)_10%,transparent)] text-(--wui-color-accent)'
  }
  if (props.state === 'exclude') {
    return props.interactive
      ? 'bg-[color-mix(in_srgb,var(--wui-color-danger)_9%,transparent)] text-(--wui-color-danger) hover:bg-[color-mix(in_srgb,var(--wui-color-danger)_14%,transparent)] active:opacity-80'
      : 'bg-[color-mix(in_srgb,var(--wui-color-danger)_9%,transparent)] text-(--wui-color-danger)'
  }
  return props.interactive
    ? `${SOFT_FILTER_PILL_BG} text-(--wui-color-text) hover:bg-(--wui-color-surface-secondary) active:bg-(--wui-color-surface-secondary-active)`
    : `${SOFT_FILTER_PILL_BG} text-(--wui-color-text)`
})

/**
 * 激活态（include/exclude）整体已着色为蓝/红，图标直接继承 currentColor 避免色相打架；
 * 默认态按标签色着色，无色时回退至柔和中性灰。
 */
const resolvedHashClass = computed(() => {
  if (props.state === 'include' || props.state === 'exclude') return 'opacity-90'
  return props.hashClass || 'text-(--wui-color-text-secondary) opacity-65'
})

const labelClass = computed(() => [
  'tag-pill-text min-w-0 truncate',
  props.mono ? 'font-mono uppercase' : '',
  props.state === 'exclude' ? 'line-through decoration-current/50' : ''
])

const containerClass = computed(() => {
  const useGhostHoverPad = isFramelessTag.value && props.interactive && props.ghostHover
  const leadingPad = useGhostHoverPad
    ? 'pl-2'
    : isFramelessTag.value
      ? 'pl-0.5'
      : props.hash && !props.prefix
        ? 'pl-2'
        : 'pl-2.5'
  const trailingPad = useGhostHoverPad ? 'pr-2' : isFramelessTag.value ? 'pr-1' : showClose.value ? 'pr-1' : 'pr-2.5'
  return [
    'wui-no-select inline-flex h-[26px] min-w-0 max-w-full items-center gap-1 rounded-full border-0 text-xs font-medium tracking-[-0.01em] whitespace-nowrap transition-[background-color,color,opacity] duration-150',
    leadingPad,
    trailingPad,
    surfaceClass.value
  ]
})
</script>

<template>
  <component
    :is="interactive ? 'button' : 'span'"
    :type="interactive ? 'button' : undefined"
    :class="containerClass"
    :data-tag-pill="hash ? 'tag' : 'chip'"
    :disabled="interactive ? disabled : undefined"
    :aria-pressed="interactive ? ariaPressed : undefined"
    :aria-label="interactive ? ariaLabel : undefined"
    :title="resolvedTitle"
    @click="interactive && emit('click', $event)"
    @contextmenu="interactive && emit('contextmenu', $event)"
  >
    <span v-if="prefix" class="tag-pill-text shrink-0" :class="prefixClass">{{ prefix }}</span>
    <span class="inline-flex min-w-0 items-center gap-0.5">
      <web-ui-icon
        v-if="hash"
        :icon="cooliconsHash"
        :size="13"
        class="shrink-0 transition-opacity"
        :class="resolvedHashClass"
        aria-hidden="true"
      />
      <span :class="labelClass">{{ label }}</span>
    </span>
    <span v-if="count !== undefined" class="tag-pill-text ml-0.5 shrink-0 opacity-55 tabular-nums">{{ count }}</span>
    <web-ui-button
      v-if="showClose"
      class="shrink-0 opacity-65 transition-opacity hover:opacity-100 [--wui-button-color:currentColor]"
      icon
      variant="ghost"
      size="20"
      :disabled="disabled"
      :aria-label="resolvedCloseAriaLabel"
      @click.stop="emit('close')"
    >
      <web-ui-icon :icon="heroiconsXMark16Solid" :size="11" />
    </web-ui-button>
  </component>
</template>

<style scoped>
/*
 * 修剪字体上/下行距与基线下方留白，使中英文、等宽大写（如 .PNG）与左侧 # 图标、右侧关闭图标
 * 在 26px 胶囊内按字形视觉中心垂直对齐；外扩 ±3px padding/margin 防止 truncate 的 overflow:hidden 裁切降部或汉字笔画。
 */
.tag-pill-text {
  margin-block: -3px;
  padding-block: 3px;

  line-height: 1;

  text-box-edge: cap alphabetic;
  text-box-trim: trim-both;
}
</style>
