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
import { $getSelectionStyleValueForProperty, $patchStyleText } from '@lexical/selection'
import {
  $getSelection,
  $isRangeSelection,
  FORMAT_TEXT_COMMAND,
  getDOMSelection,
  getDOMSelectionRange,
  type LexicalEditor
} from 'lexical'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

import { $getBlockKind, $getTopLevelBlock, setSelectionBlockKind, type BlockKind } from '../editor/block-ops'
import { sanitizeUrl } from '../editor/security'
import { useRteI18n } from '../i18n'

const { t } = useRteI18n()

const props = defineProps<{
  editor: LexicalEditor | null
  scrollContainer: HTMLElement | null
  interactive: boolean
}>()

const visible = ref(false)
const topPx = ref(0)
const leftPx = ref(0)

const textColorPresets = computed(
  () =>
    [
      { label: t('colorDefault'), value: '' },
      { label: t('colorGray'), value: '#787774' },
      { label: t('colorBrown'), value: '#9f6b53' },
      { label: t('colorOrange'), value: '#d9730d' },
      { label: t('colorYellow'), value: '#cb912f' },
      { label: t('colorGreen'), value: '#448361' },
      { label: t('colorBlue'), value: '#337ea9' },
      { label: t('colorPurple'), value: '#9065b0' },
      { label: t('colorRed'), value: '#d44c47' }
    ] as const
)

const bgColorPresets = computed(
  () =>
    [
      { label: t('bgNone'), value: '' },
      { label: t('bgGray'), value: 'rgba(120, 119, 116, 0.16)' },
      { label: t('bgBrown'), value: 'rgba(159, 107, 83, 0.18)' },
      { label: t('bgOrange'), value: 'rgba(217, 115, 13, 0.18)' },
      { label: t('bgYellow'), value: 'rgba(203, 145, 47, 0.22)' },
      { label: t('bgGreen'), value: 'rgba(68, 131, 97, 0.18)' },
      { label: t('bgBlue'), value: 'rgba(51, 126, 169, 0.18)' },
      { label: t('bgPurple'), value: 'rgba(144, 101, 176, 0.18)' },
      { label: t('bgRed'), value: 'rgba(212, 76, 71, 0.18)' }
    ] as const
)

const isBold = ref(false)
const isItalic = ref(false)
const isStrikethrough = ref(false)
const isCode = ref(false)
const isLink = ref(false)
const currentTextColor = ref('')
const currentBgColor = ref('')
const currentLinkUrl = ref('')
const currentBlockKind = ref<BlockKind>('paragraph')

const showColorPicker = ref(false)
const showLinkEditor = ref(false)
const linkInput = ref('')
const linkError = ref(false)
const linkInputRef = ref<(HTMLElement & { focus?: () => void }) | null>(null)
const toolbarRef = ref<HTMLElement | null>(null)

function close() {
  visible.value = false
  showColorPicker.value = false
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
  let textColor = ''
  let bgColor = ''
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
    textColor = $getSelectionStyleValueForProperty(selection, 'color', '')
    bgColor = $getSelectionStyleValueForProperty(selection, 'background-color', '')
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
  currentTextColor.value = textColor
  currentBgColor.value = bgColor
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
  const detailValue = (event as CustomEvent<{ value?: string }>).detail?.value
  const targetValue = (event.target as { value?: string } | null)?.value
  const kind = (detailValue ?? targetValue) as BlockKind | undefined
  if (!kind) return
  setSelectionBlockKind(props.editor, kind)
}

function applyTextColor(color: string) {
  if (!props.editor || !props.interactive) return
  props.editor.update(() => {
    const selection = $getSelection()
    if ($isRangeSelection(selection)) {
      $patchStyleText(selection, { color: color || null })
    }
  })
  currentTextColor.value = color
}

function applyBgColor(color: string) {
  if (!props.editor || !props.interactive) return
  props.editor.update(() => {
    const selection = $getSelection()
    if ($isRangeSelection(selection)) {
      $patchStyleText(selection, { 'background-color': color || null })
    }
  })
  currentBgColor.value = color
}

