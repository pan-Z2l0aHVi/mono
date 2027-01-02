<script setup lang="ts">
import { $getTaskListItemChecked, $isListItemNode, $setTaskListItemChecked } from '@lexical/list'
import { $getNearestNodeFromDOMNode, $getNodeByKey, type LexicalEditor } from 'lexical'
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

import { useRteI18n } from '../i18n'

const { t } = useRteI18n()

const props = defineProps<{
  editor: LexicalEditor | null
  scrollContainer: HTMLElement | null
  interactive: boolean
}>()

interface ChecklistControlItem {
  key: string
  checked: boolean
  top: number
  left: number
}

const CHECKBOX_SIZE = 18

const items = ref<ChecklistControlItem[]>([])

let rafId: number | null = null
let unregisterUpdate: (() => void) | null = null
let resizeObserver: ResizeObserver | null = null
let mutationObserver: MutationObserver | null = null
let observedRoot: HTMLElement | null = null

function cancelScheduledSync() {
  if (rafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(rafId)
  }
  rafId = null
}

function scheduleSync() {
  if (rafId !== null) return
  if (typeof requestAnimationFrame === 'function') {
    rafId = requestAnimationFrame(() => {
      rafId = null
      syncItems()
    })
  } else {
    syncItems()
  }
}

function syncItems() {
  const editor = props.editor
  const container = props.scrollContainer
  const rootEl = editor?.getRootElement() ?? null
  if (!editor || !container || !rootEl) {
    items.value = []
    return
  }
  const containerRect = container.getBoundingClientRect()
  const next: ChecklistControlItem[] = []
  editor.read(() => {
    for (const li of rootEl.querySelectorAll<HTMLLIElement>('li[role="checkbox"]')) {
      const node = $getNearestNodeFromDOMNode(li)
      if (!$isListItemNode(node)) continue
      const checked = $getTaskListItemChecked(node)
      if (checked === undefined) continue
      const rect = li.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) continue
      const lineHeight = Number.parseFloat(getComputedStyle(li).lineHeight) || 24
      next.push({
        key: node.getKey(),
        checked,
        top: rect.top - containerRect.top + container.scrollTop + Math.max(0, (lineHeight - CHECKBOX_SIZE) / 2),
        left: rect.left - containerRect.left + container.scrollLeft
      })
    }
  })
  items.value = next
}

function toggleItem(key: string) {
  const editor = props.editor
  if (!editor || !props.interactive) return
  editor.update(() => {
    const node = $getNodeByKey(key)
    if (!$isListItemNode(node)) return
    const checked = $getTaskListItemChecked(node)
    if (checked === undefined) return
    $setTaskListItemChecked(node, !checked)
  })
}

function observeRoot(rootEl: HTMLElement | null) {
  if (observedRoot === rootEl) return
  mutationObserver?.disconnect()
  mutationObserver = null
  observedRoot = rootEl
  if (!rootEl || typeof MutationObserver === 'undefined') return
  mutationObserver = new MutationObserver(scheduleSync)
  mutationObserver.observe(rootEl, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-checked', 'class', 'role']
  })
}

watch(
  () => [props.editor, props.scrollContainer] as const,
  ([editor, container], prev) => {
    unregisterUpdate?.()
    unregisterUpdate = null
    if (prev?.[1]) {
      prev[1].removeEventListener('scroll', scheduleSync)
    }
    resizeObserver?.disconnect()
    resizeObserver = null
    observeRoot(null)

    if (!editor || !container) {
      cancelScheduledSync()
      items.value = []
      return
    }

    unregisterUpdate = editor.registerUpdateListener(scheduleSync)
    container.addEventListener('scroll', scheduleSync, { passive: true })
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleSync)
      resizeObserver.observe(container)
    }
    observeRoot(editor.getRootElement())
    void nextTick(scheduleSync)
    scheduleSync()
  },
  { immediate: true }
)

watch(
  () => props.interactive,
  () => {
    scheduleSync()
  }
)

onBeforeUnmount(() => {
  cancelScheduledSync()
  unregisterUpdate?.()
  unregisterUpdate = null
  resizeObserver?.disconnect()
  resizeObserver = null
  mutationObserver?.disconnect()
  mutationObserver = null
  observedRoot = null
  props.scrollContainer?.removeEventListener('scroll', scheduleSync)
})
</script>

<template>
  <div v-if="items.length > 0" class="iw-rte-checklist-controls" data-testid="checklist-controls">
    <span
      v-for="item in items"
      :key="item.key"
      class="iw-rte-checklist-control"
      :style="{ top: `${item.top}px`, left: `${item.left}px` }"
    >
      <web-ui-checkbox
        :checked="item.checked"
        :disabled="!interactive"
        :data-checklist-key="item.key"
        @mousedown.prevent
        @change="toggleItem(item.key)"
      >
        <span class="iw-rte-checklist-accessible-label">
          {{ item.checked ? t('uncheckTodo') : t('checkTodo') }}
        </span>
      </web-ui-checkbox>
    </span>
  </div>
</template>

<style scoped>
.iw-rte-checklist-controls {
  pointer-events: none;
  position: absolute;
  z-index: 3;
  inset: 0;
}

.iw-rte-checklist-control {
  pointer-events: auto;

  position: absolute;

  display: inline-flex;
  align-items: center;

  line-height: 1;
}

.iw-rte-checklist-accessible-label {
  position: absolute;

  overflow: hidden;

  width: 1px;
  height: 1px;

  white-space: nowrap;

  clip-path: inset(50%);
}
</style>
