<script setup lang="ts">
import type { WebUiCombobox, WebUiEvent, WebUiInput, WebUiSelect } from '@greypan/web-ui'
import {
  cooliconsBox,
  heroiconsBarsArrowDown16Solid,
  heroiconsBarsArrowUp16Solid,
  keylineIconsFilter,
  lucideChevronUp,
  lucideListFilter,
  lucideListRestart,
  lucidePlus,
  lucideRotateCwClock,
  lucideSearch,
  lucideTag,
  lucideUndo2,
  octiconTrash16,
  tablerClockPlus,
  tablerSortAscendingLetters,
  uixHashtagSearch
} from '@greypan/web-ui/icons'
import { computed, nextTick, ref } from 'vue'

import PageHistoryNav from '@/components/page-history-nav/index.vue'
import ResourceTag from '@/components/resource-tag/index.vue'
import TagPill from '@/components/tag-pill/index.vue'
import { focusLitControl } from '@/composables/use-editor-focus-restore'
import { useExpandingField } from '@/composables/use-expanding-field'
import { webUiClearLabel } from '@/i18n'
import type {
  AvailabilityFilter,
  FilterOrigin,
  ResourceKind,
  SortDirection,
  SortOption,
  SourceType,
  TagColor
} from '@/stores/library'

const props = withDefaults(
  defineProps<{
    searchQuery: string
    filterSource: SourceType | 'all'
    filterKind: ResourceKind | 'all'
    filterAvailability: AvailabilityFilter
    filterTags: string[]
    excludeTags?: string[]
    untaggedOnly?: boolean
    selectedFormats?: string[]
    filterOrigin?: FilterOrigin
    tagColors?: Record<string, TagColor>
    sort: SortOption
    sortDirection: SortDirection
    allTagNames: string[]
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
    filterOrigin: 'user',
    tagColors: () => ({})
  }
)

const emit = defineEmits<{
  'update:searchQuery': [value: string]
  'update:filterSource': [value: SourceType | 'all']
  'update:filterKind': [value: ResourceKind | 'all']
  'update:filterAvailability': [value: AvailabilityFilter]
  'update:filterTags': [value: string[]]
  'update:untaggedOnly': [value: boolean]
  toggleIncludeTag: [tag: string]
  toggleExcludeTag: [tag: string]
  toggleFormat: [format: string]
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

const advancedFilterCount = computed(
  () => props.filterTags.length + props.excludeTags.length + (props.untaggedOnly ? 1 : 0) + props.selectedFormats.length
)

const hasPanelFilter = computed(
  () =>
    props.filterSource !== 'all' ||
    props.filterKind !== 'all' ||
    props.filterAvailability !== 'all' ||
    advancedFilterCount.value > 0
)

const showActiveChipsRow = computed(() => props.hasActiveFilter || props.filterOrigin === 'mcp')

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

function handleSourceChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:filterSource', event.target.value as SourceType | 'all')
}

function handleKindChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:filterKind', event.target.value as ResourceKind | 'all')
}

function handleAvailabilityChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:filterAvailability', event.target.value as AvailabilityFilter)
}

function handleTagsChange(event: WebUiEvent<WebUiCombobox, 'change'>) {
  emit('update:filterTags', [...event.target.value])
}

function handleSortChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:sort', event.target.value as SortOption)
}

function handleSortDirectionChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:sortDirection', event.target.value as SortDirection)
}

function formatSourceLabel(value: SourceType): string {
  return value === 'file' ? '本地文件' : '网络链接'
}

function formatKindLabel(value: ResourceKind): string {
  switch (value) {
    case 'image':
      return '图像'
    case 'video':
      return '视频'
    case 'audio':
      return '音乐'
    case 'document':
      return '文档'
    case 'json':
      return '源码'
    case 'archive':
      return '压缩包'
    case 'web':
      return '网页'
    case 'file':
      return '文件'
    default:
      return '其他'
  }
}

function formatAvailabilityLabel(value: Exclude<AvailabilityFilter, 'all'>): string {
  return value === 'available' ? '正常' : '已失效'
}

const sortTriggerIcon = computed(() => {
  if (props.sort === 'name') return tablerSortAscendingLetters
  if (props.sort === 'tagName') return lucideTag
  if (props.sort === 'sizeBytes') return cooliconsBox
  if (props.sort === 'createdAt') return tablerClockPlus
  return lucideRotateCwClock
})

