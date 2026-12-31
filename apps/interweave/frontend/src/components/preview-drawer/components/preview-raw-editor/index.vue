<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { MAX_TEXT_FILE_BYTES } from '@greypan/interweave-extension-sdk'
import { toast } from '@greypan/web-ui/components/toast'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import type { ExtensionsRuntime, ResourceTextDocument } from '@/services/extensions'
import type { ResourceSourceView, ResourceView } from '@/stores/library'
import { loadRawDocument, type RawDocumentViewState } from '@/utils/library/raw-document'

const AUTOSAVE_DEBOUNCE_MS = 300

const props = defineProps<{
  resource: ResourceView
  source: ResourceSourceView
  runtime: ExtensionsRuntime
  /** 代码文件关闭软换行以支持横向滚动；纯文本/Markdown 保持软换行。 */
  noWrap?: boolean
}>()

const emit = defineEmits<{
  'dirty-change': [dirty: boolean]
  saved: []
  'load-state': [state: RawDocumentViewState]
}>()

const content = ref('')
const savedContent = ref('')
const revision = ref('')
const lineEnding = ref('\n')
const hasBOM = ref(false)

const loading = ref(true)
const saving = ref(false)
const readonlyMode = ref(false)
const loadError = ref('')
const saveError = ref('')
const conflictError = ref(false)
const isComposing = ref(false)

let loadSeq = 0
let loadAbort: AbortController | null = null
let sessionSeq = 0
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let pendingSave = false
let inFlightSavePromise: Promise<void> | null = null
let lastToastedError = ''
let unmounted = false
let discardPendingOnUnmount = false
let loadedResource: { id: string; sourceId: string } | null = null

const latestRevisionByKey = new Map<string, string>()
const textEncoder = new TextEncoder()

const isInteractive = computed(() => !loading.value && !loadError.value && !conflictError.value && !readonlyMode.value)
const editorPlaceholder = computed(() => '开始输入内容…')
const editorAriaLabel = computed(() => '原始文本编辑器')

function resourceKeyOf(resourceId: string, sourceId: string): string {
  return `${resourceId}|${sourceId}`
}

function canAutoSave(): boolean {
  return (
    !loading.value &&
    !loadError.value &&
    !conflictError.value &&
    !readonlyMode.value &&
    content.value !== savedContent.value
  )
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
    !readonlyMode.value &&
    (content.value !== savedContent.value || saving.value || Boolean(saveError.value) || conflictError.value)
  emit('dirty-change', dirty)
}

function notifyErrorToastOnce(message: string) {
  if (lastToastedError === message) return
  lastToastedError = message
  toast.error(message)
}

interface SaveSnapshot {
  session: number
  resourceId: string
  sourceId: string
  content: string
  revision: string
  lineEnding: string
  hasBOM: boolean
}

