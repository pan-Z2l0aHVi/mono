<script setup lang="ts">
import { lucideEllipsis, lucideEllipsisVertical } from '@greypan/icons/lucide'
import {
  $deleteTableColumn,
  $getTableCellNodeFromLexicalNode,
  $getTableColumnIndexFromTableCellNode,
  $getTableNodeFromLexicalNodeOrThrow,
  $getTableRowIndexFromTableCellNode,
  $insertTableColumnAtNode,
  $insertTableRowAtNode,
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  $moveTableColumn,
  $moveTableRow,
  $removeTableRowAtIndex,
  type TableCellNode
} from '@lexical/table'
import { $getNearestNodeFromDOMNode, $getNodeByKey, type LexicalEditor } from 'lexical'
import { onBeforeUnmount, ref, watch } from 'vue'

import { resolveTableDragTargetIndex } from '../editor/table-drag'
import { useRteI18n } from '../i18n'

const { t } = useRteI18n()

const TABLE_ROW_DND_MIME = 'application/x-interweave-table-row'
const TABLE_COL_DND_MIME = 'application/x-interweave-table-col'
const HANDLE_THICKNESS = 12
const HIT_MARGIN_START = 32
const HIT_MARGIN_END = 12

const props = defineProps<{
  editor: LexicalEditor | null
  scrollContainer: HTMLElement | null
  interactive: boolean
}>()

interface ActiveTableTarget {
  tableKey: string
  cellKey: string
  rowIndex: number
  colIndex: number
  rowCount: number
  colCount: number
  tableRect: DOMRect
  cellRect: DOMRect
}

const active = ref<ActiveTableTarget | null>(null)
const rowHandleTopPx = ref(0)
const rowHandleLeftPx = ref(0)
const rowHandleHeightPx = ref(24)
const colHandleTopPx = ref(0)
const colHandleLeftPx = ref(0)
const colHandleWidthPx = ref(28)

const openMenu = ref<'row' | 'col' | null>(null)
const dropLine = ref<{ axis: 'row' | 'col'; pos: number; start: number; length: number } | null>(null)
let dragState: { axis: 'row' | 'col'; tableKey: string; originIndex: number; targetIndex: number } | null = null

const DANGER_ITEM_STYLE = { color: 'var(--wui-color-danger-tint, var(--wui-color-danger))' }

function hideAll() {
  openMenu.value = null
  active.value = null
  dropLine.value = null
  dragState = null
}

function updateHandlesPosition(target: ActiveTableTarget) {
  const container = props.scrollContainer
  if (!container) return
  const cRect = container.getBoundingClientRect()

  // 手柄紧贴表格边缘，不留空隙；长度与当前行/列单元格对齐。
  rowHandleTopPx.value = target.cellRect.top - cRect.top + container.scrollTop
  rowHandleHeightPx.value = Math.max(16, target.cellRect.height)
  rowHandleLeftPx.value = Math.max(0, target.tableRect.left - cRect.left - HANDLE_THICKNESS)

  colHandleTopPx.value = Math.max(0, target.tableRect.top - cRect.top + container.scrollTop - HANDLE_THICKNESS)
  colHandleLeftPx.value = target.cellRect.left - cRect.left
  colHandleWidthPx.value = Math.max(20, target.cellRect.width)
}

