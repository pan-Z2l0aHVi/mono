<script setup lang="ts">
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  isolateHistory,
  redo,
  redoDepth,
  undo,
  undoDepth
} from '@codemirror/commands'
import { bracketMatching, indentOnInput } from '@codemirror/language'
import { Compartment, EditorState, Text, type Extension } from '@codemirror/state'
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder,
  type ViewUpdate
} from '@codemirror/view'
import { lucideRedo2, lucideUndo2 } from '@greypan/icons/lucide'
import { radixIconsReset } from '@greypan/icons/radix-icons'
import { MAX_TEXT_FILE_BYTES, type ExtensionHost } from '@greypan/interweave-extension-sdk'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { loadLanguageExtension, resolveLanguageId, type CodeLanguageId } from './languages'
import { createEditorThemeExtension, resolveIsDark, resolveSystemPrefersDark, watchSystemColorScheme } from './theme'

const AUTOSAVE_DEBOUNCE_MS = 300
const SAVING_INDICATOR_DELAY_MS = 180

const props = defineProps<{
  host: ExtensionHost
}>()

const editorContainerRef = ref<HTMLElement | null>(null)

const savedContent = ref('')
const revision = ref('')
const lineEnding = ref('\n')
const hasBOM = ref(false)

const loading = ref(true)
const saving = ref(false)
const loadError = ref('')
const saveError = ref('')
const conflictError = ref(false)
const isComposing = ref(false)
const showSavingStatus = ref(false)
const canUndo = ref(false)
const canRedo = ref(false)
const isModifiedFromInitial = ref(false)
const hasUnsavedChanges = ref(false)
const activeLanguageId = ref<CodeLanguageId | null>(null)
const systemPrefersDark = ref(resolveSystemPrefersDark())

let loadSeq = 0
let languageSeq = 0
let sessionSeq = 0
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let savingIndicatorTimer: ReturnType<typeof setTimeout> | null = null
let pendingSave = false
let inFlightSavePromise: Promise<void> | null = null
let lastToastedError = ''
let unmounted = false
let loadedResource: { id: string; sourceId?: string } | null = null
let editorView: EditorView | null = null
let stopSystemColorWatch: (() => void) | null = null
let initialDoc: Text = Text.empty
let savedDoc: Text = Text.empty

const latestRevisionByKey = new Map<string, string>()

const languageCompartment = new Compartment()
const themeCompartment = new Compartment()
const readOnlyCompartment = new Compartment()
const placeholderCompartment = new Compartment()
const contentAttrsCompartment = new Compartment()

const isReadonly = computed(() => Boolean(props.host.readonly))
const isInteractive = computed(() => !loading.value && !loadError.value && !conflictError.value && !isReadonly.value)
const isDark = computed(() => resolveIsDark(props.host.ui.theme, systemPrefersDark.value))

const undoDisabled = computed(() => !isInteractive.value || !canUndo.value)
const redoDisabled = computed(() => !isInteractive.value || !canRedo.value)
const revertDisabled = computed(() => !isInteractive.value || !isModifiedFromInitial.value)

const editorPlaceholder = computed(() => '开始输入代码…')
const editorAriaLabel = computed(() => '代码编辑器')
const historyGroupAriaLabel = computed(() => '编辑历史')
const undoLabel = computed(() => '撤销')
const redoLabel = computed(() => '重做')

const textEncoder = new TextEncoder()

function resourceKeyOf(resourceId: string, sourceId?: string): string {
  return `${resourceId}|${sourceId ?? ''}`
}

function getCurrentDocText(): string {
  if (!editorView) return savedContent.value
  return editorView.state.doc.toString()
}

function syncDocDerivedFlags(state: EditorState) {
  canUndo.value = undoDepth(state) > 0
  canRedo.value = redoDepth(state) > 0
  // 使用 CM6 Text.eq() 做结构化零拷贝判脏，避免大文件等长替换时分配全文字符串。
  hasUnsavedChanges.value = !state.doc.eq(savedDoc)
  isModifiedFromInitial.value = !state.doc.eq(initialDoc)
}

