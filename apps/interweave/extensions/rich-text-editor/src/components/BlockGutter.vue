<script setup lang="ts">
import {
  lucideArrowDown,
  lucideArrowUp,
  lucideCopy,
  lucideGripVertical,
  lucidePlus,
  lucideTrash2
} from '@greypan/icons/lucide'
import { $getRoot, $getSelection, $isRangeSelection, type LexicalEditor } from 'lexical'
import { onBeforeUnmount, ref, watch } from 'vue'

import {
  $getTopLevelBlock,
  deleteBlock,
  duplicateBlock,
  insertParagraphAfterBlock,
  moveBlockDown,
  moveBlockUp,
  reorderBlock,
  turnBlockInto,
  type BlockKind
} from '../editor/block-ops'

const BLOCK_DND_MIME = 'application/x-interweave-lexical-block'

const props = defineProps<{
  editor: LexicalEditor | null
  scrollContainer: HTMLElement | null
  interactive: boolean
  sessionSeq: number
}>()

const activeNodeKey = ref<string | null>(null)
const gutterTopPx = ref(0)
const gutterLeftPx = ref(0)
const isCompactMobile = ref(false)
const menuOpen = ref(false)
const menuTopPx = ref(0)
const menuLeftPx = ref(0)

const dropIndicatorTopPx = ref<number | null>(null)
let dropTargetKey: string | null = null
let dropPlacement: 'before' | 'after' = 'after'

function close() {
  menuOpen.value = false
  dropIndicatorTopPx.value = null
  dropTargetKey = null
}

function hideAll() {
  close()
  activeNodeKey.value = null
}

function findTopLevelBlockElement(clientY: number): { key: string; el: HTMLElement } | null {
  const editor = props.editor
  if (!editor) return null
  const rootEl = editor.getRootElement()
  if (!rootEl) return null

  const keys: string[] = []
  editor.getEditorState().read(() => {
    for (const child of $getRoot().getChildren()) {
      keys.push(child.getKey())
    }
  })

  for (const key of keys) {
    const el = editor.getElementByKey(key)
    if (!el) continue
    const rect = el.getBoundingClientRect()
    if (clientY >= rect.top - 4 && clientY <= rect.bottom + 4) {
      return { key, el }
    }
  }
  return null
}

function positionGutterForElement(el: HTMLElement) {
  const container = props.scrollContainer
  if (!container) return
  const containerRect = container.getBoundingClientRect()
  const rect = el.getBoundingClientRect()
  const compact = container.clientWidth < 640
  isCompactMobile.value = compact

  gutterTopPx.value = Math.max(4, rect.top - containerRect.top + container.scrollTop + 2)
  if (compact) {
    // On mobile (< 640px), anchor compact button at top-right of active block so it never clips left edge
    gutterLeftPx.value = Math.max(8, container.clientWidth - 40)
  } else {
    gutterLeftPx.value = Math.max(20, rect.left - containerRect.left - 58)
  }
}

function isPointerInsideTableCorridor(clientX: number, clientY: number): boolean {
  const rootEl = props.editor?.getRootElement()
  if (!rootEl) return false
  for (const tableEl of rootEl.querySelectorAll('table')) {
    const rect = tableEl.getBoundingClientRect()
    if (
      clientX >= rect.left - 36 &&
      clientX <= rect.right + 12 &&
      clientY >= rect.top - 32 &&
      clientY <= rect.bottom + 12
    ) {
      return true
    }
  }
  return false
}

function handlePointerMove(event: PointerEvent) {
  if (!props.interactive || !props.editor || !props.scrollContainer) return
  if (props.scrollContainer.clientWidth < 640) return
  if (menuOpen.value) return
  if (
    (event.target instanceof Element && event.target.closest('table, [data-table-controls="true"]')) ||
    isPointerInsideTableCorridor(event.clientX, event.clientY)
  ) {
    activeNodeKey.value = null
    return
  }

  const hit = findTopLevelBlockElement(event.clientY)
  if (!hit) return
  activeNodeKey.value = hit.key
  positionGutterForElement(hit.el)
}

