<script setup lang="ts">
import { lucideChevronUp, lucideListFilter, lucidePlus, lucideSearch, lucideUndo2 } from '@greypan/icons/lucide'
import { octiconTrash16 } from '@greypan/icons/octicon'
import type { WebUiEvent, WebUiInput } from '@greypan/web-ui'
import { computed, nextTick, ref } from 'vue'

import PageHistoryNav from '@/components/page-history-nav/index.vue'
import ResourceFilterPanel from '@/components/resource-filter-panel/index.vue'
import { focusLitControl } from '@/composables/use-editor-focus-restore'
import { useExpandingField } from '@/composables/use-expanding-field'
import { webUiClearLabel } from '@/i18n'
import {
  countAdvancedFilters,
  type AiFilterState,
  type AvailabilityFilter,
  type FilterOrigin,
  type IngestionOriginFilter,
  type ResourceKind,
  type SortDirection,
  type SortOption,
  type SourceType,
  type TagColor
} from '@/stores/library'

const props = withDefaults(
  defineProps<{
    searchQuery: string
    filterSource: SourceType | 'all'
    filterKinds: ResourceKind[]
    filterAvailability: AvailabilityFilter
    filterTags: string[]
    excludeTags?: string[]
    untaggedOnly?: boolean
    selectedFormats?: string[]
    filterIngestionOrigin?: IngestionOriginFilter
    aiFilter?: AiFilterState | null
    useAiOrder?: boolean
    filterOrigin?: FilterOrigin
    tagColors?: Record<string, TagColor>
    protectedTagNames?: Record<string, boolean>
    sort: SortOption
    sortDirection: SortDirection
    hasActiveFilter: boolean
    filterOpen: boolean
    searchOpen: boolean
    selectionMode: boolean
    selectedCount: number
    /** 当前筛选后的可见条目数：没有可选项时全选/取消全选都无从谈起，button 必须禁用。 */
    visibleCount: number
    allVisibleSelected: boolean
    mobile: boolean
    canGoBack: boolean
    canGoForward: boolean
    canRestore: boolean
    unavailable?: boolean
  }>(),
  {
    excludeTags: () => [],
    untaggedOnly: false,
    selectedFormats: () => [],
    filterIngestionOrigin: 'all',
    aiFilter: null,
    useAiOrder: false,
    filterOrigin: 'user',
    tagColors: () => ({}),
    protectedTagNames: () => ({})
  }
)

const emit = defineEmits<{
  'update:searchQuery': [value: string]
  'update:filterSource': [value: SourceType | 'all']
  'update:filterKinds': [value: ResourceKind[]]
  'update:filterAvailability': [value: AvailabilityFilter]
  'update:untaggedOnly': [value: boolean]
  'update:filterIngestionOrigin': [value: IngestionOriginFilter]
  toggleIncludeTag: [tag: string]
  toggleExcludeTag: [tag: string]
  toggleFormat: [format: string]
  clearAiFilter: []
  'update:sort': [value: SortOption]
  'update:sortDirection': [value: SortDirection]
  'update:filterOpen': [value: boolean]
  'update:searchOpen': [value: boolean]
  openAdvancedFilter: []
  add: []
  select: []
  selectAll: []
  deleteSelected: []
  restore: []
  reset: []
  back: []
  forward: []
}>()

const searchInputRef = ref<WebUiInput>()
const searchButtonRef = ref<HTMLElement>()
const controlsRef = ref<HTMLElement>()
const selectButtonRef = ref<HTMLElement>()
const selectAllButtonRef = ref<HTMLElement>()
const confirmButtonRef = ref<HTMLElement>()

const advancedFilterCount = computed(() =>
  countAdvancedFilters({
    includeTags: props.filterTags,
    excludeTags: props.excludeTags,
    untaggedOnly: props.untaggedOnly,
    selectedFormats: props.selectedFormats,
    ingestionOrigin: props.filterIngestionOrigin
  })
)

const hasPanelFilter = computed(
  () =>
    props.filterSource !== 'all' ||
    props.filterKinds.length > 0 ||
    props.filterAvailability !== 'all' ||
    advancedFilterCount.value > 0 ||
    Boolean(props.aiFilter)
)

