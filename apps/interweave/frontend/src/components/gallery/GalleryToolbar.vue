<script setup lang="ts">
import type { WebUiEvent, WebUiInput, WebUiSegmented, WebUiSelect } from '@greypan/web-ui'
import {
  cooliconsBox,
  heroiconsBarsArrowDown16Solid,
  heroiconsBarsArrowUp16Solid,
  keylineIconsFilter,
  lucideChevronLeft,
  lucideChevronRight,
  lucideLayoutGrid,
  lucideListRestart,
  lucideRotateCwClock,
  lucideSearch,
  octiconTrash16,
  tablerClockPlus,
  tablerSortAscendingLetters
} from '@greypan/web-ui/icons'
import { useElementSize } from '@vueuse/core'
import { computed, nextTick, ref } from 'vue'

import { focusLitControl } from '@/composables/useEditorFocusRestore'
import { useExpandingField } from '@/composables/useExpandingField'
import { webUiClearLabel } from '@/i18n'
import type { GalleryCardSize, GalleryKindTab, GallerySortOption } from '@/stores/gallery'
import type { SortDirection, SourceType } from '@/stores/library'

const props = defineProps<{
  selectedKind: GalleryKindTab
  searchQuery: string
  includeTags: string[]
  excludeTags: string[]
  untaggedOnly: boolean
  filterSource: SourceType | 'all'
  selectedFormats: string[]
  sort: GallerySortOption
  sortDirection: SortDirection
  cardSize: GalleryCardSize
  hasActiveFilter: boolean
  searchOpen: boolean
  selectionMode: boolean
  selectedCount: number
  visibleCount: number
  allVisibleSelected: boolean
  mobile: boolean
  canGoBack: boolean
  canGoForward: boolean
}>()

const emit = defineEmits<{
  'update:selectedKind': [kind: GalleryKindTab]
  'update:searchQuery': [value: string]
  toggleIncludeTag: [tag: string]
  toggleExcludeTag: [tag: string]
  'update:untaggedOnly': [value: boolean]
  'update:filterSource': [value: SourceType | 'all']
  toggleFormat: [format: string]
  'update:sort': [value: GallerySortOption]
  'update:sortDirection': [value: SortDirection]
  'update:cardSize': [value: GalleryCardSize]
  'update:searchOpen': [value: boolean]
  openAdvancedFilter: []
  select: []
  selectAll: []
  deleteSelected: []
  reset: []
  back: []
  forward: []
}>()

const toolbarRef = ref<HTMLElement>()
const searchInputRef = ref<WebUiInput>()
const searchButtonRef = ref<HTMLElement>()
const controlsRef = ref<HTMLElement>()
const selectButtonRef = ref<HTMLElement>()
const confirmButtonRef = ref<HTMLElement>()

// 按 header 自身宽度决定分段控制器是否独占一行，避免桌面端侧边栏展开时与右侧工具簇重叠
const HEADER_SEGMENTED_STACK_WIDTH = 720
const HEADER_SEGMENTED_STACK_SEARCH_WIDTH = 1040
const { width: toolbarWidth } = useElementSize(toolbarRef)
const stackSegmented = computed(() => {
  if (props.mobile) return true
  const width = toolbarWidth.value
  if (width <= 0) return false
  const threshold = props.searchOpen ? HEADER_SEGMENTED_STACK_SEARCH_WIDTH : HEADER_SEGMENTED_STACK_WIDTH
  return width < threshold
})

const advancedFilterCount = computed(
  () =>
    props.includeTags.length + props.excludeTags.length + (props.untaggedOnly ? 1 : 0) + props.selectedFormats.length
)

const kindOptions: Array<{ value: GalleryKindTab; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'image', label: '图像' },
  { value: 'video', label: '视频' },
  { value: 'audio', label: '音频' }
]

const sortOptions: Array<{ value: GallerySortOption; label: string }> = [
  { value: 'createdAt', label: '导入时间' },
  { value: 'updatedAt', label: '更新时间' },
  { value: 'name', label: '名称' },
  { value: 'sizeBytes', label: '文件大小' }
]

