<script setup lang="ts">
import { cooliconsHash } from '@greypan/icons/coolicons'
import { heroiconsXMark16Solid } from '@greypan/icons/heroicons'
import { lucideLock } from '@greypan/icons/lucide'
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
    ai?: boolean
    count?: number
    locked?: boolean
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
    ai: false,
    count: undefined,
    locked: false,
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
  const base = props.prefix ? `${props.prefix} ${core}` : core
  return props.locked ? `${base}（RSS 订阅受保护标签，不可删除或改名）` : base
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
 * - 普通标签与默认态抽屉交互标签（无前缀、无关闭按钮）零底色、无边框；
 * - 抽屉已选包含态标签切换为中性灰底胶囊 + 主文字色并保留标签固有彩色 #，排除态使用低饱和危险底色胶囊；
 * - 筛选条与可关闭芯片（带 prefix 或 closable，以及非 # 格式筛选芯片）使用非常浅的无边框浅色胶囊。
 */
const isFramelessTag = computed(() => props.hash && !showClose.value && !props.prefix)

const SOFT_FILTER_PILL_BG = 'bg-[color-mix(in_srgb,var(--wui-color-surface-secondary)_55%,transparent)]'

/*
 * 修剪字体上/下行距与基线下方留白，使中英文、等宽大写（如 .PNG）与左侧 # 图标、右侧关闭图标
 * 在 26px 胶囊内按字形视觉中心垂直对齐；外扩 ±3px padding/margin 防止 truncate 的 overflow:hidden 裁切降部或汉字笔画。
 */
const TAG_PILL_TEXT_CLASS = '-my-[3px] py-[3px] leading-none [text-box-edge:cap_alphabetic] [text-box-trim:trim-both]'

const AI_FILTER_PILL_CLASS =
  'relative border border-transparent [background:linear-gradient(var(--wui-color-surface-secondary),var(--wui-color-surface-secondary))_padding-box,linear-gradient(120deg,#4285f4,#8b5cf6,#ec4899,#f59e0b,#14b8a6)_border-box]'

const AI_RAINBOW_TEXT_CLASS =
  'bg-clip-text text-transparent forced-colors:text-[CanvasText] bg-[linear-gradient(95deg,#2563eb,#7c3aed_40%,#db2777_75%,#ea580c)] dark:bg-[linear-gradient(95deg,#60a5fa,#c084fc_40%,#f472b6_75%,#fbbf24)]'