function focusButton(button: HTMLElement | undefined) {
  button?.shadowRoot?.querySelector<HTMLButtonElement>('button')?.focus()
}

function handleSelectionToggle() {
  const entering = !props.selectionMode
  emit('select')
  void nextTick(() =>
    focusButton(
      entering ? (props.visibleCount ? selectAllButtonRef.value : confirmButtonRef.value) : selectButtonRef.value
    )
  )
}

useExpandingField({
  field: searchInputRef,
  controls: controlsRef,
  close: () => {
    if (props.searchQuery) return
    emit('update:searchOpen', false)
  },
  onEscapeClose: () => {
    if (props.searchQuery) return
    void nextTick(() => focusLitControl(searchButtonRef.value))
  }
})

function handleSearchInput(event: WebUiEvent<WebUiInput, 'input'>) {
  emit('update:searchQuery', event.target.value)
}
</script>

<template>
  <div class="wui-no-select w-full">
    <div
      class="relative isolate flex gap-4 items-center px-8 py-3 mobile:px-3 mobile:pl-[calc(var(--wui-layout-mobile-toggle-left,8px)+44px)]"
    >
      <div data-window-drag aria-hidden="true" class="absolute inset-0 -z-10 select-none" />

      <PageHistoryNav
        class="mobile:hidden"
        :can-go-back="canGoBack"
        :can-go-forward="canGoForward"
        @back="emit('back')"
        @forward="emit('forward')"
      />

      <div ref="controlsRef" class="flex min-w-0 gap-3 items-center ml-auto">
        <template v-if="!selectionMode">
          <web-ui-tooltip v-if="!(searchOpen && mobile)" content="导入资源" portal>
            <web-ui-button icon variant="primary" aria-label="导入资源" :disabled="unavailable" @click="emit('add')">
              <web-ui-icon :icon="lucidePlus" />
            </web-ui-button>
          </web-ui-tooltip>
          <web-ui-button
            v-if="!(searchOpen && mobile)"
            ref="selectButtonRef"
            :disabled="unavailable"
            @click="handleSelectionToggle"
            >选择</web-ui-button
          >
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
                aria-controls="library-filter-panel"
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
          <web-ui-button ref="selectAllButtonRef" :disabled="visibleCount === 0" @click="emit('selectAll')">
            {{ allVisibleSelected ? '取消全选' : '全选' }}
          </web-ui-button>
          <web-ui-button-group aria-label="批量操作">
            <web-ui-tooltip portal>
              <span slot="content" class="text-(--wui-color-danger)">删除</span>
              <web-ui-button icon aria-label="删除" :disabled="selectedCount === 0" @click="emit('deleteSelected')">
                <web-ui-icon class="[--wui-icon-color:var(--wui-color-danger)]" :icon="octiconTrash16" />
              </web-ui-button>
            </web-ui-tooltip>
            <web-ui-tooltip content="找回" portal>
              <web-ui-button icon aria-label="找回" :disabled="!canRestore" @click="emit('restore')">
                <web-ui-icon :icon="lucideUndo2" />
              </web-ui-button>
            </web-ui-tooltip>
          </web-ui-button-group>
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
          :value="searchQuery"
          clearable
          .ariaClearLabel="webUiClearLabel()"
          placeholder="搜索资源…"
          aria-label="搜索资源"
          class="min-w-0 w-60 [--wui-input-width:100%]"
          @input="handleSearchInput"
        >
          <web-ui-icon slot="prefix" :icon="lucideSearch" />
        </web-ui-input>
      </div>
    </div>

    <ResourceFilterPanel
      panel-id="library-filter-panel"
      scope="library"
      :filter-open="filterOpen"
      :selection-mode="selectionMode"
      :search-query="searchQuery"
      :filter-source="filterSource"
      show-kind-filter
      :filter-kinds="filterKinds"
      show-availability-filter
      :filter-availability="filterAvailability"
      :include-tags="filterTags"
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
      @update:filter-kinds="emit('update:filterKinds', $event)"
      @update:filter-availability="emit('update:filterAvailability', $event)"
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
