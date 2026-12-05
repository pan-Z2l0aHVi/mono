<script setup lang="ts">
import type { WebUiEvent, WebUiInput, WebUiSelect } from '@greypan/web-ui'
import {
  heroiconsBarsArrowDown16Solid,
  heroiconsBarsArrowUp16Solid,
  lucideChevronLeft,
  lucideChevronRight,
  lucideChevronUp,
  lucideFilm,
  lucideImage,
  lucideListFilter,
  lucideListRestart,
  lucideMusic,
  lucideSearch,
  lucideTag,
  octiconTrash16
} from '@greypan/web-ui/icons'
import { computed, nextTick, ref } from 'vue'

import { focusLitControl } from '@/composables/useEditorFocusRestore'
import { useExpandingField } from '@/composables/useExpandingField'
import { webUiClearLabel } from '@/i18n'
import type { GalleryMediaKind, GallerySortOption, GalleryTagMatchMode } from '@/stores/gallery'
import type { AvailabilityFilter, SortDirection, SourceType } from '@/stores/library'

const props = defineProps<{
  selectedKinds: GalleryMediaKind[]
  searchQuery: string
  includeTags: string[]
  tagMatchMode: GalleryTagMatchMode
  excludeTags: string[]
  untaggedOnly: boolean
  filterSource: SourceType | 'all'
  filterAvailability: AvailabilityFilter
  selectedFormats: string[]
  sort: GallerySortOption
  sortDirection: SortDirection
  allTagNames: string[]
  availableFormats: string[]
  hasActiveFilter: boolean
  filterOpen: boolean
  searchOpen: boolean
  selectionMode: boolean
  selectedCount: number
  visibleCount: number
  totalCount: number
  allVisibleSelected: boolean
  mobile: boolean
  canGoBack: boolean
  canGoForward: boolean
}>()

const emit = defineEmits<{
  toggleKind: [kind: GalleryMediaKind]
  clearKinds: []
  'update:searchQuery': [value: string]
  toggleIncludeTag: [tag: string]
  'update:tagMatchMode': [mode: GalleryTagMatchMode]
  toggleExcludeTag: [tag: string]
  'update:untaggedOnly': [value: boolean]
  'update:filterSource': [value: SourceType | 'all']
  'update:filterAvailability': [value: AvailabilityFilter]
  toggleFormat: [format: string]
  'update:sort': [value: GallerySortOption]
  'update:sortDirection': [value: SortDirection]
  'update:filterOpen': [value: boolean]
  'update:searchOpen': [value: boolean]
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

const hasPanelFilter = computed(
  () =>
    props.includeTags.length > 0 ||
    props.excludeTags.length > 0 ||
    props.untaggedOnly ||
    props.filterSource !== 'all' ||
    props.filterAvailability !== 'available' ||
    props.selectedFormats.length > 0
)

const kindOptions: Array<{ value: GalleryMediaKind; label: string; icon: typeof lucideImage }> = [
  { value: 'image', label: '图像', icon: lucideImage },
  { value: 'video', label: '视频', icon: lucideFilm },
  { value: 'audio', label: '音频', icon: lucideMusic }
]

const sortOptions: Array<{ value: GallerySortOption; label: string }> = [
  { value: 'createdAt', label: '导入时间' },
  { value: 'updatedAt', label: '更新时间' },
  { value: 'name', label: '名称' },
  { value: 'sizeBytes', label: '文件大小' }
]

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

function handleSearchInput(event: WebUiEvent<WebUiInput, 'input'>) {
  emit('update:searchQuery', event.target.value)
}

function handleSortChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:sort', event.target.value as GallerySortOption)
}

function handleSourceChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:filterSource', event.target.value as SourceType | 'all')
}

function handleAvailabilityChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:filterAvailability', event.target.value as AvailabilityFilter)
}

function toggleSortDirection() {
  emit('update:sortDirection', props.sortDirection === 'asc' ? 'desc' : 'asc')
}

function formatSourceLabel(value: SourceType) {
  return value === 'file' ? '本地文件' : '网络链接'
}

function formatAvailabilityLabel(value: AvailabilityFilter) {
  if (value === 'all') return '全部状态'
  if (value === 'unavailable') return '仅不可用'
  return '仅可用'
}

function formatKindLabel(value: GalleryMediaKind) {
  if (value === 'image') return '图像'
  if (value === 'video') return '视频'
  return '音频'
}
</script>