function syncActiveBlockFromSelection() {
  const editor = props.editor
  const container = props.scrollContainer
  if (!editor || !container || !props.interactive) {
    hideAll()
    return
  }

  let key: string | null = null
  editor.getEditorState().read(() => {
    const selection = $getSelection()
    if (!$isRangeSelection(selection)) return
    const top = $getTopLevelBlock(selection.anchor.getNode())
    if (top) {
      key = top.getKey()
    }
  })

  if (!key) {
    if (container.clientWidth < 640 && !menuOpen.value) {
      activeNodeKey.value = null
    }
    return
  }

  const el = editor.getElementByKey(key)
  if (el) {
    activeNodeKey.value = key
    positionGutterForElement(el)
  }
}

function handlePlusClick() {
  if (!props.editor || !props.interactive || !activeNodeKey.value) return
  close()
  insertParagraphAfterBlock(props.editor, activeNodeKey.value, '/')
}

function toggleBlockMenu() {
  if (!props.interactive || !activeNodeKey.value || !props.scrollContainer) return
  if (menuOpen.value) {
    menuOpen.value = false
    return
  }
  const container = props.scrollContainer
  const menuWidth = 200
  menuTopPx.value = gutterTopPx.value + 28
  menuLeftPx.value = Math.min(Math.max(8, gutterLeftPx.value), Math.max(8, container.clientWidth - menuWidth - 8))
  menuOpen.value = true
}

function handleTurnInto(kind: BlockKind) {
  if (!props.editor || !activeNodeKey.value || !props.interactive) return
  turnBlockInto(props.editor, activeNodeKey.value, kind)
  close()
}

function handleMoveUp() {
  if (!props.editor || !activeNodeKey.value || !props.interactive) return
  moveBlockUp(props.editor, activeNodeKey.value)
  close()
}

function handleMoveDown() {
  if (!props.editor || !activeNodeKey.value || !props.interactive) return
  moveBlockDown(props.editor, activeNodeKey.value)
  close()
}

function handleDuplicate() {
  if (!props.editor || !activeNodeKey.value || !props.interactive) return
  duplicateBlock(props.editor, activeNodeKey.value)
  close()
}

function handleDelete() {
  if (!props.editor || !activeNodeKey.value || !props.interactive) return
  deleteBlock(props.editor, activeNodeKey.value)
  hideAll()
}

function handleDragStart(event: DragEvent) {
  if (!props.interactive || !activeNodeKey.value || !event.dataTransfer) {
    event.preventDefault()
    return
  }
  close()
  const payload = JSON.stringify({
    sessionSeq: props.sessionSeq,
    nodeKey: activeNodeKey.value
  })
  event.dataTransfer.setData(BLOCK_DND_MIME, payload)
  event.dataTransfer.effectAllowed = 'move'
}

function handleDragOver(event: DragEvent) {
  if (!props.interactive || !event.dataTransfer) return
  // Only intercept our own block drag MIME so external file/text drags pass through untouched
  if (!event.dataTransfer.types.includes(BLOCK_DND_MIME)) return

  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'

  const hit = findTopLevelBlockElement(event.clientY)
  const container = props.scrollContainer
  if (!hit || !container) {
    dropIndicatorTopPx.value = null
    dropTargetKey = null
    return
  }

  const rect = hit.el.getBoundingClientRect()
  const containerRect = container.getBoundingClientRect()
  const midpoint = rect.top + rect.height / 2
  dropTargetKey = hit.key
  dropPlacement = event.clientY < midpoint ? 'before' : 'after'
  dropIndicatorTopPx.value =
    (dropPlacement === 'before' ? rect.top : rect.bottom) - containerRect.top + container.scrollTop
}

function handleDrop(event: DragEvent) {
  if (!props.interactive || !props.editor || !event.dataTransfer) return
  if (!event.dataTransfer.types.includes(BLOCK_DND_MIME)) return

  event.preventDefault()
  const raw = event.dataTransfer.getData(BLOCK_DND_MIME)
  dropIndicatorTopPx.value = null

  try {
    const parsed = JSON.parse(raw) as { sessionSeq?: number; nodeKey?: string }
    if (
      parsed.sessionSeq !== props.sessionSeq ||
      !parsed.nodeKey ||
      !dropTargetKey ||
      parsed.nodeKey === dropTargetKey
    ) {
      return
    }
    reorderBlock(props.editor, parsed.nodeKey, dropTargetKey, dropPlacement)
  } catch {
    // Ignore malformed payload
  } finally {
    dropTargetKey = null
  }
}

function handleDragLeave() {
  dropIndicatorTopPx.value = null
}