const sortTriggerIcon = computed(() => {
  if (props.sort === 'name') return tablerSortAscendingLetters
  if (props.sort === 'sizeBytes') return cooliconsBox
  if (props.sort === 'createdAt') return tablerClockPlus
  return lucideRotateCwClock
})

function handleSelectionToggle() {
  const entering = !props.selectionMode
  emit('select')
  void nextTick(() => {
    focusLitControl(entering ? confirmButtonRef.value : selectButtonRef.value)
  })
}

useExpandingField({
  field: searchInputRef,
  controls: controlsRef,
  close: () => {
    if (props.searchQuery.trim()) return
    emit('update:searchOpen', false)
  },
  onEscapeClose: () => {
    if (props.searchQuery.trim()) return
    void nextTick(() => focusLitControl(searchButtonRef.value))
  }
})

function handleKindChange(event: WebUiEvent<WebUiSegmented, 'change'>) {
  emit('update:selectedKind', event.target.value as GalleryKindTab)
}

function handleSearchInput(event: WebUiEvent<WebUiInput, 'input'>) {
  emit('update:searchQuery', event.target.value)
}

function handleSortChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:sort', event.target.value as GallerySortOption)
}

function handleSortDirectionChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:sortDirection', event.target.value as SortDirection)
}

function handleSourceChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:filterSource', event.target.value as SourceType | 'all')
}

function handleCardSizeChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:cardSize', event.target.value as GalleryCardSize)
}

function formatSourceLabel(value: SourceType) {
  return value === 'file' ? '本地文件' : '网络链接'
}
</script>

