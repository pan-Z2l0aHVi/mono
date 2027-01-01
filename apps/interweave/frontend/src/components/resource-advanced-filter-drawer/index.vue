<script setup lang="ts">
import { cooliconsHash } from '@greypan/icons/coolicons'
import { lucideChevronDown, lucideListRestart, lucideLock } from '@greypan/icons/lucide'
import { uixHashtagSearch } from '@greypan/icons/uix'
import type {
  WebUiCheckboxGroup,
  WebUiDrawer,
  WebUiEvent,
  WebUiInput,
  WebUiSegmented,
  WebUiSwitch
} from '@greypan/web-ui'
import { computed, ref, shallowRef, watch } from 'vue'

import { webUiClearLabel } from '@/i18n'
import type { IngestionOrigin, IngestionOriginSelection, TagColor, TagMatchMode } from '@/stores/library'
import { tagIconClass } from '@/utils/library/presentation'

type TagClickAction = 'include' | 'exclude'

const props = withDefaults(
  defineProps<{
    scope: 'library' | 'gallery'
    open: boolean
    mobile: boolean
    includeTags: string[]
    excludeTags: string[]
    tagMatchMode: TagMatchMode
    untaggedOnly: boolean
    selectedFormats: string[]
    filterIngestionOrigins?: IngestionOriginSelection
    allTagNames: string[]
    tagColors: Record<string, TagColor>
    protectedTagNames?: Record<string, boolean>
    availableFormats: string[]
    hasActiveFilter: boolean
  }>(),
  {
    filterIngestionOrigins: () => [],
    protectedTagNames: () => ({})
  }
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  'update:tagMatchMode': [value: TagMatchMode]
  'update:untaggedOnly': [value: boolean]
  'update:filterIngestionOrigins': [value: IngestionOriginSelection]
  toggleIncludeTag: [tag: string]
  toggleExcludeTag: [tag: string]
  toggleFormat: [format: string]
  reset: []
}>()

const placement = computed(() => (props.mobile ? 'bottom' : 'right'))
const tagClickAction = ref<TagClickAction>('include')
const tagSearchQuery = ref('')
/*
 * 外层「标签筛选」卡片可随时展开/收起（连同「仅筛选无标签」行一并折叠）；
 * 开启「仅筛选无标签」时仅收起内层标签选择区，保留开关行可见。折叠状态不持久化，重开抽屉恢复默认展开。
 */
const tagPanelOpen = ref(true)

type LazyIconautIcons = typeof import('@/utils/library/iconaut-icons')
const tagsEmptyIcon = shallowRef<LazyIconautIcons['iconautTagsDuotone'] | null>(null)
let tagsEmptyIconRequested = false

function ensureTagsEmptyIcon() {
  if (tagsEmptyIconRequested) return
  tagsEmptyIconRequested = true
  void import('@/utils/library/iconaut-icons')
    .then(icons => {
      tagsEmptyIcon.value = icons.iconautTagsDuotone
    })
    .catch(() => {
      tagsEmptyIconRequested = false
    })
}

function resetTagSearch() {
  tagSearchQuery.value = ''
}

watch(
  () => props.open,
  open => {
    if (open) {
      tagPanelOpen.value = true
    } else {
      resetTagSearch()
      tagClickAction.value = 'include'
    }
  }
)

watch(
  () => props.untaggedOnly,
  untagged => {
    if (untagged) {
      resetTagSearch()
    }
  }
)

const filteredTagNames = computed(() => {
  const q = tagSearchQuery.value.trim().toLowerCase()
  if (!q) return props.allTagNames
  return props.allTagNames.filter(tag => tag.toLowerCase().includes(q))
})

watch(
  () => props.open && filteredTagNames.value.length === 0,
  shouldLoad => {
    if (shouldLoad) ensureTagsEmptyIcon()
  },
  { immediate: true }
)

const hasTagFilter = computed(() => props.untaggedOnly || props.includeTags.length > 0 || props.excludeTags.length > 0)

const tagStatusSummary = computed(() => {
  if (props.untaggedOnly) return '仅筛选无标签'
  const parts: string[] = []
  if (props.includeTags.length > 0) parts.push(`包含 ${props.includeTags.length}`)
  if (props.excludeTags.length > 0) parts.push(`排除 ${props.excludeTags.length}`)
  return parts.join(' · ')
})

