<script setup lang="ts">
import {
  lucideCheckSquare,
  lucideCode,
  lucideHeading1,
  lucideHeading2,
  lucideHeading3,
  lucideImage,
  lucideList,
  lucideListOrdered,
  lucideMinus,
  lucidePilcrow,
  lucideQuote,
  lucideTable
} from '@greypan/icons/lucide'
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
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

import { INSERT_IMAGE_COMMAND, sanitizeImageUrl } from '../editor/nodes/image-node'
import {
  detectSlashTrigger,
  executeSlashCommand,
  filterSlashCommands,
  getSlashCommandItems,
  type SlashCommandItem
} from '../editor/slash-commands'
import { useRteI18n } from '../i18n'

const { t } = useRteI18n()

const props = defineProps<{
  editor: LexicalEditor | null
  scrollContainer: HTMLElement | null
  interactive: boolean
  isComposing: boolean
}>()

type DropdownElement = HTMLElement & {
  show?: (options?: { instant?: boolean; takeFocus?: boolean }) => void
  hide?: (options?: { instant?: boolean }) => void
}

const dropdownRef = ref<DropdownElement | null>(null)
const itemElements = new Map<string, HTMLElement>()
let openSeq = 0

const visible = ref(false)
const query = ref('')
const replaceLength = ref(1)
const selectedIndex = ref(0)
const topPx = ref(0)
const leftPx = ref(0)
const dismissedUntilChange = ref(false)

const showImageForm = ref(false)
const imageUrl = ref('')
const imageAlt = ref('')
const imageError = ref(false)
const imageUrlInputRef = ref<(HTMLElement & { focus?: () => void }) | null>(null)

function setItemRef(id: string, el: unknown) {
  if (el instanceof HTMLElement) {
    itemElements.set(id, el)
  } else {
    itemElements.delete(id)
  }
}

function scrollSelectedItemIntoView() {
  const item = filteredItems.value[selectedIndex.value]
  if (!item) return
  itemElements.get(item.id)?.scrollIntoView({ block: 'nearest' })
}

const allItems = ref<SlashCommandItem[]>(getSlashCommandItems())
const filteredItems = computed(() => filterSlashCommands(allItems.value, query.value))

function labelForItem(item: SlashCommandItem): string {
  switch (item.id) {
    case 'paragraph':
      return t('blockParagraphFull')
    case 'h1':
      return t('blockH1Full')
    case 'h2':
      return t('blockH2Full')
    case 'h3':
      return t('blockH3Full')
    case 'bullet':
      return t('blockBullet')
    case 'number':
      return t('blockNumber')
    case 'check':
      return t('blockCheck')
    case 'quote':
      return t('blockQuoteFull')
    case 'code':
      return t('blockCode')
    case 'table':
      return t('blockTable')
    case 'image':
      return t('blockImage')
    case 'hr':
      return t('blockHr')
    default:
      return item.tag ? t('blockCustomComponent', [item.tag]) : item.id
  }
}

function iconForItem(item: SlashCommandItem) {
  switch (item.id) {
    case 'paragraph':
      return lucidePilcrow
    case 'h1':
      return lucideHeading1
    case 'h2':
      return lucideHeading2
    case 'h3':
      return lucideHeading3
    case 'bullet':
      return lucideList
    case 'number':
      return lucideListOrdered
    case 'check':
      return lucideCheckSquare
    case 'quote':
      return lucideQuote
    case 'code':
      return lucideCode
    case 'table':
      return lucideTable
    case 'image':
      return lucideImage
    case 'hr':
      return lucideMinus
    default:
      return lucideCode
  }
}

function hintForItem(item: SlashCommandItem): string {
  switch (item.id) {
    case 'paragraph':
      return t('plainText')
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
    case 'image':
      return '![ ]'
    case 'hr':
      return '---'
    default:
      return item.tag ? `<${item.tag}>` : ''
  }
}

function close() {
  openSeq += 1
  if (visible.value) {
    visible.value = false
    dropdownRef.value?.hide?.({ instant: true })
  }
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

  const wasVisible = visible.value
  topPx.value = Math.max(0, anchorBottom - containerRect.top + container.scrollTop)
  leftPx.value = Math.max(0, anchorLeft - containerRect.left)
  visible.value = true

  if (!wasVisible) {
    const seq = ++openSeq
    void nextTick(() => {
      if (seq !== openSeq || !visible.value) return
      dropdownRef.value?.show?.({ instant: true, takeFocus: false })
      scrollSelectedItemIntoView()
    })
  }
}

function selectItem(item: SlashCommandItem) {
  if (!props.editor || !props.interactive) return
  const len = replaceLength.value
  close()
  executeSlashCommand(props.editor, item, len)
  if (item.kind === 'image') {
    imageUrl.value = ''
    imageAlt.value = ''
    imageError.value = false
    showImageForm.value = true
    void nextTick(() => {
      imageUrlInputRef.value?.focus?.()
    })
  }
}

function handleImageUrlInput(event: Event) {
  const detailValue = (event as CustomEvent<{ value?: string }>).detail?.value
  const targetValue = (event.target as { value?: string } | null)?.value
  imageUrl.value = detailValue ?? targetValue ?? ''
  if (imageError.value) imageError.value = false
}

