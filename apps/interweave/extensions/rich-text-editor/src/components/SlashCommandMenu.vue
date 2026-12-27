<script setup lang="ts">
import {
  COMMAND_PRIORITY_HIGH,
  getDOMSelection,
  getDOMSelectionRange,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_UP_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_ESCAPE_COMMAND,
  type LexicalEditor
} from 'lexical'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import {
  detectSlashTrigger,
  executeSlashCommand,
  filterSlashCommands,
  getSlashCommandItems,
  type SlashCommandItem
} from '../editor/slash-commands'

const props = defineProps<{
  editor: LexicalEditor | null
  scrollContainer: HTMLElement | null
  interactive: boolean
  isComposing: boolean
}>()

const visible = ref(false)
const query = ref('')
const replaceLength = ref(1)
const selectedIndex = ref(0)
const topPx = ref(0)
const leftPx = ref(0)
const dismissedUntilChange = ref(false)

const allItems = ref<SlashCommandItem[]>(getSlashCommandItems())
const filteredItems = computed(() => filterSlashCommands(allItems.value, query.value))

function labelForItem(item: SlashCommandItem): string {
  switch (item.id) {
    case 'paragraph':
      return '正文段落'
    case 'h1':
      return '一级标题'
    case 'h2':
      return '二级标题'
    case 'h3':
      return '三级标题'
    case 'bullet':
      return '无序列表'
    case 'number':
      return '有序列表'
    case 'check':
      return '待办清单'
    case 'quote':
      return '引用块'
    case 'code':
      return '代码块'
    case 'table':
      return '表格 (3×3)'
    case 'hr':
      return '分隔线'
    default:
      if (item.tag === 'iw-callout') return '提示框组件'
      return item.tag ? `自定义组件 <${item.tag}>` : item.id
  }
}

function hintForItem(item: SlashCommandItem): string {
  switch (item.id) {
    case 'paragraph':
      return '普通文本'
    case 'h1':
      return '#'
    case 'h2':
      return '##'
    case 'h3':
      return '###'
    case 'bullet':
      return '-'
    case 'number':
      return '1.'
    case 'check':
      return '- [ ]'
    case 'quote':
      return '>'
    case 'code':
      return '```'
    case 'table':
      return '| | |'
    case 'hr':
      return '---'
    default:
      return item.tag ? `<${item.tag}>` : ''
  }
}

function close() {
  visible.value = false
  selectedIndex.value = 0
}

function getShadowAwareDomSelection(rootEl: HTMLElement): Selection | null {
  const rootNode = rootEl.getRootNode()
  if (
    rootNode &&
    'getSelection' in rootNode &&
    typeof (rootNode as ShadowRoot & { getSelection?: () => Selection | null }).getSelection === 'function'
  ) {
    const shadowSel = (rootNode as ShadowRoot & { getSelection: () => Selection | null }).getSelection()
    if (shadowSel) return shadowSel
  }
  return getDOMSelection(rootEl.ownerDocument.defaultView)
}

function syncSlashMenu() {
  const editor = props.editor
  const container = props.scrollContainer
  if (!editor || !container || !props.interactive || props.isComposing) {
    close()
    return
  }

  const trigger = detectSlashTrigger(editor)
  if (!trigger) {
    dismissedUntilChange.value = false
    close()
    return
  }

  if (dismissedUntilChange.value) {
    close()
    return
  }

  allItems.value = getSlashCommandItems()
  query.value = trigger.query
  replaceLength.value = trigger.replaceLength
  const list = filterSlashCommands(allItems.value, trigger.query)
  if (list.length === 0) {
    close()
    return
  }

  if (selectedIndex.value >= list.length) {
    selectedIndex.value = 0
  }

  const rootEl = editor.getRootElement()
  if (!rootEl) {
    close()
    return
  }

  const domSel = getShadowAwareDomSelection(rootEl)
  const range = domSel ? getDOMSelectionRange(domSel, rootEl) : null
  const containerRect = container.getBoundingClientRect()

  let anchorBottom = containerRect.top + 48
  let anchorLeft = containerRect.left + 48

  if (range) {
    const rect = range.getBoundingClientRect()
    if (rect.height > 0 || rect.top > 0) {
      anchorBottom = rect.bottom
      anchorLeft = rect.left
    }
  }

  const menuWidth = 240
  topPx.value = Math.max(8, anchorBottom - containerRect.top + container.scrollTop + 6)
  leftPx.value = Math.min(
    Math.max(8, anchorLeft - containerRect.left),
    Math.max(8, container.clientWidth - menuWidth - 8)
  )
  visible.value = true
}