const ingestionOriginOptions = computed<ReadonlyArray<{ value: IngestionOrigin; label: string }>>(() => [
  { value: 'manual', label: '手动导入' },
  { value: 'sync_folder', label: '自动同步' },
  { value: 'rss', label: 'RSS 订阅' }
])

function handleIngestionOriginsChange(event: WebUiEvent<WebUiCheckboxGroup, 'change'>) {
  emit('update:filterIngestionOrigins', [...event.currentTarget.value] as IngestionOriginSelection)
}

function handleFormatsChange(event: WebUiEvent<WebUiCheckboxGroup, 'change'>) {
  const next = event.currentTarget.value
  const nextSet = new Set(next)
  const current = [...props.selectedFormats]
  const currentSet = new Set(current)
  for (const format of next) {
    if (!currentSet.has(format)) emit('toggleFormat', format)
  }
  for (const format of current) {
    if (!nextSet.has(format)) emit('toggleFormat', format)
  }
}

const cardGroupClass = 'overflow-hidden rounded-[20px] bg-(--wui-color-surface) shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
const sectionHeaderClass =
  'mx-3.5 mt-5 mb-2 flex items-center justify-between gap-2 text-xs font-medium text-(--wui-color-text-secondary)'
const rowTopDividerClass =
  "before:content-[''] before:absolute before:top-0 before:inset-x-4 before:h-px before:bg-(--interweave-divider)"
const cardRowClass = `relative box-border flex min-h-11 items-center justify-between gap-3 px-4 py-2 ${rowTopDividerClass}`
const filterOptionButtonClass =
  'max-w-full min-w-0 font-medium tracking-[-0.01em] [--wui-button-px:10px] [--wui-font-size:12px]'

function tagState(tag: string): 'default' | 'include' | 'exclude' {
  if (props.includeTags.includes(tag)) return 'include'
  if (props.excludeTags.includes(tag)) return 'exclude'
  return 'default'
}

function tagAriaPressed(tag: string): 'true' | 'mixed' | 'false' {
  if (props.includeTags.includes(tag)) return 'true'
  if (props.excludeTags.includes(tag)) return 'mixed'
  return 'false'
}

function tagAriaLabel(tag: string): string {
  if (props.includeTags.includes(tag)) return `标签 ${tag}（已包含）`
  if (props.excludeTags.includes(tag)) return `标签 ${tag}（已排除）`
  return `标签 ${tag}（未选中）`
}

function tagHashClass(tag: string): string {
  if (tagState(tag) === 'exclude') return 'opacity-90'
  return tagIconClass(props.tagColors[tag])
}

function tagTitle(tag: string): string {
  if (tagClickAction.value === 'exclude') return `排除标签 ${tag}`
  return `包含标签 ${tag}`
}

function handleOpenChange(event: WebUiEvent<WebUiDrawer, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  emit('update:open', event.detail.open)
}

function handleTagPanelOpenChange(event: Event) {
  if (event.target !== event.currentTarget) return
  tagPanelOpen.value = (event as CustomEvent<{ open: boolean }>).detail.open
}

function handleUntaggedChange(event: Event) {
  emit('update:untaggedOnly', (event.currentTarget as WebUiSwitch).checked)
}

function handleTagMatchModeChange(event: WebUiEvent<WebUiSegmented, 'change'>) {
  emit('update:tagMatchMode', event.target.value as TagMatchMode)
}

function handleTagClickActionChange(event: WebUiEvent<WebUiSegmented, 'change'>) {
  const next = event.target.value as TagClickAction
  if (next !== tagClickAction.value) {
    tagClickAction.value = next
  }
}

function handleTagSearchInput(event: WebUiEvent<WebUiInput, 'input'>) {
  tagSearchQuery.value = event.target.value
}

function handleTagClick(tag: string) {
  if (tagClickAction.value === 'exclude') {
    emit('toggleExcludeTag', tag)
  } else {
    emit('toggleIncludeTag', tag)
  }
}
</script>

