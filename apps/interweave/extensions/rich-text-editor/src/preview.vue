<script setup lang="ts">
import type { ExtensionHost } from '@greypan/interweave-extension-sdk'
import { $convertFromMarkdownString, $convertToMarkdownString } from '@lexical/markdown'
import {
  $getRoot,
  $getSelection,
  $isNodeSelection,
  $setSelection,
  CLEAR_HISTORY_COMMAND,
  type LexicalEditor
} from 'lexical'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, toRef, watch } from 'vue'

import BlockGutter from './components/BlockGutter.vue'
import ChecklistControls from './components/ChecklistControls.vue'
import FloatingStatusPill from './components/FloatingStatusPill.vue'
import FloatingToolbar from './components/FloatingToolbar.vue'
import SlashCommandMenu from './components/SlashCommandMenu.vue'
import TableControls from './components/TableControls.vue'
import WebComponentEditPopover from './components/WebComponentEditPopover.vue'
import { useDocumentSave, type DocumentErrorCode } from './composables/use-document-save'
import { updateWebComponentBlock } from './editor/block-ops'
import { createRichTextEditor, type RichTextEditorInstance } from './editor/create-rich-editor'
import type { LossySyntaxKind } from './editor/markdown/fidelity'
import { RICH_TEXT_TRANSFORMERS } from './editor/markdown/transformers'
import { WEB_COMPONENT_EDIT_EVENT, type WebComponentEditRequest } from './editor/nodes/web-component-node'

const props = defineProps<{
  host: ExtensionHost
}>()

const hostRef = toRef(props, 'host')
const scrollContainerRef = ref<HTMLElement | null>(null)
const editorRootRef = ref<HTMLElement | null>(null)
const toolbarRef = ref<InstanceType<typeof FloatingToolbar> | null>(null)
const gutterRef = ref<InstanceType<typeof BlockGutter> | null>(null)
const slashMenuRef = ref<InstanceType<typeof SlashCommandMenu> | null>(null)

const editorRef = shallowRef<LexicalEditor | null>(null)
const isComposing = ref(false)
const isEmptyDoc = ref(true)
const dndSessionSeq = ref(0)
const activeWebComponentEdit = ref<WebComponentEditRequest | null>(null)

let editorInstance: RichTextEditorInstance | null = null
let unregisterEditorUpdate: (() => void) | null = null
let pendingHydration: { markdown: string; interactive: boolean } | null = null

const editorAriaLabel = computed(() => '富文本编辑器')
const editorPlaceholder = computed(() => '开始输入内容，或输入 / 插入块…')
const editorCaretColor = computed(() => props.host.ui.theme.tokens.accent)

function readEditorMarkdown(): string {
  const editor = editorRef.value
  if (!editor) return ''
  let markdown = ''
  editor.getEditorState().read(() => {
    markdown = $convertToMarkdownString(RICH_TEXT_TRANSFORMERS)
  })
  return markdown
}

function updateEmptyFlag() {
  const editor = editorRef.value
  if (!editor) {
    isEmptyDoc.value = true
    return
  }
  editor.getEditorState().read(() => {
    const root = $getRoot()
    isEmptyDoc.value = root.getChildrenSize() <= 1 && root.getTextContent().trim().length === 0
  })
}

function hydrateEditor(normalizedMarkdown: string, interactive: boolean): string {
  const editor = editorRef.value
  if (!editor) {
    pendingHydration = { markdown: normalizedMarkdown, interactive }
    return normalizedMarkdown
  }

  editor.setEditable(false)
  editor.update(
    () => {
      $convertFromMarkdownString(normalizedMarkdown, RICH_TEXT_TRANSFORMERS)
    },
    { discrete: true, tag: 'history-merge' }
  )

  const canonicalBaseline = readEditorMarkdown()
  editor.dispatchCommand(CLEAR_HISTORY_COMMAND, undefined)
  editor.setEditable(interactive)
  updateEmptyFlag()
  return canonicalBaseline
}