function canAutoSave(): boolean {
  return !loading.value && !loadError.value && !conflictError.value && !isReadonly.value && hasUnsavedChanges.value
}

function computeEncodedByteLength(text: string, ending: string, bom: boolean): number {
  const normalized = ending === '\r\n' ? text.replace(/\r?\n/g, '\r\n') : text
  return (bom ? 3 : 0) + textEncoder.encode(normalized).byteLength
}

function clearDebounceTimer() {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
}

function clearSavingIndicatorTimer() {
  if (savingIndicatorTimer !== null) {
    clearTimeout(savingIndicatorTimer)
    savingIndicatorTimer = null
  }
}

function syncDirtyState() {
  if (unmounted) return
  const dirty =
    !loading.value &&
    !loadError.value &&
    (hasUnsavedChanges.value || saving.value || Boolean(saveError.value) || conflictError.value)
  props.host.setDirty(dirty)
}

function notifyErrorToastOnce(message: string) {
  if (lastToastedError === message) return
  lastToastedError = message
  props.host.ui.toast(message, 'error')
}

function isEditorReadOnly(): boolean {
  return loading.value || Boolean(loadError.value) || conflictError.value || isReadonly.value
}

function buildReadOnlyExtension(readOnly: boolean): Extension {
  return [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]
}

function buildThemeExtension(): Extension {
  return createEditorThemeExtension(props.host.ui.theme, isDark.value)
}

function handleEditorUpdate(update: ViewUpdate) {
  if (update.docChanged) {
    if (isComposing.value) {
      // IME 组合输入期间仅记录可能存在变更，避免触发防抖自动保存或干扰候选词窗口。
      hasUnsavedChanges.value = true
      syncDirtyState()
      return
    }
    syncDocDerivedFlags(update.state)
    saveError.value = ''
    scheduleAutoSave()
    return
  }
  if (update.transactions.length > 0) {
    canUndo.value = undoDepth(update.state) > 0
    canRedo.value = redoDepth(update.state) > 0
  }
}

function createBaseExtensions(languageExt: Extension): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightActiveLine(),
    history(),
    drawSelection(),
    dropCursor(),
    indentOnInput(),
    bracketMatching(),
    languageCompartment.of(languageExt),
    themeCompartment.of(buildThemeExtension()),
    readOnlyCompartment.of(buildReadOnlyExtension(isEditorReadOnly())),
    placeholderCompartment.of(placeholder(editorPlaceholder.value)),
    contentAttrsCompartment.of(
      EditorView.contentAttributes.of({
        'aria-label': editorAriaLabel.value,
        'data-code-editor-content': '',
        spellcheck: 'false'
      })
    ),
    keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          if (isComposing.value || !isInteractive.value) return true
          void flush()
          return true
        }
      },
      ...historyKeymap,
      indentWithTab,
      ...defaultKeymap
    ]),
    EditorView.domEventHandlers({
      compositionstart: () => {
        isComposing.value = true
        clearDebounceTimer()
        return false
      },
      compositionend: (_event, view) => {
        isComposing.value = false
        syncDocDerivedFlags(view.state)
        saveError.value = ''
        scheduleAutoSave()
        return false
      },
      keydown: event => {
        if ((event.isComposing || event.keyCode === 229) && (event.metaKey || event.ctrlKey)) {
          return true
        }
        return false
      }
    }),
    EditorView.updateListener.of(handleEditorUpdate)
  ]
}

function ensureEditorView(docText: string, languageExt: Extension = []) {
  const container = editorContainerRef.value
  if (!container) return
  const nextState = EditorState.create({
    doc: docText,
    extensions: createBaseExtensions(languageExt)
  })
  // 宿主 slot 不传 :key 且外层包裹 <web-ui-theme> ShadowRoot：
  // 1) 若旧 view.dom 已脱离当前 container，必须销毁重建以免切资源白屏；
  // 2) 必须显式指定 root: document，避免 CM6 将样式挂载进 ShadowRoot 导致 light DOM 失焦/错位/无高亮。
  if (editorView && editorView.dom.parentElement !== container) {
    editorView.destroy()
    editorView = null
  }
  if (!editorView) {
    editorView = new EditorView({
      state: nextState,
      parent: container,
      root: document
    })
  } else {
    editorView.setState(nextState)
  }
  initialDoc = editorView.state.doc
  savedDoc = editorView.state.doc
  syncDocDerivedFlags(editorView.state)
}