function resolveTargetFromElement(el: Element | null): ActiveTableTarget | null {
  const editor = props.editor
  if (!editor || !el) return null
  const cellEl = el.closest('td, th')
  const tableEl = el.closest('table')
  if (!cellEl || !tableEl) return null
  const rootEl = editor.getRootElement()
  if (!rootEl || !rootEl.contains(tableEl)) return null

  let result: ActiveTableTarget | null = null
  editor.read(() => {
    const lexicalNode = $getNearestNodeFromDOMNode(cellEl)
    if (!lexicalNode) return
    const cellNode = $getTableCellNodeFromLexicalNode(lexicalNode)
    if (!cellNode) return
    const tableNode = $getTableNodeFromLexicalNodeOrThrow(cellNode)
    const rows = tableNode.getChildren().filter($isTableRowNode)
    const rowIndex = $getTableRowIndexFromTableCellNode(cellNode)
    const colIndex = $getTableColumnIndexFromTableCellNode(cellNode)
    const firstRow = rows[0]
    const colCount = firstRow ? firstRow.getChildren().filter($isTableCellNode).length : 0
    result = {
      tableKey: tableNode.getKey(),
      cellKey: cellNode.getKey(),
      rowIndex,
      colIndex,
      rowCount: rows.length,
      colCount,
      tableRect: tableEl.getBoundingClientRect(),
      cellRect: cellEl.getBoundingClientRect()
    }
  })
  return result
}

function isWithinActiveTableCorridor(clientX: number, clientY: number): boolean {
  const current = active.value
  if (!current || !props.editor) return false
  const tableEl = props.editor.getElementByKey(current.tableKey)
  if (!tableEl) return false
  const rect = tableEl.getBoundingClientRect()
  return (
    clientX >= rect.left - HIT_MARGIN_START &&
    clientX <= rect.right + HIT_MARGIN_END &&
    clientY >= rect.top - HIT_MARGIN_START &&
    clientY <= rect.bottom + HIT_MARGIN_END
  )
}

function handlePointerMove(event: PointerEvent) {
  if (!props.interactive || !props.editor || !props.scrollContainer) return
  if (openMenu.value || dragState) return
  const targetEl = event.target instanceof Element ? event.target : null
  if (targetEl?.closest('[data-table-controls="true"]')) return

  const resolved = resolveTargetFromElement(targetEl)
  if (resolved) {
    active.value = resolved
    updateHandlesPosition(resolved)
    return
  }

  // 在表格左侧/上方句柄走廊内移动时保持当前高亮行/列，防止经过缝隙时句柄闪烁或消失
  if (isWithinActiveTableCorridor(event.clientX, event.clientY)) {
    return
  }

  active.value = null
}

function handleScroll() {
  const current = active.value
  if (!current || !props.editor) return
  const cellEl = props.editor.getElementByKey(current.cellKey)
  const tableEl = props.editor.getElementByKey(current.tableKey)
  if (!cellEl || !tableEl) {
    active.value = null
    return
  }
  const updated: ActiveTableTarget = {
    ...current,
    tableRect: tableEl.getBoundingClientRect(),
    cellRect: cellEl.getBoundingClientRect()
  }
  active.value = updated
  updateHandlesPosition(updated)
}

function handleDropdownOpenChange(axis: 'row' | 'col', event: Event) {
  if (event.target !== event.currentTarget) return
  const open = Boolean((event as CustomEvent<{ open?: boolean }>).detail?.open)
  if (open) {
    openMenu.value = axis
  } else if (openMenu.value === axis) {
    openMenu.value = null
  }
}

function withActiveCell(fn: (cell: TableCellNode, tableKey: string, info: ActiveTableTarget) => void) {
  const editor = props.editor
  const info = active.value
  if (!editor || !info) return
  editor.update(
    () => {
      const node = $getNodeByKey(info.cellKey)
      if (!$isTableCellNode(node)) return
      fn(node, info.tableKey, info)
    },
    { discrete: true }
  )
  openMenu.value = null
}

function insertRow(insertAfter: boolean) {
  withActiveCell(cell => {
    $insertTableRowAtNode(cell, insertAfter)
  })
}

function insertColumn(insertAfter: boolean) {
  withActiveCell(cell => {
    $insertTableColumnAtNode(cell, insertAfter, true)
  })
}