function selectItem(item: SlashCommandItem) {
  if (!props.editor || !props.interactive) return
  const len = replaceLength.value
  close()
  executeSlashCommand(props.editor, item, len)
}

let unregisters: Array<() => void> = []

function cleanupListeners() {
  for (const fn of unregisters) fn()
  unregisters = []
}

watch(
  () => [props.editor, props.interactive] as const,
  ([editor, interactive]) => {
    cleanupListeners()
    if (!editor || !interactive) {
      close()
      return
    }

    unregisters.push(
      editor.registerUpdateListener(() => {
        syncSlashMenu()
      }),
      editor.registerCommand(
        KEY_ARROW_DOWN_COMMAND,
        event => {
          if (!visible.value || filteredItems.value.length === 0) return false
          event?.preventDefault()
          selectedIndex.value = (selectedIndex.value + 1) % filteredItems.value.length
          return true
        },
        COMMAND_PRIORITY_HIGH
      ),
      editor.registerCommand(
        KEY_ARROW_UP_COMMAND,
        event => {
          if (!visible.value || filteredItems.value.length === 0) return false
          event?.preventDefault()
          selectedIndex.value = (selectedIndex.value - 1 + filteredItems.value.length) % filteredItems.value.length
          return true
        },
        COMMAND_PRIORITY_HIGH
      ),
      editor.registerCommand(
        KEY_ENTER_COMMAND,
        event => {
          if (!visible.value || filteredItems.value.length === 0) return false
          const item = filteredItems.value[selectedIndex.value]
          if (!item) return false
          event?.preventDefault()
          selectItem(item)
          return true
        },
        COMMAND_PRIORITY_HIGH
      ),
      editor.registerCommand(
        KEY_ESCAPE_COMMAND,
        event => {
          if (!visible.value) return false
          event?.preventDefault()
          dismissedUntilChange.value = true
          close()
          return true
        },
        COMMAND_PRIORITY_HIGH
      )
    )
  },
  { immediate: true }
)

watch(
  () => props.isComposing,
  composing => {
    if (composing) {
      close()
    } else {
      syncSlashMenu()
    }
  }
)

onBeforeUnmount(() => {
  cleanupListeners()
})

defineExpose({ close, syncSlashMenu })
</script>

<template>
  <div
    v-if="visible && filteredItems.length > 0"
    class="iw-rte-slash-menu"
    data-testid="slash-menu"
    role="listbox"
    aria-label="插入块命令菜单"
    :style="{ top: `${topPx}px`, left: `${leftPx}px` }"
    @mousedown.prevent
  >
    <button
      v-for="(item, idx) in filteredItems"
      :key="item.id"
      type="button"
      role="option"
      class="iw-rte-slash-item"
      :class="{ 'is-selected': idx === selectedIndex }"
      :aria-selected="idx === selectedIndex"
      :data-testid="`slash-item-${item.id}`"
      @mouseenter="selectedIndex = idx"
      @click="selectItem(item)"
    >
      <span class="iw-rte-slash-label">{{ labelForItem(item) }}</span>
      <span class="iw-rte-slash-hint">{{ hintForItem(item) }}</span>
    </button>
  </div>
</template>

<style scoped>
.iw-rte-slash-menu {
  position: absolute;
  z-index: 45;

  overflow-y: auto;

  width: 240px;
  max-height: 280px;
  padding: 6px;
  border: 1px solid var(--wui-color-border, rgb(128 128 128 / 0.24));
  border-radius: 8px;

  color: var(--wui-color-text, inherit);

  background: var(--wui-color-surface, var(--wui-color-surface, #fff));
  box-shadow: 0 10px 28px rgb(0 0 0 / 0.16);
}

.iw-rte-slash-item {
  cursor: pointer;

  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;

  width: 100%;
  padding: 6.4px 8px;
  border: none;
  border-radius: 6px;

  font-size: 13px;
  color: inherit;
  text-align: left;

  background: transparent;
}

.iw-rte-slash-item.is-selected,
.iw-rte-slash-item:hover {
  background: color-mix(in srgb, var(--wui-color-accent, #3b82f6) 14%, transparent);
}

.iw-rte-slash-label {
  font-weight: 500;
}

.iw-rte-slash-hint {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  color: var(--wui-color-text-secondary, #6b7280);
}
</style>