const surfaceClass = computed(() => {
  if (isFramelessTag.value) {
    if (props.interactive && props.ghostHover) {
      if (props.state === 'include') {
        return 'bg-(--wui-color-state-layer-active) text-(--wui-color-text) hover:bg-[color-mix(in_srgb,var(--wui-color-text)_14%,transparent)] dark:hover:bg-[color-mix(in_srgb,var(--wui-color-text)_20%,transparent)] active:bg-[color-mix(in_srgb,var(--wui-color-text)_18%,transparent)] dark:active:bg-[color-mix(in_srgb,var(--wui-color-text)_25%,transparent)]'
      }
      if (props.state === 'exclude') {
        return 'bg-[color-mix(in_srgb,var(--wui-color-danger)_9%,transparent)] text-(--wui-color-danger) hover:bg-[color-mix(in_srgb,var(--wui-color-danger)_14%,transparent)] active:bg-[color-mix(in_srgb,var(--wui-color-danger)_18%,transparent)]'
      }
      return 'bg-transparent text-(--wui-color-text-secondary) hover:bg-(--wui-color-state-layer-hover) hover:text-(--wui-color-text) active:bg-(--wui-color-state-layer-active)'
    }
    if (props.state === 'include') {
      return props.interactive
        ? 'bg-(--wui-color-state-layer-active) text-(--wui-color-text) hover:bg-[color-mix(in_srgb,var(--wui-color-text)_14%,transparent)] dark:hover:bg-[color-mix(in_srgb,var(--wui-color-text)_20%,transparent)] active:bg-[color-mix(in_srgb,var(--wui-color-text)_18%,transparent)] dark:active:bg-[color-mix(in_srgb,var(--wui-color-text)_25%,transparent)]'
        : 'bg-(--wui-color-state-layer-active) text-(--wui-color-text)'
    }
    if (props.state === 'exclude') {
      return props.interactive
        ? 'bg-[color-mix(in_srgb,var(--wui-color-danger)_9%,transparent)] text-(--wui-color-danger) hover:bg-[color-mix(in_srgb,var(--wui-color-danger)_14%,transparent)] active:opacity-80'
        : 'bg-[color-mix(in_srgb,var(--wui-color-danger)_9%,transparent)] text-(--wui-color-danger)'
    }
    return props.interactive
      ? 'bg-transparent text-(--wui-color-text-secondary) hover:text-(--wui-color-text) active:opacity-70'
      : 'bg-transparent text-(--wui-color-text-secondary)'
  }

  if (props.ai) {
    return props.interactive
      ? `${AI_FILTER_PILL_CLASS} text-(--wui-color-text) hover:opacity-90 active:opacity-80`
      : `${AI_FILTER_PILL_CLASS} text-(--wui-color-text)`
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
 * 排除态及非无框标签的强调色激活态已整体着色，图标继承 currentColor 避免色相打架；
 * 无框标签包含态使用中性灰底胶囊 + 主文字色，继续保留标签自身语义色 #（无色时回退至柔和中性灰）。
 */
const resolvedHashClass = computed(() => {
  if (props.state === 'exclude' || (!isFramelessTag.value && props.state === 'include')) return 'opacity-90'
  return props.hashClass || 'text-(--wui-color-text-secondary) opacity-65'
})

const labelClass = computed(() => [
  TAG_PILL_TEXT_CLASS,
  'min-w-0 truncate',
  props.mono ? 'font-mono uppercase' : '',
  props.state === 'exclude' ? 'line-through decoration-current/50' : ''
])

const containerClass = computed(() => {
  const usePillPad = isFramelessTag.value && ((props.interactive && props.ghostHover) || props.state !== 'default')
  const leadingPad = usePillPad
    ? 'pl-2'
    : isFramelessTag.value
      ? 'pl-0.5'
      : props.hash && !props.prefix
        ? 'pl-2'
        : 'pl-2.5'
  const trailingPad = usePillPad ? 'pr-2' : isFramelessTag.value ? 'pr-1' : showClose.value ? 'pr-1' : 'pr-2.5'
  return [
    'wui-no-select inline-flex h-[26px] min-w-0 max-w-full items-center gap-1 rounded-full text-xs font-medium tracking-[-0.01em] whitespace-nowrap transition-[background-color,color,opacity] duration-150 forced-colors:aria-[pressed=true]:[outline:2px_solid_Highlight]! forced-colors:aria-[pressed=true]:-outline-offset-2! forced-colors:aria-[pressed=mixed]:[outline:2px_solid_Highlight]! forced-colors:aria-[pressed=mixed]:-outline-offset-2!',
    props.interactive ? (props.disabled ? 'cursor-not-allowed' : 'cursor-pointer') : '',
    props.ai ? '' : 'border-0',
    !props.interactive && props.disabled ? 'opacity-55' : '',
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
    :data-ai-filter-pill="ai ? '' : undefined"
    :data-protected-tag="locked ? '' : undefined"
    :disabled="interactive ? disabled : undefined"
    :aria-disabled="!interactive && disabled ? 'true' : undefined"
    :aria-pressed="interactive ? ariaPressed : undefined"
    :aria-label="interactive ? ariaLabel : undefined"
    :title="resolvedTitle"
    @click="interactive && emit('click', $event)"
    @contextmenu="interactive && emit('contextmenu', $event)"
  >
    <svg v-if="ai" data-ai-filter-icon viewBox="0 0 24 24" class="size-3.5 shrink-0" aria-hidden="true">
      <defs>
        <linearGradient id="interweave-ai-sparkle" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#4285F4" />
          <stop offset="38%" stop-color="#8B5CF6" />
          <stop offset="72%" stop-color="#EC4899" />
          <stop offset="100%" stop-color="#F59E0B" />
        </linearGradient>
      </defs>
      <path
        fill="url(#interweave-ai-sparkle)"
        d="M12 1.75c.62 5.42 4.83 9.63 10.25 10.25-5.42.62-9.63 4.83-10.25 10.25-.62-5.42-4.83-9.63-10.25-10.25C7.17 11.38 11.38 7.17 12 1.75Z"
      />
    </svg>
    <span v-if="prefix" class="shrink-0" :class="[TAG_PILL_TEXT_CLASS, prefixClass, ai ? AI_RAINBOW_TEXT_CLASS : '']">{{
      prefix
    }}</span>
    <span class="inline-flex min-w-0 items-center gap-0.5">
      <web-ui-icon
        v-if="hash"
        :icon="cooliconsHash"
        :size="13"
        class="shrink-0 transition-opacity"
        :class="resolvedHashClass"
        aria-hidden="true"
      />
      <span :class="[labelClass, ai ? AI_RAINBOW_TEXT_CLASS : '']">{{ label }}</span>
      <web-ui-icon
        v-if="locked"
        data-protected-tag-icon
        :icon="lucideLock"
        :size="11"
        class="ml-0.5 shrink-0 opacity-65"
        aria-hidden="true"
      />
    </span>
    <span v-if="count !== undefined" class="ml-0.5 shrink-0 opacity-55 tabular-nums" :class="TAG_PILL_TEXT_CLASS">{{
      count
    }}</span>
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