function handleLinkInput(event: Event) {
  const detailValue = (event as CustomEvent<{ value?: string }>).detail?.value
  const targetValue = (event.target as { value?: string } | null)?.value
  linkInput.value = detailValue ?? targetValue ?? ''
  if (linkError.value) linkError.value = false
}

function handleLinkKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    showLinkEditor.value = false
    return
  }
  if (event.key === 'Enter' && !event.isComposing && event.target === event.currentTarget) {
    event.preventDefault()
    submitLink()
  }
}

async function openLinkEditor() {
  showColorPicker.value = false
  linkInput.value = currentLinkUrl.value || 'https://'
  linkError.value = false
  showLinkEditor.value = true
  await nextTick()
  linkInputRef.value?.focus?.()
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
    class="iw-rte-floating-toolbar wui-glass wui-no-select"
    data-testid="floating-toolbar"
    role="toolbar"
    :aria-label="t('formattingToolbar')"
    :style="{ top: `${topPx}px`, left: `${leftPx}px` }"
    @mousedown.prevent
  >
    <template v-if="!showLinkEditor">
      <web-ui-select
        variant="ghost"
        portal
        class="iw-rte-ft-select"
        :aria-label="t('changeBlockType')"
        :value="currentBlockKind"
        @mousedown.stop
        @change="handleBlockSelect"
      >
        <web-ui-option value="paragraph" :label="t('blockParagraph')">{{ t('blockParagraph') }}</web-ui-option>
        <web-ui-option value="h1" :label="t('blockH1')">{{ t('blockH1') }}</web-ui-option>
        <web-ui-option value="h2" :label="t('blockH2')">{{ t('blockH2') }}</web-ui-option>
        <web-ui-option value="h3" :label="t('blockH3')">{{ t('blockH3') }}</web-ui-option>
        <web-ui-option value="bullet" :label="t('blockBullet')">{{ t('blockBullet') }}</web-ui-option>
        <web-ui-option value="number" :label="t('blockNumber')">{{ t('blockNumber') }}</web-ui-option>
        <web-ui-option value="check" :label="t('blockCheck')">{{ t('blockCheck') }}</web-ui-option>
        <web-ui-option value="quote" :label="t('blockQuote')">{{ t('blockQuote') }}</web-ui-option>
      </web-ui-select>

      <span class="iw-rte-ft-sep" aria-hidden="true" />

      <web-ui-button
        icon
        size="32"
        variant="ghost"
        class="iw-rte-ft-btn"
        :class="{ 'is-active': isBold }"
        :aria-label="t('bold')"
        :aria-pressed="isBold"
        data-testid="ft-bold"
        @click="formatText('bold')"
      >
        <web-ui-icon :icon="lucideBold" :size="16" />
      </web-ui-button>

      <web-ui-button
        icon
        size="32"
        variant="ghost"
        class="iw-rte-ft-btn"
        :class="{ 'is-active': isItalic }"
        :aria-label="t('italic')"
        :aria-pressed="isItalic"
        data-testid="ft-italic"
        @click="formatText('italic')"
      >
        <web-ui-icon :icon="lucideItalic" :size="16" />
      </web-ui-button>

      <web-ui-button
        icon
        size="32"
        variant="ghost"
        class="iw-rte-ft-btn"
        :class="{ 'is-active': isStrikethrough }"
        :aria-label="t('strikethrough')"
        :aria-pressed="isStrikethrough"
        data-testid="ft-strike"
        @click="formatText('strikethrough')"
      >
        <web-ui-icon :icon="lucideStrikethrough" :size="16" />
      </web-ui-button>

      <web-ui-button
        icon
        size="32"
        variant="ghost"
        class="iw-rte-ft-btn"
        :class="{ 'is-active': isCode }"
        :aria-label="t('inlineCode')"
        :aria-pressed="isCode"
        data-testid="ft-code"
        @click="formatText('code')"
      >
        <web-ui-icon :icon="lucideCode" :size="16" />
      </web-ui-button>

      <div class="iw-rte-ft-color-wrap">
        <web-ui-button
          icon
          size="32"
          variant="ghost"
          class="iw-rte-ft-btn iw-rte-ft-color-btn"
          :class="{ 'is-active': showColorPicker || Boolean(currentTextColor) || Boolean(currentBgColor) }"
          :aria-label="t('textColorAndBg')"
          :aria-expanded="showColorPicker"
          data-testid="ft-color"
          @click="showColorPicker = !showColorPicker"
        >
          <span
            class="iw-rte-ft-color-glyph"
            :style="{
              color: currentTextColor || undefined,
              backgroundColor: currentBgColor || undefined,
              borderBottomColor: currentTextColor || 'currentColor'
            }"
            >A</span
          >
        </web-ui-button>

        <div
          v-if="showColorPicker"
          class="iw-rte-color-popover wui-no-select"
          role="dialog"
          :aria-label="t('textColorAndBg')"
          data-testid="ft-color-popover"
          @mousedown.prevent
        >
          <div class="iw-rte-color-section-title">{{ t('textColor') }}</div>
          <div class="iw-rte-color-grid">
            <button
              v-for="preset in textColorPresets"
              :key="`fg-${preset.value}`"
              type="button"
              class="iw-rte-color-swatch"
              :class="{ 'is-active': currentTextColor === preset.value }"
              :aria-label="preset.label"
              :title="preset.label"
              :style="{ color: preset.value || 'var(--wui-color-text)' }"
              @click="applyTextColor(preset.value)"
            >
              A
            </button>
          </div>

          <div class="iw-rte-color-section-title iw-rte-color-section-gap">{{ t('bgColor') }}</div>
          <div class="iw-rte-color-grid">
            <button
              v-for="preset in bgColorPresets"
              :key="`bg-${preset.value}`"
              type="button"
              class="iw-rte-color-swatch iw-rte-bg-swatch"
              :class="{ 'is-active': currentBgColor === preset.value }"
              :aria-label="preset.label"
              :title="preset.label"
              :style="{ backgroundColor: preset.value || 'transparent' }"
              @click="applyBgColor(preset.value)"
            >
              <span v-if="!preset.value" class="iw-rte-color-none" aria-hidden="true">/</span>
            </button>
          </div>
        </div>
      </div>

      <span class="iw-rte-ft-sep" aria-hidden="true" />

      <web-ui-button
        icon
        size="32"
        variant="ghost"
        class="iw-rte-ft-btn"
        :class="{ 'is-active': isLink }"
        :aria-label="t('link')"
        :aria-pressed="isLink"
        data-testid="ft-link"
        @click="openLinkEditor"
      >
        <web-ui-icon :icon="lucideLink2" :size="16" />
      </web-ui-button>
    </template>

    <form v-else class="iw-rte-ft-link-form" @mousedown.stop @submit.prevent="submitLink">
      <web-ui-input
        ref="linkInputRef"
        variant="secondary"
        :value="linkInput"
        class="iw-rte-ft-link-input"
        :class="{ 'is-invalid': linkError }"
        :placeholder="t('linkPlaceholder')"
        :aria-label="t('linkUrl')"
        data-testid="ft-link-input"
        @input="handleLinkInput"
        @keydown="handleLinkKeydown"
      >
        <web-ui-button
          slot="suffix"
          icon
          size="24"
          variant="primary"
          class="iw-rte-ft-link-suffix"
          :aria-label="t('applyLink')"
          data-testid="ft-link-submit"
          @click.stop="submitLink"
        >
          <web-ui-icon :icon="lucideCheck" :size="14" />
        </web-ui-button>
      </web-ui-input>
      <web-ui-button v-if="isLink" icon size="32" variant="ghost" :aria-label="t('removeLink')" @click="removeLink">
        <web-ui-icon :icon="lucideUnlink" :size="16" />
      </web-ui-button>
      <web-ui-button icon size="32" variant="ghost" :aria-label="t('cancel')" @click="showLinkEditor = false">
        <web-ui-icon :icon="lucideX" :size="16" />
      </web-ui-button>
    </form>
  </div>
