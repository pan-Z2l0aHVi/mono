<script setup lang="ts">
import {
  cooliconsBox,
  heroiconsBarsArrowDown16Solid,
  heroiconsBarsArrowUp16Solid,
  keylineIconsFilter,
  lucideListRestart,
  lucideRotateCwClock,
  lucideTag,
  tablerClockPlus,
  tablerSortAscendingLetters
} from '@greypan/icons'
import type { WebUiEvent, WebUiMultiSelect, WebUiSelect } from '@greypan/web-ui'
import { computed } from 'vue'

import ResourceTag from '@/components/resource-tag/index.vue'
import TagPill from '@/components/tag-pill/index.vue'
import { webUiTokenSelectionAriaLabels } from '@/i18n'
import {
  countAdvancedFilters,
  type AiFilterState,
  type AvailabilityFilter,
  type FilterOrigin,
  type ResourceKind,
  type SortDirection,
  type SortOption,
  type SourceType,
  type TagColor
} from '@/stores/library'

import { ResourceKind as ResourceDTOKind } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

const props = withDefaults(
  defineProps<{
    panelId: string
    scope: 'library' | 'gallery'
    panelAriaLabel?: string
    filterOpen: boolean
    selectionMode: boolean
    searchQuery: string
    filterSource: SourceType | 'all'
    showKindFilter?: boolean
    filterKinds?: ResourceKind[]
    showAvailabilityFilter?: boolean
    filterAvailability?: AvailabilityFilter
    includeTags: string[]
    excludeTags: string[]
    untaggedOnly: boolean
    selectedFormats: string[]
    aiFilter?: AiFilterState | null
    useAiOrder?: boolean
    visibleCount?: number
    filterOrigin?: FilterOrigin
    tagColors?: Record<string, TagColor>
    sort: SortOption
    sortDirection: SortDirection
    hasActiveFilter: boolean
  }>(),
  {
    panelAriaLabel: undefined,
    showKindFilter: false,
    filterKinds: () => [],
    showAvailabilityFilter: false,
    filterAvailability: 'all',
    aiFilter: null,
    useAiOrder: false,
    visibleCount: undefined,
    filterOrigin: 'user',
    tagColors: () => ({})
  }
)

const emit = defineEmits<{
  'update:searchQuery': [value: string]
  'update:filterSource': [value: SourceType | 'all']
  'update:filterKinds': [value: ResourceKind[]]
  'update:filterAvailability': [value: AvailabilityFilter]
  'update:untaggedOnly': [value: boolean]
  toggleIncludeTag: [tag: string]
  toggleExcludeTag: [tag: string]
  toggleFormat: [format: string]
  clearAiFilter: []
  'update:sort': [value: SortOption]
  'update:sortDirection': [value: SortDirection]
  openAdvancedFilter: []
  reset: []
}>()

const RESOURCE_KIND_OPTIONS = computed<Array<{ value: ResourceKind; label: string }>>(() => [
  { value: ResourceDTOKind.ResourceKindImage, label: '图像' },
  { value: ResourceDTOKind.ResourceKindVideo, label: '视频' },
  { value: ResourceDTOKind.ResourceKindAudio, label: '音乐' },
  { value: ResourceDTOKind.ResourceKindDocument, label: '文档' },
  { value: ResourceDTOKind.ResourceKindJSON, label: '源码' },
  { value: ResourceDTOKind.ResourceKindArchive, label: '压缩包' },
  { value: ResourceDTOKind.ResourceKindWeb, label: '网页' },
  { value: ResourceDTOKind.ResourceKindFile, label: '文件' },
  { value: 'unknown', label: '其他' }
])

const kindLabelMap = computed(() => {
  const map = new Map<ResourceKind, string>()
  for (const item of RESOURCE_KIND_OPTIONS.value) map.set(item.value, item.label)
  return map
})

const advancedFilterCount = computed(() =>
  countAdvancedFilters({
    includeTags: props.includeTags,
    excludeTags: props.excludeTags,
    untaggedOnly: props.untaggedOnly,
    selectedFormats: props.selectedFormats
  })
)

const showAiChipsRow = computed(() => Boolean(props.aiFilter) || props.filterOrigin === 'mcp')

const showPanelFilterChips = computed(
  () =>
    props.untaggedOnly ||
    props.includeTags.length > 0 ||
    props.excludeTags.length > 0 ||
    props.filterSource !== 'all' ||
    (props.showKindFilter && props.filterKinds.length > 0) ||
    (props.showAvailabilityFilter && props.filterAvailability !== 'all') ||
    props.selectedFormats.length > 0 ||
    Boolean(props.searchQuery.trim())
)