function moveRow(delta: -1 | 1) {
  withActiveCell((_cell, tableKey, info) => {
    const nextIndex = info.rowIndex + delta
    if (nextIndex < 0 || nextIndex >= info.rowCount) return
    const table = $getNodeByKey(tableKey)
    if ($isTableNode(table)) {
      $moveTableRow(table, info.rowIndex, nextIndex)
    }
  })
}

function moveColumn(delta: -1 | 1) {
  withActiveCell((_cell, tableKey, info) => {
    const nextIndex = info.colIndex + delta
    if (nextIndex < 0 || nextIndex >= info.colCount) return
    const table = $getNodeByKey(tableKey)
    if ($isTableNode(table)) {
      $moveTableColumn(table, info.colIndex, nextIndex)
    }
  })
}

function deleteRow() {
  withActiveCell((_cell, tableKey, info) => {
    const table = $getNodeByKey(tableKey)
    if (!$isTableNode(table)) return
    if (info.rowCount <= 1) {
      table.remove()
      active.value = null
      return
    }
    $removeTableRowAtIndex(table, info.rowIndex)
  })
  active.value = null
}

function deleteColumn() {
  withActiveCell((_cell, tableKey, info) => {
    const table = $getNodeByKey(tableKey)
    if (!$isTableNode(table)) return
    if (info.colCount <= 1) {
      table.remove()
      active.value = null
      return
    }
    $deleteTableColumn(table, info.colIndex)
  })
  active.value = null
}

function deleteTable() {
  withActiveCell((_cell, tableKey) => {
    const table = $getNodeByKey(tableKey)
    if ($isTableNode(table)) {
      table.remove()
    }
  })
  active.value = null
}

function handleDragStart(axis: 'row' | 'col', event: DragEvent) {
  if (!active.value || !event.dataTransfer) {
    event.preventDefault()
    return
  }
  openMenu.value = null
  const originIndex = axis === 'row' ? active.value.rowIndex : active.value.colIndex
  dragState = { axis, tableKey: active.value.tableKey, originIndex, targetIndex: originIndex }
  event.dataTransfer.setData(axis === 'row' ? TABLE_ROW_DND_MIME : TABLE_COL_DND_MIME, String(originIndex))
  event.dataTransfer.effectAllowed = 'move'
}

function handleDragOver(event: DragEvent) {
  if (!dragState || !props.editor || !props.scrollContainer) return
  event.preventDefault()
  event.dataTransfer!.dropEffect = 'move'
  const cRect = props.scrollContainer.getBoundingClientRect()
  const targetEl = event.target instanceof Element ? event.target : null
  const hit = resolveTargetFromElement(targetEl)
  if (!hit || hit.tableKey !== dragState.tableKey) return

  if (dragState.axis === 'row') {
    const midY = hit.cellRect.top + hit.cellRect.height / 2
    const after = event.clientY >= midY
    dragState.targetIndex = resolveTableDragTargetIndex(dragState.originIndex, hit.rowIndex, after)
    dropLine.value = {
      axis: 'row',
      pos: (after ? hit.cellRect.bottom : hit.cellRect.top) - cRect.top + props.scrollContainer.scrollTop,
      start: hit.tableRect.left - cRect.left,
      length: hit.tableRect.width
    }
  } else {
    const midX = hit.cellRect.left + hit.cellRect.width / 2
    const after = event.clientX >= midX
    dragState.targetIndex = resolveTableDragTargetIndex(dragState.originIndex, hit.colIndex, after)
    dropLine.value = {
      axis: 'col',
      pos: (after ? hit.cellRect.right : hit.cellRect.left) - cRect.left,
      start: hit.tableRect.top - cRect.top + props.scrollContainer.scrollTop,
      length: hit.tableRect.height
    }
  }
}

