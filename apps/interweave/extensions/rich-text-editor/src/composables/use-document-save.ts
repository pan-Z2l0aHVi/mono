import { MAX_TEXT_FILE_BYTES, type ExtensionHost } from '@greypan/interweave-extension-sdk'
import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'

import { detectLossyMarkdown, type LossySyntaxFinding } from '../editor/markdown/fidelity'
import { ensureBuiltinWebComponentsRegistered } from '../editor/nodes/builtin-widgets'

ensureBuiltinWebComponentsRegistered()

export const AUTOSAVE_DEBOUNCE_MS = 300
export const SAVING_INDICATOR_DELAY_MS = 180

export type DocumentPhase = 'loading' | 'hydrating' | 'ready' | 'protected' | 'error'

export type DocumentErrorCode =
  | 'file_too_large'
  | 'read_failed'
  | 'save_failed'
  | 'conflict'
  | 'unavailable'
  | 'save_too_large'

export interface UseDocumentSaveOptions {
  host: Ref<ExtensionHost>
  /**
   * Synchronously hydrates the Lexical editor with normalized markdown (LF, no BOM),
   * clears history, and returns the canonical serialized baseline markdown string.
   */
  hydrateEditor: (normalizedMarkdown: string, interactive: boolean) => string
  /**
   * Reads the current serialized markdown from the Lexical editor.
   */
  readEditorMarkdown: () => string
  /**
   * Synchronously updates editor editability and closes any open floating UI.
   */
  onBeforeResourceSwitch: () => void
  onInteractiveChange: (interactive: boolean) => void
  onErrorToast: (code: DocumentErrorCode, rawDetail?: string) => void
}

interface SaveSnapshot {
  session: number
  host: ExtensionHost
  resourceId: string
  sourceId?: string
  content: string
  revision: string
  lineEnding: '\n' | '\r\n'
  hasBOM: boolean
}

const textEncoder = new TextEncoder()

export function resourceKeyOf(resourceId: string, sourceId?: string): string {
  return `${resourceId}|${sourceId ?? ''}`
}

export function normalizeLineEndings(
  raw: string,
  hintLineEnding?: string,
  hintHasBOM?: boolean
): {
  content: string
  lineEnding: '\n' | '\r\n'
  hasBOM: boolean
} {
  let text = raw
  let hasBOM = Boolean(hintHasBOM)
  if (text.startsWith('\uFEFF')) {
    hasBOM = true
    text = text.slice(1)
  }
  const lineEnding: '\n' | '\r\n' = hintLineEnding === '\r\n' || text.includes('\r\n') ? '\r\n' : '\n'
  const content = text.replace(/\r\n/g, '\n')
  return { content, lineEnding, hasBOM }
}

export function computeEncodedByteLength(content: string, lineEnding: '\n' | '\r\n', hasBOM: boolean): number {
  const normalized = lineEnding === '\r\n' ? content.replace(/\r?\n/g, '\r\n') : content
  return (hasBOM ? 3 : 0) + textEncoder.encode(normalized).byteLength
}

function formatUnknownError(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  return ''
}

function isConflictError(err: unknown): boolean {
  const msg = formatUnknownError(err)
  if (msg.includes('EXTENSION_REVISION_CONFLICT')) return true
  if (err && typeof err === 'object') {
    const code = (err as { code?: unknown }).code
    if (code === 'CONFLICT' || code === 'REVISION_CONFLICT') return true
  }
  return false
}

