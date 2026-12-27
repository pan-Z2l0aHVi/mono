<script setup lang="ts">
import { THEME_ACCENT_PRESETS, type ThemeAccent, type ThemeAccentId, type ThemeMotion } from '@greypan/doc-demo-kit'
import { lucideSlidersHorizontal } from '@greypan/icons/lucide'
import type { WebUiEvent, WebUiPopover, WebUiSegmented } from '@greypan/web-ui'
import { computed, ref } from 'vue'

const props = defineProps<{
  accent: ThemeAccent
  motion: ThemeMotion
}>()

const emit = defineEmits<{
  accentChange: [value: ThemeAccent]
  motionChange: [value: ThemeMotion]
}>()

const popoverRef = ref<WebUiPopover | null>(null)

function getAccentName(id: ThemeAccentId): string {
  switch (id) {
    case 'blue':
      return '蓝色'
    case 'purple':
      return '紫色'
    case 'pink':
      return '粉色'
    case 'red':
      return '红色'
    case 'orange':
      return '橙色'
    case 'yellow':
      return '黄色'
    case 'green':
      return '绿色'
    case 'gray':
      return '灰色'
  }
}

const currentAccentAriaLabel = computed(() => {
  const activePreset = THEME_ACCENT_PRESETS.find(preset => preset.value === props.accent) ?? THEME_ACCENT_PRESETS[0]
  return `当前强调色：${getAccentName(activePreset.id)}`
})

function onMotionChange(event: WebUiEvent<WebUiSegmented, 'change'>) {
  const next = event.currentTarget.value
  if (next === 'system' || next === 'full' || next === 'reduced') {
    emit('motionChange', next)
  }
}

function hide() {
  popoverRef.value?.hide()
}

defineExpose({ hide })
</script>

<template>
  <web-ui-popover
    ref="popoverRef"
    data-preferences-popover=""
    placement="bottom-end"
    aria-label="界面偏好"
    class="[--wui-popover-padding:10px] [--wui-radius-menu:var(--wui-radius-overlay,28px)] [--wui-color-surface-menu:var(--wui-color-surface-overlay)]"
  >
    <web-ui-badge
      slot="trigger"
      dot
      placement="bottom-right"
      :offset-x="-5"
      :offset-y="-5"
      :aria-label="currentAccentAriaLabel"
      class="[--wui-badge-bg:var(--wui-color-accent)]"
    >
      <web-ui-button icon aria-label="界面偏好">
        <web-ui-icon :icon="lucideSlidersHorizontal" :size="18" aria-hidden="true"></web-ui-icon>
      </web-ui-button>
    </web-ui-badge>

    <div class="w-[352px] max-w-full">
      <p class="mx-3.5 mt-0.5 mb-1.5 text-xs text-(--wui-color-text-secondary)">显示</p>
      <div class="rounded-[18px] bg-(--wui-color-surface)">
        <fieldset class="relative m-0 flex items-center gap-3 border-0 px-4 py-3">
          <legend class="sr-only">强调色</legend>
          <span aria-hidden="true" class="w-12 shrink-0 whitespace-nowrap text-sm text-(--wui-color-text)">强调色</span>
          <div data-accent-grid="" class="flex min-w-0 flex-1 items-center justify-between">
            <label
              v-for="preset in THEME_ACCENT_PRESETS"
              :key="preset.id"
              :title="getAccentName(preset.id)"
              class="relative grid size-5 shrink-0 cursor-default place-items-center"
            >
              <input
                type="radio"
                name="demo-header-accent"
                class="peer absolute -inset-1 cursor-default opacity-0"
                :value="preset.value"
                :checked="preset.value === accent"
                :aria-label="getAccentName(preset.id)"
                @change="emit('accentChange', preset.value)"
              />
              <span
                data-accent-swatch=""
                aria-hidden="true"
                class="size-5 rounded-full bg-(--swatch-bg) peer-checked:outline-2 peer-checked:outline-offset-2 peer-checked:outline-(--wui-color-accent) peer-focus-visible:ring-3 peer-focus-visible:ring-(--wui-color-focus-ring) peer-focus-visible:ring-offset-4"
                :style="{ '--swatch-bg': preset.value }"
              />
            </label>
          </div>
        </fieldset>

        <div
          class="relative flex items-center gap-3 px-4 py-3 not-first:before:pointer-events-none not-first:before:absolute not-first:before:inset-x-4 not-first:before:top-0 not-first:before:h-px not-first:before:bg-(--wui-color-border) not-first:before:content-['']"
        >
          <span class="w-12 shrink-0 whitespace-nowrap text-sm text-(--wui-color-text)">动效</span>
          <div class="min-w-0 flex-1">
            <web-ui-segmented
              full
              variant="raised"
              :value="motion"
              aria-label="动效"
              class="[--wui-segmented-trigger-flex:1_1_auto] [--wui-segmented-trigger-px:6px]"
              @change="onMotionChange"
            >
              <web-ui-segmented-trigger value="system">跟随系统</web-ui-segmented-trigger>
              <web-ui-segmented-trigger value="full">完整</web-ui-segmented-trigger>
              <web-ui-segmented-trigger value="reduced">减弱</web-ui-segmented-trigger>
            </web-ui-segmented>
          </div>
        </div>
      </div>
    </div>
  </web-ui-popover>
</template>
