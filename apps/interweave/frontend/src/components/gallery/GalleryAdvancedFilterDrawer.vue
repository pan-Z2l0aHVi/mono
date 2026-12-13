<script setup lang="ts">
import type { WebUiDrawer, WebUiEvent, WebUiInput, WebUiSegmented, WebUiSwitch } from '@greypan/web-ui'
import { lucideListRestart, lucideSearch } from '@greypan/web-ui/icons'
import { computed, ref, watch } from 'vue'

import { MonoDigits } from '@/components/mono-digits'
import { webUiClearLabel } from '@/i18n'
import type { GalleryTagMatchMode } from '@/stores/gallery'
import type { SourceType, TagColor } from '@/stores/library'

type TagClickAction = 'include' | 'exclude'

const props = defineProps<{
  open: boolean
  mobile: boolean
  filterSource: SourceType | 'all'
  includeTags: string[]
  excludeTags: string[]
  tagMatchMode: GalleryTagMatchMode
  untaggedOnly: boolean
  selectedFormats: string[]
  allTagNames: string[]
  tagColors: Record<string, TagColor>
  availableFormats: string[]
  hasActiveFilter: boolean
  matchedCount: number
  totalCount: number
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  'update:filterSource': [value: SourceType | 'all']
  'update:tagMatchMode': [value: GalleryTagMatchMode]
  'update:untaggedOnly': [value: boolean]
  toggleIncludeTag: [tag: string]
  toggleExcludeTag: [tag: string]
  clearTags: []
  toggleFormat: [format: string]
  clearFormats: []
  reset: []
}>()

const TAG_DOT_COLORS: Record<Exclude<TagColor, ''>, string> = {
  blue: 'bg-blue-500',
  emerald: 'bg-emerald-500',
  teal: 'bg-teal-500',
  cyan: 'bg-cyan-500',
  sky: 'bg-sky-500',
  indigo: 'bg-indigo-500',
  violet: 'bg-violet-500',
  purple: 'bg-purple-500',
  pink: 'bg-pink-500',
  red: 'bg-red-500',
  orange: 'bg-orange-500',
  amber: 'bg-amber-500',
  yellow: 'bg-yellow-500',
  gray: 'bg-gray-400'
}

const placement = computed(() => (props.mobile ? 'bottom' : 'right'))
const tagClickAction = ref<TagClickAction>('include')
const tagSearchQuery = ref('')

watch(
  () => props.open,
  open => {
    if (!open) {
      tagSearchQuery.value = ''
      tagClickAction.value = 'include'
    }
  }
)

const filteredTagNames = computed(() => {
  const q = tagSearchQuery.value.trim().toLowerCase()
  if (!q) return props.allTagNames
  return props.allTagNames.filter(tag => tag.toLowerCase().includes(q))
})

const hasTagFilter = computed(() => props.untaggedOnly || props.includeTags.length > 0 || props.excludeTags.length > 0)

const tagStatusSummary = computed(() => {
  if (props.untaggedOnly) return '仅未打标'
  const parts: string[] = []
  if (props.includeTags.length > 0) parts.push(`包含 ${props.includeTags.length}`)
  if (props.excludeTags.length > 0) parts.push(`排除 ${props.excludeTags.length}`)
  return parts.join(' · ')
})

const headerCountText = computed(() =>
  props.hasActiveFilter ? `${props.matchedCount} / ${props.totalCount} 项` : `${props.totalCount} 项`
)

const cardGroupClass = 'mb-3 overflow-hidden rounded-[18px] bg-(--wui-color-surface)'
const sectionCaptionClass =
  'mx-3.5 mt-4 mb-1.5 flex items-center justify-between gap-2 text-xs text-(--wui-color-text-secondary)'
const cardRowClass = 'filter-card-row relative box-border flex min-h-11 items-center justify-between gap-3 px-4 py-1.5'