async function applyLanguageForResource(pathOrName: string) {
  const seq = ++languageSeq
  const langId = resolveLanguageId(pathOrName)
  activeLanguageId.value = langId
  if (!langId) {
    editorView?.dispatch({ effects: languageCompartment.reconfigure([]) })
    return
  }
  try {
    const langExt = await loadLanguageExtension(langId)
    if (unmounted || seq !== languageSeq || !editorView) return
    editorView.dispatch({ effects: languageCompartment.reconfigure(langExt) })
  } catch {
    // 单个语言模块加载失败时降级为纯文本编辑，不阻断编辑与保存。
    if (unmounted || seq !== languageSeq || !editorView) return
    editorView.dispatch({ effects: languageCompartment.reconfigure([]) })
  }
}

interface SaveSnapshot {
  session: number
  host: ExtensionHost
  resourceId: string
  sourceId?: string
  doc: Text | null
  content: string
  revision: string
  lineEnding: string
  hasBOM: boolean
}

function captureCurrentSnapshot(): SaveSnapshot | null {
  const resource = props.host.context.resource
  if (!resource || !resource.available || !loadedResource) return null
  if (
    props.host.signal.aborted ||
    loadedResource.id !== resource.id ||
    (loadedResource.sourceId ?? '') !== (resource.sourceId ?? '')
  ) {
    return null
  }
  const key = resourceKeyOf(resource.id, resource.sourceId)
  return {
    session: sessionSeq,
    host: props.host,
    resourceId: resource.id,
    sourceId: resource.sourceId,
    doc: editorView?.state.doc ?? null,
    content: getCurrentDocText(),
    revision: latestRevisionByKey.get(key) ?? revision.value,
    lineEnding: lineEnding.value,
    hasBOM: hasBOM.value
  }
}

async function runWrite(snapshot: SaveSnapshot): Promise<void> {
  const isCurrentSession = () => !unmounted && snapshot.session === sessionSeq
  const byteLength = computeEncodedByteLength(snapshot.content, snapshot.lineEnding, snapshot.hasBOM)
  if (byteLength > MAX_TEXT_FILE_BYTES) {
    const msg = '文件内容超过 512KB 上限，无法自动保存'
    if (isCurrentSession()) {
      saveError.value = msg
      pendingSave = false
      syncDirtyState()
      notifyErrorToastOnce(msg)
    } else {
      snapshot.host.ui.toast(msg, 'error')
    }
    return
  }

  if (isCurrentSession()) {
    saving.value = true
    saveError.value = ''
    syncDirtyState()
  }

  const key = resourceKeyOf(snapshot.resourceId, snapshot.sourceId)
  const effectiveRevision = latestRevisionByKey.get(key) ?? snapshot.revision

  try {
    const result = await snapshot.host.fs.writeText(snapshot.resourceId, snapshot.content, effectiveRevision, {
      sourceId: snapshot.sourceId,
      lineEnding: snapshot.lineEnding,
      hasBOM: snapshot.hasBOM
    })
    latestRevisionByKey.set(key, result.revision)
    if (!isCurrentSession()) return
    savedContent.value = snapshot.content
    savedDoc = snapshot.doc ?? Text.of(snapshot.content.split(/\r\n|\r|\n/))
    revision.value = result.revision
    conflictError.value = false
    saveError.value = ''
    lastToastedError = ''
    if (editorView) {
      syncDocDerivedFlags(editorView.state)
    } else {
      hasUnsavedChanges.value = false
    }
    snapshot.host.onSaved?.({
      resourceId: snapshot.resourceId,
      revision: result.revision,
      sizeBytes: result.sizeBytes
    })
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    if (!isCurrentSession()) {
      snapshot.host.ui.toast(`自动保存失败：${msg}`, 'error')
      return
    }
    if (msg.includes('EXTENSION_REVISION_CONFLICT')) {
      conflictError.value = true
      saveError.value = ''
      pendingSave = false
    } else {
      saveError.value = msg
      pendingSave = false
      notifyErrorToastOnce(`自动保存失败：${msg}`)
    }
  } finally {
    if (isCurrentSession()) {
      saving.value = false
      syncDirtyState()
    }
  }
}