<template>
  <div ref="toolbarRef" class="w-full">
    <!-- 主 Header 行：桌面端左侧导航 + 中间居中分段控制器 + 右侧工具簇；移动端仅保留右侧工具簇 -->
    <div
      class="relative isolate flex gap-3 items-center px-8 py-3 mobile:px-3 mobile:pl-[calc(var(--wui-layout-mobile-toggle-left,8px)+44px)]"
    >
      <div data-window-drag aria-hidden="true" class="absolute inset-0 -z-10 select-none" />

      <div
        v-if="!mobile"
        class="pointer-events-none [&>*]:pointer-events-auto flex items-center gap-2 shrink-0 flex-1 min-w-0"
      >
        <web-ui-button-group aria-label="页面导航">
          <web-ui-button icon variant="glass" aria-label="后退" :disabled="!canGoBack" @click="emit('back')">
            <web-ui-icon :icon="lucideChevronLeft" />
          </web-ui-button>
          <web-ui-button icon variant="glass" aria-label="前进" :disabled="!canGoForward" @click="emit('forward')">
            <web-ui-icon :icon="lucideChevronRight" />
          </web-ui-button>
        </web-ui-button-group>
      </div>

      <div
        v-if="!stackSegmented"
        class="pointer-events-none [&>*]:pointer-events-auto flex items-center justify-center shrink-0 min-w-0"
      >
        <web-ui-segmented
          variant="inset"
          aria-label="媒体类型筛选"
          class="[--wui-color-surface:var(--wui-color-surface-glass)]"
          :value="selectedKind"
          :disabled="selectionMode"
          @change="handleKindChange"
        >
          <web-ui-segmented-trigger v-for="tab in kindOptions" :key="tab.value" :value="tab.value">
            {{ tab.label }}
          </web-ui-segmented-trigger>
        </web-ui-segmented>
      </div>

      <div
        ref="controlsRef"
        class="pointer-events-none [&>*]:pointer-events-auto flex min-w-0 gap-2.5 items-center justify-end flex-1"
      >
        <template v-if="!selectionMode">
          <web-ui-button v-if="!(searchOpen && mobile)" ref="selectButtonRef" @click="handleSelectionToggle">
            选择
          </web-ui-button>

          <web-ui-select
            v-if="!(searchOpen && mobile)"
            icon
            variant="glass"
            portal
            aria-label="卡片宽度"
            :value="cardSize"
            @change="handleCardSizeChange"
          >
            <web-ui-icon slot="trigger" :icon="lucideLayoutGrid" />
            <web-ui-option value="small" label="小">小</web-ui-option>
            <web-ui-option value="medium" label="标准">标准</web-ui-option>
            <web-ui-option value="large" label="大">大</web-ui-option>
          </web-ui-select>

          <web-ui-tooltip v-if="!searchOpen" content="搜索" portal>
            <web-ui-button
              ref="searchButtonRef"
              icon
              variant="glass"
              aria-label="搜索"
              @click="emit('update:searchOpen', true)"
            >
              <web-ui-icon :icon="lucideSearch" />
            </web-ui-button>
          </web-ui-tooltip>
        </template>

        <template v-else>
          <web-ui-button :disabled="visibleCount === 0" @click="emit('selectAll')">
            {{ allVisibleSelected ? '取消全选' : '全选' }}
          </web-ui-button>
          <web-ui-tooltip portal>
            <span slot="content" class="text-(--wui-color-danger)">删除</span>
            <web-ui-button icon aria-label="删除" :disabled="selectedCount === 0" @click="emit('deleteSelected')">
              <web-ui-icon class="[--wui-icon-color:var(--wui-color-danger)]" :icon="octiconTrash16" />
            </web-ui-button>
          </web-ui-tooltip>
          <web-ui-tooltip content="完成选择" portal>
            <web-ui-button
              ref="confirmButtonRef"
              icon
              variant="primary"
              aria-label="完成选择"
              @click="handleSelectionToggle"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  fill-rule="evenodd"
                  d="M18.381 5.354a.75.75 0 0 1 .265 1.027l-7.087 12a.75.75 0 0 1-1.164.16L5.48 13.838a.75.75 0 0 1 1.038-1.084l4.23 4.051L17.353 5.62a.75.75 0 0 1 1.027-.265"
                  clip-rule="evenodd"
                />
              </svg>
            </web-ui-button>
          </web-ui-tooltip>
        </template>

        <web-ui-input
          v-if="searchOpen && (!selectionMode || searchQuery)"
          ref="searchInputRef"
          class="min-w-0 w-56 mobile:w-44 [--wui-input-width:100%]"
          placeholder="搜索标题、标签、备注或路径"
          aria-label="搜索相册资源"
          clearable
          :aria-clear-label="webUiClearLabel()"
          :value="searchQuery"
          @input="handleSearchInput"
        >
          <web-ui-icon slot="prefix" :icon="lucideSearch" />
        </web-ui-input>
      </div>
    </div>

    <!-- 窄 header 或移动端时分段控制器独占一行，避免与右上角工具簇重叠 -->
    <div v-if="stackSegmented" class="relative isolate flex justify-center px-8 mobile:px-3 pb-2">
      <div data-window-drag aria-hidden="true" class="absolute inset-0 -z-10 select-none" />
      <web-ui-segmented
        variant="inset"
        aria-label="媒体类型筛选"
        class="[--wui-color-surface:var(--wui-color-surface-glass)]"
        :value="selectedKind"
        :disabled="selectionMode"
        @change="handleKindChange"
      >
        <web-ui-segmented-trigger v-for="tab in kindOptions" :key="tab.value" :value="tab.value">
          {{ tab.label }}
        </web-ui-segmented-trigger>
      </web-ui-segmented>
    </div>

    <!-- 常驻紧凑单行筛选栏（排序交互对齐资源库 icon select） -->
    <div
      id="gallery-filter-panel"
      aria-label="相册筛选与排序栏"
      class="relative isolate flex flex-wrap items-center gap-2.5 px-8 mobile:px-3 pb-2 text-sm text-(--wui-color-text-secondary)"
    >
      <div data-window-drag aria-hidden="true" class="absolute inset-0 -z-10 select-none" />
      <web-ui-select
        portal
        :value="filterSource"
        :disabled="selectionMode"
        class="[--wui-input-width:132px]"
        aria-label="按来源筛选"
        @change="handleSourceChange"
      >
        <web-ui-option value="all" label="全部来源">全部来源</web-ui-option>
        <web-ui-option value="file" label="本地文件">本地文件</web-ui-option>
        <web-ui-option value="url" label="网络链接">网络链接</web-ui-option>
      </web-ui-select>

      <web-ui-select
        portal
        icon
        :value="sort"
        :disabled="selectionMode"
        aria-label="排序"
        class="[--wui-input-width:48px]"
        @change="handleSortChange"
      >
        <web-ui-icon slot="trigger" :icon="sortTriggerIcon" />
        <web-ui-option v-for="opt in sortOptions" :key="opt.value" :value="opt.value" :label="opt.label">
          {{ opt.label }}
        </web-ui-option>
      </web-ui-select>

      <web-ui-select
        portal
        icon
        :value="sortDirection"
        :disabled="selectionMode"
        aria-label="排序方向"
        @change="handleSortDirectionChange"
      >
        <web-ui-icon
          slot="trigger"
          :icon="sortDirection === 'asc' ? heroiconsBarsArrowUp16Solid : heroiconsBarsArrowDown16Solid"
        />
        <web-ui-option value="desc" label="降序">降序</web-ui-option>
        <web-ui-option value="asc" label="升序">升序</web-ui-option>
      </web-ui-select>

      <!-- 高级筛选抽屉入口 -->
      <web-ui-button
        :disabled="selectionMode"
        variant="glass"
        data-gallery-advanced-filter-trigger
        @click="emit('openAdvancedFilter')"
      >
        <web-ui-icon
          slot="prefix"
          :icon="keylineIconsFilter"
          :class="advancedFilterCount > 0 ? '[--wui-icon-color:var(--wui-color-accent)]' : ''"
        />
        <span>高级筛选{{ advancedFilterCount > 0 ? ` (${advancedFilterCount})` : '' }}</span>
      </web-ui-button>

      <!-- 已激活非类型筛选条件 Chip -->
      <template v-if="hasActiveFilter">
        <button
          v-if="untaggedOnly"
          type="button"
          class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs bg-(--wui-color-surface-control) text-(--wui-color-text) hover:opacity-80 cursor-pointer border-0"
          @click="emit('update:untaggedOnly', false)"
        >
          <span>仅未打标</span>
          <span aria-hidden="true">×</span>
        </button>

        <button
          v-for="tag in includeTags"
          :key="`inc-${tag}`"
          type="button"
          class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs bg-[color-mix(in_srgb,var(--wui-color-accent)_16%,transparent)] text-(--wui-color-text) hover:opacity-80 cursor-pointer border-0"
          @click="emit('toggleIncludeTag', tag)"
        >
          <span>包含 #{{ tag }}</span>
          <span aria-hidden="true">×</span>
        </button>

        <button
          v-for="tag in excludeTags"
          :key="`exc-${tag}`"
          type="button"
          class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs bg-[color-mix(in_srgb,var(--wui-color-danger)_16%,transparent)] text-(--wui-color-text) hover:opacity-80 cursor-pointer border-0"
          @click="emit('toggleExcludeTag', tag)"
        >
          <span>排除 #{{ tag }}</span>
          <span aria-hidden="true">×</span>
        </button>

        <button
          v-if="filterSource !== 'all'"
          type="button"
          class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs bg-(--wui-color-surface-control) text-(--wui-color-text) hover:opacity-80 cursor-pointer border-0"
          @click="emit('update:filterSource', 'all')"
        >
          <span>来源: {{ formatSourceLabel(filterSource) }}</span>
          <span aria-hidden="true">×</span>
        </button>

        <button
          v-for="fmt in selectedFormats"
          :key="`fmt-${fmt}`"
          type="button"
          class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs uppercase bg-(--wui-color-surface-control) text-(--wui-color-text) hover:opacity-80 cursor-pointer border-0"
          @click="emit('toggleFormat', fmt)"
        >
          <span>.{{ fmt }}</span>
          <span aria-hidden="true">×</span>
        </button>

        <button
          v-if="searchQuery.trim()"
          type="button"
          class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs bg-(--wui-color-surface-control) text-(--wui-color-text) hover:opacity-80 cursor-pointer border-0"
          @click="emit('update:searchQuery', '')"
        >
          <span>关键词: {{ searchQuery.trim() }}</span>
          <span aria-hidden="true">×</span>
        </button>

        <button
          type="button"
          class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs text-(--wui-color-text-secondary) hover:text-(--wui-color-text) cursor-pointer bg-transparent border-0"
          @click="emit('reset')"
        >
          <web-ui-icon :icon="lucideListRestart" :size="12" />
          <span>清空筛选</span>
        </button>
      </template>
    </div>
  </div>
</template>