<template>
  <header
    class="relative px-8 mobile:px-3 pt-4 pb-2 bg-[color-mix(in_srgb,var(--wui-color-bg)_88%,transparent)] backdrop-blur-md"
  >
    <div data-window-drag class="absolute inset-0 -z-10" />

    <div class="flex flex-wrap items-center gap-3 min-h-10">
      <div v-if="!mobile" class="flex items-center gap-1">
        <web-ui-button icon variant="glass" aria-label="后退" :disabled="!canGoBack" @click="emit('back')">
          <web-ui-icon :icon="lucideChevronLeft" />
        </web-ui-button>
        <web-ui-button icon variant="glass" aria-label="前进" :disabled="!canGoForward" @click="emit('forward')">
          <web-ui-icon :icon="lucideChevronRight" />
        </web-ui-button>
      </div>

      <div class="flex items-center gap-1.5 flex-wrap" role="group" aria-label="媒体类型筛选">
        <button
          type="button"
          class="px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer border"
          :class="
            selectedKinds.length === 0
              ? 'bg-(--wui-color-accent) text-(--wui-color-on-accent) border-transparent'
              : 'bg-(--wui-color-surface-control) text-(--wui-color-text) border-(--wui-color-border) hover:bg-black/5 dark:hover:bg-white/10'
          "
          @click="emit('clearKinds')"
        >
          全部
        </button>
        <button
          v-for="item in kindOptions"
          :key="item.value"
          type="button"
          class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer border"
          :class="
            selectedKinds.includes(item.value)
              ? 'bg-(--wui-color-accent) text-(--wui-color-on-accent) border-transparent'
              : 'bg-(--wui-color-surface-control) text-(--wui-color-text) border-(--wui-color-border) hover:bg-black/5 dark:hover:bg-white/10'
          "
          :aria-pressed="selectedKinds.includes(item.value)"
          @click="emit('toggleKind', item.value)"
        >
          <web-ui-icon :icon="item.icon" :size="13" />
          <span>{{ item.label }}</span>
        </button>
      </div>

      <span class="text-xs text-(--wui-color-text-muted) tabular-nums"> {{ visibleCount }} / {{ totalCount }} </span>

      <div ref="controlsRef" class="flex min-w-0 gap-2.5 items-center ml-auto">
        <template v-if="!selectionMode">
          <web-ui-button v-if="!(searchOpen && mobile)" ref="selectButtonRef" @click="handleSelectionToggle">
            选择
          </web-ui-button>

          <web-ui-tooltip v-if="!(searchOpen && mobile)" content="复合筛选与排序" portal>
            <web-ui-button
              icon
              variant="glass"
              aria-label="复合筛选与排序"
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
          <span class="text-xs text-(--wui-color-text-muted) tabular-nums">已选 {{ selectedCount }} 项</span>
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
          class="w-56 mobile:w-44"
          placeholder="搜索标题、标签、备注或路径"
          clearable
          :clear-label="webUiClearLabel"
          :value="searchQuery"
          @input="handleSearchInput"
        />
      </div>
    </div>

    <!-- 已激活的筛选条件 Chip 条 -->
    <div v-if="hasActiveFilter" class="flex flex-wrap items-center gap-1.5 mt-2">
      <button
        v-for="kind in selectedKinds"
        :key="`kind-${kind}`"
        type="button"
        class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs bg-(--wui-color-surface-control) text-(--wui-color-text) hover:opacity-80 cursor-pointer border-0"
        @click="emit('toggleKind', kind)"
      >
        <span>类型: {{ formatKindLabel(kind) }}</span>
        <span aria-hidden="true">×</span>
      </button>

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
        v-if="filterAvailability !== 'available'"
        type="button"
        class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs bg-(--wui-color-surface-control) text-(--wui-color-text) hover:opacity-80 cursor-pointer border-0"
        @click="emit('update:filterAvailability', 'available')"
      >
        <span>状态: {{ formatAvailabilityLabel(filterAvailability) }}</span>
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
        class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs text-(--wui-color-text-muted) hover:text-(--wui-color-text) cursor-pointer bg-transparent border-0"
        @click="emit('reset')"
      >
        <web-ui-icon :icon="lucideListRestart" :size="12" />
        <span>清空筛选</span>
      </button>
    </div>

    <!-- 可折叠复合筛选与排序面板 -->
    <section
      v-if="filterOpen"
      id="gallery-filter-panel"
      aria-label="复合筛选与排序面板"
      class="mt-3 p-3.5 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface) grid gap-3"
    >
      <div class="flex flex-wrap items-center gap-3">
        <label class="inline-flex items-center gap-2 text-xs text-(--wui-color-text-muted)">
          <span>来源</span>
          <web-ui-select class="w-32" :value="filterSource" @change="handleSourceChange">
            <web-ui-option value="all">全部来源</web-ui-option>
            <web-ui-option value="file">本地文件</web-ui-option>
            <web-ui-option value="url">网络链接</web-ui-option>
          </web-ui-select>
        </label>

        <label class="inline-flex items-center gap-2 text-xs text-(--wui-color-text-muted)">
          <span>可用性</span>
          <web-ui-select class="w-32" :value="filterAvailability" @change="handleAvailabilityChange">
            <web-ui-option value="available">仅可用</web-ui-option>
            <web-ui-option value="all">全部状态</web-ui-option>
            <web-ui-option value="unavailable">仅不可用</web-ui-option>
          </web-ui-select>
        </label>

        <div class="inline-flex items-center gap-1.5 text-xs text-(--wui-color-text-muted)">
          <span>排序</span>
          <web-ui-select class="w-32" :value="sort" @change="handleSortChange">
            <web-ui-option v-for="opt in sortOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </web-ui-option>
          </web-ui-select>
          <web-ui-button
            icon
            variant="glass"
            :aria-label="sortDirection === 'asc' ? '切换为降序' : '切换为升序'"
            @click="toggleSortDirection"
          >
            <web-ui-icon
              :icon="sortDirection === 'asc' ? heroiconsBarsArrowUp16Solid : heroiconsBarsArrowDown16Solid"
            />
          </web-ui-button>
        </div>

        <button
          type="button"
          class="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs text-(--wui-color-text-muted) hover:text-(--wui-color-text) hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer border-0 bg-transparent"
          @click="emit('reset')"
        >
          <web-ui-icon :icon="lucideListRestart" :size="13" />
          <span>重置筛选</span>
        </button>
      </div>

      <!-- 标签复合筛选 -->
      <div class="grid gap-1.5">
        <div class="flex flex-wrap items-center gap-2 text-xs text-(--wui-color-text-muted)">
          <span class="inline-flex items-center gap-1 font-medium text-(--wui-color-text)">
            <web-ui-icon :icon="lucideTag" :size="13" />
            <span>标签筛选</span>
          </span>
          <div class="inline-flex rounded-full bg-(--wui-color-surface-control) p-0.5">
            <button
              type="button"
              class="px-2 py-0.5 rounded-full text-[11px] cursor-pointer border-0"
              :class="
                tagMatchMode === 'and'
                  ? 'bg-(--wui-color-bg) text-(--wui-color-text) shadow-xs'
                  : 'bg-transparent text-(--wui-color-text-muted)'
              "
              @click="emit('update:tagMatchMode', 'and')"
            >
              交集 (AND)
            </button>
            <button
              type="button"
              class="px-2 py-0.5 rounded-full text-[11px] cursor-pointer border-0"
              :class="
                tagMatchMode === 'or'
                  ? 'bg-(--wui-color-bg) text-(--wui-color-text) shadow-xs'
                  : 'bg-transparent text-(--wui-color-text-muted)'
              "
              @click="emit('update:tagMatchMode', 'or')"
            >
              并集 (OR)
            </button>
          </div>
          <button
            type="button"
            class="px-2.5 py-0.5 rounded-full text-[11px] cursor-pointer border"
            :class="
              untaggedOnly
                ? 'bg-(--wui-color-accent) text-(--wui-color-on-accent) border-transparent'
                : 'bg-transparent text-(--wui-color-text-muted) border-(--wui-color-border)'
            "
            @click="emit('update:untaggedOnly', !untaggedOnly)"
          >
            仅未打标
          </button>
          <span class="text-[11px] opacity-75">左键包含 / 右键排除</span>
        </div>

        <div v-if="allTagNames.length > 0" class="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto py-0.5">
          <button
            v-for="tag in allTagNames"
            :key="tag"
            type="button"
            class="px-2.5 py-0.5 rounded-full text-xs cursor-pointer border transition-colors"
            :class="
              includeTags.includes(tag)
                ? 'bg-(--wui-color-accent) text-(--wui-color-on-accent) border-transparent'
                : excludeTags.includes(tag)
                  ? 'bg-[color-mix(in_srgb,var(--wui-color-danger)_18%,transparent)] text-(--wui-color-danger) border-(--wui-color-danger)'
                  : 'bg-(--wui-color-surface-control) text-(--wui-color-text) border-transparent hover:border-(--wui-color-border)'
            "
            @click="emit('toggleIncludeTag', tag)"
            @contextmenu.prevent="emit('toggleExcludeTag', tag)"
          >
            {{ excludeTags.includes(tag) ? `− ${tag}` : `#${tag}` }}
          </button>
        </div>
        <span v-else class="text-xs text-(--wui-color-text-muted)">暂无可用标签</span>
      </div>

      <!-- 文件格式/扩展名多选 -->
      <div v-if="availableFormats.length > 0" class="grid gap-1.5">
        <span class="text-xs font-medium text-(--wui-color-text)">格式</span>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="fmt in availableFormats"
            :key="fmt"
            type="button"
            class="px-2.5 py-0.5 rounded-full text-xs uppercase cursor-pointer border transition-colors"
            :class="
              selectedFormats.includes(fmt)
                ? 'bg-(--wui-color-accent) text-(--wui-color-on-accent) border-transparent'
                : 'bg-(--wui-color-surface-control) text-(--wui-color-text) border-transparent hover:border-(--wui-color-border)'
            "
            @click="emit('toggleFormat', fmt)"
          >
            .{{ fmt }}
          </button>
        </div>
      </div>
    </section>
  </header>
</template>