function triggerSaveLoop(explicitSnapshot?: SaveSnapshot): Promise<void> {
  if (explicitSnapshot) {
    const prev = inFlightSavePromise
    const next = (prev ? prev.catch(() => {}) : Promise.resolve()).then(() => runWrite(explicitSnapshot))
    const wrapped = next.finally(() => {
      if (inFlightSavePromise === wrapped) {
        inFlightSavePromise = null
      }
    })
    inFlightSavePromise = wrapped
    return wrapped
  }

  if (inFlightSavePromise) {
    pendingSave = true
    return inFlightSavePromise
  }

  const run = async () => {
    while (true) {
      pendingSave = false
      if (unmounted || !canAutoSave()) {
        if (!unmounted && !hasUnsavedChanges.value) {
          syncDirtyState()
        }
        break
      }
      const snapshot = captureCurrentSnapshot()
      if (!snapshot) break
      await runWrite(snapshot)
      if (!pendingSave && (!canAutoSave() || Boolean(saveError.value))) {
        break
      }
    }
  }

  const wrapped = run().finally(() => {
    if (inFlightSavePromise === wrapped) {
      inFlightSavePromise = null
    }
  })
  inFlightSavePromise = wrapped
  return wrapped
}

function scheduleAutoSave() {
  clearDebounceTimer()
  if (loading.value || loadError.value || conflictError.value || isReadonly.value || isComposing.value) return
  if (!hasUnsavedChanges.value) {
    if (!saving.value && !saveError.value) {
      syncDirtyState()
    }
    return
  }
  syncDirtyState()
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    void triggerSaveLoop()
  }, AUTOSAVE_DEBOUNCE_MS)
}

async function flush(): Promise<void> {
  clearDebounceTimer()
  if (editorView && isComposing.value) {
    syncDocDerivedFlags(editorView.state)
  }
  while (true) {
    if (inFlightSavePromise) {
      if (canAutoSave() && captureCurrentSnapshot()) {
        pendingSave = true
      }
      await inFlightSavePromise
      continue
    }
    if (!unmounted && !props.host.signal.aborted && canAutoSave() && !saveError.value) {
      const snapshot = captureCurrentSnapshot()
      if (!snapshot) break
      await triggerSaveLoop(snapshot)
      continue
    }
    break
  }
}

async function loadDocument() {
  const seq = ++loadSeq
  languageSeq += 1
  sessionSeq += 1
  clearDebounceTimer()
  clearSavingIndicatorTimer()
  pendingSave = false
  saving.value = false
  showSavingStatus.value = false
  isComposing.value = false
  saveError.value = ''
  conflictError.value = false
  lastToastedError = ''
  loadedResource = null
  loading.value = true
  loadError.value = ''

  const resource = props.host.context.resource
  if (!resource || !resource.available) {
    activeLanguageId.value = null
    initialDoc = Text.empty
    savedDoc = Text.empty
    loading.value = false
    loadError.value = '本地文件当前不可用，无法编辑。'
    syncDirtyState()
    return
  }

  const resourcePath = resource.path || resource.title
  activeLanguageId.value = resolveLanguageId(resourcePath)

  try {
    const doc = await props.host.fs.readText(resource.id, resource.sourceId)
    if (unmounted || props.host.signal.aborted || seq !== loadSeq) return
    const key = resourceKeyOf(resource.id, resource.sourceId)
    loadedResource = { id: resource.id, sourceId: resource.sourceId }
    latestRevisionByKey.set(key, doc.revision)
    savedContent.value = doc.content
    revision.value = doc.revision
    lineEnding.value = doc.lineEnding || '\n'
    hasBOM.value = Boolean(doc.hasBOM)
    hasUnsavedChanges.value = false
    isModifiedFromInitial.value = false
    canUndo.value = false
    canRedo.value = false
    loading.value = false
    ensureEditorView(doc.content)
    void applyLanguageForResource(resourcePath)
    syncDirtyState()
  } catch (error) {
    if (unmounted || props.host.signal.aborted || seq !== loadSeq) return
    activeLanguageId.value = null
    initialDoc = Text.empty
    savedDoc = Text.empty
    loading.value = false
    loadError.value = error instanceof Error ? error.message : String(error)
    syncDirtyState()
  }
}

