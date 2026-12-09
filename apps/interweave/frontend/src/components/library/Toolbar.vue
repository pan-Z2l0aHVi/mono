<script setup lang="ts">
import type { WebUiAutocomplete, WebUiEvent, WebUiInput, WebUiSelect } from '@greypan/web-ui'
import {
  heroiconsBarsArrowDown16Solid,
  heroiconsBarsArrowUp16Solid,
  lucideChevronLeft,
  lucideChevronRight,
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
  tablerSortAscendingLetters
} from '@greypan/web-ui/icons'
import { computed, nextTick, ref } from 'vue'

import { focusLitControl } from '@/composables/useEditorFocusRestore'
import { useExpandingField } from '@/composables/useExpandingField'
import { webUiClearLabel } from '@/i18n'
import type { AvailabilityFilter, ResourceKind, SortDirection, SortOption, SourceType } from '@/stores/library'

const props = defineProps<{
  searchQuery: string
  filterSource: SourceType | 'all'
  filterKind: ResourceKind | 'all'
  filterAvailability: AvailabilityFilter
  filterTag: string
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
}>()

const emit = defineEmits<{
  'update:searchQuery': [value: string]
  'update:filterSource': [value: SourceType | 'all']
  'update:filterKind': [value: ResourceKind | 'all']
  'update:filterAvailability': [value: AvailabilityFilter]
  'update:filterTag': [value: string]
  'update:sort': [value: SortOption]
  'update:sortDirection': [value: SortDirection]
  'update:filterOpen': [value: boolean]
  'update:searchOpen': [value: boolean]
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
const hasPanelFilter = computed(
  () =>
    props.filterSource !== 'all' ||
    props.filterKind !== 'all' ||
    props.filterAvailability !== 'all' ||
    props.filterTag !== ''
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

/*
 * 展开/收起、焦点与 Escape 都归 useExpandingField：它自己把监听挂到这两个 ref 上，
 * 这里只交引用，模板里不再需要绑定这些事件。
 *
 * 有搜索条件时不收起：条件已经在筛列表，收起搜索框会把它一起藏掉，还会顶掉右侧簇的
 * 布局。清空条件后再离开（或按 Escape）才回到关闭态，恢复成搜索 button。
 */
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

function handleTagInput(event: WebUiEvent<WebUiAutocomplete, 'input'>) {
  emit('update:filterTag', event.target.value)
}

function handleSortChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:sort', event.target.value as SortOption)
}

function handleSortDirectionChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  emit('update:sortDirection', event.target.value as SortDirection)
}

const filterLabelClass = 'flex items-center gap-1.5 text-(--wui-color-text-secondary)'
</script>

