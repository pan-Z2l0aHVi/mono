<script setup lang="ts">
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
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
import appScrollbarsOptions, { OverlayScrollbars } from '@greypan/app-scrollbars'
import { MAX_TEXT_FILE_BYTES, type ExtensionHost } from '@greypan/interweave-extension-sdk'
import { indentationMarkers } from '@replit/codemirror-indentation-markers'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { translate, type MessageKey } from './i18n'
import { loadLanguageExtension, resolveLanguageId, type CodeLanguageId } from './languages'
import { createEditorThemeExtension, resolveIsDark, resolveSystemPrefersDark, watchSystemColorScheme } from './theme'

const AUTOSAVE_DEBOUNCE_MS = 300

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
const loadErrorKey = ref<MessageKey | null>(null)
const loadErrorRaw = ref('')
const saveErrorKey = ref<MessageKey | null>(null)
const saveErrorRaw = ref('')
const conflictError = ref(false)
const isComposing = ref(false)
const hasUnsavedChanges = ref(false)
const systemPrefersDark = ref(resolveSystemPrefersDark())

let loadSeq = 0
let languageSeq = 0
let sessionSeq = 0
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let pendingSave = false
let inFlightSavePromise: Promise<void> | null = null
let lastToastedError = ''
let unmounted = false
let loadedResource: { id: string; sourceId?: string } | null = null
let editorView: EditorView | null = null
let overlayScrollbars: OverlayScrollbars | null = null
let stopSystemColorWatch: (() => void) | null = null
let savedDoc: Text = Text.empty

const latestRevisionByKey = new Map<string, string>()

const languageCompartment = new Compartment()
const themeCompartment = new Compartment()
const readOnlyCompartment = new Compartment()
const placeholderCompartment = new Compartment()
const contentAttrsCompartment = new Compartment()

const t = (key: MessageKey, params?: ReadonlyArray<string | number>) =>
  translate(props.host.context.locale, key, params)

const loadError = computed(() => (loadErrorKey.value ? t(loadErrorKey.value) : loadErrorRaw.value))
const saveError = computed(() => (saveErrorKey.value ? t(saveErrorKey.value) : saveErrorRaw.value))

const isReadonly = computed(() => Boolean(props.host.readonly))
const isInteractive = computed(() => !loading.value && !loadError.value && !conflictError.value && !isReadonly.value)
const isDark = computed(() => resolveIsDark(props.host.ui.theme, systemPrefersDark.value))

const editorPlaceholder = computed(() => t('placeholder'))
const editorAriaLabel = computed(() => t('ariaLabel'))

const textEncoder = new TextEncoder()

function resourceKeyOf(resourceId: string, sourceId?: string): string {
  return `${resourceId}|${sourceId ?? ''}`
}

function getCurrentDocText(): string {
  if (!editorView) return savedContent.value
  return editorView.state.doc.toString()
}

function syncDocDerivedFlags(state: EditorState) {
  // 使用 CM6 Text.eq() 做结构化零拷贝判脏，避免大文件等长替换时分配全文字符串。
  hasUnsavedChanges.value = !state.doc.eq(savedDoc)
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

let cachedIndentationGuides: { key: string; extension: Extension } | null = null

function buildIndentationGuidesExtension(): Extension {
  const { tokens } = props.host.ui.theme
  const colors = {
    light: `color-mix(in srgb, ${tokens.textSecondary} 22%, transparent)`,
    dark: `color-mix(in srgb, ${tokens.textSecondary} 28%, transparent)`,
    activeLight: `color-mix(in srgb, ${tokens.accent} 45%, transparent)`,
    activeDark: `color-mix(in srgb, ${tokens.accent} 55%, transparent)`
  }
  const key = `${colors.light}|${colors.dark}|${colors.activeLight}|${colors.activeDark}`
  if (cachedIndentationGuides?.key === key) return cachedIndentationGuides.extension
  // 宿主 tokens 是 CSS 变量表达式，主题切换由插件 baseTheme 的 &light/&dark 与 CSS 变量自动跟随。
  // 复用同一插件扩展对象，避免每次 setState 新建 baseTheme StyleModule 在 style-mod 中累积重复规则。
  // 参考线按 CM6 默认 indentUnit（2 空格）网格绘制；4 空格/tab 文件沿用插件默认网格，不改既有缩进行为。
  const extension = indentationMarkers({ colors })
  cachedIndentationGuides = { key, extension }
  return extension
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
    saveErrorKey.value = null
    saveErrorRaw.value = ''
    scheduleAutoSave()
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
    EditorView.lineWrapping,
    buildIndentationGuidesExtension(),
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
        saveErrorKey.value = null
        saveErrorRaw.value = ''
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
    overlayScrollbars?.destroy()
    overlayScrollbars = null
    editorView.destroy()
    editorView = null
  }
  if (!editorView) {
    editorView = new EditorView({
      state: nextState,
      parent: container,
      root: document
    })
    overlayScrollbars = OverlayScrollbars(
      {
        target: editorView.dom,
        elements: {
          viewport: editorView.scrollDOM
        }
      },
      {
        ...appScrollbarsOptions,
        overflow: {
          x: 'hidden',
          y: 'scroll'
        }
      }
    )
  } else {
    editorView.setState(nextState)
    overlayScrollbars?.update(true)
  }
  savedDoc = editorView.state.doc
  syncDocDerivedFlags(editorView.state)
}