function tagDotClass(tag: string): string | null {
  const color = props.tagColors[tag]
  if (!color || !Object.hasOwn(TAG_DOT_COLORS, color)) return null
  return TAG_DOT_COLORS[color]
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

function handleOpenChange(event: WebUiEvent<WebUiDrawer, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  emit('update:open', event.detail.open)
}

function handleSourceChange(event: WebUiEvent<WebUiSegmented, 'change'>) {
  emit('update:filterSource', event.target.value as SourceType | 'all')
}

function handleUntaggedChange(event: Event) {
  emit('update:untaggedOnly', (event.currentTarget as WebUiSwitch).checked)
}

function handleTagMatchModeChange(event: WebUiEvent<WebUiSegmented, 'change'>) {
  emit('update:tagMatchMode', event.target.value as GalleryTagMatchMode)
}

function handleTagClickActionChange(event: WebUiEvent<WebUiSegmented, 'change'>) {
  tagClickAction.value = event.target.value as TagClickAction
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
    aria-dialog-label="高级筛选"
    :draggable="mobile || undefined"
    fullable
    controlled
    data-gallery-advanced-filter-drawer
    class="[--wui-drawer-width:360px] mobile:[--wui-drawer-height:85vh] mobile:[--wui-drawer-inset:0px]"
    @open-change="handleOpenChange"
  >
    <div
      class="filter-drawer text-left font-[system-ui,sans-serif] text-[length:var(--wui-font-size,14px)] leading-[1.4] text-(--wui-color-text)"
    >
      <!-- 顶部标题与实时匹配计数 -->
      <div class="flex items-baseline justify-between gap-2 -mt-1 mb-1">
        <div
          class="font-semibold text-[length:var(--wui-font-size-title,18px)] leading-[var(--wui-line-height-tight,1.2)]"
        >
          高级筛选
        </div>
        <span class="shrink-0 text-xs text-(--wui-color-text-secondary)">
          <MonoDigits :text="headerCountText" />
        </span>
      </div>

      <div class="pb-4">
        <!-- 来源 iOS 分组卡片 -->
        <p :class="sectionCaptionClass">
          <span>来源</span>
        </p>
        <div :class="cardGroupClass">
          <div :class="cardRowClass">
            <span class="text-sm text-(--wui-color-text)">资源来源</span>
            <web-ui-segmented
              aria-label="来源筛选"
              class="[--wui-control-size:28px] [--wui-font-size:12px]"
              :value="filterSource"
              @change="handleSourceChange"
            >
              <web-ui-segmented-trigger value="all">全部</web-ui-segmented-trigger>
              <web-ui-segmented-trigger value="file">本地</web-ui-segmented-trigger>
              <web-ui-segmented-trigger value="url">链接</web-ui-segmented-trigger>
            </web-ui-segmented>
          </div>
        </div>

        <!-- 标签 iOS 分组卡片 -->
        <p :class="sectionCaptionClass">
          <span>标签</span>
          <span v-if="hasTagFilter" class="inline-flex items-center gap-2">
            <MonoDigits :text="tagStatusSummary" />
            <button
              type="button"
              class="cursor-pointer border-0 bg-transparent p-0 text-xs font-medium text-(--wui-color-accent) hover:opacity-80"
              @click="emit('clearTags')"
            >
              清除
            </button>
          </span>
        </p>
        <div :class="cardGroupClass">
          <div :class="cardRowClass">
            <span class="text-sm text-(--wui-color-text)">仅看未打标</span>
            <web-ui-switch :checked="untaggedOnly" aria-label="仅未打标" @change="handleUntaggedChange" />
          </div>

          <web-ui-collapse :open="!untaggedOnly">
            <div slot="content">
              <div :class="cardRowClass">
                <span class="text-sm text-(--wui-color-text)">匹配方式</span>
                <web-ui-segmented
                  aria-label="标签匹配模式"
                  class="[--wui-control-size:28px] [--wui-font-size:12px]"
                  :value="tagMatchMode"
                  @change="handleTagMatchModeChange"
                >
                  <web-ui-segmented-trigger value="and">交集 (AND)</web-ui-segmented-trigger>
                  <web-ui-segmented-trigger value="or">并集 (OR)</web-ui-segmented-trigger>
                </web-ui-segmented>
              </div>

              <div :class="cardRowClass">
                <span class="text-sm text-(--wui-color-text)">点选操作</span>
                <web-ui-segmented
                  aria-label="标签点选操作"
                  class="[--wui-control-size:28px] [--wui-font-size:12px]"
                  :value="tagClickAction"
                  @change="handleTagClickActionChange"
                >
                  <web-ui-segmented-trigger value="include">包含</web-ui-segmented-trigger>
                  <web-ui-segmented-trigger value="exclude">排除</web-ui-segmented-trigger>
                </web-ui-segmented>
              </div>

              <div class="filter-card-row relative px-4 py-3">
                <web-ui-input
                  v-if="allTagNames.length > 8"
                  class="mb-2.5 block w-full [--wui-input-width:100%]"
                  placeholder="筛选标签"
                  aria-label="筛选标签"
                  clearable
                  :aria-clear-label="webUiClearLabel()"
                  :value="tagSearchQuery"
                  @input="handleTagSearchInput"
                >
                  <web-ui-icon slot="prefix" :icon="lucideSearch" />
                </web-ui-input>

                <div v-if="filteredTagNames.length > 0" class="flex flex-wrap gap-1.5">
                  <button
                    v-for="tag in filteredTagNames"
                    :key="tag"
                    type="button"
                    :aria-pressed="tagAriaPressed(tag)"
                    :aria-label="tagAriaLabel(tag)"
                    :title="tag"
                    class="inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-full border-0 px-2.5 py-1 text-xs font-medium transition-colors"
                    :class="
                      includeTags.includes(tag)
                        ? 'bg-(--wui-color-accent) text-(--wui-color-on-accent)'
                        : excludeTags.includes(tag)
                          ? 'bg-[color-mix(in_srgb,var(--wui-color-danger)_15%,transparent)] text-(--wui-color-danger) ring-1 ring-inset ring-[color-mix(in_srgb,var(--wui-color-danger)_35%,transparent)]'
                          : 'bg-(--wui-color-surface-control) text-(--wui-color-text) hover:bg-[color-mix(in_srgb,var(--wui-color-text)_8%,var(--wui-color-surface-control))]'
                    "
                    @click="handleTagClick(tag)"
                    @contextmenu.prevent="emit('toggleExcludeTag', tag)"
                  >
                    <span
                      v-if="!includeTags.includes(tag) && !excludeTags.includes(tag) && tagDotClass(tag)"
                      class="size-1.5 shrink-0 rounded-full"
                      :class="tagDotClass(tag)"
                      aria-hidden="true"
                    />
                    <span class="min-w-0 truncate">{{ excludeTags.includes(tag) ? `− ${tag}` : `#${tag}` }}</span>
                  </button>
                </div>
                <span v-else-if="allTagNames.length > 0" class="text-xs text-(--wui-color-text-secondary)">
                  没有匹配的标签
                </span>
                <span v-else class="text-xs text-(--wui-color-text-secondary)">暂无可用标签</span>
              </div>
            </div>
          </web-ui-collapse>
        </div>
        <p
          v-if="!untaggedOnly && allTagNames.length > 0"
          class="mx-3.5 -mt-1.5 mb-3 text-xs text-(--wui-color-text-tertiary)"
        >
          {{ mobile ? '切换上方「包含 / 排除」后点选标签' : '右键点击标签可快速切换排除' }}
        </p>

        <!-- 格式 iOS 分组卡片 -->
        <p :class="sectionCaptionClass">
          <span>格式</span>
          <span v-if="selectedFormats.length > 0" class="inline-flex items-center gap-2">
            <MonoDigits :text="`已选 ${selectedFormats.length}`" />
            <button
              type="button"
              class="cursor-pointer border-0 bg-transparent p-0 text-xs font-medium text-(--wui-color-accent) hover:opacity-80"
              @click="emit('clearFormats')"
            >
              清除
            </button>
          </span>
        </p>
        <div :class="[cardGroupClass, 'px-4 py-3']">
          <div v-if="availableFormats.length > 0" class="flex flex-wrap gap-1.5">
            <button
              v-for="fmt in availableFormats"
              :key="fmt"
              type="button"
              :title="`.${fmt}`"
              class="min-w-0 max-w-full truncate cursor-pointer rounded-full border-0 px-2.5 py-1 font-mono text-xs font-medium uppercase transition-colors"
              :class="
                selectedFormats.includes(fmt)
                  ? 'bg-(--wui-color-accent) text-(--wui-color-on-accent)'
                  : 'bg-(--wui-color-surface-control) text-(--wui-color-text) hover:bg-[color-mix(in_srgb,var(--wui-color-text)_8%,var(--wui-color-surface-control))]'
              "
              @click="emit('toggleFormat', fmt)"
            >
              .{{ fmt }}
            </button>
          </div>
          <span v-else class="text-xs text-(--wui-color-text-secondary)">暂无可用格式</span>
        </div>

        <!-- 底部清空筛选操作卡片（与 DetailDrawer 底部操作卡片同源） -->
        <div v-if="hasActiveFilter" :class="[cardGroupClass, 'mt-4']">
          <button
            type="button"
            class="flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[18px] border-0 bg-transparent px-4 py-2 text-sm font-medium text-(--wui-color-danger) [font:inherit] hover:bg-(--wui-color-state-layer-hover) active:bg-(--wui-color-state-layer-active)"
            @click="emit('reset')"
          >
            <web-ui-icon :icon="lucideListRestart" :size="15" />
            <span>清空筛选</span>
          </button>
        </div>
      </div>
    </div>
  </web-ui-drawer>
</template>

<style scoped>
.filter-card-row + .filter-card-row::before,
web-ui-collapse .filter-card-row:first-child::before {
  content: '';

  position: absolute;
  top: 0;
  right: 16px;
  left: 16px;

  height: 1px;

  background: var(--interweave-divider);
}
</style>