const aiFilterTooltip = computed(() => {
  if (!props.aiFilter) return ''
  const title = props.aiFilter.label ? `AI 筛选：${props.aiFilter.label}` : 'AI 筛选'
  return props.aiFilter.description ? `${title}\n${props.aiFilter.description}` : title
})

const sortTriggerIcon = computed(() => {
  if (props.sort === 'name') return tablerSortAscendingLetters
  if (props.sort === 'tagName') return lucideTag
  if (props.sort === 'sizeBytes') return cooliconsBox
  if (props.sort === 'createdAt') return tablerClockPlus
  return lucideRotateCwClock
})

function formatSourceLabel(value: SourceType): string {
  return value === 'file' ? '本地文件' : '网络链接'
}

function formatKindLabel(value: ResourceKind): string {
  return kindLabelMap.value.get(value) ?? '其他'
}

function formatAvailabilityLabel(value: Exclude<AvailabilityFilter, 'all'>): string {
  return value === 'available' ? '正常' : '已失效'
}

function handleSourceChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:filterSource', event.target.value as SourceType | 'all')
}

function handleKindsChange(event: WebUiEvent<WebUiMultiSelect, 'change'>) {
  const target = (event.target ?? event.currentTarget) as WebUiMultiSelect
  emit('update:filterKinds', [...target.value] as ResourceKind[])
}

function removeKind(kind: ResourceKind) {
  emit(
    'update:filterKinds',
    props.filterKinds.filter(item => item !== kind)
  )
}

function handleAvailabilityChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:filterAvailability', event.target.value as AvailabilityFilter)
}

function handleSortChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  const value = event.target.value
  if (!value) return
  emit('update:sort', value as SortOption)
}

function handleSortDirectionChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  const value = event.target.value
  if (!value) return
  emit('update:sortDirection', value as SortDirection)
}

const filterLabelClass = 'flex items-center gap-1.5 text-(--wui-color-text-secondary)'
</script>