function handleDrop(event: DragEvent) {
  if (!dragState || !props.editor) return
  event.preventDefault()
  const { axis, tableKey, originIndex, targetIndex } = dragState
  dragState = null
  dropLine.value = null
  if (originIndex === targetIndex) return
  props.editor.update(
    () => {
      const table = $getNodeByKey(tableKey)
      if (!$isTableNode(table)) return
      if (axis === 'row') {
        $moveTableRow(table, originIndex, targetIndex)
      } else {
        $moveTableColumn(table, originIndex, targetIndex)
      }
    },
    { discrete: true }
  )
  active.value = null
}

function handleDragEnd() {
  dragState = null
  dropLine.value = null
}

watch(
  () => [props.editor, props.scrollContainer, props.interactive] as const,
  ([editor, container, interactive], prev) => {
    if (prev?.[1]) {
      prev[1].removeEventListener('pointermove', handlePointerMove)
      prev[1].removeEventListener('scroll', handleScroll)
      prev[1].removeEventListener('dragover', handleDragOver)
      prev[1].removeEventListener('drop', handleDrop)
      prev[1].removeEventListener('dragend', handleDragEnd)
    }
    if (!editor || !container || !interactive) {
      hideAll()
      return
    }
    container.addEventListener('pointermove', handlePointerMove, { passive: true })
    container.addEventListener('scroll', handleScroll, { passive: true })
    container.addEventListener('dragover', handleDragOver)
    container.addEventListener('drop', handleDrop)
    container.addEventListener('dragend', handleDragEnd)
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  if (props.scrollContainer) {
    props.scrollContainer.removeEventListener('pointermove', handlePointerMove)
    props.scrollContainer.removeEventListener('scroll', handleScroll)
    props.scrollContainer.removeEventListener('dragover', handleDragOver)
    props.scrollContainer.removeEventListener('drop', handleDrop)
    props.scrollContainer.removeEventListener('dragend', handleDragEnd)
  }
})
</script>

<template>
  <template v-if="interactive && active">
    <web-ui-dropdown
      portal
      placement="bottom-start"
      data-table-controls="true"
      class="iw-rte-table-dropdown"
      :style="{ top: `${rowHandleTopPx}px`, left: `${rowHandleLeftPx}px` }"
      @open-change="handleDropdownOpenChange('row', $event)"
    >
      <button
        slot="trigger"
        type="button"
        draggable="true"
        data-table-controls="true"
        data-testid="table-row-handle"
        class="iw-rte-table-bar iw-rte-table-bar-row wui-no-select"
        :style="{ height: `${rowHandleHeightPx}px` }"
        :aria-label="t('tableRowActions')"
        @mousedown.stop
        @dragstart="handleDragStart('row', $event)"
      >
        <web-ui-icon :icon="lucideEllipsisVertical" :size="12" />
      </button>

      <web-ui-dropdown-item @click="insertRow(false)">{{ t('insertRowAbove') }}</web-ui-dropdown-item>
      <web-ui-dropdown-item @click="insertRow(true)">{{ t('insertRowBelow') }}</web-ui-dropdown-item>
      <web-ui-dropdown-divider />
      <web-ui-dropdown-item :disabled="active.rowIndex <= 0" @click="moveRow(-1)">{{
        t('moveRowUp')
      }}</web-ui-dropdown-item>
      <web-ui-dropdown-item :disabled="active.rowIndex >= active.rowCount - 1" @click="moveRow(1)">
        {{ t('moveRowDown') }}
      </web-ui-dropdown-item>
      <web-ui-dropdown-divider />
      <web-ui-dropdown-item :style="DANGER_ITEM_STYLE" @click="deleteRow">{{ t('deleteRow') }}</web-ui-dropdown-item>
      <web-ui-dropdown-item :style="DANGER_ITEM_STYLE" @click="deleteTable">{{
        t('deleteTable')
      }}</web-ui-dropdown-item>
    </web-ui-dropdown>

    <web-ui-dropdown
      portal
      placement="bottom-start"
      data-table-controls="true"
      class="iw-rte-table-dropdown"
      :style="{ top: `${colHandleTopPx}px`, left: `${colHandleLeftPx}px` }"
      @open-change="handleDropdownOpenChange('col', $event)"
    >
      <button
        slot="trigger"
        type="button"
        draggable="true"
        data-table-controls="true"
        data-testid="table-col-handle"
        class="iw-rte-table-bar iw-rte-table-bar-col wui-no-select"
        :style="{ width: `${colHandleWidthPx}px` }"
        :aria-label="t('tableColActions')"
        @mousedown.stop
        @dragstart="handleDragStart('col', $event)"
      >
        <web-ui-icon :icon="lucideEllipsis" :size="12" />
      </button>

      <web-ui-dropdown-item @click="insertColumn(false)">{{ t('insertColLeft') }}</web-ui-dropdown-item>
      <web-ui-dropdown-item @click="insertColumn(true)">{{ t('insertColRight') }}</web-ui-dropdown-item>
      <web-ui-dropdown-divider />
      <web-ui-dropdown-item :disabled="active.colIndex <= 0" @click="moveColumn(-1)">{{
        t('moveColLeft')
      }}</web-ui-dropdown-item>
      <web-ui-dropdown-item :disabled="active.colIndex >= active.colCount - 1" @click="moveColumn(1)">
        {{ t('moveColRight') }}
      </web-ui-dropdown-item>
      <web-ui-dropdown-divider />
      <web-ui-dropdown-item :style="DANGER_ITEM_STYLE" @click="deleteColumn">{{ t('deleteCol') }}</web-ui-dropdown-item>
      <web-ui-dropdown-item :style="DANGER_ITEM_STYLE" @click="deleteTable">{{
        t('deleteTable')
      }}</web-ui-dropdown-item>
    </web-ui-dropdown>
  </template>

  <div
    v-if="dropLine"
    class="iw-rte-table-drop-line"
    :style="
      dropLine.axis === 'row'
        ? { top: `${dropLine.pos}px`, left: `${dropLine.start}px`, width: `${dropLine.length}px`, height: '2px' }
        : { left: `${dropLine.pos}px`, top: `${dropLine.start}px`, height: `${dropLine.length}px`, width: '2px' }
    "
  />