function closeAllPopovers() {
  toolbarRef.value?.close()
  gutterRef.value?.hideAll()
  slashMenuRef.value?.close()
  activeWebComponentEdit.value = null
}

function formatErrorToast(code: DocumentErrorCode, rawDetail?: string): string {
  switch (code) {
    case 'file_too_large':
      return '文件超过 512KB 上限，无法在编辑器中打开'
    case 'save_too_large':
      return '文件内容超过 512KB 上限，无法自动保存'
    case 'conflict':
      return '文件已被外部修改，自动保存已暂停'
    case 'unavailable':
      return '当前文件不可用，无法打开编辑'
    case 'read_failed':
      return rawDetail ? `加载文件失败：${rawDetail}` : '加载文件失败'
    case 'save_failed':
      return rawDetail ? `自动保存失败：${rawDetail}` : '自动保存失败'
  }
}

function labelForLossyKind(kind: LossySyntaxKind): string {
  switch (kind) {
    case 'frontmatter':
      return 'Frontmatter 元数据'
    case 'image':
      return '图片语法'
    case 'html_comment':
      return 'HTML 注释'
    case 'footnote':
      return '脚注'
    case 'reference_link':
      return '引用式链接'
    case 'indented_code':
      return '缩进代码块'
    case 'setext_heading':
      return 'Setext 下划线标题'
    case 'autolink':
      return '尖括号自动链接'
    case 'table_br':
      return '表格内换行标签'
    case 'table_alignment':
      return '表格列对齐'
    case 'raw_html':
      return '原始 HTML 标签'
    case 'web_component_extra_attrs':
      return '自定义组件未声明属性'
    case 'web_component_nested_html':
      return '自定义组件嵌套 HTML'
  }
}

const doc = useDocumentSave({
  host: hostRef,
  hydrateEditor,
  readEditorMarkdown,
  onBeforeResourceSwitch: () => {
    closeAllPopovers()
    editorRef.value?.setEditable(false)
    dndSessionSeq.value++
  },
  onInteractiveChange: interactive => {
    if (!interactive) {
      closeAllPopovers()
    }
    editorRef.value?.setEditable(interactive)
  },
  onErrorToast: (code, detail) => {
    props.host.ui.toast(formatErrorToast(code, detail), 'error')
  }
})

const loadErrorMessage = computed(() => {
  if (!doc.loadErrorCode.value) return ''
  return formatErrorToast(doc.loadErrorCode.value, doc.loadErrorDetail.value)
})

const showEditorCanvas = computed(() => doc.phase.value !== 'loading' && doc.phase.value !== 'error')

async function handleRequestUnlock() {
  const details = doc.lossyFindings.value.map(f => `• ${labelForLossyKind(f.kind)}（${f.count} 处）`).join('\n')
  const confirmed = await props.host.ui.confirm({
    title: '检测到未完全建模的 Markdown 语法',
    message: `继续使用富文本编辑保存可能会改写或简化以下语法：\n${details}\n\n确认要解锁并继续编辑吗？`
  })
  if (confirmed) {
    doc.unlockProtectedMode()
  }
}

async function handleReloadConflict() {
  if (doc.hasUnsavedChanges.value) {
    const confirmed = await props.host.ui.confirm({
      title: '重新加载文件',
      message: '当前存在未保存的修改，重新加载将丢弃本地未保存更改，确认继续吗？'
    })
    if (!confirmed) return
  }
  await doc.reload()
}

function handleWebComponentEditEvent(event: Event) {
  if (!doc.isInteractive.value) return
  const customEvent = event as CustomEvent<WebComponentEditRequest>
  if (!customEvent.detail) return
  activeWebComponentEdit.value = customEvent.detail
}

function handleWebComponentSave(payload: { nodeKey: string; attributes: Record<string, string>; content: string }) {
  if (!editorRef.value || !doc.isInteractive.value) return
  updateWebComponentBlock(editorRef.value, payload.nodeKey, payload.attributes, payload.content)
  activeWebComponentEdit.value = null
}