<template>
  <web-ui-collapse :open="filterOpen">
    <div :id="panelId" slot="content" :aria-label="panelAriaLabel" class="px-8 mobile:px-3 pb-2">
      <div class="flex flex-wrap gap-3 items-center text-sm text-(--wui-color-text-secondary)">
        <label v-if="showKindFilter" :class="[filterLabelClass, 'min-w-0 max-w-full']">
          <web-ui-multi-select
            portal
            clearable
            placeholder="全部类型"
            aria-label="资源类型"
            :disabled="selectionMode"
            :max-tags="2"
            .value="filterKinds"
            .ariaLabels="webUiTokenSelectionAriaLabels()"
            class="min-w-40 max-w-70 [--wui-input-width:auto] [--wui-multi-select-max-width:280px] [--wui-color-text-placeholder:var(--wui-color-text)]"
            @change="handleKindsChange"
          >
            <web-ui-option v-for="opt in RESOURCE_KIND_OPTIONS" :key="opt.value" :value="opt.value" :label="opt.label">
              {{ opt.label }}
            </web-ui-option>
          </web-ui-multi-select>
        </label>

        <label v-if="showAvailabilityFilter" :class="filterLabelClass">
          <web-ui-select
            portal
            :value="filterAvailability"
            :disabled="selectionMode"
            aria-label="按状态筛选"
            class="[--wui-input-width:128px]"
            @change="handleAvailabilityChange"
          >
            <web-ui-option value="all" label="全部状态">全部状态</web-ui-option>
            <web-ui-option value="available" label="正常">正常</web-ui-option>
            <web-ui-option value="unavailable" label="已失效">已失效</web-ui-option>
          </web-ui-select>
        </label>

        <label :class="filterLabelClass">
          <web-ui-select
            portal
            :value="filterSource"
            :disabled="selectionMode"
            aria-label="按来源筛选"
            class="[--wui-input-width:128px]"
            @change="handleSourceChange"
          >
            <web-ui-option value="all" label="全部来源">全部来源</web-ui-option>
            <web-ui-option value="file" label="本地文件">本地文件</web-ui-option>
            <web-ui-option value="url" label="网络链接">网络链接</web-ui-option>
          </web-ui-select>
        </label>

        <web-ui-badge
          :count="advancedFilterCount"
          placement="top-right"
          :aria-label="advancedFilterCount > 0 ? `已应用 ${advancedFilterCount} 项高级筛选` : undefined"
        >
          <web-ui-button
            :disabled="selectionMode"
            :aria-label="advancedFilterCount > 0 ? `高级筛选，已应用 ${advancedFilterCount} 项` : undefined"
            :data-library-advanced-filter-trigger="scope === 'library' ? '' : undefined"
            :data-gallery-advanced-filter-trigger="scope === 'gallery' ? '' : undefined"
            @click="emit('openAdvancedFilter')"
          >
            <web-ui-icon slot="prefix" :icon="keylineIconsFilter" />
            <span>高级筛选</span>
          </web-ui-button>
        </web-ui-badge>

        <label :class="filterLabelClass">
          <web-ui-select
            portal
            :value="useAiOrder ? '' : sort"
            :disabled="scope === 'gallery' ? selectionMode : undefined"
            icon
            aria-label="排序"
            :class="['[--wui-input-width:48px]', useAiOrder ? 'opacity-65' : '']"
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
          <web-ui-select
            portal
            icon
            :value="useAiOrder ? '' : sortDirection"
            :disabled="scope === 'gallery' ? selectionMode : undefined"
            aria-label="排序方向"
            :class="useAiOrder ? 'opacity-65' : ''"
            @change="handleSortDirectionChange"
          >
            <web-ui-icon
              slot="trigger"
              :icon="sortDirection === 'asc' ? heroiconsBarsArrowUp16Solid : heroiconsBarsArrowDown16Solid"
            />
            <web-ui-option value="desc" label="降序">降序</web-ui-option>
            <web-ui-option value="asc" label="升序">升序</web-ui-option>
          </web-ui-select>
        </label>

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

      <div
        v-if="showPanelFilterChips"
        :data-library-active-filters="scope === 'library' ? '' : undefined"
        :data-gallery-active-filters="scope === 'gallery' ? '' : undefined"
        class="flex flex-wrap items-center gap-2 pt-3 text-sm text-(--wui-color-text-secondary)"
      >
        <TagPill
          v-if="untaggedOnly"
          label="无标签"
          :disabled="selectionMode"
          closable
          close-aria-label="移除无标签筛选"
          @close="emit('update:untaggedOnly', false)"
        />

        <ResourceTag
          v-for="tag in includeTags"
          :key="`inc-${tag}`"
          class="max-w-60"
          :name="tag"
          :color="tagColors[tag]"
          prefix="包含"
          prefix-tone="muted"
          :disabled="selectionMode"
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
          :disabled="selectionMode"
          closable
          @close="emit('toggleExcludeTag', tag)"
        />

        <TagPill
          v-if="filterSource !== 'all'"
          :label="formatSourceLabel(filterSource)"
          :disabled="selectionMode"
          closable
          close-aria-label="移除来源筛选"
          @close="emit('update:filterSource', 'all')"
        />

        <template v-if="showKindFilter">
          <TagPill
            v-for="kind in filterKinds"
            :key="`kind-${kind}`"
            :label="formatKindLabel(kind)"
            :disabled="selectionMode"
            closable
            :close-aria-label="`移除类型 ${formatKindLabel(kind)} 筛选`"
            @close="removeKind(kind)"
          />
        </template>

        <TagPill
          v-if="showAvailabilityFilter && filterAvailability !== 'all'"
          :label="formatAvailabilityLabel(filterAvailability)"
          :disabled="selectionMode"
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
          :disabled="selectionMode"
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
          :disabled="selectionMode"
          closable
          close-aria-label="移除关键词筛选"
          @close="emit('update:searchQuery', '')"
        />
      </div>
    </div>
  </web-ui-collapse>

  <div
    v-if="showAiChipsRow"
    :data-library-active-filters="scope === 'library' && !showPanelFilterChips ? '' : undefined"
    :data-gallery-active-filters="scope === 'gallery' && !showPanelFilterChips ? '' : undefined"
    class="flex flex-wrap items-center gap-2 px-8 mobile:px-3 pb-2 text-sm text-(--wui-color-text-secondary)"
  >
    <TagPill
      v-if="aiFilter"
      data-ai-filter-chip
      class="max-w-72"
      ai
      :prefix="aiFilter.label ? 'AI 筛选' : undefined"
      :label="aiFilter.label || 'AI 筛选'"
      :count="visibleCount"
      :title="aiFilterTooltip"
      :disabled="selectionMode"
      closable
      close-aria-label="移除 AI 筛选"
      @close="emit('clearAiFilter')"
    />

    <TagPill
      v-if="!aiFilter && filterOrigin === 'mcp'"
      data-mcp-filter-origin-chip
      label="由 Agent 应用"
      state="include"
      :disabled="selectionMode"
    />
  </div>
</template>
