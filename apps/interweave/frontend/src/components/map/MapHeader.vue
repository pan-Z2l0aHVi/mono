<script setup lang="ts">
import type { WebUiEvent, WebUiInput, WebUiPopover } from '@greypan/web-ui'
import {
  lucideChevronLeft,
  lucideChevronRight,
  icOutlineMotionPhotosOff,
  icOutlineMotionPhotosOn,
  lucideSearch,
  lucideZoomIn,
  lucideZoomOut,
  materialSymbolsMotionSensorActiveRounded
} from '@greypan/web-ui/icons'
import { computed, nextTick, ref, watch } from 'vue'

import { resourceIcon, tagClass } from '@/components/library/presentation'
import type { MapSearchCandidate } from '@/components/map/mapSession'
import { focusLitControl } from '@/composables/useEditorFocusRestore'
import { useExpandingField } from '@/composables/useExpandingField'
import { webUiClearLabel } from '@/i18n'

const props = defineProps<{
  candidates: readonly MapSearchCandidate[]
  canGoBack: boolean
  canGoForward: boolean
  motionEnabled: boolean
  mobile: boolean
}>()

const emit = defineEmits<{
  goBack: []
  goForward: []
  toggleMotion: []
  zoomOut: []
  zoomIn: []
  fitView: []
  previewChange: [ids: ReadonlySet<string>]
  commitCandidate: [candidate: MapSearchCandidate]
}>()

const searchOpen = ref(false)
const searchQuery = ref('')
const dropdownOpen = ref(false)
const activeIndex = ref(0)

const searchInputRef = ref<WebUiInput>()
const searchPopoverRef = ref<WebUiPopover>()
const searchButtonRef = ref<HTMLElement>()
const controlsRef = ref<HTMLElement>()

const starCandidates = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const stars = props.candidates.filter((c): c is Extract<MapSearchCandidate, { kind: 'star' }> => c.kind === 'star')
  if (!q) {
    return [...stars].sort((a, b) => b.resourceCount - a.resourceCount || a.name.localeCompare(b.name)).slice(0, 12)
  }
  const matches = stars.filter(s => s.name.toLowerCase().includes(q))
  matches.sort((a, b) => {
    const aPrefix = a.name.toLowerCase().startsWith(q) ? 0 : 1
    const bPrefix = b.name.toLowerCase().startsWith(q) ? 0 : 1
    if (aPrefix !== bPrefix) return aPrefix - bPrefix
    if (b.resourceCount !== a.resourceCount) return b.resourceCount - a.resourceCount
    return a.name.localeCompare(b.name)
  })
  return matches.slice(0, 6)
})

const resourceCandidates = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return []
  const resources = props.candidates.filter(
    (c): c is Extract<MapSearchCandidate, { kind: 'planet' | 'comet' }> => c.kind !== 'star'
  )
  const matches = resources.filter(r => r.title.toLowerCase().includes(q))
  matches.sort((a, b) => {
    const aPrefix = a.title.toLowerCase().startsWith(q) ? 0 : 1
    const bPrefix = b.title.toLowerCase().startsWith(q) ? 0 : 1
    if (aPrefix !== bPrefix) return aPrefix - bPrefix
    return a.title.localeCompare(b.title)
  })
  return matches.slice(0, 10)
})

const flatCandidates = computed<MapSearchCandidate[]>(() => [...starCandidates.value, ...resourceCandidates.value])

watch(
  [searchQuery, dropdownOpen, flatCandidates],
  ([q, open, list]) => {
    activeIndex.value = 0
    if (!open || !q.trim()) {
      emit('previewChange', new Set())
      return
    }
    emit('previewChange', new Set(list.map(item => item.id)))
  },
  { immediate: true }
)

useExpandingField({
  field: searchInputRef,
  controls: controlsRef,
  close: () => {
    dropdownOpen.value = false
    if (searchQuery.value.trim()) return
    searchOpen.value = false
  },
  onEscapeClose: () => {
    dropdownOpen.value = false
    if (searchQuery.value.trim()) {
      searchQuery.value = ''
      return
    }
    void nextTick(() => focusLitControl(searchButtonRef.value))
  }
})

function blurSearchInput() {
  const host = searchInputRef.value as (HTMLElement & { blur?: () => void }) | undefined
  const inner = host?.shadowRoot?.querySelector('input')
  inner?.blur()
  host?.blur?.()
}

function openSearch() {
  searchOpen.value = true
  dropdownOpen.value = true
  void nextTick(() => focusLitControl(searchInputRef.value))
}

