<script setup lang="ts">
import { lucideRedo2, lucideUndo2 } from '@greypan/icons/lucide'
import { radixIconsReset } from '@greypan/icons/radix-icons'
import { MAX_TEXT_FILE_BYTES, type ExtensionHost } from '@greypan/interweave-extension-sdk'
import { useRefHistory } from '@vueuse/core'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

const AUTOSAVE_DEBOUNCE_MS = 300
const SAVING_INDICATOR_DELAY_MS = 180

const props = defineProps<{
  host: ExtensionHost
}>()

const content = ref('')
const initialContent = ref('')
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

let loadSeq = 0
let sessionSeq = 0
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let savingIndicatorTimer: ReturnType<typeof setTimeout> | null = null
let pendingSave = false
let inFlightSavePromise: Promise<void> | null = null
let lastToastedError = ''
let unmounted = false
let loadedResource: { id: string; sourceId?: string } | null = null

const latestRevisionByKey = new Map<string, string>()

const { undo, redo, canUndo, canRedo, clear, pause, resume } = useRefHistory(content, {
  capacity: 100,
  flush: 'sync'
})

const isReadonly = computed(() => Boolean(props.host.readonly))
const isModifiedFromInitial = computed(() => content.value !== initialContent.value)
const hasUnsavedChanges = computed(() => content.value !== savedContent.value)
const isInteractive = computed(() => !loading.value && !loadError.value && !conflictError.value && !isReadonly.value)

const undoDisabled = computed(() => !isInteractive.value || !canUndo.value)
const redoDisabled = computed(() => !isInteractive.value || !canRedo.value)
const revertDisabled = computed(() => !isInteractive.value || !isModifiedFromInitial.value)

// wuchale-vue 会跳过 <textarea> 等保留空白元素上的静态属性文案，放在 script 中确保提取并响应语种切换。
const editorPlaceholder = computed(() => '开始输入内容…')
const editorAriaLabel = computed(() => '纯文本编辑器')
const historyGroupAriaLabel = computed(() => '编辑历史')
const undoLabel = computed(() => '撤销')
const redoLabel = computed(() => '重做')
const editorCaretColor = computed(() => props.host.ui.theme.tokens.accent)

const textEncoder = new TextEncoder()

function resourceKeyOf(resourceId: string, sourceId?: string): string {
  return `${resourceId}|${sourceId ?? ''}`
}

function canAutoSave(): boolean {
  return (
    !loading.value &&
    !loadError.value &&
    !conflictError.value &&
    !isReadonly.value &&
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
    (content.value !== savedContent.value || saving.value || Boolean(saveError.value) || conflictError.value)
  props.host.setDirty(dirty)
}

function notifyErrorToastOnce(message: string) {
  if (lastToastedError === message) return
  lastToastedError = message
  props.host.ui.toast(message, 'error')
}

interface SaveSnapshot {
  session: number
  host: ExtensionHost
  resourceId: string
  sourceId?: string
  content: string
  revision: string
  lineEnding: string
  hasBOM: boolean
}

function captureCurrentSnapshot(): SaveSnapshot | null {
  const resource = props.host.context.resource
  if (!resource || !resource.available || !loadedResource) return null
  // 确保快照只写回当前已加载的同一资源，防止切换资源竞态把旧内容覆盖到新文件。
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
    revision.value = result.revision
    conflictError.value = false
    saveError.value = ''
    lastToastedError = ''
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
  if (loading.value || loadError.value || conflictError.value || isReadonly.value) return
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
      await triggerSaveLoop()
      continue
    }
    break
  }
}

async function loadDocument() {
  const seq = ++loadSeq
  sessionSeq += 1
  clearDebounceTimer()
  pendingSave = false
  saveError.value = ''
  conflictError.value = false
  lastToastedError = ''
  loadedResource = null
  loading.value = true
  loadError.value = ''

  const resource = props.host.context.resource
  if (!resource || !resource.available) {
    loading.value = false
    loadError.value = '本地文件当前不可用，无法编辑。'
    syncDirtyState()
    return
  }

  try {
    const doc = await props.host.fs.readText(resource.id, resource.sourceId)
    if (unmounted || props.host.signal.aborted || seq !== loadSeq) return
    const key = resourceKeyOf(resource.id, resource.sourceId)
    loadedResource = { id: resource.id, sourceId: resource.sourceId }
    latestRevisionByKey.set(key, doc.revision)
    pause()
    content.value = doc.content
    initialContent.value = doc.content
    savedContent.value = doc.content
    revision.value = doc.revision
    lineEnding.value = doc.lineEnding || '\n'
    hasBOM.value = Boolean(doc.hasBOM)
    clear()
    resume()
    loading.value = false
    syncDirtyState()
  } catch (error) {
    if (unmounted || props.host.signal.aborted || seq !== loadSeq) return
    loading.value = false
    loadError.value = error instanceof Error ? error.message : String(error)
    syncDirtyState()
  }
}

