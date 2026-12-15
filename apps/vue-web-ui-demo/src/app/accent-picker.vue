<script setup lang="ts">
import {
  findDropdownItemFromEvent,
  navigateDropdownGridKeydown,
  THEME_ACCENT_PRESETS,
  type ThemeAccent,
  type ThemeAccentId
} from '@greypan/doc-demo-kit'
import type { WebUiDropdown, WebUiEvent } from '@greypan/web-ui'
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const GRID_COLUMNS = 4

const SR_ONLY_STYLE = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  padding: '0',
  margin: '-1px',
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
  border: '0'
} as const

defineProps<{
  value: ThemeAccent
}>()

const emit = defineEmits<{
  change: [value: ThemeAccent]
}>()

const isOpen = ref(false)
const dropdownRef = ref<WebUiDropdown | null>(null)
const gridRef = ref<HTMLDivElement | null>(null)

function getAccentLabel(id: ThemeAccentId, selected: boolean): string {
  switch (id) {
    case 'blue':
      return selected ? '蓝色（当前已选）' : '蓝色'
    case 'purple':
      return selected ? '紫色（当前已选）' : '紫色'
    case 'pink':
      return selected ? '粉色（当前已选）' : '粉色'
    case 'red':
      return selected ? '红色（当前已选）' : '红色'
    case 'orange':
      return selected ? '橙色（当前已选）' : '橙色'
    case 'yellow':
      return selected ? '黄色（当前已选）' : '黄色'
    case 'green':
      return selected ? '绿色（当前已选）' : '绿色'
    case 'gray':
      return selected ? '灰色（当前已选）' : '灰色'
  }
}

function onOpenChange(event: WebUiEvent<WebUiDropdown, 'open-change'>) {
  isOpen.value = Boolean(event.detail?.open)
}

function onGridClick(event: MouseEvent) {
  const item = findDropdownItemFromEvent(event)
  const next = item?.dataset.accent as ThemeAccent | undefined
  if (!next) return
  emit('change', next)
  dropdownRef.value?.hide()
}

function onGridKeydown(event: KeyboardEvent) {
  navigateDropdownGridKeydown(event, gridRef.value, GRID_COLUMNS)
}
</script>

<template>
  <web-ui-dropdown
    ref="dropdownRef"
    placement="bottom-end"
    :style="{ '--wui-overlay-min-width': '0px' }"
    @open-change="onOpenChange"
  >
    <web-ui-button slot="trigger" aria-label="全局强调色" class="[--wui-button-px:12px] mobile:[--wui-button-px:5px]">
      <span class="flex items-center gap-2 mobile:gap-0.5">
        <span
          aria-hidden="true"
          :style="{
            width: '16px',
            height: '16px',
            borderRadius: '9999px',
            border: '4px solid var(--wui-color-accent)',
            boxSizing: 'border-box',
            flexShrink: '0'
          }"
        />
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          aria-hidden="true"
          :style="{
            color: 'var(--wui-color-text-secondary)',
            transition: 'transform var(--wui-duration-trigger, 150ms) var(--wui-ease-standard, ease)',
            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)'
          }"
        ></web-ui-icon>
      </span>
    </web-ui-button>

    <div
      ref="gridRef"
      data-accent-grid=""
      :style="{
        display: 'grid',
        gridTemplateColumns: 'repeat(4, 34px)',
        gap: '4px',
        padding: '4px'
      }"
      @click="onGridClick"
      @keydown.capture="onGridKeydown"
    >
      <web-ui-dropdown-item
        v-for="preset in THEME_ACCENT_PRESETS"
        :key="preset.id"
        :data-accent="preset.value"
        :data-selected="preset.value === value ? '' : undefined"
        :style="{
          '--wui-space-2': '0px',
          '--wui-dropdown-item-height': '34px',
          width: '34px',
          height: '34px',
          position: 'relative'
        }"
      >
        <span :style="SR_ONLY_STYLE">{{ getAccentLabel(preset.id, preset.value === value) }}</span>
        <span
          aria-hidden="true"
          :style="{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '34px',
            height: '34px'
          }"
        >
          <span
            data-accent-swatch=""
            :style="{
              flexShrink: '0',
              width: '20px',
              height: '20px',
              borderRadius: '9999px',
              backgroundColor: preset.value,
              outline: preset.value === value ? `2px solid ${preset.value}` : 'none',
              outlineOffset: preset.value === value ? '2px' : undefined
            }"
          />
        </span>
      </web-ui-dropdown-item>
    </div>
  </web-ui-dropdown>
</template>
