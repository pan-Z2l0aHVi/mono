<script setup lang="ts">
import { heroiconsXMark16Solid } from '@greypan/web-ui/icons'
import { computed } from 'vue'

export type TagPillState = 'default' | 'include' | 'exclude'
export type TagPillPrefixTone = 'accent' | 'danger' | 'muted'

const props = withDefaults(
  defineProps<{
    label: string
    dotClass?: string | null
    prefix?: string
    prefixTone?: TagPillPrefixTone
    hash?: boolean
    mono?: boolean
    count?: number
    closable?: boolean
    disabled?: boolean
    interactive?: boolean
    state?: TagPillState
    title?: string
    closeAriaLabel?: string
    ariaPressed?: 'true' | 'mixed' | 'false'
    ariaLabel?: string
  }>(),
  {
    dotClass: null,
    prefix: '',
    prefixTone: undefined,
    hash: false,
    mono: false,
    count: undefined,
    closable: false,
    disabled: false,
    interactive: false,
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

const surfaceClass = computed(() => {
  if (props.state === 'include') {
    return 'bg-[color-mix(in_srgb,var(--wui-color-accent)_13%,transparent)] text-(--wui-color-accent) hover:bg-[color-mix(in_srgb,var(--wui-color-accent)_19%,transparent)] active:scale-[0.98]'
  }
  if (props.state === 'exclude') {
    return 'bg-[color-mix(in_srgb,var(--wui-color-danger)_11%,transparent)] text-(--wui-color-danger) hover:bg-[color-mix(in_srgb,var(--wui-color-danger)_17%,transparent)] active:scale-[0.98]'
  }
  return props.interactive
    ? 'bg-(--wui-color-surface-secondary) text-(--wui-color-text) hover:bg-(--wui-color-surface-secondary-hover) active:bg-(--wui-color-surface-secondary-active) active:scale-[0.98]'
    : 'bg-(--wui-color-surface-secondary) text-(--wui-color-text)'
})

const labelClass = computed(() => [
  'tag-pill-text min-w-0 truncate',
  props.mono ? 'font-mono uppercase' : '',
  props.state === 'exclude' ? 'line-through decoration-current/45' : ''
])

const containerClass = computed(() => [
  'inline-flex h-[26px] min-w-0 max-w-full items-center gap-1.5 rounded-full border-0 text-xs font-medium tracking-[-0.01em] whitespace-nowrap transition-[background-color,color,transform] duration-150',
  props.closable ? 'pl-2.5 pr-1' : 'px-2.5',
  surfaceClass.value
])
</script>

<template>
  <button
    v-if="interactive"
    type="button"
    :class="containerClass"
    :disabled="disabled"
    :aria-pressed="ariaPressed"
    :aria-label="ariaLabel"
    :title="resolvedTitle"
    @click="emit('click', $event)"
    @contextmenu="emit('contextmenu', $event)"
  >
    <span
      v-if="dotClass"
      class="size-[7px] shrink-0 rounded-full transition-opacity"
      :class="[dotClass, state === 'exclude' ? 'opacity-65' : '']"
      aria-hidden="true"
    />
    <span :class="labelClass"
      ><span v-if="prefix" class="mr-1" :class="prefixClass">{{ prefix }}</span
      ><span v-if="hash" class="opacity-45">#</span>{{ label }}</span
    >
    <span v-if="count !== undefined" class="tag-pill-text shrink-0 opacity-55 tabular-nums">{{ count }}</span>
  </button>
  <span v-else :class="containerClass" :title="resolvedTitle">
    <span v-if="dotClass" class="size-[7px] shrink-0 rounded-full" :class="dotClass" aria-hidden="true" />
    <span :class="labelClass"
      ><span v-if="prefix" class="mr-1" :class="prefixClass">{{ prefix }}</span
      ><span v-if="hash" class="opacity-45">#</span>{{ label }}</span
    >
    <span v-if="count !== undefined" class="tag-pill-text shrink-0 opacity-55 tabular-nums">{{ count }}</span>
    <web-ui-button
      v-if="closable"
      class="-ml-0.5 shrink-0 opacity-65 transition-opacity hover:opacity-100 [--wui-button-color:currentColor]"
      icon
      variant="ghost"
      size="20"
      :disabled="disabled"
      :aria-label="resolvedCloseAriaLabel"
      @click.stop="emit('close')"
    >
      <web-ui-icon :icon="heroiconsXMark16Solid" :size="11" />
    </web-ui-button>
  </span>
</template>

<style scoped>
/*
 * 修剪字体上/下行距与基线下方留白，使中英文、等宽大写（如 .PNG）与左侧圆点、右侧关闭图标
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
