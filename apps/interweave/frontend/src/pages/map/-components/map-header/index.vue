<script setup lang="ts">
import { akarIconsPause, akarIconsPlay } from '@greypan/icons/akar-icons'
import { cooliconsHash } from '@greypan/icons/coolicons'
import { lucideSearch, lucideZoomIn, lucideZoomOut } from '@greypan/icons/lucide'
import { materialSymbolsMotionSensorActiveRounded } from '@greypan/icons/material-symbols'
import type { WebUiEvent, WebUiInput, WebUiPopover } from '@greypan/web-ui'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

import PageHistoryNav from '@/components/page-history-nav/index.vue'
import { focusLitControl } from '@/composables/use-editor-focus-restore'
import { useExpandingField } from '@/composables/use-expanding-field'
import { webUiClearLabel } from '@/i18n'
import type { MapSearchCandidate } from '@/pages/map/-utils/map-session'
import { resourceIcon, tagIconClass } from '@/utils/library/presentation'

const props = defineProps<{
  candidates: readonly MapSearchCandidate[]
  searchResources?: (query: string) => Promise<MapSearchCandidate[]>
  untaggedCount?: number
  canGoBack: boolean
  canGoForward: boolean
  motionEnabled: boolean
  canToggleMotion?: boolean
  canZoomOut?: boolean
  canZoomIn?: boolean
  canFitView?: boolean
  canSearch?: boolean
  mobile: boolean
}>()

