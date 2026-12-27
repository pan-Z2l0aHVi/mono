<script setup lang="ts">
import { lucideChevronUp, lucideGalleryHorizontalEnd, lucideListFilter, lucideSearch } from '@greypan/icons/lucide'
import { octiconTrash16 } from '@greypan/icons/octicon'
import type { WebUiEvent, WebUiInput, WebUiSegmented, WebUiSelect } from '@greypan/web-ui'
import { computed, nextTick, ref } from 'vue'

import PageHistoryNav from '@/components/page-history-nav/index.vue'
import ResourceFilterPanel from '@/components/resource-filter-panel/index.vue'
import { focusLitControl } from '@/composables/use-editor-focus-restore'
import { useExpandingField } from '@/composables/use-expanding-field'
import { webUiClearLabel } from '@/i18n'
import type { GalleryCardSize, GalleryKindTab, GallerySortOption } from '@/stores/gallery'
import {
  countAdvancedFilters,
  type AiFilterState,
  type FilterOrigin,
  type IngestionOriginFilter,
  type SortDirection,
  type SourceType,
  type TagColor
} from '@/stores/library'

const props = withDefaults(
  defineProps<{
    selectedKind: GalleryKindTab
    searchQuery: string
    includeTags: string[]
    excludeTags: string[]
    untaggedOnly: boolean
    filterSource: SourceType | 'all'
    filterIngestionOrigin?: IngestionOriginFilter
    selectedFormats: string[]
    aiFilter?: AiFilterState | null
    useAiOrder?: boolean
    sort: GallerySortOption
    sortDirection: SortDirection
    cardSize: GalleryCardSize
    hasActiveFilter: boolean
    filterOpen: boolean
    searchOpen: boolean
    selectionMode: boolean
    selectedCount: number
    visibleCount: number
    allVisibleSelected: boolean
    mobile: boolean
    canGoBack: boolean
    canGoForward: boolean
    tagColors?: Record<string, TagColor>
    protectedTagNames?: Record<string, boolean>
    filterOrigin?: FilterOrigin
  }>(),
  {
    filterIngestionOrigin: 'all',
    aiFilter: null,
    useAiOrder: false,
    tagColors: () => ({}),
    protectedTagNames: () => ({}),
    filterOrigin: 'user'
  }
)

const emit = defineEmits<{
  'update:selectedKind': [kind: GalleryKindTab]
  'update:searchQuery': [value: string]
  toggleIncludeTag: [tag: string]
  toggleExcludeTag: [tag: string]
  'update:untaggedOnly': [value: boolean]
  'update:filterSource': [value: SourceType | 'all']
  'update:filterIngestionOrigin': [value: IngestionOriginFilter]
  toggleFormat: [format: string]
  clearAiFilter: []
  'update:sort': [value: GallerySortOption]
  'update:sortDirection': [value: SortDirection]
  'update:cardSize': [value: GalleryCardSize]
  'update:filterOpen': [value: boolean]
  'update:searchOpen': [value: boolean]
  openAdvancedFilter: []
  select: []
  selectAll: []
  deleteSelected: []
  reset: []
  back: []
  forward: []
}>()

const searchInputRef = ref<WebUiInput>()
const searchButtonRef = ref<HTMLElement>()
const controlsRef = ref<HTMLElement>()
const selectButtonRef = ref<HTMLElement>()
const confirmButtonRef = ref<HTMLElement>()

const advancedFilterCount = computed(() =>
  countAdvancedFilters({
    includeTags: props.includeTags,
    excludeTags: props.excludeTags,
    untaggedOnly: props.untaggedOnly,
    selectedFormats: props.selectedFormats,
    ingestionOrigin: props.filterIngestionOrigin
  })
)

// 画廊顶部媒体类型 segmented 独立于折叠筛选面板，不计入面板筛选高亮
const hasPanelFilter = computed(
  () => props.filterSource !== 'all' || advancedFilterCount.value > 0 || Boolean(props.aiFilter)
)

const kindOptions = computed<Array<{ value: GalleryKindTab; label: string }>>(() => [
  { value: 'all', label: '全部' },
  { value: 'image', label: '图像' },
  { value: 'video', label: '视频' },
  { value: 'audio', label: '音频' }
])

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

function handleCardSizeChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:cardSize', event.target.value as GalleryCardSize)
}
</script>