function handleUndo() {
  if (undoDisabled.value || !editorView) return
  undo(editorView)
  editorView.focus()
}

function handleRedo() {
  if (redoDisabled.value || !editorView) return
  redo(editorView)
  editorView.focus()
}

function handleRevertToInitial() {
  if (revertDisabled.value || !editorView) return
  if (editorView.state.doc.eq(initialDoc)) return
  editorView.dispatch({
    changes: {
      from: 0,
      to: editorView.state.doc.length,
      insert: initialDoc
    },
    annotations: isolateHistory.of('full'),
    userEvent: 'input'
  })
  editorView.focus()
}

function handleRetrySave() {
  if (isReadonly.value || saving.value || conflictError.value) return
  saveError.value = ''
  lastToastedError = ''
  void triggerSaveLoop()
}

function handleReload() {
  if (isReadonly.value || saving.value) return
  void loadDocument()
}

watch(
  () => [props.host.context.resource?.id ?? '', props.host.context.resource?.sourceId ?? ''] as const,
  (nextKey, prevKey) => {
    if (prevKey && (nextKey[0] !== prevKey[0] || nextKey[1] !== prevKey[1])) {
      clearDebounceTimer()
      void loadDocument()
    }
  }
)

watch(
  () => [props.host.ui.theme, isDark.value] as const,
  () => {
    if (!editorView) return
    editorView.dispatch({
      effects: themeCompartment.reconfigure(buildThemeExtension())
    })
  },
  { deep: true }
)

watch([isReadonly, loading, loadError, conflictError], () => {
  if (isReadonly.value) {
    clearDebounceTimer()
    pendingSave = false
  }
  if (!editorView) return
  editorView.dispatch({
    effects: readOnlyCompartment.reconfigure(buildReadOnlyExtension(isEditorReadOnly()))
  })
})

watch([editorPlaceholder, editorAriaLabel], ([nextPlaceholder, nextAriaLabel]) => {
  if (!editorView) return
  editorView.dispatch({
    effects: [
      placeholderCompartment.reconfigure(placeholder(nextPlaceholder)),
      contentAttrsCompartment.reconfigure(
        EditorView.contentAttributes.of({
          'aria-label': nextAriaLabel,
          'data-code-editor-content': '',
          spellcheck: 'false'
        })
      )
    ]
  })
})

watch([saving, saveError, conflictError, isReadonly], ([isSaving, hasError, hasConflict, readonly]) => {
  clearSavingIndicatorTimer()
  if (!isSaving || hasError || hasConflict || readonly) {
    showSavingStatus.value = false
    return
  }
  savingIndicatorTimer = setTimeout(() => {
    savingIndicatorTimer = null
    if (saving.value && !saveError.value && !conflictError.value && !isReadonly.value) {
      showSavingStatus.value = true
    }
  }, SAVING_INDICATOR_DELAY_MS)
})

onMounted(() => {
  stopSystemColorWatch = watchSystemColorScheme(prefersDark => {
    systemPrefersDark.value = prefersDark
  })
  void loadDocument()
})

onBeforeUnmount(() => {
  clearDebounceTimer()
  clearSavingIndicatorTimer()
  stopSystemColorWatch?.()
  stopSystemColorWatch = null
  const snapshot = !props.host.signal.aborted && canAutoSave() ? captureCurrentSnapshot() : null
  unmounted = true
  editorView?.destroy()
  editorView = null
  if (snapshot) {
    void triggerSaveLoop(snapshot)
  }
})

defineExpose({
  flush
})
</script>