function handleImageAltInput(event: Event) {
  const detailValue = (event as CustomEvent<{ value?: string }>).detail?.value
  const targetValue = (event.target as { value?: string } | null)?.value
  imageAlt.value = detailValue ?? targetValue ?? ''
}

function closeImageForm() {
  showImageForm.value = false
  imageError.value = false
  props.editor?.focus()
}

function submitImage() {
  if (!props.editor || !props.interactive) return
  const safe = sanitizeImageUrl(imageUrl.value)
  if (!safe) {
    imageError.value = true
    return
  }
  props.editor.dispatchCommand(INSERT_IMAGE_COMMAND, {
    src: safe,
    alt: imageAlt.value.trim(),
    width: null,
    align: 'left'
  })
  showImageForm.value = false
  imageError.value = false
}

function handleImageKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    closeImageForm()
    return
  }
  if (event.key === 'Enter' && !event.isComposing && event.target === event.currentTarget) {
    event.preventDefault()
    submitImage()
  }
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

watch(selectedIndex, () => {
  if (!visible.value) return
  scrollSelectedItemIntoView()
})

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
  openSeq += 1
  dropdownRef.value?.hide?.({ instant: true })
  cleanupListeners()
  itemElements.clear()
})

defineExpose({ close, syncSlashMenu })
</script>

<template>
  <web-ui-dropdown
    ref="dropdownRef"
    class="iw-rte-slash-dropdown"
    trigger="none"
    placement="bottom-start"
    :style="{ top: `${topPx}px`, left: `${leftPx}px` }"
    data-testid="slash-menu"
    :aria-label="t('insertBlockMenu')"
  >
    <span slot="trigger" class="iw-rte-slash-anchor" aria-hidden="true" />
    <web-ui-dropdown-item
      v-for="(item, idx) in filteredItems"
      :key="item.id"
      :ref="(el: unknown) => setItemRef(item.id, el)"
      :active="idx === selectedIndex || undefined"
      :data-testid="`slash-item-${item.id}`"
      @mouseenter="selectedIndex = idx"
      @mousedown.prevent
      @click="selectItem(item)"
    >
      <web-ui-icon slot="prefix" :icon="iconForItem(item)" :size="16" />
      <span>{{ labelForItem(item) }}</span>
      <span slot="suffix" class="iw-rte-slash-hint">{{ hintForItem(item) }}</span>
    </web-ui-dropdown-item>
  </web-ui-dropdown>

  <form
    v-if="showImageForm"
    class="iw-rte-image-popover wui-no-select"
    role="dialog"
    :aria-label="t('insertImage')"
    data-testid="slash-image-popover"
    :style="{ top: `${topPx + 6}px`, left: `${leftPx}px` }"
    @mousedown.stop
    @submit.prevent="submitImage"
  >
    <div class="iw-rte-image-popover-title">{{ t('insertImage') }}</div>
    <web-ui-input
      ref="imageUrlInputRef"
      variant="secondary"
      :value="imageUrl"
      :class="{ 'is-invalid': imageError }"
      :placeholder="t('imageUrlPlaceholder')"
      :aria-label="t('imageUrl')"
      @input="handleImageUrlInput"
      @keydown="handleImageKeydown"
    />
    <web-ui-input
      variant="secondary"
      :value="imageAlt"
      :placeholder="t('imageAltPlaceholder')"
      :aria-label="t('imageAlt')"
      @input="handleImageAltInput"
      @keydown="handleImageKeydown"
    />
    <div v-if="imageError" class="iw-rte-image-popover-error">{{ t('imageUrlError') }}</div>
    <div class="iw-rte-image-popover-actions">
      <web-ui-button variant="ghost" size="28" @click="closeImageForm">{{ t('cancel') }}</web-ui-button>
      <web-ui-button variant="primary" size="28" @click="submitImage">{{ t('insert') }}</web-ui-button>
    </div>
  </form>
</template>

<style scoped>
.iw-rte-slash-dropdown {
  --wui-overlay-min-width: 248px;
  --wui-dropdown-max-height: 280px;
  position: absolute;
  z-index: 45;
}

.iw-rte-slash-anchor {
  pointer-events: none;
  display: block;
  width: 0;
  height: 0;
}

.iw-rte-slash-hint {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: var(--wui-font-size-caption, 12px);
}

.iw-rte-image-popover {
  --wui-control-size: 32px;
  --wui-input-width: 100%;
  position: absolute;
  z-index: 50;

  display: flex;
  flex-direction: column;
  gap: 8px;

  width: 296px;
  padding: 12px;
  border: 1px solid var(--wui-color-border);
  border-radius: 16px;

  color: var(--wui-color-text);

  background: var(--wui-color-surface-overlay, var(--wui-color-surface, #fff));
  box-shadow: 0 12px 32px rgb(0 0 0 / 0.14);
}

.iw-rte-image-popover-title {
  font-size: var(--wui-font-size-readout, 13px);
  font-weight: 600;
}

.iw-rte-image-popover-error {
  font-size: var(--wui-font-size-caption, 12px);
  color: var(--wui-color-danger-tint, var(--wui-color-danger));
}

.iw-rte-image-popover-actions {
  display: flex;
  gap: 6px;
  justify-content: flex-end;
  margin-top: 2px;
}
</style>