</template>

<style scoped>
.iw-rte-table-dropdown {
  position: absolute;
  z-index: 26;
}

.iw-rte-table-bar {
  --wui-icon-color: var(--wui-color-text-secondary, rgb(128 128 128 / 0.9));

  position: relative;

  display: flex;
  align-items: center;
  justify-content: center;

  padding: 0;
  border: none;

  background: var(--wui-color-surface-secondary, rgb(128 128 128 / 0.14));
}

/* 扩大透明命中热区覆盖条与表格之间的缝隙，提升悬停/点击灵敏度 */
.iw-rte-table-bar::after {
  content: '';
  position: absolute;
}

.iw-rte-table-bar-row {
  width: 12px;
  border-radius: 6px 0 0 6px;
}

.iw-rte-table-bar-row::after {
  inset: -4px -8px -4px -10px;
}

.iw-rte-table-bar-col {
  height: 12px;
  border-radius: 6px 6px 0 0;
}

.iw-rte-table-bar-col::after {
  inset: -10px -4px -8px;
}

.iw-rte-table-bar:hover,
.iw-rte-table-bar[aria-expanded='true'] {
  --wui-icon-color: var(--wui-color-accent);

  background: color-mix(in srgb, var(--wui-color-accent) 24%, var(--wui-color-surface-secondary, transparent));
}

.iw-rte-table-bar:active {
  cursor: grabbing;
}

.iw-rte-table-bar:focus-visible {
  outline: var(--wui-focus-ring-width, 3px) solid var(--wui-color-focus-ring);
  outline-offset: 2px;
}

.iw-rte-table-drop-line {
  pointer-events: none;

  position: absolute;
  z-index: 36;

  border-radius: 9999px;

  background: var(--wui-color-accent);
}
</style>