function handleDocumentPointerDown(event: PointerEvent) {
  if (!menuOpen.value) return
  const path = event.composedPath()
  const clickedInside = path.some(
    node => node instanceof HTMLElement && (node.dataset.blockGutter === 'true' || node.dataset.blockMenu === 'true')
  )
  if (!clickedInside) {
    menuOpen.value = false
  }
}

let unregisterUpdate: (() => void) | null = null
let resizeObserver: ResizeObserver | null = null

watch(
  () => [props.editor, props.scrollContainer, props.interactive] as const,
  ([editor, container, interactive], prev) => {
    unregisterUpdate?.()
    unregisterUpdate = null
    if (prev?.[1]) {
      prev[1].removeEventListener('pointermove', handlePointerMove)
      prev[1].removeEventListener('dragover', handleDragOver)
      prev[1].removeEventListener('drop', handleDrop)
      prev[1].removeEventListener('dragleave', handleDragLeave)
      prev[1].ownerDocument.removeEventListener('pointerdown', handleDocumentPointerDown)
    }
    resizeObserver?.disconnect()
    resizeObserver = null

    if (!editor || !container || !interactive) {
      hideAll()
      return
    }

    unregisterUpdate = editor.registerUpdateListener(() => {
      syncActiveBlockFromSelection()
    })
    container.addEventListener('pointermove', handlePointerMove, { passive: true })
    container.addEventListener('dragover', handleDragOver)
    container.addEventListener('drop', handleDrop)
    container.addEventListener('dragleave', handleDragLeave)
    container.ownerDocument.addEventListener('pointerdown', handleDocumentPointerDown)

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        isCompactMobile.value = container.clientWidth < 640
        syncActiveBlockFromSelection()
      })
      resizeObserver.observe(container)
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  unregisterUpdate?.()
  if (props.scrollContainer) {
    props.scrollContainer.removeEventListener('pointermove', handlePointerMove)
    props.scrollContainer.removeEventListener('dragover', handleDragOver)
    props.scrollContainer.removeEventListener('drop', handleDrop)
    props.scrollContainer.removeEventListener('dragleave', handleDragLeave)
    props.scrollContainer.ownerDocument.removeEventListener('pointerdown', handleDocumentPointerDown)
  }
  resizeObserver?.disconnect()
})

defineExpose({ close, hideAll })
</script>

<template>
  <div
    v-if="interactive && activeNodeKey"
    class="iw-rte-block-gutter wui-no-select"
    :class="{ 'is-compact': isCompactMobile }"
    data-block-gutter="true"
    data-testid="block-gutter"
    :style="{ top: `${gutterTopPx}px`, left: `${gutterLeftPx}px` }"
  >
    <web-ui-button
      v-if="!isCompactMobile"
      icon
      variant="ghost"
      size="24"
      class="iw-rte-gutter-btn"
      aria-label="在下方插入新块"
      data-testid="gutter-add-btn"
      @mousedown.prevent
      @click="handlePlusClick"
    >
      <web-ui-icon :icon="lucidePlus" :size="14" />
    </web-ui-button>

    <web-ui-button
      icon
      variant="ghost"
      size="24"
      class="iw-rte-gutter-btn iw-rte-gutter-drag"
      :draggable="!isCompactMobile"
      aria-label="拖拽排序或打开块菜单"
      data-testid="gutter-handle-btn"
      @dragstart="handleDragStart"
      @click="toggleBlockMenu"
    >
      <web-ui-icon :icon="lucideGripVertical" :size="14" />
    </web-ui-button>
  </div>

  <div
    v-if="dropIndicatorTopPx !== null"
    class="iw-rte-drop-indicator"
    data-testid="block-drop-indicator"
    :style="{ top: `${dropIndicatorTopPx}px` }"
  />

  <div
    v-if="menuOpen && interactive"
    class="iw-rte-block-menu wui-glass wui-no-select"
    data-block-menu="true"
    data-testid="block-menu"
    role="menu"
    aria-label="块操作菜单"
    :style="{ top: `${menuTopPx}px`, left: `${menuLeftPx}px` }"
  >
    <div class="iw-rte-menu-section-title">转换为</div>
    <div class="iw-rte-menu-grid">
      <button type="button" class="iw-rte-menu-chip" @click="handleTurnInto('paragraph')">正文</button>
      <button type="button" class="iw-rte-menu-chip" @click="handleTurnInto('h1')">标题 1</button>
      <button type="button" class="iw-rte-menu-chip" @click="handleTurnInto('h2')">标题 2</button>
      <button type="button" class="iw-rte-menu-chip" @click="handleTurnInto('h3')">标题 3</button>
      <button type="button" class="iw-rte-menu-chip" @click="handleTurnInto('bullet')">无序列表</button>
      <button type="button" class="iw-rte-menu-chip" @click="handleTurnInto('number')">有序列表</button>
      <button type="button" class="iw-rte-menu-chip" @click="handleTurnInto('check')">待办清单</button>
      <button type="button" class="iw-rte-menu-chip" @click="handleTurnInto('quote')">引用</button>
      <button type="button" class="iw-rte-menu-chip" @click="handleTurnInto('code')">代码块</button>
    </div>

    <div class="iw-rte-menu-divider" />

    <button v-if="isCompactMobile" type="button" class="iw-rte-menu-item" @click="handlePlusClick">
      <web-ui-icon :icon="lucidePlus" :size="14" />
      <span>在下方插入块</span>
    </button>
    <button type="button" class="iw-rte-menu-item" data-testid="block-menu-move-up" @click="handleMoveUp">
      <web-ui-icon :icon="lucideArrowUp" :size="14" />
      <span>上移一块</span>
    </button>
    <button type="button" class="iw-rte-menu-item" data-testid="block-menu-move-down" @click="handleMoveDown">
      <web-ui-icon :icon="lucideArrowDown" :size="14" />
      <span>下移一块</span>
    </button>
    <button type="button" class="iw-rte-menu-item" data-testid="block-menu-duplicate" @click="handleDuplicate">
      <web-ui-icon :icon="lucideCopy" :size="14" />
      <span>复制当前块</span>
    </button>
    <button
      type="button"
      class="iw-rte-menu-item iw-rte-menu-item-danger"
      data-testid="block-menu-delete"
      @click="handleDelete"
    >
      <web-ui-icon :icon="lucideTrash2" :size="14" />
      <span>删除当前块</span>
    </button>
  </div>