</template>

<style scoped>
.iw-rte-floating-toolbar {
  --wui-glass-corner-radius: var(--wui-radius-control, 9999px);
  position: absolute;
  z-index: 40;

  overflow: visible;
  display: inline-flex;
  gap: 2px;
  align-items: center;

  max-width: calc(100% - 16px);
  padding: 4px 6px;
  border-radius: var(--wui-radius-control, 9999px);

  color: var(--wui-color-text);
}

.iw-rte-ft-select {
  --wui-input-width: auto;
  --wui-control-size: 32px;
  --wui-option-height: 36px;
  --wui-font-size: var(--wui-font-size-readout, 13px);
  --wui-space-2: 6px;
  --wui-space-3: 10px;
}

.iw-rte-ft-sep {
  width: 1px;
  height: 18px;
  margin: 0 2px;
  background: var(--wui-color-border);
}

.iw-rte-ft-btn.is-active {
  --wui-button-color: var(--wui-color-accent);
  --wui-icon-color: var(--wui-color-accent);
}

.iw-rte-ft-color-wrap {
  position: relative;
  display: inline-flex;
}

.iw-rte-ft-color-glyph {
  display: inline-flex;
  align-items: center;
  justify-content: center;

  min-width: 15px;
  padding: 0 2px;
  border-bottom: 2px solid currentcolor;
  border-radius: 3px;

  font-size: 12px;
  font-weight: 600;
  line-height: 1.15;
}

