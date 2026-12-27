<script setup lang="ts">
import { lucideListRestart } from '@greypan/icons/lucide'
import { uixHashtagSearch } from '@greypan/icons/uix'
import type { WebUiCombobox, WebUiDrawer, WebUiEvent, WebUiSegmented, WebUiSwitch } from '@greypan/web-ui'
import { computed, ref, watch } from 'vue'

import { MonoDigits } from '@/components/mono-digits'
import ResourceTag from '@/components/resource-tag/index.vue'
import TagPill from '@/components/tag-pill/index.vue'
import { webUiClearLabel } from '@/i18n'
import type { IngestionOriginFilter, TagColor, TagMatchMode } from '@/stores/library'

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
    filterIngestionOrigin?: IngestionOriginFilter
    allTagNames: string[]
    tagColors: Record<string, TagColor>
    protectedTagNames?: Record<string, boolean>
    availableFormats: string[]
    hasActiveFilter: boolean
  }>(),
  {
    filterIngestionOrigin: 'all',
    protectedTagNames: () => ({})
  }
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  'update:tagMatchMode': [value: TagMatchMode]
  'update:untaggedOnly': [value: boolean]
  'update:filterIngestionOrigin': [value: IngestionOriginFilter]
  toggleIncludeTag: [tag: string]
  toggleExcludeTag: [tag: string]
  toggleFormat: [format: string]
  reset: []
}>()

const placement = computed(() => (props.mobile ? 'bottom' : 'right'))
const tagClickAction = ref<TagClickAction>('include')
const tagSearchQuery = ref('')
const tagComboboxRef = ref<WebUiCombobox | null>(null)

function resetTagCombobox() {
  tagSearchQuery.value = ''
  if (tagComboboxRef.value) {
    tagComboboxRef.value.open = false
    tagComboboxRef.value.inputValue = ''
  }
}

watch(
  () => props.open,
  open => {
    if (!open) {
      resetTagCombobox()
      tagClickAction.value = 'include'
    }
  }
)

watch(
  () => props.untaggedOnly,
  untagged => {
    if (untagged) {
      resetTagCombobox()
    }
  }
)

const activeModeTags = computed(() => (tagClickAction.value === 'exclude' ? props.excludeTags : props.includeTags))

const filteredTagNames = computed(() => {
  const q = tagSearchQuery.value.trim().toLowerCase()
  if (!q) return props.allTagNames
  return props.allTagNames.filter(tag => tag.toLowerCase().includes(q))
})

const hasTagFilter = computed(() => props.untaggedOnly || props.includeTags.length > 0 || props.excludeTags.length > 0)

const tagStatusSummary = computed(() => {
  if (props.untaggedOnly) return '无标签'
  const parts: string[] = []
  if (props.includeTags.length > 0) parts.push(`包含 ${props.includeTags.length}`)
  if (props.excludeTags.length > 0) parts.push(`排除 ${props.excludeTags.length}`)
  return parts.join(' · ')
})

const ingestionOriginOptions = computed<ReadonlyArray<{ value: IngestionOriginFilter; label: string }>>(() => [
  { value: 'all', label: '全部' },
  { value: 'manual', label: '手动导入' },
  { value: 'sync_folder', label: '自动同步' },
  { value: 'rss', label: 'RSS 订阅' }
])

const ingestionOriginLabel = computed(
  () => ingestionOriginOptions.value.find(option => option.value === props.filterIngestionOrigin)?.label ?? '全部'
)

const cardGroupClass = 'overflow-hidden rounded-[20px] bg-(--wui-color-surface) shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
const sectionHeaderClass =
  'mx-3.5 mt-5 mb-2 flex items-center justify-between gap-2 text-xs font-medium text-(--wui-color-text-secondary)'
const rowTopDividerClass =
  "before:content-[''] before:absolute before:top-0 before:inset-x-4 before:h-px before:bg-(--interweave-divider)"
const cardRowClass = `relative box-border flex min-h-11 items-center justify-between gap-3 px-4 py-2 ${rowTopDividerClass}`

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