</template>

<style scoped>
.iw-rte-block-gutter {
  position: absolute;
  z-index: 25;

  display: inline-flex;
  gap: 2px;
  align-items: center;
}

.iw-rte-gutter-btn {
  --wui-button-color: var(--wui-color-text-secondary);
  --wui-icon-color: var(--wui-color-text-secondary);

  opacity: 0.72;
  transition: opacity var(--wui-duration-press, 120ms) ease;
}

.iw-rte-gutter-btn:hover {
  --wui-button-color: var(--wui-color-text);
  --wui-icon-color: var(--wui-color-text);

  opacity: 1;
}

.iw-rte-gutter-drag {
  cursor: grab;
}

.iw-rte-gutter-drag:active {
  cursor: grabbing;
}

.iw-rte-drop-indicator {
  pointer-events: none;

  position: absolute;
  z-index: 35;
  right: 48px;
  left: 48px;

  height: 2px;
  border-radius: 9999px;

  background: var(--wui-color-accent);
}

.iw-rte-block-menu {
  --wui-glass-corner-radius: 16px;
  position: absolute;
  z-index: 45;

  width: 212px;
  padding: 6px;
  border-radius: 16px;

  color: var(--wui-color-text);
}

.iw-rte-menu-section-title {
  padding: 4px 8px;
  font-size: var(--wui-font-size-caption, 12px);
  color: var(--wui-color-text-secondary);
}

.iw-rte-menu-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 2px;
  padding: 2px;
}

.iw-rte-menu-chip {
  cursor: pointer;

  padding: 5px 4px;
  border: none;
  border-radius: 8px;

  font-size: var(--wui-font-size-caption, 12px);
  color: inherit;
  text-align: center;

  background: transparent;
}

.iw-rte-menu-chip:hover {
  background: var(--wui-color-state-layer-hover);
}

.iw-rte-menu-chip:active {
  background: var(--wui-color-state-layer-active);
}

.iw-rte-menu-divider {
  height: 1px;
  margin: 6px 4px;
  background: var(--wui-color-border);
}

.iw-rte-menu-item {
  cursor: pointer;

  display: flex;
  gap: 8px;
  align-items: center;

  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: 8px;

  font-size: var(--wui-font-size-readout, 13px);
  color: inherit;
  text-align: left;

  background: transparent;
}

.iw-rte-menu-item:hover {
  background: var(--wui-color-state-layer-hover);
}

.iw-rte-menu-item:active {
  background: var(--wui-color-state-layer-active);
}

.iw-rte-menu-item-danger {
  color: var(--wui-color-danger);
}
</style>