function handleSearchInput(event: WebUiEvent<WebUiInput, 'input'>) {
  searchQuery.value = event.target.value
  dropdownOpen.value = true
}

function handleSearchFocus() {
  dropdownOpen.value = true
}

function handleKeydown(event: KeyboardEvent) {
  if (!dropdownOpen.value || flatCandidates.value.length === 0) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    activeIndex.value = (activeIndex.value + 1) % flatCandidates.value.length
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    activeIndex.value = (activeIndex.value - 1 + flatCandidates.value.length) % flatCandidates.value.length
  } else if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault()
    const picked = flatCandidates.value[activeIndex.value]
    if (picked) selectCandidate(picked)
  }
}

function selectCandidate(candidate: MapSearchCandidate) {
  dropdownOpen.value = false
  emit('previewChange', new Set())
  blurSearchInput()
  emit('commitCandidate', candidate)
}

function closeDropdown(): boolean {
  if (!dropdownOpen.value && !searchOpen.value) return false
  if (dropdownOpen.value) {
    dropdownOpen.value = false
    return true
  }
  if (searchQuery.value) {
    searchQuery.value = ''
    return true
  }
  searchOpen.value = false
  return true
}

defineExpose({
  openSearch,
  closeDropdown,
  isDropdownOpen: () => dropdownOpen.value
})
</script>

