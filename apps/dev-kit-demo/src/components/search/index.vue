<script setup lang="ts">
import { createSearchController } from '@greypan/doc-demo-kit'
import type { WebUiEvent, WebUiInput, WebUiPopover } from '@greypan/web-ui'
import { navigatePopoverLinks } from '@greypan/web-ui/components/popover'
import { lucideSearch } from '@greypan/web-ui/icons'
import { computed, onMounted, onScopeDispose, onUpdated, ref, shallowRef, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'

import { currentLocale } from '@/i18n/locale'
import { getSearchItemsFromRoutes } from '@/router/meta'

const props = defineProps<{
  open: boolean
  controls?: HTMLElement | null
}>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()
const router = useRouter()

const input = ref<WebUiInput>()
const results = ref<HTMLDivElement>()
const popover = ref<WebUiPopover>()

const controller = createSearchController({
  items: () => getSearchItemsFromRoutes(router.getRoutes()),
  onOpenChange: next => emit('update:open', next),
  navigateLinks: navigatePopoverLinks
})
const snapshot = shallowRef(controller.getSnapshot())
const unsubscribe = controller.subscribe(() => {
  snapshot.value = controller.getSnapshot()
})

function syncController() {
  controller.syncElements({
    controls: props.controls ?? null,
    input: props.open ? (input.value ?? null) : null,
    popover: props.open ? (popover.value ?? null) : null,
    results: props.open ? (results.value ?? null) : null
  })
  controller.syncOpen(props.open)
}

onMounted(syncController)
onUpdated(syncController)
watch([() => props.controls, () => props.open], syncController, { flush: 'post' })

onScopeDispose(() => {
  unsubscribe()
  controller.dispose()
})

interface MatchSegment {
  text: string
  match: boolean
}

/** 从路由路径推导所属包名，用于区分不同包下的同名条目。 */
function groupName(path: string): string | undefined {
  const [pkg, module] = path.split('/').filter(Boolean)
  return pkg && module ? `@greypan/${pkg}` : undefined
}

/** 按查询词切分文本，供模板渲染 accent 高亮片段。 */
function highlightSegments(text: string, query: string): MatchSegment[] {
  const needle = query.trim()
  if (!needle) return [{ text, match: false }]
  const lowerText = text.toLocaleLowerCase()
  const lowerNeedle = needle.toLocaleLowerCase()
  const segments: MatchSegment[] = []
  let cursor = 0
  while (cursor < text.length) {
    const index = lowerText.indexOf(lowerNeedle, cursor)
    if (index === -1) {
      segments.push({ text: text.slice(cursor), match: false })
      break
    }
    if (index > cursor) segments.push({ text: text.slice(cursor, index), match: false })
    segments.push({ text: text.slice(index, index + needle.length), match: true })
    cursor = index + needle.length
  }
  return segments
}

const displayMatches = computed(() => {
  const items = snapshot.value.matches.map(item => ({
    path: item.path,
    label: currentLocale.value === 'zh-CN' ? item.zh : item.en
  }))
  const labelCounts = new Map<string, number>()
  for (const { label } of items) labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1)
  return items.map(({ path, label }) => ({
    path,
    segments: highlightSegments(label, snapshot.value.displayQuery),
    group: (labelCounts.get(label) ?? 0) > 1 ? groupName(path) : undefined
  }))
})

function onInput(event: WebUiEvent<WebUiInput, 'input'>) {
  controller.setQuery(event.target.value)
}
</script>

<template>
  <div class="relative min-w-0" @keydown="controller.handleKeydown">
    <web-ui-tooltip v-if="!open" content="搜索" portal>
      <web-ui-button icon aria-label="搜索" @click="controller.openSearch()">
        <web-ui-icon :icon="lucideSearch" />
      </web-ui-button>
    </web-ui-tooltip>
    <web-ui-popover
      v-else
      ref="popover"
      trigger="none"
      placement="bottom-end"
      :open="snapshot.popoverOpen"
      class="demo-search-popover"
    >
      <web-ui-input
        slot="trigger"
        ref="input"
        :value="snapshot.query"
        clearable
        autocomplete="off"
        placeholder="搜索页面和模块"
        aria-label="搜索页面和模块"
        class="w-60 min-w-0 max-w-full [--wui-input-width:100%]"
        @input="onInput"
      >
        <web-ui-icon slot="prefix" :icon="lucideSearch" />
      </web-ui-input>
      <div ref="results" class="demo-search-results" aria-label="搜索结果" aria-live="polite">
        <template v-if="displayMatches.length">
          <RouterLink
            v-for="result in displayMatches"
            :key="result.path"
            :to="result.path"
            :tabindex="-1"
            class="demo-search-link text-sm hover:bg-[#1b1b20]/5 focus:bg-[#1b1b20]/5 dark:hover:bg-white/10 dark:focus:bg-white/10"
            @click="controller.handleResultClick"
          >
            <span class="demo-search-label block">
              <template v-for="(segment, segmentIndex) in result.segments" :key="segmentIndex">
                <mark v-if="segment.match" class="demo-search-highlight">{{ segment.text }}</mark>
                <template v-else>{{ segment.text }}</template>
              </template>
            </span>
            <span
              v-if="result.group"
              class="demo-search-group mt-0.5 block text-xs text-(--wui-color-text-secondary)"
              >{{ result.group }}</span
            >
          </RouterLink>
        </template>
        <div v-else class="demo-search-empty"><web-ui-empty title="没有匹配结果" /></div>
      </div>
    </web-ui-popover>
  </div>
</template>