function handleCompositionStart() {
  isComposing.value = true
}

function handleCompositionEnd() {
  isComposing.value = false
  slashMenuRef.value?.syncSlashMenu()
}

function clearNodeSelection(editor: LexicalEditor) {
  editor.update(() => {
    const selection = $getSelection()
    if (!$isNodeSelection(selection)) return
    for (const node of selection.getNodes()) {
      node.markDirty()
    }
    $setSelection(null)
  })
}

function handleDocumentPointerDown(event: Event) {
  const editor = editorRef.value
  const rootEl = editorRootRef.value
  if (!editor || !rootEl) return
  const target = event.target
  if (target instanceof Node && rootEl.contains(target)) return
  clearNodeSelection(editor)
}

function handleWindowBlur() {
  const editor = editorRef.value
  if (editor) clearNodeSelection(editor)
}

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentPointerDown, true)
  window.addEventListener('blur', handleWindowBlur)
  editorInstance = createRichTextEditor({
    namespace: 'interweave-rich-text-editor',
    editable: false
  })
  editorRef.value = editorInstance.editor

  if (editorRootRef.value) {
    editorInstance.editor.setRootElement(editorRootRef.value)
  }

  unregisterEditorUpdate = editorInstance.editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
    updateEmptyFlag()
    if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return
    if (doc.phase.value !== 'ready' || !doc.isInteractive.value) return
    const nextMd = readEditorMarkdown()
    doc.handleEditorChange(nextMd)
  })

  if (pendingHydration) {
    const { markdown, interactive } = pendingHydration
    pendingHydration = null
    const baseline = hydrateEditor(markdown, interactive)
    doc.content.value = baseline
    doc.initialContent.value = baseline
    doc.savedContent.value = baseline
  } else if (doc.phase.value === 'ready' || doc.phase.value === 'protected') {
    hydrateEditor(doc.content.value, doc.isInteractive.value)
  }
})

watch(editorRootRef, el => {
  if (editorInstance) {
    editorInstance.editor.setRootElement(el)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown, true)
  window.removeEventListener('blur', handleWindowBlur)
  unregisterEditorUpdate?.()
  unregisterEditorUpdate = null
  editorInstance?.dispose()
  editorInstance = null
  editorRef.value = null
})

defineExpose({
  flush: doc.flush
})
</script>

