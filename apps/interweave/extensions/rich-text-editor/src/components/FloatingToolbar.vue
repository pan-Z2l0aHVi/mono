<script setup lang="ts">
import {
  lucideBold,
  lucideCheck,
  lucideCode,
  lucideItalic,
  lucideLink2,
  lucideStrikethrough,
  lucideUnlink,
  lucideX
} from '@greypan/icons/lucide'
import { $isCodeNode } from '@lexical/code'
import { $isLinkNode, TOGGLE_LINK_COMMAND } from '@lexical/link'
import {
  $getSelection,
  $isRangeSelection,
  FORMAT_TEXT_COMMAND,
  getDOMSelection,
  getDOMSelectionRange,
  type LexicalEditor
} from 'lexical'
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

import { $getBlockKind, $getTopLevelBlock, setSelectionBlockKind, type BlockKind } from '../editor/block-ops'
import { sanitizeUrl } from '../editor/security'

const props = defineProps<{
  editor: LexicalEditor | null
  scrollContainer: HTMLElement | null
  interactive: boolean
}>()

const visible = ref(false)
const topPx = ref(0)
const leftPx = ref(0)

const isBold = ref(false)
const isItalic = ref(false)
const isStrikethrough = ref(false)
const isCode = ref(false)
const isLink = ref(false)
const currentLinkUrl = ref('')
const currentBlockKind = ref<BlockKind>('paragraph')

const showLinkEditor = ref(false)
const linkInput = ref('')
const linkError = ref(false)
const linkInputRef = ref<HTMLInputElement | null>(null)
const toolbarRef = ref<HTMLElement | null>(null)

function close() {
  visible.value = false
  showLinkEditor.value = false
  linkError.value = false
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

function syncToolbar() {
  const editor = props.editor
  const container = props.scrollContainer
  if (!editor || !container || !props.interactive) {
    close()
    return
  }

  const rootEl = editor.getRootElement()
  if (!rootEl) {
    close()
    return
  }

  let shouldShow = false
  let bold = false
  let italic = false
  let strike = false
  let code = false
  let link = false
  let linkUrl = ''
  let blockKind: BlockKind = 'paragraph'

  editor.getEditorState().read(() => {
    const selection = $getSelection()
    if (!$isRangeSelection(selection) || selection.isCollapsed()) {
      return
    }
    const selectedText = selection.getTextContent()
    if (!selectedText.trim()) {
      return
    }

    const anchorNode = selection.anchor.getNode()
    const topBlock = $getTopLevelBlock(anchorNode)
    if (topBlock && $isCodeNode(topBlock)) {
      return
    }

    shouldShow = true
    bold = selection.hasFormat('bold')
    italic = selection.hasFormat('italic')
    strike = selection.hasFormat('strikethrough')
    code = selection.hasFormat('code')
    blockKind = $getBlockKind(topBlock)

    let parent = anchorNode.getParent()
    while (parent) {
      if ($isLinkNode(parent)) {
        link = true
        linkUrl = parent.getURL()
        break
      }
      parent = parent.getParent()
    }
  })

  if (!shouldShow) {
    if (!showLinkEditor.value) {
      close()
    }
    return
  }

  isBold.value = bold
  isItalic.value = italic
  isStrikethrough.value = strike
  isCode.value = code
  isLink.value = link
  currentLinkUrl.value = linkUrl
  currentBlockKind.value = blockKind

  const domSel = getShadowAwareDomSelection(rootEl)
  if (!domSel) {
    close()
    return
  }

  const range = getDOMSelectionRange(domSel, rootEl)
  if (!range) {
    close()
    return
  }

  const rect = range.getBoundingClientRect()
  if (rect.width === 0 && rect.height === 0) {
    close()
    return
  }

  const containerRect = container.getBoundingClientRect()
  const toolbarWidth = toolbarRef.value?.offsetWidth || 320
  const toolbarHeight = toolbarRef.value?.offsetHeight || 40

  const rawTop = rect.top - containerRect.top + container.scrollTop - toolbarHeight - 8
  const clampedTop = Math.max(container.scrollTop + 8, rawTop)

  const rawLeft = rect.left - containerRect.left + rect.width / 2 - toolbarWidth / 2
  const maxLeft = Math.max(8, container.clientWidth - toolbarWidth - 8)
  const clampedLeft = Math.min(Math.max(8, rawLeft), maxLeft)

  topPx.value = clampedTop
  leftPx.value = clampedLeft
  visible.value = true
}

function formatText(format: 'bold' | 'italic' | 'strikethrough' | 'code') {
  if (!props.editor || !props.interactive) return
  props.editor.dispatchCommand(FORMAT_TEXT_COMMAND, format)
}

function handleBlockSelect(event: Event) {
  if (!props.editor || !props.interactive) return
  const target = event.target as HTMLSelectElement
  const kind = target.value as BlockKind
  setSelectionBlockKind(props.editor, kind)
}

async function openLinkEditor() {
  linkInput.value = currentLinkUrl.value || 'https://'
  linkError.value = false
  showLinkEditor.value = true
  await nextTick()
  linkInputRef.value?.focus()
  linkInputRef.value?.select()
}

function submitLink() {
  if (!props.editor || !props.interactive) return
  const safe = sanitizeUrl(linkInput.value)
  if (!safe) {
    linkError.value = true
    return
  }
  linkError.value = false
  props.editor.dispatchCommand(TOGGLE_LINK_COMMAND, {
    url: safe,
    rel: 'noopener noreferrer',
    target: '_blank'
  })
  showLinkEditor.value = false
}

function removeLink() {
  if (!props.editor || !props.interactive) return
  props.editor.dispatchCommand(TOGGLE_LINK_COMMAND, null)
  showLinkEditor.value = false
}

let unregisterUpdate: (() => void) | null = null
let resizeObserver: ResizeObserver | null = null

function handleScroll() {
  if (visible.value) {
    syncToolbar()
  }
}

watch(
  () => [props.editor, props.scrollContainer, props.interactive] as const,
  ([editor, container, interactive], prev) => {
    unregisterUpdate?.()
    unregisterUpdate = null
    if (prev?.[1]) {
      prev[1].removeEventListener('scroll', handleScroll)
    }
    resizeObserver?.disconnect()
    resizeObserver = null

    if (!editor || !container || !interactive) {
      close()
      return
    }

    unregisterUpdate = editor.registerUpdateListener(() => {
      syncToolbar()
    })
    container.addEventListener('scroll', handleScroll, { passive: true })
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (visible.value) syncToolbar()
      })
      resizeObserver.observe(container)
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  unregisterUpdate?.()
  props.scrollContainer?.removeEventListener('scroll', handleScroll)
  resizeObserver?.disconnect()
})