const emit = defineEmits<{
  goBack: []
  goForward: []
  toggleMotion: []
  zoomOut: []
  zoomIn: []
  fitView: []
  openUntaggedDrawer: []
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

const remoteResourceCandidates = ref<Extract<MapSearchCandidate, { kind: 'planet' | 'comet' }>[]>([])
let remoteSearchTimer: ReturnType<typeof setTimeout> | null = null
let remoteSearchSeq = 0

watch(searchQuery, raw => {
  if (remoteSearchTimer) {
    clearTimeout(remoteSearchTimer)
    remoteSearchTimer = null
  }
  const q = raw.trim()
  if (!q || !props.searchResources) {
    remoteSearchSeq += 1
    remoteResourceCandidates.value = []
    return
  }
  const seq = ++remoteSearchSeq
  remoteSearchTimer = setTimeout(() => {
    remoteSearchTimer = null
    void props.searchResources?.(q).then(hits => {
      if (seq !== remoteSearchSeq) return
      remoteResourceCandidates.value = hits.filter(
        (c): c is Extract<MapSearchCandidate, { kind: 'planet' | 'comet' }> => c.kind !== 'star'
      )
    })
  }, 150)
})

onBeforeUnmount(() => {
  if (remoteSearchTimer) {
    clearTimeout(remoteSearchTimer)
    remoteSearchTimer = null
  }
})

const resourceCandidates = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return []
  const localResources = props.candidates.filter(
    (c): c is Extract<MapSearchCandidate, { kind: 'planet' | 'comet' }> => c.kind !== 'star'
  )
  if (localResources.length === 0 && remoteResourceCandidates.value.length > 0) {
    return remoteResourceCandidates.value.slice(0, 10)
  }
  const matches = localResources.filter(r => r.title.toLowerCase().includes(q))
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
      <PageHistoryNav
        class="mobile:hidden"
        :can-go-back="canGoBack"
        :can-go-forward="canGoForward"
        back-test-id="map-nav-back-btn"
        forward-test-id="map-nav-forward-btn"
        @back="emit('goBack')"
        @forward="emit('goForward')"
      />

      <div ref="controlsRef" class="relative ml-auto flex min-w-0 items-center gap-3">
        <web-ui-tooltip
          v-if="(untaggedCount ?? 0) > 0 && !(searchOpen && mobile)"
          :content="`查看 ${untaggedCount} 项未分类资源`"
          portal
        >
          <web-ui-button
            size="small"
            class="[--wui-button-cursor:pointer]"
            data-testid="map-untagged-btn"
            @click="emit('openUntaggedDrawer')"
          >
            未分类 · {{ untaggedCount }}
          </web-ui-button>
        </web-ui-tooltip>

        <web-ui-tooltip v-if="!(searchOpen && mobile)" :content="motionEnabled ? '静止' : '运动'" portal>
          <web-ui-button
            icon
            aria-label="公转动画"
            :aria-pressed="motionEnabled"
            :disabled="canToggleMotion === false"
            data-testid="map-motion-toggle-btn"
            @click="emit('toggleMotion')"
          >
            <web-ui-icon :icon="motionEnabled ? akarIconsPause : akarIconsPlay" />
          </web-ui-button>
        </web-ui-tooltip>

        <web-ui-button-group v-if="!(searchOpen && mobile)" aria-label="画布视图控制" data-testid="map-view-controls">
          <web-ui-tooltip content="缩小" portal>
            <web-ui-button
              icon
              aria-label="缩小"
              :disabled="canZoomOut === false"
              data-testid="map-zoom-out-btn"
              @click="emit('zoomOut')"
            >
              <web-ui-icon :icon="lucideZoomOut" />
            </web-ui-button>
          </web-ui-tooltip>
          <web-ui-tooltip content="放大" portal>
            <web-ui-button
              icon
              aria-label="放大"
              :disabled="canZoomIn === false"
              data-testid="map-zoom-in-btn"
              @click="emit('zoomIn')"
            >
              <web-ui-icon :icon="lucideZoomIn" />
            </web-ui-button>
          </web-ui-tooltip>
          <web-ui-tooltip content="适应画布" portal>
            <web-ui-button
              icon
              aria-label="适应画布"
              :disabled="canFitView === false"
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
            aria-label="搜索标签或资源"
            :disabled="canSearch === false"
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
          class="[--map-search-radius:18px] [--map-search-padding:8px] [--wui-radius-menu:calc(var(--map-search-radius)+var(--map-search-padding))] [--wui-popover-padding:0px]"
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
            class="wui-no-select overflow-auto w-60 max-w-[80vw] max-h-80 p-(--map-search-padding) [scrollbar-width:thin] [scrollbar-color:var(--wui-scrollbar-handle,rgb(0_0_0/0.39))_transparent]"
            @mousedown.prevent
          >
            <template v-if="flatCandidates.length > 0">
              <template v-if="starCandidates.length > 0">
                <div
                  v-if="searchQuery.trim()"
                  class="px-2.5 pt-1.5 pb-1 text-xs font-medium text-(--wui-color-text-secondary)"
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
                  class="flex w-full items-center justify-between gap-2 rounded-(--map-search-radius) px-3 py-2 text-left text-xs"
                  :class="
                    idx === activeIndex
                      ? 'bg-(--wui-color-state-layer-active) text-(--wui-color-text)'
                      : 'text-(--wui-color-text) hover:bg-(--wui-color-state-layer-hover)'
                  "
                  @mouseenter="activeIndex = idx"
                  @click="selectCandidate(item)"
                >
                  <span class="flex min-w-0 items-center gap-2">
                    <web-ui-icon
                      :icon="cooliconsHash"
                      :size="14"
                      class="shrink-0"
                      :class="tagIconClass(item.color)"
                      aria-hidden="true"
                    />
                    <span class="truncate font-medium">{{ item.name }}</span>
                  </span>
                  <span class="flex shrink-0 items-center gap-1.5 text-xs text-(--wui-color-text-secondary)">
                    <span class="tabular-nums">{{ item.resourceCount }}</span>
                  </span>
                </button>
              </template>

              <template v-if="resourceCandidates.length > 0">
                <div class="px-2.5 pt-2 pb-1 text-xs font-medium text-(--wui-color-text-secondary)">资源</div>
                <button
                  v-for="(item, rIdx) in resourceCandidates"
                  :key="`res-${item.id}`"
                  type="button"
                  role="option"
                  :aria-selected="starCandidates.length + rIdx === activeIndex"
                  :data-testid="`map-search-option-${item.id}`"
                  class="flex w-full items-center justify-between gap-2 rounded-(--map-search-radius) px-3 py-2 text-left text-xs"
                  :class="
                    starCandidates.length + rIdx === activeIndex
                      ? 'bg-(--wui-color-state-layer-active) text-(--wui-color-text)'
                      : 'text-(--wui-color-text) hover:bg-(--wui-color-state-layer-hover)'
                  "
                  @mouseenter="activeIndex = starCandidates.length + rIdx"
                  @click="selectCandidate(item)"
                >
                  <span class="flex min-w-0 items-center gap-2">
                    <web-ui-icon :icon="resourceIcon(item.resourceKind)" :size="14" class="shrink-0 opacity-75" />
                    <span class="truncate font-medium">{{ item.title }}</span>
                  </span>
                  <span class="shrink-0 text-xs text-(--wui-color-text-secondary)">
                    {{ item.kind === 'comet' ? '未标记' : item.shared ? '共享' : '资源' }}
                  </span>
                </button>
              </template>
            </template>
            <div
              v-else
              class="grid min-h-30 place-items-center [--wui-empty-min-height:0px] [--wui-empty-padding:12px]"
            >
              <web-ui-empty title="未找到匹配的标签或资源" />
            </div>
          </div>
        </web-ui-popover>
      </div>
    </div>
  </div>
</template>