<template>
  <div class="wui-no-select w-full @container/gallery-toolbar">
    <!-- 主 Header 网格：通过 CSS 容器查询在单行三列与两行居中之间切换，零 ResizeObserver 与零重复 DOM -->
    <div
      class="gallery-toolbar-grid relative isolate grid items-center gap-x-4 gap-y-2 px-8 py-3 mobile:px-3"
      :data-search-open="searchOpen ? '' : undefined"
      :data-mobile="mobile ? '' : undefined"
    >
      <div data-window-drag aria-hidden="true" class="absolute inset-0 -z-10 select-none" />

      <div
        class="gallery-toolbar-left pointer-events-none [&>*]:pointer-events-auto flex items-center gap-2 shrink-0 min-w-0 mobile:hidden"
      >
        <PageHistoryNav
          :can-go-back="canGoBack"
          :can-go-forward="canGoForward"
          @back="emit('back')"
          @forward="emit('forward')"
        />
      </div>

      <div
        class="gallery-toolbar-center pointer-events-none [&>*]:pointer-events-auto flex items-center justify-center shrink-0 min-w-0"
      >
        <web-ui-segmented
          aria-label="媒体类型筛选"
          class="[--wui-color-surface:var(--wui-color-surface-glass)] [--wui-segmented-trigger-color-checked:var(--wui-color-accent)]"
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
        class="gallery-toolbar-right pointer-events-none [&>*]:pointer-events-auto flex min-w-0 gap-3 items-center justify-end mobile:pl-[calc(var(--wui-layout-mobile-toggle-left,8px)+44px)]"
      >
        <template v-if="!selectionMode">
          <web-ui-select
            v-if="!(searchOpen && mobile)"
            icon
            portal
            aria-label="卡片宽度"
            :value="cardSize"
            @change="handleCardSizeChange"
          >
            <web-ui-icon slot="trigger" :icon="lucideGalleryHorizontalEnd" />
            <web-ui-option value="small" label="小">小</web-ui-option>
            <web-ui-option value="medium" label="标准">标准</web-ui-option>
            <web-ui-option value="large" label="大">大</web-ui-option>
          </web-ui-select>

          <web-ui-button v-if="!(searchOpen && mobile)" ref="selectButtonRef" @click="handleSelectionToggle">
            选择
          </web-ui-button>

          <web-ui-badge
            v-if="!(searchOpen && mobile)"
            :count="filterOpen ? 0 : advancedFilterCount"
            placement="top-right"
            :aria-label="
              !filterOpen && advancedFilterCount > 0 ? `已应用 ${advancedFilterCount} 项高级筛选` : undefined
            "
          >
            <web-ui-tooltip content="筛选和排序" portal>
              <web-ui-button
                icon
                aria-label="筛选和排序"
                aria-controls="gallery-filter-panel"
                :aria-expanded="filterOpen"
                @click="emit('update:filterOpen', !filterOpen)"
              >
                <web-ui-icon
                  :class="hasPanelFilter ? '[--wui-icon-color:var(--wui-color-accent)]' : ''"
                  :icon="filterOpen ? lucideChevronUp : lucideListFilter"
                />
              </web-ui-button>
            </web-ui-tooltip>
          </web-ui-badge>

          <web-ui-tooltip v-if="!searchOpen" content="搜索" portal>
            <web-ui-button ref="searchButtonRef" icon aria-label="搜索" @click="emit('update:searchOpen', true)">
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
          placeholder="搜索媒体…"
          aria-label="搜索画廊资源"
          clearable
          .ariaClearLabel="webUiClearLabel()"
          :value="searchQuery"
          @input="handleSearchInput"
        >
          <web-ui-icon slot="prefix" :icon="lucideSearch" />
        </web-ui-input>
      </div>
    </div>

    <ResourceFilterPanel
      panel-id="gallery-filter-panel"
      scope="gallery"
      panel-aria-label="画廊筛选与排序栏"
      :filter-open="filterOpen"
      :selection-mode="selectionMode"
      :search-query="searchQuery"
      :filter-source="filterSource"
      :show-kind-filter="false"
      :show-availability-filter="false"
      :include-tags="includeTags"
      :exclude-tags="excludeTags"
      :untagged-only="untaggedOnly"
      :selected-formats="selectedFormats"
      :filter-ingestion-origin="filterIngestionOrigin"
      :ai-filter="aiFilter"
      :use-ai-order="useAiOrder"
      :visible-count="visibleCount"
      :filter-origin="filterOrigin"
      :tag-colors="tagColors"
      :protected-tag-names="protectedTagNames"
      :sort="sort"
      :sort-direction="sortDirection"
      :has-active-filter="hasActiveFilter"
      @update:search-query="emit('update:searchQuery', $event)"
      @update:filter-source="emit('update:filterSource', $event)"
      @update:untagged-only="emit('update:untaggedOnly', $event)"
      @update:filter-ingestion-origin="emit('update:filterIngestionOrigin', $event)"
      @toggle-include-tag="emit('toggleIncludeTag', $event)"
      @toggle-exclude-tag="emit('toggleExcludeTag', $event)"
      @toggle-format="emit('toggleFormat', $event)"
      @clear-ai-filter="emit('clearAiFilter')"
      @update:sort="emit('update:sort', $event)"
      @update:sort-direction="emit('update:sortDirection', $event)"
      @open-advanced-filter="emit('openAdvancedFilter')"
      @reset="emit('reset')"
    />
  </div>
</template>

<style scoped>
.gallery-toolbar-grid {
  grid-template-areas:
    'left right'
    'center center';
  grid-template-columns: auto minmax(0, 1fr);
}

.gallery-toolbar-left {
  grid-area: left;
}

.gallery-toolbar-center {
  grid-area: center;
  justify-self: center;
}

.gallery-toolbar-right {
  grid-area: right;
}

.gallery-toolbar-grid[data-mobile] {
  grid-template-areas:
    'right'
    'center';
  grid-template-columns: minmax(0, 1fr);
}

@container gallery-toolbar (min-width: 720px) {
  .gallery-toolbar-grid:not([data-mobile], [data-search-open]) {
    grid-template-areas: 'left center right';
    grid-template-columns: 1fr auto 1fr;
  }
}

@container gallery-toolbar (min-width: 1040px) {
  .gallery-toolbar-grid:not([data-mobile])[data-search-open] {
    grid-template-areas: 'left center right';
    grid-template-columns: 1fr auto 1fr;
  }
}
</style>