defineExpose({ close, syncToolbar })
</script>

<template>
  <div
    v-if="visible"
    ref="toolbarRef"
    class="iw-rte-floating-toolbar"
    data-testid="floating-toolbar"
    role="toolbar"
    aria-label="选区格式工具栏"
    :style="{ top: `${topPx}px`, left: `${leftPx}px` }"
    @mousedown.prevent
  >
    <template v-if="!showLinkEditor">
      <select
        class="iw-rte-ft-select"
        aria-label="切换块类型"
        :value="currentBlockKind"
        @mousedown.stop
        @change="handleBlockSelect"
      >
        <option value="paragraph">正文</option>
        <option value="h1">标题 1</option>
        <option value="h2">标题 2</option>
        <option value="h3">标题 3</option>
        <option value="bullet">无序列表</option>
        <option value="number">有序列表</option>
        <option value="check">待办清单</option>
        <option value="quote">引用</option>
      </select>

      <span class="iw-rte-ft-sep" aria-hidden="true" />

      <button
        type="button"
        class="iw-rte-ft-btn"
        :class="{ 'is-active': isBold }"
        aria-label="加粗"
        data-testid="ft-bold"
        @click="formatText('bold')"
      >
        <web-ui-icon :icon="lucideBold" :size="15" />
      </button>

      <button
        type="button"
        class="iw-rte-ft-btn"
        :class="{ 'is-active': isItalic }"
        aria-label="斜体"
        data-testid="ft-italic"
        @click="formatText('italic')"
      >
        <web-ui-icon :icon="lucideItalic" :size="15" />
      </button>

      <button
        type="button"
        class="iw-rte-ft-btn"
        :class="{ 'is-active': isStrikethrough }"
        aria-label="删除线"
        data-testid="ft-strike"
        @click="formatText('strikethrough')"
      >
        <web-ui-icon :icon="lucideStrikethrough" :size="15" />
      </button>

      <button
        type="button"
        class="iw-rte-ft-btn"
        :class="{ 'is-active': isCode }"
        aria-label="行内代码"
        data-testid="ft-code"
        @click="formatText('code')"
      >
        <web-ui-icon :icon="lucideCode" :size="15" />
      </button>

      <span class="iw-rte-ft-sep" aria-hidden="true" />

      <button
        type="button"
        class="iw-rte-ft-btn"
        :class="{ 'is-active': isLink }"
        aria-label="链接"
        data-testid="ft-link"
        @click="openLinkEditor"
      >
        <web-ui-icon :icon="lucideLink2" :size="15" />
      </button>
    </template>

    <form v-else class="iw-rte-ft-link-form" @mousedown.stop @submit.prevent="submitLink">
      <input
        ref="linkInputRef"
        v-model="linkInput"
        type="text"
        class="iw-rte-ft-link-input"
        :class="{ 'is-invalid': linkError }"
        placeholder="输入 https:// 链接地址"
        aria-label="链接地址"
        data-testid="ft-link-input"
        @keydown.escape.prevent="showLinkEditor = false"
      />
      <button type="submit" class="iw-rte-ft-btn" aria-label="确认链接" data-testid="ft-link-submit">
        <web-ui-icon :icon="lucideCheck" :size="15" />
      </button>
      <button v-if="isLink" type="button" class="iw-rte-ft-btn" aria-label="移除链接" @click="removeLink">
        <web-ui-icon :icon="lucideUnlink" :size="15" />
      </button>
      <button type="button" class="iw-rte-ft-btn" aria-label="取消" @click="showLinkEditor = false">
        <web-ui-icon :icon="lucideX" :size="15" />
      </button>
    </form>
  </div>