function onInput(event: Event) {
  const target = event.target as HTMLTextAreaElement
  if (isReadonly.value) {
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
  if (isReadonly.value) {
    target.value = content.value
    return
  }
  if (target.value !== content.value) {
    content.value = target.value
  }
}

function handleUndo() {
  if (undoDisabled.value) return
  undo()
}

function handleRedo() {
  if (redoDisabled.value) return
  redo()
}

function handleRevertToInitial() {
  if (revertDisabled.value) return
  if (content.value === initialContent.value) return
  content.value = initialContent.value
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

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || !isInteractive.value) return
  const key = event.key.toLowerCase()
  const hasPrimaryMod = event.metaKey || event.ctrlKey
  if (hasPrimaryMod && !event.shiftKey && key === 'z') {
    event.preventDefault()
    handleUndo()
    return
  }
  if (
    (hasPrimaryMod && event.shiftKey && key === 'z') ||
    (!event.metaKey && event.ctrlKey && !event.shiftKey && key === 'y')
  ) {
    event.preventDefault()
    handleRedo()
    return
  }
  if (hasPrimaryMod && !event.shiftKey && key === 's') {
    event.preventDefault()
    void flush()
  }
}

watch(content, () => {
  if (loading.value) return
  saveError.value = ''
  scheduleAutoSave()
})

watch(
  () => [props.host.context.resource?.id ?? '', props.host.context.resource?.sourceId ?? ''] as const,
  (nextKey, prevKey) => {
    if (prevKey && (nextKey[0] !== prevKey[0] || nextKey[1] !== prevKey[1])) {
      clearDebounceTimer()
      // 切换资源前宿主已通过 guardExtensionExit -> flush() 尝试保存；
      // 此处 props.host 可能已替换为新会话，绝不再用旧 content 补写，直接加载新文档。
      void loadDocument()
    }
  }
)

watch(
  () => props.host.readonly,
  readonly => {
    if (readonly) {
      clearDebounceTimer()
      pendingSave = false
    }
  }
)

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

onBeforeUnmount(() => {
  clearDebounceTimer()
  clearSavingIndicatorTimer()
  // 若 signal 已被宿主 abort，说明用户已确认放弃未保存修改，跳过卸载回写。
  const snapshot = !props.host.signal.aborted && canAutoSave() ? captureCurrentSnapshot() : null
  unmounted = true
  if (snapshot) {
    void triggerSaveLoop(snapshot)
  }
})

void loadDocument()

defineExpose({
  flush
})
</script>

<template>
  <div class="flex h-full min-h-0 w-full flex-col text-(--wui-color-text)" data-extension-id="builtin.document-editor">
    <div class="flex shrink-0 items-center justify-between gap-3 border-b border-(--interweave-divider) px-4 py-2.5">
      <div class="flex min-w-0 items-center">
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

    <div class="flex min-h-0 flex-1 flex-col overflow-auto">
      <div v-if="loading" class="px-6 py-8 text-sm text-(--wui-color-text-secondary)">正在加载文档…</div>
      <div v-else-if="loadError" class="px-6 py-8 text-sm text-(--wui-color-text-secondary)">
        {{ loadError }}
      </div>
      <textarea
        v-else
        :value="content"
        :readonly="isReadonly"
        spellcheck="false"
        :placeholder="editorPlaceholder"
        :aria-label="editorAriaLabel"
        :style="{ caretColor: editorCaretColor }"
        class="box-border min-h-0 w-full flex-1 resize-none border-0 bg-transparent px-6 pt-5 pb-16 font-mono text-[length:var(--interweave-text-font-size,14px)] leading-[1.7] text-inherit outline-none"
        @input="onInput"
        @compositionstart="onCompositionStart"
        @compositionend="onCompositionEnd"
        @keydown="onKeydown"
      />
    </div>
  </div>
</template>