async function applyLanguageForResource(pathOrName: string) {
  const seq = ++languageSeq
  const langId = resolveLanguageId(pathOrName)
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
    const msg = translate(snapshot.host.context.locale, 'saveTooLarge')
    if (isCurrentSession()) {
      saveErrorKey.value = 'saveTooLarge'
      saveErrorRaw.value = ''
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
    saveErrorKey.value = null
    saveErrorRaw.value = ''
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
    saveErrorKey.value = null
    saveErrorRaw.value = ''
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
      snapshot.host.ui.toast(translate(snapshot.host.context.locale, 'autoSaveFailed', [msg]), 'error')
      return
    }
    if (msg.includes('EXTENSION_REVISION_CONFLICT')) {
      conflictError.value = true
      saveErrorKey.value = null
      saveErrorRaw.value = ''
      pendingSave = false
    } else {
      saveErrorKey.value = null
      saveErrorRaw.value = msg
      pendingSave = false
      notifyErrorToastOnce(translate(snapshot.host.context.locale, 'autoSaveFailed', [msg]))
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
  pendingSave = false
  saving.value = false
  isComposing.value = false
  saveErrorKey.value = null
  saveErrorRaw.value = ''
  conflictError.value = false
  lastToastedError = ''
  loadedResource = null
  loading.value = true
  loadErrorKey.value = null
  loadErrorRaw.value = ''

  const resource = props.host.context.resource
  if (!resource || !resource.available) {
    savedDoc = Text.empty
    loading.value = false
    loadErrorKey.value = 'fileUnavailable'
    loadErrorRaw.value = ''
    syncDirtyState()
    return
  }

  const resourcePath = resource.path || resource.title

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
    loading.value = false
    ensureEditorView(doc.content)
    void applyLanguageForResource(resourcePath)
    syncDirtyState()
  } catch (error) {
    if (unmounted || props.host.signal.aborted || seq !== loadSeq) return
    savedDoc = Text.empty
    loading.value = false
    loadErrorKey.value = null
    loadErrorRaw.value = error instanceof Error ? error.message : String(error)
    syncDirtyState()
  }
}

function handleRetrySave() {
  if (isReadonly.value || saving.value || conflictError.value) return
  saveErrorKey.value = null
  saveErrorRaw.value = ''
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

onMounted(() => {
  stopSystemColorWatch = watchSystemColorScheme(prefersDark => {
    systemPrefersDark.value = prefersDark
  })
  void loadDocument()
})

onBeforeUnmount(() => {
  clearDebounceTimer()
  stopSystemColorWatch?.()
  stopSystemColorWatch = null
  const snapshot = !props.host.signal.aborted && canAutoSave() ? captureCurrentSnapshot() : null
  unmounted = true
  overlayScrollbars?.destroy()
  overlayScrollbars = null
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
  <div class="iw-ce-root" data-extension-id="builtin.code-editor">
    <div
      v-if="isReadonly && !loading && !loadError && !conflictError && !saveError"
      class="iw-ce-status-pill iw-ce-status-readonly"
      data-testid="status-readonly"
    >
      {{ t('readonly') }}
    </div>

    <div
      v-if="conflictError || saveError"
      class="iw-ce-status-pill iw-ce-status-danger"
      :data-conflict-banner="conflictError ? 'true' : undefined"
      role="alert"
    >
      <span v-if="conflictError">{{ t('conflictPaused') }}</span>
      <span v-else>{{ saveError }}</span>
      <web-ui-button
        v-if="conflictError"
        variant="secondary"
        size="24"
        :disabled="isReadonly || saving"
        data-action="reload"
        @click="handleReload"
      >
        {{ t('reload') }}
      </web-ui-button>
      <web-ui-button
        v-else
        variant="secondary"
        size="24"
        :disabled="isReadonly || saving"
        data-action="retry-save"
        @click="handleRetrySave"
      >
        {{ t('retry') }}
      </web-ui-button>
    </div>

    <div class="iw-ce-body">
      <div v-if="loading" class="iw-ce-state-text">{{ t('loading') }}</div>
      <div v-else-if="loadError" class="iw-ce-state-text">
        {{ loadError }}
      </div>
      <div v-show="!loading && !loadError" ref="editorContainerRef" class="iw-ce-mount" data-code-editor-mount />
    </div>
  </div>
</template>

<style scoped>
.iw-ce-root {
  position: relative;

  display: flex;
  flex-direction: column;

  width: 100%;
  height: 100%;
  min-height: 0;

  color: var(--wui-color-text);
}

.iw-ce-status-pill {
  position: absolute;
  z-index: 30;
  right: 16px;
  bottom: 16px;

  padding: 8px 14px;
  border: 1px solid var(--wui-color-border);
  border-radius: 9999px;

  font-size: var(--wui-font-size-caption, 12px);
  line-height: 1.4;

  background: color-mix(in srgb, var(--wui-color-surface-overlay, var(--wui-color-surface, #fff)) 82%, transparent);
  backdrop-filter: blur(18px) saturate(140%);
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.12);
}

.iw-ce-status-readonly {
  color: var(--wui-color-text-secondary);
}

.iw-ce-status-danger {
  display: flex;
  gap: 8px;
  align-items: center;
  color: var(--wui-color-danger-tint, var(--wui-color-danger));
}

.iw-ce-body {
  position: relative;

  overflow: hidden;
  display: flex;
  flex: 1 1 0%;
  flex-direction: column;

  min-height: 0;
}

.iw-ce-state-text {
  padding: 32px 24px;
  font-size: var(--wui-font-size-body, 14px);
  color: var(--wui-color-text-secondary);
}

.iw-ce-mount {
  overflow: hidden;
  flex: 1 1 0%;

  width: 100%;
  height: 100%;
  min-height: 0;
}
</style>