export function useDocumentSave(options: UseDocumentSaveOptions) {
  const phase = ref<DocumentPhase>('loading')
  const content = ref('')
  const initialContent = ref('')
  const savedContent = ref('')
  const revision = ref('')
  const lineEnding = ref<'\n' | '\r\n'>('\n')
  const hasBOM = ref(false)

  const saving = ref(false)
  const showSavingStatus = ref(false)
  const loadErrorCode = ref<DocumentErrorCode | null>(null)
  const loadErrorDetail = ref('')
  const saveErrorCode = ref<DocumentErrorCode | null>(null)
  const saveErrorDetail = ref('')
  const conflictError = ref(false)
  const lossyFindings = ref<LossySyntaxFinding[]>([])
  const protectedUnlocked = ref(false)

  let loadSeq = 0
  let sessionSeq = 0
  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  let savingIndicatorTimer: ReturnType<typeof setTimeout> | null = null
  let unmounted = false
  let loadedResource: { id: string; sourceId?: string } | null = null
  let loadedHost: ExtensionHost | null = null
  let lastToastedKey = ''

  // Single-flight serial write queue + per-resource in-flight tracker (closes r1 -> r2 -> r1 race)
  let writeQueueTail: Promise<void> = Promise.resolve()
  const inFlightWriteByKey = new Map<string, Promise<void>>()
  const latestRevisionByKey = new Map<string, string>()

  const isReadonly = computed(() => Boolean(options.host.value.readonly))
  const isProtected = computed(() => phase.value === 'protected' && !protectedUnlocked.value)
  const hasUnsavedChanges = computed(() => content.value !== savedContent.value)
  const isInteractive = computed(
    () =>
      phase.value === 'ready' && !loadErrorCode.value && !conflictError.value && !isReadonly.value && !isProtected.value
  )

  watch(
    isInteractive,
    interactive => {
      options.onInteractiveChange(interactive)
    },
    { immediate: true }
  )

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
      phase.value === 'ready' &&
      !loadErrorCode.value &&
      (content.value !== savedContent.value || saving.value || Boolean(saveErrorCode.value) || conflictError.value)
    options.host.value.setDirty(dirty)
  }

  function notifyToastOnce(code: DocumentErrorCode, detail?: string) {
    const key = `${code}:${detail ?? ''}`
    if (lastToastedKey === key) return
    lastToastedKey = key
    options.onErrorToast(code, detail)
  }

  function captureCurrentSnapshot(explicitContent?: string): SaveSnapshot | null {
    const currentHost = options.host.value
    const resource = currentHost.context.resource
    if (!resource || !resource.available || !loadedResource) return null
    if (
      currentHost.signal.aborted ||
      loadedResource.id !== resource.id ||
      (loadedResource.sourceId ?? '') !== (resource.sourceId ?? '')
    ) {
      return null
    }
    const key = resourceKeyOf(resource.id, resource.sourceId)
    return {
      session: sessionSeq,
      host: currentHost,
      resourceId: resource.id,
      sourceId: resource.sourceId,
      content: explicitContent ?? content.value,
      revision: latestRevisionByKey.get(key) ?? revision.value,
      lineEnding: lineEnding.value,
      hasBOM: hasBOM.value
    }
  }

  async function executeWrite(snapshot: SaveSnapshot): Promise<void> {
    const isCurrentSession = () => !unmounted && snapshot.session === sessionSeq
    const byteLength = computeEncodedByteLength(snapshot.content, snapshot.lineEnding, snapshot.hasBOM)

    if (byteLength > MAX_TEXT_FILE_BYTES) {
      if (isCurrentSession()) {
        saveErrorCode.value = 'save_too_large'
        saveErrorDetail.value = ''
        syncDirtyState()
        notifyToastOnce('save_too_large')
      } else {
        options.onErrorToast('save_too_large')
      }
      return
    }

    if (isCurrentSession()) {
      saving.value = true
      saveErrorCode.value = null
      saveErrorDetail.value = ''
      clearSavingIndicatorTimer()
      savingIndicatorTimer = setTimeout(() => {
        if (isCurrentSession() && saving.value) {
          showSavingStatus.value = true
        }
      }, SAVING_INDICATOR_DELAY_MS)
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
      const nextRev = result.revision
      latestRevisionByKey.set(key, nextRev)

      if (isCurrentSession()) {
        revision.value = nextRev
        savedContent.value = snapshot.content
        saveErrorCode.value = null
        saveErrorDetail.value = ''
        conflictError.value = false
        lastToastedKey = ''
      }
      snapshot.host.onSaved?.({
        resourceId: snapshot.resourceId,
        revision: result.revision,
        sizeBytes: result.sizeBytes
      })
    } catch (err) {
      const rawMessage = formatUnknownError(err)
      if (isConflictError(err)) {
        if (isCurrentSession()) {
          conflictError.value = true
          saveErrorCode.value = 'conflict'
          saveErrorDetail.value = rawMessage
          notifyToastOnce('conflict', rawMessage)
        } else {
          options.onErrorToast('conflict', rawMessage)
        }
      } else {
        if (isCurrentSession()) {
          saveErrorCode.value = 'save_failed'
          saveErrorDetail.value = rawMessage
          notifyToastOnce('save_failed', rawMessage)
        } else {
          // Background r1 save failure must NEVER be silently swallowed
          options.onErrorToast('save_failed', rawMessage)
        }
      }
    } finally {
      if (isCurrentSession()) {
        saving.value = false
        clearSavingIndicatorTimer()
        showSavingStatus.value = false
        syncDirtyState()
      }
    }
  }

  function enqueueWrite(snapshot: SaveSnapshot): Promise<void> {
    const key = resourceKeyOf(snapshot.resourceId, snapshot.sourceId)
    const nextTask = writeQueueTail.then(
      () => executeWrite(snapshot),
      () => executeWrite(snapshot)
    )
    writeQueueTail = nextTask
    inFlightWriteByKey.set(key, nextTask)
    void nextTask.finally(() => {
      if (inFlightWriteByKey.get(key) === nextTask) {
        inFlightWriteByKey.delete(key)
      }
    })
    return nextTask
  }

  function scheduleAutoSave() {
    clearDebounceTimer()
    if (!isInteractive.value) return
    if (content.value === savedContent.value) return

    debounceTimer = setTimeout(() => {
      debounceTimer = null
      if (!isInteractive.value || content.value === savedContent.value) return
      const snapshot = captureCurrentSnapshot()
      if (snapshot) {
        void enqueueWrite(snapshot)
      }
    }, AUTOSAVE_DEBOUNCE_MS)
  }

  function handleEditorChange(nextMarkdown: string) {
    if (phase.value !== 'ready' || !isInteractive.value) return
    content.value = nextMarkdown
    saveErrorCode.value = null
    saveErrorDetail.value = ''
    lastToastedKey = ''
    syncDirtyState()
    if (nextMarkdown !== savedContent.value) {
      scheduleAutoSave()
    } else {
      clearDebounceTimer()
    }
  }

  async function flush(): Promise<void> {
    clearDebounceTimer()
    if (phase.value === 'ready' && !conflictError.value && !isReadonly.value && !loadErrorCode.value) {
      const latestMd = options.readEditorMarkdown()
      content.value = latestMd
      if (latestMd !== savedContent.value) {
        const snapshot = captureCurrentSnapshot(latestMd)
        if (snapshot) {
          void enqueueWrite(snapshot)
        }
      }
    }
    await writeQueueTail
  }

  function retrySave() {
    if (!isInteractive.value || conflictError.value) return
    clearDebounceTimer()
    const snapshot = captureCurrentSnapshot()
    if (snapshot) {
      void enqueueWrite(snapshot)
    }
  }

  function unlockProtectedMode() {
    if (phase.value !== 'protected') return
    protectedUnlocked.value = true
    phase.value = 'ready'
    options.onInteractiveChange(isInteractive.value)
    syncDirtyState()
  }

  async function loadCurrentResource(): Promise<void> {
    const seq = ++loadSeq
    const currentHost = options.host.value
    const resource = currentHost.context.resource

    // Reset state synchronously
    phase.value = 'loading'
    loadErrorCode.value = null
    loadErrorDetail.value = ''
    saveErrorCode.value = null
    saveErrorDetail.value = ''
    conflictError.value = false
    lossyFindings.value = []
    protectedUnlocked.value = false
    saving.value = false
    showSavingStatus.value = false
    clearSavingIndicatorTimer()
    lastToastedKey = ''

    if (!resource || !resource.available) {
      loadedResource = null
      loadedHost = null
      phase.value = 'error'
      loadErrorCode.value = 'unavailable'
      syncDirtyState()
      return
    }

    const key = resourceKeyOf(resource.id, resource.sourceId)

    // Close r1 -> r2 -> r1 race: wait for any in-flight write targeting the same resourceKey
    const pendingForKey = inFlightWriteByKey.get(key)
    if (pendingForKey) {
      try {
        await pendingForKey
      } catch {
        // Error already reported via toast
      }
      if (unmounted || seq !== loadSeq || currentHost.signal.aborted) {
        return
      }
    }

    try {
      const result = await currentHost.fs.readText(resource.id, resource.sourceId)
      if (unmounted || seq !== loadSeq || currentHost.signal.aborted) {
        return
      }

      const rawText = result.content ?? ''
      const normalized = normalizeLineEndings(rawText, result.lineEnding, result.hasBOM)
      const encodedBytes = computeEncodedByteLength(normalized.content, normalized.lineEnding, normalized.hasBOM)

      if (encodedBytes > MAX_TEXT_FILE_BYTES) {
        loadedResource = { id: resource.id, sourceId: resource.sourceId }
        loadedHost = currentHost
        phase.value = 'error'
        loadErrorCode.value = 'file_too_large'
        syncDirtyState()
        return
      }

      const fidelity = detectLossyMarkdown(normalized.content)
      const willBeProtected = fidelity.isLossy && !isReadonly.value

      loadedResource = { id: resource.id, sourceId: resource.sourceId }
      loadedHost = currentHost
      lineEnding.value = normalized.lineEnding
      hasBOM.value = normalized.hasBOM
      revision.value = result.revision ?? ''
      latestRevisionByKey.set(key, revision.value)
      lossyFindings.value = fidelity.findings

      // Synchronously hydrate Lexical editor and sample canonical baseline
      phase.value = 'hydrating'
      const interactiveAfterHydrate = !willBeProtected && !isReadonly.value
      const canonicalBaseline = options.hydrateEditor(normalized.content, interactiveAfterHydrate)

      content.value = canonicalBaseline
      initialContent.value = canonicalBaseline
      savedContent.value = canonicalBaseline

      phase.value = willBeProtected ? 'protected' : 'ready'
      options.onInteractiveChange(isInteractive.value)
      syncDirtyState()
    } catch (err) {
      if (unmounted || seq !== loadSeq || currentHost.signal.aborted) {
        return
      }
      loadedResource = null
      loadedHost = null
      phase.value = 'error'
      loadErrorCode.value = 'read_failed'
      loadErrorDetail.value = formatUnknownError(err)
      syncDirtyState()
    }
  }

  // Watch resource switches [id, sourceId] synchronously so r1 is locked before r2 loads
  watch(
    () => [
      options.host.value.context.resource?.id ?? '',
      options.host.value.context.resource?.sourceId ?? '',
      options.host.value.context.resource?.available ?? false
    ],
    (_next, prev) => {
      if (prev && loadedResource) {
        clearDebounceTimer()
        if (
          loadedHost &&
          !loadedHost.signal.aborted &&
          phase.value === 'ready' &&
          !conflictError.value &&
          !isReadonly.value &&
          !loadErrorCode.value
        ) {
          const latestMd = options.readEditorMarkdown()
          if (latestMd !== savedContent.value) {
            const key = resourceKeyOf(loadedResource.id, loadedResource.sourceId)
            const r1Snapshot: SaveSnapshot = {
              session: sessionSeq,
              host: loadedHost,
              resourceId: loadedResource.id,
              sourceId: loadedResource.sourceId,
              content: latestMd,
              revision: latestRevisionByKey.get(key) ?? revision.value,
              lineEnding: lineEnding.value,
              hasBOM: hasBOM.value
            }
            void enqueueWrite(r1Snapshot)
          }
        }
        options.onBeforeResourceSwitch()
        sessionSeq++
      } else {
        sessionSeq++
      }

      void loadCurrentResource()
    },
    { immediate: true }
  )

  onBeforeUnmount(() => {
    unmounted = true
    clearDebounceTimer()
    clearSavingIndicatorTimer()
  })

  return {
    phase,
    content,
    initialContent,
    savedContent,
    revision,
    saving,
    showSavingStatus,
    loadErrorCode,
    loadErrorDetail,
    saveErrorCode,
    saveErrorDetail,
    conflictError,
    lossyFindings,
    isReadonly,
    isProtected,
    isInteractive,
    hasUnsavedChanges,
    handleEditorChange,
    flush,
    retrySave,
    unlockProtectedMode,
    reload: loadCurrentResource
  }
}
