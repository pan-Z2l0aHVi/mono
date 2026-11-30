<script setup lang="ts">
import type { WebUiEvent, WebUiInput, WebUiPopover } from '@greypan/web-ui'
import {
  lucideEye,
  lucideListRestart,
  lucideMinus,
  lucidePlus,
  lucideRedo2,
  lucideSearch,
  lucideUndo2
} from '@greypan/web-ui/icons'
import { computed, nextTick, ref, watch } from 'vue'

import { tagClass } from '@/components/library/presentation'
import { focusLitControl } from '@/composables/useEditorFocusRestore'
import { useExpandingField } from '@/composables/useExpandingField'
import { webUiClearLabel } from '@/i18n'
import type { TagColor } from '@/stores/library'

export interface MapSearchCandidate {
  id: string
  name: string
  color: TagColor
  resourceCount: number
  isolated: boolean
}

const props = defineProps<{
  nodes: readonly MapSearchCandidate[]
  canUndo: boolean
  canRedo: boolean
  isolatedVisible: boolean
  isolatedCount: number
  mobile: boolean
}>()

const emit = defineEmits<{
  undo: []
  redo: []
  zoomOut: []
  zoomIn: []
  fitView: []
  toggleIsolated: []
  previewChange: [ids: ReadonlySet<string>]
  commitTag: [tagId: string]
}>()

const searchOpen = ref(false)
const searchQuery = ref('')
const dropdownOpen = ref(false)
const activeIndex = ref(0)

const searchInputRef = ref<WebUiInput>()
const searchPopoverRef = ref<WebUiPopover>()
const searchButtonRef = ref<HTMLElement>()
const controlsRef = ref<HTMLElement>()

const candidates = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) {
    return [...props.nodes]
      .sort((a, b) => b.resourceCount - a.resourceCount || a.name.localeCompare(b.name))
      .slice(0, 12)
  }
  const matches = props.nodes.filter(node => node.name.toLowerCase().includes(q))
  matches.sort((a, b) => {
    const aPrefix = a.name.toLowerCase().startsWith(q) ? 0 : 1
    const bPrefix = b.name.toLowerCase().startsWith(q) ? 0 : 1
    if (aPrefix !== bPrefix) return aPrefix - bPrefix
    if (b.resourceCount !== a.resourceCount) return b.resourceCount - a.resourceCount
    return a.name.localeCompare(b.name)
  })
  return matches.slice(0, 14)
})

watch(
  [searchQuery, dropdownOpen, candidates],
  ([q, open, list]) => {
    activeIndex.value = 0
    if (!open || !q.trim()) {
      emit('previewChange', new Set())
      return
    }
    emit('previewChange', new Set(list.map(item => item.id)))
  },
  { immediate: true }
)

useExpandingField({
  field: searchInputRef,
  controls: controlsRef,
  close: () => {
    dropdownOpen.value = false
    if (searchQuery.value.trim()) return
    searchOpen.value = false
  },
  onEscapeClose: () => {
    dropdownOpen.value = false
    if (searchQuery.value.trim()) {
      searchQuery.value = ''
      return
    }
    void nextTick(() => focusLitControl(searchButtonRef.value))
  }
})

function openSearch() {
  searchOpen.value = true
  dropdownOpen.value = true
  void nextTick(() => focusLitControl(searchInputRef.value))
}

function handleSearchInput(event: WebUiEvent<WebUiInput, 'input'>) {
  searchQuery.value = event.target.value
  dropdownOpen.value = true
}

function handleSearchFocus() {
  dropdownOpen.value = true
}

function handleKeydown(event: KeyboardEvent) {
  if (!dropdownOpen.value || candidates.value.length === 0) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    activeIndex.value = (activeIndex.value + 1) % candidates.value.length
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    activeIndex.value = (activeIndex.value - 1 + candidates.value.length) % candidates.value.length
  } else if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault()
    const picked = candidates.value[activeIndex.value]
    if (picked) selectCandidate(picked.id)
  }
}

function selectCandidate(tagId: string) {
  dropdownOpen.value = false
  emit('previewChange', new Set())
  emit('commitTag', tagId)
}

function closeDropdown(): boolean {
  if (!dropdownOpen.value && !searchOpen.value) return false
  if (dropdownOpen.value) {
    dropdownOpen.value = false
    return true
  }
  if (searchQuery.value) {
    searchQuery.value = ''
    return true
  }
  searchOpen.value = false
  return true
}

defineExpose({
  openSearch,
  closeDropdown,
  isDropdownOpen: () => dropdownOpen.value
})
</script>