.iw-rte-color-popover {
  --wui-glass-corner-radius: 16px;
  position: absolute;
  z-index: 45;
  top: calc(100% + 8px);
  left: 50%;
  transform: translateX(-50%);

  width: 248px;
  padding: 10px;
  border: 1px solid var(--wui-color-border);
  border-radius: 16px;

  color: var(--wui-color-text);

  background: var(--wui-color-surface-overlay, var(--wui-color-surface, #fff));
  box-shadow: 0 12px 32px rgb(0 0 0 / 0.14);
}

.iw-rte-color-section-title {
  margin-bottom: 6px;
  font-size: var(--wui-font-size-caption, 12px);
  color: var(--wui-color-text-secondary);
}

.iw-rte-color-section-gap {
  margin-top: 10px;
}

.iw-rte-color-grid {
  display: grid;
  grid-template-columns: repeat(9, minmax(0, 1fr));
  gap: 4px;
}

.iw-rte-color-swatch {
  cursor: pointer;

  display: inline-flex;
  align-items: center;
  justify-content: center;

  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid var(--wui-color-border);
  border-radius: 6px;

  font-size: 12px;
  font-weight: 600;
  line-height: 1;

  background: transparent;
}

.iw-rte-color-swatch:hover {
  background: var(--wui-color-state-layer-hover);
}

.iw-rte-color-swatch.is-active {
  border-color: var(--wui-color-accent);
  box-shadow: 0 0 0 1px var(--wui-color-accent);
}

.iw-rte-color-none {
  font-size: 12px;
  font-weight: 500;
  color: var(--wui-color-text-secondary);
}

.iw-rte-ft-link-form {
  display: inline-flex;
  gap: 2px;
  align-items: center;
}

.iw-rte-ft-link-input {
  --wui-control-size: 32px;
  --wui-input-width: 248px;
  --wui-font-size: var(--wui-font-size-readout, 13px);
  --wui-space-2: 6px;
  --wui-space-3: 12px;
}

.iw-rte-ft-link-input.is-invalid {
  --wui-color-border: var(--wui-color-danger);
}

.iw-rte-ft-link-suffix {
  --wui-button-width: 32px;
  margin-inline-end: -8px;
}
</style>