const filterLabelClass = 'flex items-center gap-1.5 text-(--wui-color-text-secondary)'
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
          <web-ui-tooltip v-if="!(searchOpen && mobile)" content="筛选和排序" portal>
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
          placeholder="搜索标题、标签、备注或路径"
          aria-label="搜索资源"
          class="min-w-0 w-60 [--wui-input-width:100%]"
          @input="handleSearchInput"
        >
          <web-ui-icon slot="prefix" :icon="lucideSearch" />
        </web-ui-input>
      </div>
    </div>

    <web-ui-collapse :open="filterOpen">
      <div
        id="library-filter-panel"
        slot="content"
        class="flex flex-wrap gap-3 items-center px-8 mobile:px-3 pb-2 text-sm text-(--wui-color-text-secondary)"
      >
        <label :class="filterLabelClass">
          <web-ui-select
            portal
            :value="filterSource"
            :disabled="selectionMode"
            class="[--wui-input-width:128px]"
            @change="handleSourceChange"
          >
            <web-ui-option value="all" label="全部来源">全部来源</web-ui-option>
            <web-ui-option value="file" label="本地文件">本地文件</web-ui-option>
            <web-ui-option value="url" label="网络链接">网络链接</web-ui-option>
          </web-ui-select>
        </label>

        <label :class="filterLabelClass">
          <web-ui-select
            portal
            :value="filterKind"
            :disabled="selectionMode"
            class="[--wui-input-width:128px]"
            @change="handleKindChange"
          >
            <web-ui-option value="all" label="全部类型">全部类型</web-ui-option>
            <web-ui-option value="image" label="图像">图像</web-ui-option>
            <web-ui-option value="video" label="视频">视频</web-ui-option>
            <web-ui-option value="audio" label="音乐">音乐</web-ui-option>
            <web-ui-option value="document" label="文档">文档</web-ui-option>
            <web-ui-option value="json" label="源码">源码</web-ui-option>
            <web-ui-option value="archive" label="压缩包">压缩包</web-ui-option>
            <web-ui-option value="web" label="网页">网页</web-ui-option>
            <web-ui-option value="file" label="文件">文件</web-ui-option>
            <web-ui-option value="unknown" label="其他">其他</web-ui-option>
          </web-ui-select>
        </label>

        <label :class="filterLabelClass">
          <web-ui-select
            portal
            :value="filterAvailability"
            :disabled="selectionMode"
            class="[--wui-input-width:128px]"
            @change="handleAvailabilityChange"
          >
            <web-ui-option value="all" label="全部状态">全部状态</web-ui-option>
            <web-ui-option value="available" label="正常">正常</web-ui-option>
            <web-ui-option value="unavailable" label="已失效">已失效</web-ui-option>
          </web-ui-select>
        </label>

        <label :class="[filterLabelClass, 'min-w-0 max-w-full']">
          <web-ui-combobox
            portal
            clearable
            trigger="click,focus"
            :disabled="selectionMode"
            .value="filterTags"
            .ariaLabels="{ clear: webUiClearLabel() }"
            placeholder="按标签筛选"
            aria-label="按标签筛选"
            class="min-w-[200px] max-w-[280px] [--wui-input-width:auto] [--wui-combobox-max-width:280px]"
            @change="handleTagsChange"
          >
            <web-ui-icon slot="prefix" :icon="uixHashtagSearch" />
            <web-ui-option v-for="tagName in allTagNames" :key="tagName" :value="tagName" :label="tagName">
              {{ tagName }}
            </web-ui-option>
          </web-ui-combobox>
        </label>

        <label :class="filterLabelClass">
          <web-ui-select
            portal
            :value="sort"
            icon
            aria-label="排序"
            class="[--wui-input-width:48px]"
            @change="handleSortChange"
          >
            <web-ui-icon slot="trigger" :icon="sortTriggerIcon" />
            <web-ui-option value="createdAt" label="导入时间">导入时间</web-ui-option>
            <web-ui-option value="updatedAt" label="更新时间">更新时间</web-ui-option>
            <web-ui-option value="name" label="名称">名称</web-ui-option>
            <web-ui-option value="tagName" label="标签">标签</web-ui-option>
            <web-ui-option value="sizeBytes" label="文件大小">文件大小</web-ui-option>
          </web-ui-select>
        </label>

        <label :class="filterLabelClass">
          <web-ui-select portal icon :value="sortDirection" aria-label="排序方向" @change="handleSortDirectionChange">
            <web-ui-icon
              slot="trigger"
              :icon="sortDirection === 'asc' ? heroiconsBarsArrowUp16Solid : heroiconsBarsArrowDown16Solid"
            />
            <web-ui-option value="desc" label="降序">降序</web-ui-option>
            <web-ui-option value="asc" label="升序">升序</web-ui-option>
          </web-ui-select>
        </label>

        <web-ui-button
          :disabled="selectionMode"
          :class="advancedFilterCount > 0 ? '[--wui-button-color:var(--wui-color-accent)]' : ''"
          data-library-advanced-filter-trigger
          @click="emit('openAdvancedFilter')"
        >
          <web-ui-icon
            slot="prefix"
            :icon="keylineIconsFilter"
            :class="advancedFilterCount > 0 ? '[--wui-icon-color:var(--wui-color-accent)]' : ''"
          />
          <span>高级筛选{{ advancedFilterCount > 0 ? ` (${advancedFilterCount})` : '' }}</span>
        </web-ui-button>
      </div>
    </web-ui-collapse>

    <div
      v-if="showActiveChipsRow"
      data-library-active-filters
      class="flex flex-wrap items-center gap-2 px-8 mobile:px-3 pb-2 text-sm text-(--wui-color-text-secondary)"
    >
      <TagPill v-if="filterOrigin === 'mcp'" data-mcp-filter-origin-chip label="由 Agent 应用" state="include" />

      <TagPill
        v-if="untaggedOnly"
        label="仅未打标"
        closable
        close-aria-label="移除仅未打标筛选"
        @close="emit('update:untaggedOnly', false)"
      />

      <ResourceTag
        v-for="tag in filterTags"
        :key="`inc-${tag}`"
        class="max-w-60"
        :name="tag"
        :color="tagColors[tag]"
        prefix="包含"
        prefix-tone="muted"
        closable
        @close="emit('toggleIncludeTag', tag)"
      />

      <ResourceTag
        v-for="tag in excludeTags"
        :key="`exc-${tag}`"
        class="max-w-60"
        :name="tag"
        :color="tagColors[tag]"
        prefix="排除"
        prefix-tone="muted"
        closable
        @close="emit('toggleExcludeTag', tag)"
      />

      <TagPill
        v-if="filterSource !== 'all'"
        prefix="来源"
        prefix-tone="muted"
        :label="formatSourceLabel(filterSource)"
        closable
        close-aria-label="移除来源筛选"
        @close="emit('update:filterSource', 'all')"
      />

      <TagPill
        v-if="filterKind !== 'all'"
        prefix="类型"
        prefix-tone="muted"
        :label="formatKindLabel(filterKind)"
        closable
        close-aria-label="移除类型筛选"
        @close="emit('update:filterKind', 'all')"
      />

      <TagPill
        v-if="filterAvailability !== 'all'"
        prefix="状态"
        prefix-tone="muted"
        :label="formatAvailabilityLabel(filterAvailability)"
        closable
        close-aria-label="移除状态筛选"
        @close="emit('update:filterAvailability', 'all')"
      />

      <TagPill
        v-for="fmt in selectedFormats"
        :key="`fmt-${fmt}`"
        class="max-w-40"
        :label="`.${fmt}`"
        :title="`.${fmt}`"
        mono
        closable
        :close-aria-label="`移除格式 .${fmt} 筛选`"
        @close="emit('toggleFormat', fmt)"
      />

      <TagPill
        v-if="searchQuery.trim()"
        class="max-w-60"
        prefix="关键词"
        prefix-tone="muted"
        :label="searchQuery.trim()"
        :title="`关键词: ${searchQuery.trim()}`"
        closable
        close-aria-label="移除关键词筛选"
        @close="emit('update:searchQuery', '')"
      />

      <web-ui-button
        v-if="hasActiveFilter"
        variant="ghost"
        :disabled="selectionMode"
        class="[--wui-button-color:var(--wui-color-text-secondary)]"
        @click="emit('reset')"
      >
        <web-ui-icon slot="prefix" :icon="lucideListRestart" />
        <span>重置筛选</span>
      </web-ui-button>
    </div>
  </div>
</template>