<template>
  <div class="w-full">
    <div
      class="relative isolate flex items-center gap-4 px-8 py-3 mobile:px-3 mobile:pl-[calc(var(--wui-layout-mobile-toggle-left,8px)+44px)]"
    >
      <div data-window-drag aria-hidden="true" class="absolute inset-0 -z-10 select-none" />

      <web-ui-button-group aria-label="图谱历史操作">
        <web-ui-tooltip content="撤销" portal>
          <web-ui-button
            icon
            variant="glass"
            aria-label="撤销"
            data-testid="map-undo-btn"
            :disabled="!canUndo"
            @click="emit('undo')"
          >
            <web-ui-icon :icon="lucideUndo2" />
          </web-ui-button>
        </web-ui-tooltip>
        <web-ui-tooltip content="重做" portal>
          <web-ui-button
            icon
            variant="glass"
            aria-label="重做"
            data-testid="map-redo-btn"
            :disabled="!canRedo"
            @click="emit('redo')"
          >
            <web-ui-icon :icon="lucideRedo2" />
          </web-ui-button>
        </web-ui-tooltip>
      </web-ui-button-group>

      <div ref="controlsRef" class="relative ml-auto flex min-w-0 items-center gap-3">
        <web-ui-tooltip
          v-if="isolatedCount > 0 && !(searchOpen && mobile)"
          :content="isolatedVisible ? '隐藏孤立标签' : `显示 ${isolatedCount} 个孤立标签`"
          portal
        >
          <web-ui-button
            icon
            :variant="isolatedVisible ? 'glass' : 'primary'"
            :aria-label="isolatedVisible ? '隐藏孤立标签' : '显示孤立标签'"
            :aria-pressed="!isolatedVisible"
            data-testid="map-toggle-isolated-btn"
            @click="emit('toggleIsolated')"
          >
            <web-ui-icon :icon="lucideEye" />
          </web-ui-button>
        </web-ui-tooltip>

        <web-ui-button-group v-if="!(searchOpen && mobile)" aria-label="画布视图控制" data-testid="map-view-controls">
          <web-ui-tooltip content="缩小" portal>
            <web-ui-button
              icon
              variant="glass"
              aria-label="缩小"
              data-testid="map-zoom-out-btn"
              @click="emit('zoomOut')"
            >
              <web-ui-icon :icon="lucideMinus" />
            </web-ui-button>
          </web-ui-tooltip>
          <web-ui-tooltip content="放大" portal>
            <web-ui-button icon variant="glass" aria-label="放大" data-testid="map-zoom-in-btn" @click="emit('zoomIn')">
              <web-ui-icon :icon="lucidePlus" />
            </web-ui-button>
          </web-ui-tooltip>
          <web-ui-tooltip content="适应画布" portal>
            <web-ui-button
              icon
              variant="glass"
              aria-label="适应画布"
              data-testid="map-fit-view-btn"
              @click="emit('fitView')"
            >
              <web-ui-icon :icon="lucideListRestart" />
            </web-ui-button>
          </web-ui-tooltip>
        </web-ui-button-group>

        <web-ui-tooltip v-if="!searchOpen" content="搜索标签" portal>
          <web-ui-button
            ref="searchButtonRef"
            icon
            variant="glass"
            aria-label="搜索标签"
            data-testid="map-search-trigger"
            @click="openSearch"
          >
            <web-ui-icon :icon="lucideSearch" />
          </web-ui-button>
        </web-ui-tooltip>

        <web-ui-popover
          v-else
          ref="searchPopoverRef"
          trigger="none"
          placement="bottom-end"
          :open="dropdownOpen"
          class="map-search-popover"
        >
          <web-ui-input
            slot="trigger"
            ref="searchInputRef"
            :value="searchQuery"
            placeholder="搜索标签…"
            aria-label="搜索标签"
            autocomplete="off"
            clearable
            :clear-label="webUiClearLabel"
            class="w-60 min-w-0 max-w-full [--wui-input-width:100%]"
            data-testid="map-search-input"
            @input="handleSearchInput"
            @focus="handleSearchFocus"
            @keydown="handleKeydown"
          >
            <web-ui-icon slot="prefix" :icon="lucideSearch" />
          </web-ui-input>

          <div
            role="listbox"
            aria-label="标签搜索结果"
            aria-live="polite"
            data-testid="map-search-dropdown"
            class="map-search-results"
            @mousedown.prevent
          >
            <template v-if="candidates.length > 0">
              <button
                v-for="(item, idx) in candidates"
                :key="item.id"
                type="button"
                role="option"
                :aria-selected="idx === activeIndex"
                :data-testid="`map-search-option-${item.id}`"
                class="map-search-option flex w-full items-center justify-between gap-2 text-left text-xs transition-colors"
                :class="
                  idx === activeIndex
                    ? 'bg-[#1b1b20]/8 text-[#18181f] dark:bg-white/12 dark:text-white'
                    : 'text-[#3c3c46] hover:bg-[#1b1b20]/5 dark:text-neutral-200 dark:hover:bg-white/8'
                "
                @mouseenter="activeIndex = idx"
                @click="selectCandidate(item.id)"
              >
                <span class="flex min-w-0 items-center gap-2">
                  <span
                    class="inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium"
                    :class="tagClass(item.color)"
                  >
                    #
                  </span>
                  <span class="truncate font-medium">{{ item.name }}</span>
                </span>
                <span class="flex shrink-0 items-center gap-1.5 text-[11px] text-[#8a8a94] dark:text-neutral-400">
                  <span
                    v-if="item.isolated && !isolatedVisible"
                    class="rounded bg-[#1b1b20]/6 px-1.5 py-0.5 text-[10px] dark:bg-white/10"
                  >
                    已隐藏
                  </span>
                  <span class="tabular-nums">{{ item.resourceCount }}</span>
                </span>
              </button>
            </template>
            <div v-else class="map-search-empty">
              <web-ui-empty title="未找到匹配的标签" />
            </div>
          </div>
        </web-ui-popover>
      </div>
    </div>
  </div>
</template>
