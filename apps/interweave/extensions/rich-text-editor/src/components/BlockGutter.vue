<script setup lang="ts">
import {
  lucideArrowDown,
  lucideArrowUp,
  lucideCheckSquare,
  lucideCode,
  lucideCopy,
  lucideGripVertical,
  lucideHeading1,
  lucideHeading2,
  lucideHeading3,
  lucideList,
  lucideListOrdered,
  lucidePilcrow,
  lucidePlus,
  lucideQuote,
  lucideTrash2
} from '@greypan/icons/lucide'
import { $getRoot, $getSelection, $isRangeSelection, type LexicalEditor } from 'lexical'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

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
import { useRteI18n } from '../i18n'

const BLOCK_DND_MIME = 'application/x-interweave-lexical-block'

const { t } = useRteI18n()

const turnIntoOptions = computed(
  () =>
    [
      { kind: 'paragraph', label: t('blockParagraph'), icon: lucidePilcrow },
      { kind: 'h1', label: t('blockH1'), icon: lucideHeading1 },
      { kind: 'h2', label: t('blockH2'), icon: lucideHeading2 },
      { kind: 'h3', label: t('blockH3'), icon: lucideHeading3 },
      { kind: 'bullet', label: t('blockBullet'), icon: lucideList },
      { kind: 'number', label: t('blockNumber'), icon: lucideListOrdered },
      { kind: 'check', label: t('blockCheck'), icon: lucideCheckSquare },
      { kind: 'quote', label: t('blockQuote'), icon: lucideQuote },
      { kind: 'code', label: t('blockCode'), icon: lucideCode }
    ] as const satisfies ReadonlyArray<{ kind: BlockKind; label: string; icon: unknown }>
)

type DropdownElement = HTMLElement & {
  show?: (options?: { instant?: boolean; takeFocus?: boolean }) => void
  hide?: (options?: { instant?: boolean }) => void
}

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
const menuDropdownRef = ref<DropdownElement | null>(null)

const dropIndicatorTopPx = ref<number | null>(null)
let dropTargetKey: string | null = null
let dropPlacement: 'before' | 'after' = 'after'

function close() {
  menuOpen.value = false
  menuDropdownRef.value?.hide?.({ instant: true })
  dropIndicatorTopPx.value = null
  dropTargetKey = null
}

function handleMenuOpenChange(event: Event) {
  if (event.target !== event.currentTarget) return
  menuOpen.value = Boolean((event as CustomEvent<{ open?: boolean }>).detail?.open)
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
      :aria-label="t('insertNewBlockBelow')"
      data-testid="gutter-add-btn"
      @mousedown.prevent
      @click="handlePlusClick"
    >
      <web-ui-icon :icon="lucidePlus" :size="14" />
    </web-ui-button>

    <web-ui-dropdown
      ref="menuDropdownRef"
      class="iw-rte-block-dropdown"
      placement="bottom-start"
      data-testid="block-menu"
      :aria-label="t('blockActionsMenu')"
      @open-change="handleMenuOpenChange"
    >
      <web-ui-button
        slot="trigger"
        icon
        variant="ghost"
        size="24"
        class="iw-rte-gutter-btn iw-rte-gutter-drag"
        :draggable="!isCompactMobile || undefined"
        :aria-label="t('dragOrOpenBlockMenu')"
        data-testid="gutter-handle-btn"
        @dragstart="handleDragStart"
      >
        <web-ui-icon :icon="lucideGripVertical" :size="14" />
      </web-ui-button>

      <web-ui-dropdown-header>{{ t('turnInto') }}</web-ui-dropdown-header>
      <web-ui-dropdown-item
        v-for="option in turnIntoOptions"
        :key="option.kind"
        :data-testid="`block-menu-turn-${option.kind}`"
        @click="handleTurnInto(option.kind)"
      >
        <web-ui-icon slot="prefix" :icon="option.icon" :size="14" />
        <span>{{ option.label }}</span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-divider />
      <web-ui-dropdown-item v-if="isCompactMobile" @click="handlePlusClick">
        <web-ui-icon slot="prefix" :icon="lucidePlus" :size="14" />
        <span>{{ t('insertBlockBelow') }}</span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item data-testid="block-menu-move-up" @click="handleMoveUp">
        <web-ui-icon slot="prefix" :icon="lucideArrowUp" :size="14" />
        <span>{{ t('moveBlockUp') }}</span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item data-testid="block-menu-move-down" @click="handleMoveDown">
        <web-ui-icon slot="prefix" :icon="lucideArrowDown" :size="14" />
        <span>{{ t('moveBlockDown') }}</span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item data-testid="block-menu-duplicate" @click="handleDuplicate">
        <web-ui-icon slot="prefix" :icon="lucideCopy" :size="14" />
        <span>{{ t('duplicateBlock') }}</span>
      </web-ui-dropdown-item>
      <web-ui-dropdown-divider />
      <web-ui-dropdown-item
        data-testid="block-menu-delete"
        :style="{ color: 'var(--wui-color-danger-tint, var(--wui-color-danger))' }"
        @click="handleDelete"
      >
        <web-ui-icon slot="prefix" :icon="lucideTrash2" :size="14" />
        <span>{{ t('deleteBlock') }}</span>
      </web-ui-dropdown-item>
    </web-ui-dropdown>
  </div>

  <div
    v-if="dropIndicatorTopPx !== null"
    class="iw-rte-drop-indicator"
    data-testid="block-drop-indicator"
    :style="{ top: `${dropIndicatorTopPx}px` }"
  />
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

.iw-rte-block-dropdown {
  --wui-overlay-min-width: 220px;
  --wui-dropdown-max-height: 320px;
}
</style>