</template>

<style scoped>
.iw-rte-floating-toolbar {
  position: absolute;
  z-index: 40;

  overflow-x: auto;
  display: inline-flex;
  gap: 4px;
  align-items: center;

  max-width: calc(100% - 16px);
  padding: 4px 6px;
  border: 1px solid var(--wui-color-border, rgb(128 128 128 / 0.24));
  border-radius: 8px;

  color: var(--wui-color-text, inherit);

  background: var(--wui-color-surface, var(--wui-color-surface, #fff));
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.14);
}

.iw-rte-ft-select {
  cursor: pointer;

  height: 28px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 6px;

  font-size: 13px;
  color: inherit;

  background: transparent;
}

.iw-rte-ft-select:hover {
  background: var(--wui-color-surface-hover, rgb(128 128 128 / 0.12));
}

.iw-rte-ft-sep {
  width: 1px;
  height: 18px;
  margin: 0 2px;
  background: var(--wui-color-border, rgb(128 128 128 / 0.24));
}

.iw-rte-ft-btn {
  cursor: pointer;

  display: inline-flex;
  align-items: center;
  justify-content: center;

  width: 28px;
  height: 28px;
  border: none;
  border-radius: 6px;

  color: inherit;

  background: transparent;
}

.iw-rte-ft-btn:hover {
  background: var(--wui-color-surface-hover, rgb(128 128 128 / 0.12));
}

.iw-rte-ft-btn.is-active {
  color: var(--wui-color-accent, #3b82f6);
  background: color-mix(in srgb, var(--wui-color-accent, #3b82f6) 18%, transparent);
}

.iw-rte-ft-link-form {
  display: inline-flex;
  gap: 4px;
  align-items: center;
}

.iw-rte-ft-link-input {
  width: 208px;
  max-width: 55vw;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--wui-color-border, rgb(128 128 128 / 0.3));
  border-radius: 6px;

  font-size: 13px;
  color: inherit;

  background: var(--wui-color-surface, transparent);
  outline: none;
}

.iw-rte-ft-link-input:focus {
  border-color: var(--wui-color-accent, #3b82f6);
}

.iw-rte-ft-link-input.is-invalid {
  border-color: #ef4444;
}
</style>