<template>
  <div
    ref="scrollContainerRef"
    class="iw-rte-container"
    data-testid="rich-text-editor-container"
    :style="{ '--iw-rte-caret': editorCaretColor }"
    @iw-web-component-edit="handleWebComponentEditEvent"
  >
    <FloatingStatusPill
      :show-saving="doc.showSavingStatus.value"
      :is-readonly="doc.isReadonly.value"
      :is-protected="doc.isProtected.value"
      :conflict-error="doc.conflictError.value"
      :save-error-code="doc.saveErrorCode.value"
      :lossy-findings="doc.lossyFindings.value"
      @retry="doc.retrySave"
      @reload-conflict="handleReloadConflict"
      @request-unlock="handleRequestUnlock"
    />

    <div v-if="doc.phase.value === 'loading'" class="iw-rte-state-view" data-testid="state-loading">
      <span>正在加载文档…</span>
    </div>

    <div
      v-else-if="doc.phase.value === 'error'"
      class="iw-rte-state-view iw-rte-state-view-error"
      data-testid="state-error"
    >
      <p class="iw-rte-error-text">{{ loadErrorMessage }}</p>
      <button
        v-if="doc.loadErrorCode.value === 'read_failed'"
        type="button"
        class="iw-rte-retry-btn"
        @click="doc.reload"
      >
        重试加载
      </button>
    </div>

    <div v-show="showEditorCanvas" class="iw-rte-canvas-shell">
      <div class="iw-rte-editor-wrap">
        <div
          ref="editorRootRef"
          class="iw-rte-editor"
          data-testid="rich-text-editor-surface"
          :contenteditable="doc.isInteractive.value ? 'true' : 'false'"
          role="textbox"
          aria-multiline="true"
          :aria-label="editorAriaLabel"
          :aria-readonly="!doc.isInteractive.value"
          @compositionstart="handleCompositionStart"
          @compositionend="handleCompositionEnd"
        />
        <div v-if="isEmptyDoc && doc.isInteractive.value" class="iw-rte-placeholder" aria-hidden="true">
          {{ editorPlaceholder }}
        </div>
      </div>

      <BlockGutter
        ref="gutterRef"
        :editor="editorRef"
        :scroll-container="scrollContainerRef"
        :interactive="doc.isInteractive.value"
        :session-seq="dndSessionSeq"
      />

      <ChecklistControls
        :editor="editorRef"
        :scroll-container="scrollContainerRef"
        :interactive="doc.isInteractive.value"
      />

      <TableControls
        :editor="editorRef"
        :scroll-container="scrollContainerRef"
        :interactive="doc.isInteractive.value"
      />

      <FloatingToolbar
        ref="toolbarRef"
        :editor="editorRef"
        :scroll-container="scrollContainerRef"
        :interactive="doc.isInteractive.value"
      />

      <SlashCommandMenu
        ref="slashMenuRef"
        :editor="editorRef"
        :scroll-container="scrollContainerRef"
        :interactive="doc.isInteractive.value"
        :is-composing="isComposing"
      />

      <WebComponentEditPopover
        :request="activeWebComponentEdit"
        :scroll-container="scrollContainerRef"
        @save="handleWebComponentSave"
        @close="activeWebComponentEdit = null"
      />
    </div>
  </div>
</template>