function handleOpenChange(event: WebUiEvent<WebUiDrawer, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  emit('update:open', event.detail.open)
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

function handleTagInputValueChange(event: CustomEvent<{ value: string }>) {
  tagSearchQuery.value = event.detail.value
}

function handleTagComboboxChange(event: WebUiEvent<WebUiCombobox, 'change'>) {
  const next = event.target.value
  const current = activeModeTags.value
  const currentSet = new Set(current)
  const nextSet = new Set(next)
  const toggle = (tag: string) => {
    if (tagClickAction.value === 'exclude') {
      emit('toggleExcludeTag', tag)
    } else {
      emit('toggleIncludeTag', tag)
    }
  }

  for (const tag of next) {
    if (!currentSet.has(tag)) toggle(tag)
  }
  for (const tag of current) {
    if (!nextSet.has(tag)) toggle(tag)
  }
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
      <div class="pb-5">
        <p
          class="mx-3.5 mt-1 mb-2 flex items-center justify-between gap-2 text-xs font-medium text-(--wui-color-text-secondary)"
        >
          <span>标签</span>
          <span v-if="hasTagFilter" class="font-normal">
            <MonoDigits :text="tagStatusSummary" />
          </span>
        </p>
        <div
          :class="cardGroupClass"
          :data-library-tag-filter-card="scope === 'library' ? '' : undefined"
          :data-gallery-tag-filter-card="scope === 'gallery' ? '' : undefined"
        >
          <web-ui-collapse :open="!untaggedOnly">
            <div slot="content">
              <div v-if="allTagNames.length > 0" class="px-4 pt-4">
                <web-ui-combobox
                  ref="tagComboboxRef"
                  variant="secondary"
                  portal
                  clearable
                  .value="activeModeTags"
                  .inputValue="tagSearchQuery"
                  .ariaLabels="{ clear: webUiClearLabel() }"
                  placeholder="筛选标签…"
                  aria-label="筛选标签"
                  class="block w-full [--wui-combobox-max-width:100%] [--wui-input-width:100%]"
                  @change="handleTagComboboxChange"
                  @input-value-change="handleTagInputValueChange"
                >
                  <web-ui-icon slot="prefix" :icon="uixHashtagSearch" />
                  <web-ui-option v-for="tag in allTagNames" :key="tag" :value="tag" :label="tag">
                    {{ tag }}
                  </web-ui-option>
                </web-ui-combobox>
              </div>

              <div class="px-4 pb-3" :class="allTagNames.length > 0 ? 'pt-3' : 'pt-3.5'">
                <div v-if="filteredTagNames.length > 0" class="flex flex-wrap gap-2">
                  <ResourceTag
                    v-for="tag in filteredTagNames"
                    :key="tag"
                    interactive
                    ghost-hover
                    :name="tag"
                    :color="tagColors[tag]"
                    :locked="Boolean(protectedTagNames[tag])"
                    :state="tagState(tag)"
                    :aria-pressed="tagAriaPressed(tag)"
                    :aria-label="tagAriaLabel(tag)"
                    @click="handleTagClick(tag)"
                    @contextmenu.prevent="emit('toggleExcludeTag', tag)"
                  />
                </div>
                <span v-else-if="allTagNames.length > 0" class="text-xs text-(--wui-color-text-secondary)">
                  没有匹配的标签
                </span>
                <span v-else class="text-xs text-(--wui-color-text-secondary)">暂无可用标签</span>

                <p v-if="allTagNames.length > 0" class="mt-2.5 mb-0 text-xs text-(--wui-color-text-tertiary)">
                  {{ mobile ? '切换下方「包含 / 排除」后点选标签' : '点选标签可快速切换排除' }}
                </p>
              </div>

              <div :class="cardRowClass">
                <span class="text-sm text-(--wui-color-text)">点选操作</span>
                <web-ui-segmented
                  variant="raised"
                  aria-label="标签点选操作"
                  :value="tagClickAction"
                  @change="handleTagClickActionChange"
                >
                  <web-ui-segmented-trigger value="include">包含</web-ui-segmented-trigger>
                  <web-ui-segmented-trigger value="exclude">排除</web-ui-segmented-trigger>
                </web-ui-segmented>
              </div>

              <div :class="cardRowClass">
                <span class="text-sm text-(--wui-color-text)">匹配方式</span>
                <web-ui-segmented
                  variant="raised"
                  aria-label="标签匹配模式"
                  :value="tagMatchMode"
                  @change="handleTagMatchModeChange"
                >
                  <web-ui-segmented-trigger value="and">交集 (AND)</web-ui-segmented-trigger>
                  <web-ui-segmented-trigger value="or">并集 (OR)</web-ui-segmented-trigger>
                </web-ui-segmented>
              </div>
            </div>
          </web-ui-collapse>

          <div
            :class="[
              'relative box-border flex min-h-11 items-center justify-between gap-3 px-4 py-2',
              !untaggedOnly ? rowTopDividerClass : ''
            ]"
          >
            <span class="text-sm text-(--wui-color-text)">无标签</span>
            <web-ui-switch :checked="untaggedOnly" aria-label="无标签" @change="handleUntaggedChange" />
          </div>
        </div>

        <p :class="sectionHeaderClass">
          <span>格式</span>
          <span v-if="selectedFormats.length > 0" class="font-normal">
            <MonoDigits :text="`已选 ${selectedFormats.length}`" />
          </span>
        </p>
        <div :class="[cardGroupClass, 'px-4 py-3.5']">
          <div v-if="availableFormats.length > 0" class="flex flex-wrap gap-2">
            <TagPill
              v-for="fmt in availableFormats"
              :key="fmt"
              interactive
              mono
              :label="`.${fmt}`"
              :title="`.${fmt}`"
              :state="selectedFormats.includes(fmt) ? 'include' : 'default'"
              :aria-pressed="selectedFormats.includes(fmt) ? 'true' : 'false'"
              @click="emit('toggleFormat', fmt)"
            />
          </div>
          <span v-else class="text-xs text-(--wui-color-text-secondary)">暂无可用格式</span>
        </div>

        <p :class="sectionHeaderClass">
          <span>入库方式</span>
          <span v-if="filterIngestionOrigin !== 'all'" class="font-normal">
            {{ ingestionOriginLabel }}
          </span>
        </p>
        <div :class="[cardGroupClass, 'px-4 py-3.5']" data-ingestion-origin-filter-card>
          <div class="flex flex-wrap gap-2" role="group" aria-label="入库方式筛选">
            <TagPill
              v-for="opt in ingestionOriginOptions"
              :key="opt.value"
              interactive
              :data-ingestion-origin-option="opt.value"
              :label="opt.label"
              :title="opt.label"
              :state="filterIngestionOrigin === opt.value ? 'include' : 'default'"
              :aria-pressed="filterIngestionOrigin === opt.value ? 'true' : 'false'"
              @click="emit('update:filterIngestionOrigin', opt.value)"
            />
          </div>
        </div>

        <div v-if="hasActiveFilter" :class="[cardGroupClass, 'mt-5']">
          <button
            type="button"
            class="flex min-h-11 w-full items-center justify-start gap-1.5 rounded-[20px] border-0 bg-transparent px-4 py-2 text-left text-sm font-medium text-(--interweave-ios-destructive) [font:inherit] transition-colors hover:bg-(--wui-color-state-layer-hover) active:bg-(--wui-color-state-layer-active)"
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