function captureCurrentSnapshot(): SaveSnapshot | null {
  if (!props.source.available || !loadedResource || readonlyMode.value) return null
  if (loadedResource.id !== props.resource.id || loadedResource.sourceId !== props.source.id) {
    return null
  }
  const key = resourceKeyOf(loadedResource.id, loadedResource.sourceId)
  return {
    session: sessionSeq,
    resourceId: loadedResource.id,
    sourceId: loadedResource.sourceId,
    content: content.value,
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
    const result = await props.runtime.writeResourceText({
      resourceId: snapshot.resourceId,
      sourceId: snapshot.sourceId,
      content: snapshot.content,
      revision: effectiveRevision,
      lineEnding: snapshot.lineEnding,
      hasBOM: snapshot.hasBOM
    })
    latestRevisionByKey.set(key, result.revision)
    if (!isCurrentSession()) return
    savedContent.value = snapshot.content
    revision.value = result.revision
    conflictError.value = false
    saveError.value = ''
    lastToastedError = ''
    emit('saved')
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    if (!isCurrentSession()) return
    if (msg.includes('EXTENSION_READ_ONLY_FILE')) {
      readonlyMode.value = true
      saveError.value = ''
      pendingSave = false
    } else if (msg.includes('EXTENSION_REVISION_CONFLICT')) {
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
        if (!unmounted && content.value === savedContent.value) {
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
  if (!isInteractive.value) return
  if (content.value === savedContent.value) {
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
  while (true) {
    if (inFlightSavePromise) {
      if (canAutoSave()) {
        pendingSave = true
      }
      await inFlightSavePromise
      continue
    }
    if (!unmounted && canAutoSave() && !saveError.value) {
      const snapshot = captureCurrentSnapshot()
      if (!snapshot) break
      await triggerSaveLoop(snapshot)
      continue
    }
    break
  }
}

function applyDocument(doc: ResourceTextDocument) {
  const key = resourceKeyOf(props.resource.id, props.source.id)
  loadedResource = { id: props.resource.id, sourceId: props.source.id }
  latestRevisionByKey.set(key, doc.revision)
  content.value = doc.content
  savedContent.value = doc.content
  revision.value = doc.revision
  lineEnding.value = doc.lineEnding || '\n'
  hasBOM.value = Boolean(doc.hasBOM)
  readonlyMode.value = Boolean(doc.readOnly)
  loading.value = false
  syncDirtyState()
}

function enterReadOnlyFallback(text: string, notice: string) {
  content.value = text
  savedContent.value = text
  readonlyMode.value = true
  loading.value = false
  loadError.value = ''
  emit('load-state', { status: 'ready', empty: text === '', notice })
  syncDirtyState()
}

async function loadDocument() {
  const seq = ++loadSeq
  sessionSeq += 1
  loadAbort?.abort()
  const abort = new AbortController()
  loadAbort = abort
  clearDebounceTimer()
  pendingSave = false
  saveError.value = ''
  conflictError.value = false
  lastToastedError = ''
  readonlyMode.value = false
  loadedResource = null
  loading.value = true
  loadError.value = ''
  emit('load-state', { status: 'loading' })

  if (!props.source.available) {
    loading.value = false
    loadError.value = '本地文件当前不可用，无法编辑。'
    emit('load-state', { status: 'failed', failureKind: 'io', error: loadError.value })
    syncDirtyState()
    return
  }

  try {
    const result = await loadRawDocument({
      runtime: props.runtime,
      resourceId: props.resource.id,
      source: props.source,
      signal: abort.signal
    })
    if (unmounted || seq !== loadSeq) return
    if (result.status === 'ready') {
      applyDocument(result.document)
      emit('load-state', { status: 'ready', empty: content.value === '', notice: '' })
      return
    }
    if (result.status === 'fallback') {
      enterReadOnlyFallback(result.text, result.notice)
      return
    }
    loading.value = false
    loadError.value = result.error
    emit('load-state', { status: 'failed', failureKind: result.failureKind, error: result.error })
    syncDirtyState()
  } catch (error) {
    if (unmounted || seq !== loadSeq || abort.signal.aborted) return
    loading.value = false
    loadError.value = error instanceof Error ? error.message : String(error)
    emit('load-state', { status: 'failed', failureKind: 'io', error: loadError.value })
    syncDirtyState()
  }
}

function onInput(event: Event) {
  const target = event.target as HTMLTextAreaElement
  if (readonlyMode.value || conflictError.value) {
    target.value = content.value
    return
  }
  if (isComposing.value) return
  if (target.value !== content.value) {
    content.value = target.value
  }
}

function onCompositionStart() {
  isComposing.value = true
}

function onCompositionEnd(event: CompositionEvent) {
  isComposing.value = false
  const target = event.target as HTMLTextAreaElement
  if (readonlyMode.value || conflictError.value) {
    target.value = content.value
    return
  }
  if (target.value !== content.value) {
    content.value = target.value
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || !isInteractive.value) return
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 's') {
    event.preventDefault()
    void flush()
  }
}

function handleRetrySave() {
  if (!isInteractive.value || saving.value) return
  saveError.value = ''
  lastToastedError = ''
  void triggerSaveLoop()
}

function handleReload() {
  if (saving.value) return
  void loadDocument()
}

watch(content, () => {
  if (loading.value) return
  saveError.value = ''
  scheduleAutoSave()
})

watch(
  () => [props.resource.id, props.source.id] as const,
  (nextKey, prevKey) => {
    if (prevKey && (nextKey[0] !== prevKey[0] || nextKey[1] !== prevKey[1])) {
      clearDebounceTimer()
      void loadDocument()
    }
  }
)

function discardPendingSave() {
  discardPendingOnUnmount = true
  clearDebounceTimer()
  pendingSave = false
}

onBeforeUnmount(() => {
  clearDebounceTimer()
  loadAbort?.abort()
  const snapshot = !discardPendingOnUnmount && canAutoSave() ? captureCurrentSnapshot() : null
  unmounted = true
  emit('dirty-change', false)
  if (snapshot) {
    void triggerSaveLoop(snapshot)
  }
})

void loadDocument()

defineExpose({
  flush,
  discardPendingSave
})
</script>

<template>
  <div class="relative flex h-full min-h-0 w-full flex-col text-(--wui-color-text)" data-preview-raw-editor>
    <div
      v-if="conflictError || saveError"
      class="wui-glass absolute right-4 bottom-4 z-30 flex items-center gap-2 rounded-full border border-(--wui-color-border) px-3.5 py-2 text-xs text-(--wui-color-danger-tint,var(--wui-color-danger))"
      :data-conflict-banner="conflictError ? 'true' : undefined"
      role="alert"
    >
      <span v-if="conflictError">文件已被外部修改，自动保存已暂停。</span>
      <span v-else>{{ saveError }}</span>
      <web-ui-button
        v-if="conflictError"
        variant="secondary"
        size="24"
        :disabled="saving"
        data-action="reload"
        @click="handleReload"
      >
        重新加载
      </web-ui-button>
      <web-ui-button
        v-else
        variant="secondary"
        size="24"
        :disabled="saving"
        data-action="retry-save"
        @click="handleRetrySave"
      >
        重试
      </web-ui-button>
    </div>

    <div
      v-if="readonlyMode && !loading && !loadError"
      class="wui-glass absolute right-4 bottom-4 z-30 rounded-full border border-(--wui-color-border) px-3.5 py-2 text-xs text-(--wui-color-text-secondary)"
      data-testid="status-readonly"
    >
      只读
    </div>

    <div v-if="loading" class="grid h-full min-h-0 place-items-center" role="status" aria-label="正在加载文档">
      <web-ui-spinner :size="32" variant="box" />
    </div>
    <div v-else-if="loadError" class="px-6 py-8 text-sm text-(--wui-color-text-secondary)">
      {{ loadError }}
    </div>
    <OverlayScrollbarsComponent
      v-else
      :options="appScrollbarsOptions"
      class="h-full min-h-0 w-full flex-1 [--app-scrollbar-padding-axis:20px] [&_[data-overlayscrollbars-viewport]]:outline-none"
    >
      <textarea
        :value="content"
        :readonly="readonlyMode || conflictError"
        :wrap="props.noWrap ? 'off' : 'soft'"
        spellcheck="false"
        :placeholder="editorPlaceholder"
        :aria-label="editorAriaLabel"
        class="box-border block min-h-full w-full resize-none border-0 bg-transparent px-6 pt-5 pb-16 font-mono text-[length:var(--interweave-text-font-size,14px)] leading-[1.7] text-inherit outline-none"
        style="field-sizing: content; caret-color: var(--wui-color-accent)"
        @input="onInput"
        @compositionstart="onCompositionStart"
        @compositionend="onCompositionEnd"
        @keydown="onKeydown"
      />
    </OverlayScrollbarsComponent>
  </div>
</template>