<template>
  <web-ui-drawer
    page-shift
    :open="open"
    :placement="placement"
    .ariaDialogLabel="'高级筛选'"
    :draggable="mobile || undefined"
    fullable
    controlled
    :data-library-advanced-filter-drawer="scope === 'library' ? '' : undefined"
    :data-gallery-advanced-filter-drawer="scope === 'gallery' ? '' : undefined"
    class="[--wui-drawer-width:380px] [--wui-drawer-content-padding-top:0px] mobile:[--wui-drawer-height:85vh] mobile:[--wui-drawer-inset:0px]"
    @open-change="handleOpenChange"
  >
    <div
      slot="header"
      class="min-w-0 truncate font-semibold tracking-[-0.02em] text-[length:var(--wui-font-size-title,18px)] leading-[var(--wui-line-height-tight,1.2)] text-(--wui-color-text)"
    >
      高级筛选
    </div>

    <div class="filter-drawer text-left text-[length:var(--wui-font-size,14px)] leading-[1.4] text-(--wui-color-text)">
      <div>
        <div
          :class="cardGroupClass"
          :data-library-tag-filter-card="scope === 'library' ? '' : undefined"
          :data-gallery-tag-filter-card="scope === 'gallery' ? '' : undefined"
        >
          <web-ui-collapse data-tag-filter-collapse :open="tagPanelOpen" @open-change="handleTagPanelOpenChange">
            <button
              type="button"
              data-tag-filter-toggle
              class="group flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 border-0 bg-transparent px-4 py-2 text-left text-sm font-medium text-(--wui-color-text) [font:inherit] enabled:hover:bg-(--wui-color-state-layer-hover) enabled:active:bg-(--wui-color-state-layer-active) disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span class="flex min-w-0 items-center gap-2">
                <span>标签筛选</span>
                <span
                  v-if="hasTagFilter"
                  class="min-w-0 truncate text-xs font-normal text-(--wui-color-text-secondary)"
                >
                  {{ tagStatusSummary }}
                </span>
              </span>
              <web-ui-icon
                :icon="lucideChevronDown"
                :size="16"
                class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 motion-reduce:transition-none group-aria-expanded:rotate-180"
              />
            </button>
            <div slot="content">
              <web-ui-collapse data-tag-selection-collapse :open="!untaggedOnly">
                <div slot="content" :class="[rowTopDividerClass, 'relative']">
                  <div v-if="allTagNames.length > 0" class="px-4 pt-4 pb-3">
                    <web-ui-input
                      :value="tagSearchQuery"
                      variant="secondary"
                      clearable
                      .ariaClearLabel="webUiClearLabel()"
                      placeholder="搜索标签…"
                      aria-label="搜索标签"
                      class="block w-full [--wui-input-width:100%]"
                      @input="handleTagSearchInput"
                    >
                      <web-ui-icon slot="prefix" :icon="uixHashtagSearch" />
                    </web-ui-input>
                  </div>

                  <div :class="[cardRowClass, 'pb-1']">
                    <span class="text-sm text-(--wui-color-text)">点击标签</span>
                    <web-ui-segmented
                      variant="raised"
                      aria-label="标签点选"
                      :value="tagClickAction"
                      @change="handleTagClickActionChange"
                    >
                      <web-ui-segmented-trigger value="include">包含</web-ui-segmented-trigger>
                      <web-ui-segmented-trigger value="exclude">排除</web-ui-segmented-trigger>
                    </web-ui-segmented>
                  </div>

                  <div class="px-4 pb-3" :class="allTagNames.length > 0 ? 'pt-1.5' : 'pt-2.5'">
                    <div v-if="filteredTagNames.length > 0" class="flex flex-wrap gap-2">
                      <web-ui-button
                        v-for="tag in filteredTagNames"
                        :key="tag"
                        :variant="tagState(tag) === 'default' ? 'ghost' : 'secondary'"
                        :data-tag-option="tag"
                        :data-tag-state="tagState(tag)"
                        :aria-pressed="tagAriaPressed(tag)"
                        :aria-label="tagAriaLabel(tag)"
                        :title="tagTitle(tag)"
                        size="26"
                        :class="[
                          filterOptionButtonClass,
                          tagState(tag) === 'exclude' ? '[--wui-button-color:var(--wui-color-danger)]' : ''
                        ]"
                        @click="handleTagClick(tag)"
                      >
                        <web-ui-icon
                          slot="prefix"
                          :icon="cooliconsHash"
                          :size="13"
                          class="shrink-0"
                          :class="tagHashClass(tag)"
                        />
                        <span
                          class="min-w-0 truncate"
                          :class="tagState(tag) === 'exclude' ? 'line-through decoration-current/50' : ''"
                        >
                          {{ tag }}
                        </span>
                        <web-ui-icon
                          v-if="protectedTagNames[tag]"
                          slot="suffix"
                          :icon="lucideLock"
                          :size="11"
                          class="shrink-0 opacity-65"
                        />
                      </web-ui-button>
                    </div>
                    <web-ui-empty
                      v-else
                      :title="allTagNames.length > 0 ? '没有匹配的标签' : '暂无可用标签'"
                      class="[--wui-empty-min-height:0px] [--wui-empty-padding:8px_0px] [--wui-empty-icon-size:32px] [--wui-empty-title-font-size:13px] [--wui-empty-title-margin-top:8px] [--wui-empty-title-color:var(--wui-color-text-secondary)]"
                    >
                      <web-ui-icon slot="icon" :icon="tagsEmptyIcon ?? undefined" :size="32" aria-hidden="true" />
                    </web-ui-empty>
                  </div>

                  <div :class="cardRowClass">
                    <span class="text-sm text-(--wui-color-text)">标签匹配</span>
                    <web-ui-segmented
                      variant="raised"
                      aria-label="标签匹配模式"
                      :value="tagMatchMode"
                      @change="handleTagMatchModeChange"
                    >
                      <web-ui-segmented-trigger value="and">交集</web-ui-segmented-trigger>
                      <web-ui-segmented-trigger value="or">并集</web-ui-segmented-trigger>
                    </web-ui-segmented>
                  </div>
                </div>
              </web-ui-collapse>

              <div
                :class="[
                  'relative box-border flex min-h-11 items-center justify-between gap-3 px-4 py-2',
                  rowTopDividerClass
                ]"
              >
                <span class="text-sm text-(--wui-color-text)">仅筛选无标签</span>
                <web-ui-switch :checked="untaggedOnly" aria-label="仅筛选无标签" @change="handleUntaggedChange" />
              </div>
            </div>
          </web-ui-collapse>
        </div>

        <p :class="sectionHeaderClass">
          <span>入库方式</span>
        </p>
        <div :class="[cardGroupClass, 'px-4 py-3.5']" data-ingestion-origin-filter-card>
          <web-ui-checkbox-group
            direction="horizontal"
            aria-label="入库方式筛选"
            data-ingestion-origin-filter-group
            class="flex [--wui-font-size:13px]"
            :value="filterIngestionOrigins"
            @change="handleIngestionOriginsChange"
          >
            <web-ui-checkbox
              v-for="opt in ingestionOriginOptions"
              :key="opt.value"
              :value="opt.value"
              :data-ingestion-origin-option="opt.value"
            >
              {{ opt.label }}
            </web-ui-checkbox>
          </web-ui-checkbox-group>
        </div>

        <p :class="sectionHeaderClass">
          <span>格式</span>
        </p>
        <div :class="[cardGroupClass, 'px-4 py-3.5']" data-format-filter-card>
          <web-ui-checkbox-group
            v-if="availableFormats.length > 0"
            direction="horizontal"
            aria-label="格式筛选"
            data-format-filter-group
            class="flex [--wui-font-size:13px]"
            :value="selectedFormats"
            @change="handleFormatsChange"
          >
            <web-ui-checkbox v-for="fmt in availableFormats" :key="fmt" :value="fmt" :data-format-option="fmt">
              <span class="font-mono uppercase">{{ `.${fmt}` }}</span>
            </web-ui-checkbox>
          </web-ui-checkbox-group>
          <span v-else class="text-xs text-(--wui-color-text-secondary)">暂无可用格式</span>
        </div>

        <div v-if="hasActiveFilter" :class="[cardGroupClass, 'mt-5']">
          <button
            type="button"
            class="flex min-h-11 w-full items-center justify-start gap-1.5 rounded-[20px] border-0 bg-transparent px-4 py-2 text-left text-sm font-medium text-(--interweave-ios-destructive) [font:inherit] hover:bg-(--wui-color-state-layer-hover) active:bg-(--wui-color-state-layer-active)"
            @click="emit('reset')"
          >
            <web-ui-icon :icon="lucideListRestart" :size="15" />
            <span>重置筛选</span>
          </button>
        </div>
      </div>
    </div>
  </web-ui-drawer>
</template>