<template>
  <div class="flex h-full min-h-0 w-full flex-col text-(--wui-color-text)" data-extension-id="builtin.code-editor">
    <div class="flex shrink-0 items-center justify-between gap-3 border-b border-(--interweave-divider) px-4 py-2.5">
      <div class="flex min-w-0 items-center gap-2.5">
        <web-ui-button-group :aria-label="historyGroupAriaLabel">
          <web-ui-tooltip :content="undoLabel" portal>
            <web-ui-button icon :disabled="undoDisabled" :aria-label="undoLabel" data-action="undo" @click="handleUndo">
              <web-ui-icon :icon="lucideUndo2" :size="16" />
            </web-ui-button>
          </web-ui-tooltip>
          <web-ui-tooltip :content="redoLabel" portal>
            <web-ui-button icon :disabled="redoDisabled" :aria-label="redoLabel" data-action="redo" @click="handleRedo">
              <web-ui-icon :icon="lucideRedo2" :size="16" />
            </web-ui-button>
          </web-ui-tooltip>
        </web-ui-button-group>
        <span
          v-if="activeLanguageId"
          class="truncate font-mono text-xs uppercase tracking-wide text-(--wui-color-text-secondary)"
          data-language-badge
        >
          {{ activeLanguageId }}
        </span>
      </div>

      <div class="flex min-w-0 items-center gap-2">
        <div class="inline-flex min-w-16 shrink-0 items-center justify-end whitespace-nowrap" data-save-status-slot>
          <web-ui-button
            v-if="saveError"
            variant="ghost"
            size="24"
            class="text-(--wui-color-danger)"
            :disabled="isReadonly"
            data-action="retry-save"
            @click="handleRetrySave"
          >
            保存失败 · 重试
          </web-ui-button>
          <span v-else-if="conflictError" class="text-xs text-(--wui-color-danger)" data-save-status="conflict">
            已暂停
          </span>
          <span
            v-else-if="isReadonly && hasUnsavedChanges"
            class="text-xs text-(--wui-color-text-secondary)"
            data-save-status="readonly-unsaved"
          >
            只读 · 未保存
          </span>
          <span
            v-else-if="!loading && !loadError && isReadonly"
            class="text-xs text-(--wui-color-text-secondary)"
            data-save-status="readonly"
            data-testid="status-readonly"
          >
            只读
          </span>
          <span
            v-else-if="showSavingStatus"
            class="text-xs text-(--wui-color-text-secondary)"
            data-save-status="saving"
          >
            保存中…
          </span>
          <span
            v-else-if="!loading && !loadError && hasUnsavedChanges"
            class="text-xs text-(--wui-color-text-tertiary)"
            data-save-status="unsaved"
          >
            未保存
          </span>
          <span
            v-else-if="!loading && !loadError"
            class="text-xs text-(--wui-color-text-secondary)"
            data-save-status="saved"
          >
            已保存
          </span>
        </div>

        <web-ui-button
          variant="secondary"
          size="28"
          :disabled="revertDisabled"
          data-action="revert"
          @click="handleRevertToInitial"
        >
          <web-ui-icon slot="prefix" :icon="radixIconsReset" :size="14" />
          撤销改动
        </web-ui-button>
      </div>
    </div>

    <div
      v-if="conflictError"
      class="flex shrink-0 items-center justify-between gap-3 border-b border-(--interweave-divider) bg-[color-mix(in_srgb,var(--wui-color-danger)_12%,transparent)] px-4 py-2 text-xs text-(--wui-color-danger)"
      data-conflict-banner="true"
      role="alert"
    >
      <span>文件已被外部修改，自动保存已暂停，请重新加载最新内容。</span>
      <web-ui-button
        variant="secondary"
        size="24"
        :disabled="isReadonly || saving"
        data-action="reload"
        @click="handleReload"
      >
        重新加载
      </web-ui-button>
    </div>

    <div class="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div v-if="loading" class="px-6 py-8 text-sm text-(--wui-color-text-secondary)">正在加载代码…</div>
      <div v-else-if="loadError" class="px-6 py-8 text-sm text-(--wui-color-text-secondary)">
        {{ loadError }}
      </div>
      <div
        v-show="!loading && !loadError"
        ref="editorContainerRef"
        class="h-full min-h-0 w-full flex-1 overflow-hidden"
        data-code-editor-mount
      />
    </div>
  </div>
</template>