<template>
  <div class="w-full">
    <!--
      窗口拖动区是行内一层透明底：它只铺这一行自己的盒子，控件压在它上面，所以按下永远落不到
      拖动区——空白与内边距能拖窗口，按钮与输入框不会。不再需要给控件逐个标退出（见 global.css）。
    -->
    <div
      class="relative isolate flex gap-4 items-center px-8 py-3 mobile:px-3 mobile:pl-[calc(var(--wui-layout-mobile-toggle-left,8px)+44px)]"
    >
      <div data-window-drag aria-hidden="true" class="absolute inset-0 -z-10 select-none" />

      <web-ui-button-group aria-label="页面导航" class="mobile:hidden">
        <web-ui-button icon variant="glass" aria-label="后退" :disabled="!canGoBack" @click="emit('back')">
          <web-ui-icon :icon="lucideChevronLeft" />
        </web-ui-button>
        <web-ui-button icon variant="glass" aria-label="前进" :disabled="!canGoForward" @click="emit('forward')">
          <web-ui-icon :icon="lucideChevronRight" />
        </web-ui-button>
      </web-ui-button-group>

      <!--
       * 搜索框展开时这一组会超出 header 宽度，而 header 是 overflow-x: clip：
       * 溢出的部分不会滚动、也不会提示，直接被裁掉——搜索框右半截连同清除 button 一起消失。
       *
       * 两处 min-w-0 解除 flex item 的自动最小尺寸（默认 min-width:auto 会被内容顶住），
       * 让放不下的部分由搜索框自己让位：它按 w-60（240px）参与布局，空间不够时以
       * flex-shrink 收窄，--wui-input-width:100% 再把宽度交给宿主，两层都不会裁字。
       * 写成 basis-60 不行——那只是 flex 布局期的基准，宿主作为 flex item 的
       * max-content 贡献仍按内容算（约 206px），宽屏下拿不到 240。
       * 两者缺一，窄屏下都会退回"整组溢出被裁"。
       -->
      <!--
        这一簇同时是「搜索上下文」的边界：按在里面时不收起搜索框（见 useExpandingSearch），
        所以簇内新增控件不需要任何标记，行为自动成立。
      -->
      <div ref="controlsRef" class="flex min-w-0 gap-3 items-center ml-auto">
        <template v-if="!selectionMode">
          <web-ui-tooltip v-if="!(searchOpen && mobile)" content="导入资源" portal>
            <web-ui-button icon variant="primary" aria-label="导入资源" @click="emit('add')">
              <web-ui-icon :icon="lucidePlus" />
            </web-ui-button>
          </web-ui-tooltip>
          <web-ui-button v-if="!(searchOpen && mobile)" ref="selectButtonRef" @click="handleSelectionToggle"
            >选择</web-ui-button
          >
          <web-ui-tooltip v-if="!(searchOpen && mobile)" content="筛选和排序" portal>
            <web-ui-button
              icon
              variant="glass"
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
          <web-ui-tooltip content="确认" portal>
            <web-ui-button
              ref="confirmButtonRef"
              icon
              variant="primary"
              aria-label="确认"
              @click="handleSelectionToggle"
            >
              <!-- bitcoin-icons:check-filled, Bitcoin Design Community (MIT) -->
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
          :aria-clear-label="webUiClearLabel()"
          placeholder="搜索资源"
          aria-label="搜索资源"
          class="min-w-0 w-60 [--wui-input-width:100%]"
          @input="handleSearchInput"
        >
          <web-ui-icon slot="prefix" :icon="lucideSearch" />
        </web-ui-input>
      </div>
    </div>

    <!--
      panel 的展开/收起走 web-ui-collapse：grid 0fr↔1fr 过渡、关闭稳态 hidden、动画期间
      inert 都由组件管理，这里不再自己算 height / aria-hidden。

      trigger 仍是工具条上的筛选 button（它自己绑 aria-expanded / aria-controls），不挂进
      collapse 的 trigger 槽：button 要在工具条行内、panel 要整行铺开，而内容容器在 shadow
      内，light DOM 无法只把内容推到下一行。
    -->
    <web-ui-collapse :open="filterOpen">
      <div
        id="library-filter-panel"
        slot="content"
        class="flex flex-wrap gap-3 items-center px-8 mobile:px-3 text-sm text-(--wui-color-text-secondary)"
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

        <label :class="filterLabelClass">
          <!-- 默认 trigger 在组件 shadow 内，light DOM 无法注入 prefix slot；改用 trigger slot 自带 input。 -->
          <web-ui-autocomplete portal :value="filterTag" :disabled="selectionMode" @input="handleTagInput">
            <web-ui-input
              slot="trigger"
              :value="filterTag"
              clearable
              :disabled="selectionMode"
              :aria-clear-label="webUiClearLabel()"
              placeholder="按标签筛选"
              aria-label="按标签筛选"
              class="[--wui-input-width:200px]"
            >
              <web-ui-icon slot="prefix" :icon="lucideTag" />
            </web-ui-input>
            <web-ui-option v-for="tagName in allTagNames" :key="tagName" :value="tagName" :label="tagName">
              {{ tagName }}
            </web-ui-option>
          </web-ui-autocomplete>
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
            <web-ui-icon
              slot="trigger"
              :icon="
                sort === 'name'
                  ? tablerSortAscendingLetters
                  : sort === 'tagName'
                    ? lucideTag
                    : sort === 'createdAt'
                      ? tablerClockPlus
                      : lucideRotateCwClock
              "
            />
            <web-ui-option value="createdAt" label="导入时间">导入时间</web-ui-option>
            <web-ui-option value="updatedAt" label="更新时间">更新时间</web-ui-option>
            <web-ui-option value="name" label="名称">名称</web-ui-option>
            <web-ui-option value="tagName" label="标签">标签</web-ui-option>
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
          v-if="hasActiveFilter"
          variant="ghost"
          :disabled="selectionMode"
          class="[--wui-button-color:var(--wui-color-text-secondary)]"
          @click="emit('reset')"
        >
          <web-ui-icon slot="prefix" :icon="lucideListRestart" />
          重置筛选
        </web-ui-button>
      </div>
    </web-ui-collapse>
  </div>
</template>