<template>
  <div class="w-full">
    <div
      class="relative isolate flex items-center gap-4 px-8 py-3 mobile:px-3 mobile:pl-[calc(var(--wui-layout-mobile-toggle-left,8px)+44px)]"
    >
      <div data-window-drag aria-hidden="true" class="absolute inset-0 -z-10 select-none" />

      <!-- 全局浏览器后退/前进导航（与其他页面保持一致） -->
      <web-ui-button-group aria-label="页面历史导航">
        <web-ui-tooltip content="后退" portal>
          <web-ui-button
            icon
            variant="glass"
            aria-label="后退"
            data-testid="map-nav-back-btn"
            :disabled="!canGoBack"
            @click="emit('goBack')"
          >
            <web-ui-icon :icon="lucideChevronLeft" />
          </web-ui-button>
        </web-ui-tooltip>
        <web-ui-tooltip content="前进" portal>
          <web-ui-button
            icon
            variant="glass"
            aria-label="前进"
            data-testid="map-nav-forward-btn"
            :disabled="!canGoForward"
            @click="emit('goForward')"
          >
            <web-ui-icon :icon="lucideChevronRight" />
          </web-ui-button>
        </web-ui-tooltip>
      </web-ui-button-group>

      <div ref="controlsRef" class="relative ml-auto flex min-w-0 items-center gap-3">
        <web-ui-button-group v-if="!(searchOpen && mobile)" aria-label="画布视图控制" data-testid="map-view-controls">
          <web-ui-tooltip :content="motionEnabled ? '暂停公转' : '恢复公转'" portal>
            <web-ui-button
              icon
              variant="glass"
              :aria-label="motionEnabled ? '暂停公转' : '恢复公转'"
              :aria-pressed="motionEnabled"
              data-testid="map-motion-toggle-btn"
              @click="emit('toggleMotion')"
            >
              <web-ui-icon :icon="motionEnabled ? icOutlineMotionPhotosOn : icOutlineMotionPhotosOff" />
            </web-ui-button>
          </web-ui-tooltip>
          <web-ui-tooltip content="缩小" portal>
            <web-ui-button
              icon
              variant="glass"
              aria-label="缩小"
              data-testid="map-zoom-out-btn"
              @click="emit('zoomOut')"
            >
              <web-ui-icon :icon="lucideZoomOut" />
            </web-ui-button>
          </web-ui-tooltip>
          <web-ui-tooltip content="放大" portal>
            <web-ui-button icon variant="glass" aria-label="放大" data-testid="map-zoom-in-btn" @click="emit('zoomIn')">
              <web-ui-icon :icon="lucideZoomIn" />
            </web-ui-button>
          </web-ui-tooltip>
          <web-ui-tooltip content="适应画布" portal>
            <web-ui-button
              icon
              variant="glass"
              aria-label="适应画布"
              data-testid="map-fit-view-btn"
              @click="emit('fitView')"
            >
              <web-ui-icon :icon="materialSymbolsMotionSensorActiveRounded" />
            </web-ui-button>
          </web-ui-tooltip>
        </web-ui-button-group>

        <web-ui-tooltip v-if="!searchOpen" content="搜索标签或资源" portal>
          <web-ui-button
            ref="searchButtonRef"
            icon
            variant="glass"
            aria-label="搜索标签或资源"
            data-testid="map-search-trigger"
            @click="openSearch"
          >
            <web-ui-icon :icon="lucideSearch" />
          </web-ui-button>
        </web-ui-tooltip>

        <web-ui-popover
          v-else
          ref="searchPopoverRef"
          trigger="none"
          placement="bottom-end"
          :open="dropdownOpen"
          class="map-search-popover"
        >
          <web-ui-input
            slot="trigger"
            ref="searchInputRef"
            :value="searchQuery"
            placeholder="搜索标签或资源…"
            aria-label="搜索标签或资源"
            autocomplete="off"
            clearable
            :clear-label="webUiClearLabel"
            class="w-60 min-w-0 max-w-full [--wui-input-width:100%]"
            data-testid="map-search-input"
            @input="handleSearchInput"
            @focus="handleSearchFocus"
            @keydown="handleKeydown"
          >
            <web-ui-icon slot="prefix" :icon="lucideSearch" />
          </web-ui-input>

          <div
            role="listbox"
            aria-label="星系搜索结果"
            aria-live="polite"
            data-testid="map-search-dropdown"
            class="map-search-results"
            @mousedown.prevent
          >
            <template v-if="flatCandidates.length > 0">
              <template v-if="starCandidates.length > 0">
                <div
                  v-if="searchQuery.trim()"
                  class="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-[#8a8a94] dark:text-neutral-400"
                >
                  标签
                </div>
                <button
                  v-for="(item, idx) in starCandidates"
                  :key="`star-${item.id}`"
                  type="button"
                  role="option"
                  :aria-selected="idx === activeIndex"
                  :data-testid="`map-search-option-${item.id}`"
                  class="map-search-option flex w-full items-center justify-between gap-2 text-left text-xs transition-colors"
                  :class="
                    idx === activeIndex
                      ? 'bg-[#1b1b20]/8 text-[#18181f] dark:bg-white/12 dark:text-white'
                      : 'text-[#3c3c46] hover:bg-[#1b1b20]/5 dark:text-neutral-200 dark:hover:bg-white/8'
                  "
                  @mouseenter="activeIndex = idx"
                  @click="selectCandidate(item)"
                >
                  <span class="flex min-w-0 items-center gap-2">
                    <span
                      class="inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium"
                      :class="tagClass(item.color)"
                    >
                      #
                    </span>
                    <span class="truncate font-medium">{{ item.name }}</span>
                  </span>
                  <span class="flex shrink-0 items-center gap-1.5 text-[11px] text-[#8a8a94] dark:text-neutral-400">
                    <span class="tabular-nums">{{ item.resourceCount }}</span>
                  </span>
                </button>
              </template>

              <template v-if="resourceCandidates.length > 0">
                <div class="px-2.5 pt-2 pb-1 text-[11px] font-medium text-[#8a8a94] dark:text-neutral-400">资源</div>
                <button
                  v-for="(item, rIdx) in resourceCandidates"
                  :key="`res-${item.id}`"
                  type="button"
                  role="option"
                  :aria-selected="starCandidates.length + rIdx === activeIndex"
                  :data-testid="`map-search-option-${item.id}`"
                  class="map-search-option flex w-full items-center justify-between gap-2 text-left text-xs transition-colors"
                  :class="
                    starCandidates.length + rIdx === activeIndex
                      ? 'bg-[#1b1b20]/8 text-[#18181f] dark:bg-white/12 dark:text-white'
                      : 'text-[#3c3c46] hover:bg-[#1b1b20]/5 dark:text-neutral-200 dark:hover:bg-white/8'
                  "
                  @mouseenter="activeIndex = starCandidates.length + rIdx"
                  @click="selectCandidate(item)"
                >
                  <span class="flex min-w-0 items-center gap-2">
                    <web-ui-icon :icon="resourceIcon(item.resourceKind)" :size="14" class="shrink-0 opacity-75" />
                    <span class="truncate font-medium">{{ item.title }}</span>
                  </span>
                  <span class="shrink-0 text-[11px] text-[#8a8a94] dark:text-neutral-400">
                    {{ item.kind === 'comet' ? '未标记' : item.shared ? '共享' : '资源' }}
                  </span>
                </button>
              </template>
            </template>
            <div v-else class="map-search-empty">
              <web-ui-empty title="未找到匹配的标签或资源" />
            </div>
          </div>
        </web-ui-popover>
      </div>
    </div>
  </div>
</template>