<style scoped>
.iw-rte-container {
  position: relative;

  overflow-x: hidden;
  overflow-y: auto;

  width: 100%;
  height: 100%;

  font-family:
    'Interweave Digits', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB',
    'Microsoft YaHei', sans-serif;
  color: var(--wui-color-text, inherit);

  background: var(--wui-color-surface, transparent);
  caret-color: var(--iw-rte-caret, var(--wui-color-accent, #3b82f6));
}

.iw-rte-state-view {
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: center;
  justify-content: center;

  min-height: 224px;
  padding: 32px;

  font-size: 14px;
  color: var(--wui-color-text-secondary, #6b7280);
}

.iw-rte-state-view-error {
  color: #ef4444;
}

.iw-rte-error-text {
  margin: 0;
  text-align: center;
}

.iw-rte-retry-btn {
  cursor: pointer;

  padding: 6px 14px;
  border: 1px solid var(--wui-color-border, rgb(128 128 128 / 0.3));
  border-radius: 6px;

  font-size: 13px;
  color: var(--wui-color-text, inherit);

  background: transparent;
}

.iw-rte-canvas-shell {
  position: relative;

  box-sizing: border-box;
  width: 100%;
  min-height: 100%;
  padding: 24px 48px 64px 84px;
}

.iw-rte-editor-wrap {
  position: relative;
  max-width: 760px;
  margin: 0 auto;
}

.iw-rte-editor {
  min-height: 384px;

  font-size: var(--interweave-text-font-size, 14px);
  line-height: 1.75;
  overflow-wrap: break-word;

  outline: none;
}

.iw-rte-placeholder {
  pointer-events: none;

  position: absolute;
  top: 0;
  left: 0;

  font-size: var(--interweave-text-font-size, 14px);
  line-height: 1.75;
  color: var(--wui-color-text-secondary, #9ca3af);

  opacity: 0.65;
}

@media (width <= 639px) {
  .iw-rte-canvas-shell {
    padding: 16px 16px 56px;
  }
}

/* Lexical semantic content styles */
.iw-rte-editor :deep(.iw-rte-paragraph) {
  margin: 0 0 10px;
}

.iw-rte-editor :deep(.iw-rte-h1) {
  margin: 20px 0 12px;
  font-size: 30px;
  font-weight: 700;
  line-height: 1.3;
}

.iw-rte-editor :deep(.iw-rte-h2) {
  margin: 18px 0 10px;
  font-size: 24px;
  font-weight: 650;
  line-height: 1.35;
}

.iw-rte-editor :deep(.iw-rte-h3) {
  margin: 16px 0 8px;
  font-size: 20px;
  font-weight: 600;
  line-height: 1.4;
}

.iw-rte-editor :deep(.iw-rte-h4),
.iw-rte-editor :deep(.iw-rte-h5),
.iw-rte-editor :deep(.iw-rte-h6) {
  margin: 14px 0 6px;
  font-size: 16.8px;
  font-weight: 600;
  line-height: 1.45;
}

.iw-rte-editor :deep(.iw-rte-quote) {
  margin: 12px 0;
  padding: 4px 0 4px 16px;
  border-left: 3px solid var(--wui-color-accent, #3b82f6);
  color: var(--wui-color-text-secondary, #6b7280);
}

.iw-rte-editor :deep(.iw-rte-ul),
.iw-rte-editor :deep(.iw-rte-ol) {
  margin: 8px 0 12px;
  padding-left: 24px;
}

.iw-rte-editor :deep(.iw-rte-ul) {
  list-style-type: disc;
}

.iw-rte-editor :deep(.iw-rte-ol) {
  list-style-type: decimal;
}

.iw-rte-editor :deep(.iw-rte-checklist) {
  padding-left: 4px;
  list-style: none;
}

.iw-rte-editor :deep(.iw-rte-listitem) {
  margin: 4px 0;
}

.iw-rte-editor :deep(.iw-rte-listitem-checked),
.iw-rte-editor :deep(.iw-rte-listitem-unchecked) {
  position: relative;
  padding-left: 25.6px;
  list-style: none;
  outline: none;
}

.iw-rte-editor :deep(.iw-rte-listitem-checked) {
  color: var(--wui-color-text-secondary, #6b7280);
  text-decoration: line-through;
}

.iw-rte-editor :deep(.iw-rte-link) {
  color: var(--wui-color-accent, #3b82f6);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.iw-rte-editor :deep(.iw-rte-text-bold) {
  font-weight: 700;
}

.iw-rte-editor :deep(.iw-rte-text-italic) {
  font-style: italic;
}

.iw-rte-editor :deep(.iw-rte-text-strikethrough) {
  text-decoration: line-through;
}

.iw-rte-editor :deep(.iw-rte-text-code) {
  padding: 1.6px 5.6px;
  border-radius: 4px;

  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.875em;

  background: var(--wui-color-surface-subtle, rgb(128 128 128 / 0.14));
}

.iw-rte-editor :deep(.iw-rte-code-block) {
  overflow-x: auto;
  display: block;

  margin: 12px 0;
  padding: 14px 16px;
  border: 1px solid var(--wui-color-border, rgb(128 128 128 / 0.22));
  border-radius: 8px;

  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: var(--interweave-code-font-size, 12px);
  line-height: 1.6;
  white-space: pre;

  background: var(--wui-color-surface-subtle, rgb(128 128 128 / 0.08));
}

.iw-rte-editor :deep(.iw-rte-hr-wrapper) {
  margin: 16px 0;
  padding: 4px 0;
}

.iw-rte-editor :deep(.iw-rte-hr) {
  margin: 0;
  border: none;
  border-top: 1px solid var(--wui-color-border, rgb(128 128 128 / 0.28));
}

.iw-rte-editor :deep(.iw-rte-table) {
  overflow-x: auto;
  display: block;
  border-collapse: collapse;

  width: 100%;
  margin: 14px 0;

  font-size: 14.4px;
}

.iw-rte-editor :deep(.iw-rte-table-cell),
.iw-rte-editor :deep(.iw-rte-table-cell-header) {
  min-width: 80px;
  padding: 7.2px 10.4px;
  border: 1px solid var(--wui-color-border, rgb(128 128 128 / 0.26));
  vertical-align: top;
}

.iw-rte-editor :deep(.iw-rte-table-cell-header) {
  font-weight: 600;
  background: var(--wui-color-surface-subtle, rgb(128 128 128 / 0.08));
}

.iw-rte-editor :deep(.iw-rte-web-component-wrapper) {
  margin: 8px 0;
}

.iw-rte-editor :deep(.iw-rte-image-block) {
  display: flex;
  justify-content: flex-start;
  margin: 14px 0;
}

.iw-rte-editor :deep(.iw-rte-image-block[data-align='center']) {
  justify-content: center;
}

.iw-rte-editor :deep(.iw-rte-image-block[data-align='right']) {
  justify-content: flex-end;
}

.iw-rte-editor :deep(.iw-rte-img-frame) {
  position: relative;

  display: inline-block;

  max-width: 100%;
  border-radius: 8px;

  line-height: 0;
}

.iw-rte-editor :deep(.iw-rte-img-frame[data-selected]),
.iw-rte-editor :deep(.iw-rte-img-frame[data-resizing]) {
  outline: 2px solid var(--wui-color-accent, #0088fe);
  outline-offset: 2px;
}

.iw-rte-editor :deep(.iw-rte-img-el) {
  user-select: none;

  display: block;

  width: 100%;
  height: auto;
  border-radius: 8px;
}

.iw-rte-editor :deep(.iw-rte-img-handle) {
  cursor: ew-resize;

  position: absolute;
  top: 50%;
  transform: translateY(-50%);

  width: 6px;
  height: 36%;
  min-height: 24px;
  max-height: 56px;
  border: 1px solid color-mix(in srgb, var(--wui-color-page, #fff) 82%, transparent);
  border-radius: 9999px;

  opacity: 0;
  background: color-mix(in srgb, var(--wui-color-text, #111) 48%, transparent);

  transition: opacity 140ms ease;
}

.iw-rte-editor :deep(.iw-rte-img-handle-left) {
  left: 6px;
}

.iw-rte-editor :deep(.iw-rte-img-handle-right) {
  right: 6px;
}

.iw-rte-editor :deep(.iw-rte-img-frame:hover .iw-rte-img-handle),
.iw-rte-editor :deep(.iw-rte-img-frame[data-selected] .iw-rte-img-handle),
.iw-rte-editor :deep(.iw-rte-img-frame[data-resizing] .iw-rte-img-handle) {
  opacity: 1;
}

.iw-rte-editor :deep(.iw-rte-img-toolbar) {
  --wui-font-size: var(--wui-font-size-readout, 13px);

  pointer-events: none;

  position: absolute;
  z-index: 20;
  top: 8px;
  left: 50%;
  transform: translateX(-50%);

  max-width: min(92vw, 420px);

  opacity: 0;

  transition: opacity 140ms ease;
}

.iw-rte-editor :deep(.iw-rte-img-frame:hover .iw-rte-img-toolbar),
.iw-rte-editor :deep(.iw-rte-img-frame[data-selected] .iw-rte-img-toolbar) {
  pointer-events: auto;
  opacity: 1;
}

.iw-rte-editor :deep(.iw-rte-img-toolbar web-ui-button[data-active='true']) {
  --wui-button-color: var(--wui-color-accent);
}

.iw-rte-editor :deep(.iw-rte-img-toolbar web-ui-button[data-danger='true']) {
  --wui-button-color: var(--wui-color-danger-tint, var(--wui-color-danger));
}

.iw-rte-editor :deep(.iw-rte-img-toolbar web-ui-button[data-active='true']::part(button)) {
  background-color: color-mix(in srgb, var(--wui-color-accent) 16%, transparent);
}
</style>
