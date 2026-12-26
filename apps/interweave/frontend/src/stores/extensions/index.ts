import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'

import {
  createExtensionsRuntime,
  type ExtensionEvent,
  type ExtensionsRuntime,
  type ExtensionState,
  type FrontendSlotConfig,
  type ImportExtensionResult
} from '@/services/extensions'

export interface MatchedExtensionSlot {
  extension: ExtensionState
  slot: FrontendSlotConfig
}

/**
 * 从路径或文件名提取归一化小写后缀（含前导点），无后缀返回空串。
 */
export function extractNormalizedExtension(pathOrName: string): string {
  const trimmed = pathOrName.trim()
  if (!trimmed) return ''
  const withoutQuery = trimmed.split(/[?#]/, 1)[0] ?? ''
  const lastSlash = Math.max(withoutQuery.lastIndexOf('/'), withoutQuery.lastIndexOf('\\'))
  const base = lastSlash >= 0 ? withoutQuery.slice(lastSlash + 1) : withoutQuery
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot === base.length - 1) return ''
  return base.slice(dot).toLowerCase()
}

function normalizeArg1Extensions(arg1: unknown): string[] {
  if (!Array.isArray(arg1)) return []
  const result: string[] = []
  for (const item of arg1) {
    if (typeof item !== 'string') continue
    const clean = item.trim().toLowerCase()
    if (!clean) continue
    result.push(clean.startsWith('.') ? clean : `.${clean}`)
  }
  return result
}

/**
 * 按 preview 槽位匹配规则挑选接管扩展：
 * 1. 仅考虑已启用且声明了 `frontend.preview` 的扩展；
 * 2. `arg1` 中的文件后缀（归一化为小写含前导点）命中目标文件后缀；
 * 3. 多扩展冲突时优先 `third-party`，其次按 `manifest.id` 字典序升序。
 */
export function resolvePreviewExtension(
  extensions: readonly ExtensionState[],
  filePathOrName: string
): MatchedExtensionSlot | null {
  const ext = extractNormalizedExtension(filePathOrName)
  if (!ext) return null

  const candidates: MatchedExtensionSlot[] = []
  for (const item of extensions) {
    if (!item.enabled) continue
    const slot = item.manifest.frontend?.preview
    if (!slot || !slot.entry) continue
    const supported = normalizeArg1Extensions(slot.arg1)
    if (supported.includes(ext)) {
      candidates.push({ extension: item, slot })
    }
  }

  if (candidates.length === 0) return null
  candidates.sort((a, b) => {
    if (a.extension.source !== b.extension.source) {
      return a.extension.source === 'third-party' ? -1 : 1
    }
    return a.extension.manifest.id.localeCompare(b.extension.manifest.id)
  })
  return candidates[0] ?? null
}

function upsertExtensionState(list: readonly ExtensionState[], nextExt: ExtensionState): ExtensionState[] {
  const idx = list.findIndex(item => item.manifest.id === nextExt.manifest.id)
  if (idx >= 0) {
    const next = [...list]
    next[idx] = nextExt
    return next
  }
  return [...list, nextExt].sort((a, b) => a.manifest.id.localeCompare(b.manifest.id))
}

export const useExtensionsStore = defineStore('extensions', () => {
  const items = ref<ExtensionState[]>([])
  const loading = ref(false)
  const loaded = ref(false)
  const importing = ref(false)
  const togglingIds = ref<Set<string>>(new Set())
  const dirtyExtensionIds = ref<Set<string>>(new Set())
  const assetVersionMap = ref<Record<string, string>>({})
  const lastRevision = ref(0)

  const runtimeOverride = shallowRef<ExtensionsRuntime | null>(null)
  let unbindEvents: (() => void) | null = null
  let assetBumpCounter = 0
  const LOCAL_IMPORT_EVENT_DEDUPE_TTL_MS = 10_000
  const localImportPendingEvents = new Map<string, number>()

  function getRuntime(): ExtensionsRuntime {
    return runtimeOverride.value ?? createExtensionsRuntime()
  }

  const isAvailable = computed(() => getRuntime().isAvailable)

  function bumpAssetVersion(id: string) {
    assetBumpCounter += 1
    assetVersionMap.value = {
      ...assetVersionMap.value,
      [id]: `r${assetBumpCounter}`
    }
  }

  function getAssetVersion(id: string, manifestVersion?: string): string | undefined {
    const bump = assetVersionMap.value[id]
    const base = manifestVersion?.trim()
    if (bump && base) return `${base}-${bump}`
    if (bump) return bump
    return base || undefined
  }

  function setRuntimeForTest(rt: ExtensionsRuntime | null) {
    if (unbindEvents) {
      unbindEvents()
      unbindEvents = null
    }
    runtimeOverride.value = rt
    items.value = []
    loading.value = false
    loaded.value = false
    importing.value = false
    togglingIds.value = new Set()
    dirtyExtensionIds.value = new Set()
    assetVersionMap.value = {}
    lastRevision.value = 0
    assetBumpCounter = 0
    localImportPendingEvents.clear()
  }

  function applyEvent(event: ExtensionEvent) {
    if (event.revision > 0 && event.revision < lastRevision.value) return
    if (event.revision > lastRevision.value) {
      lastRevision.value = event.revision
    }
    if (event.action === 'enabled' && event.payload && typeof event.payload === 'object') {
      const payload = event.payload as { id?: unknown; enabled?: unknown }
      if (typeof payload.id === 'string' && typeof payload.enabled === 'boolean') {
        const idx = items.value.findIndex(item => item.manifest.id === payload.id)
        if (idx >= 0) {
          const next = [...items.value]
          next[idx] = { ...next[idx]!, enabled: payload.enabled }
          items.value = next
          return
        }
      }
    }
    if (event.action === 'imported') {
      const payload = event.payload && typeof event.payload === 'object' ? (event.payload as { id?: unknown }) : null
      const importedId = typeof payload?.id === 'string' ? payload.id : ''
      const recordedAt = importedId !== '' ? localImportPendingEvents.get(importedId) : undefined
      if (importedId !== '') {
        localImportPendingEvents.delete(importedId)
      }
      const alreadyHandledLocally =
        recordedAt !== undefined && Date.now() - recordedAt <= LOCAL_IMPORT_EVENT_DEDUPE_TTL_MS
      void refresh()
        .then(() => {
          if (importedId) {
            markExtensionDirty(importedId, false)
            if (!alreadyHandledLocally) {
              bumpAssetVersion(importedId)
            }
          }
        })
        .catch(() => {})
      return
    }
    void refresh()
  }

  function bindEvents(): () => void {
    if (!unbindEvents) {
      unbindEvents = getRuntime().onEvent(applyEvent)
    }
    return () => {
      if (unbindEvents) {
        unbindEvents()
        unbindEvents = null
      }
      localImportPendingEvents.clear()
    }
  }

  async function refresh(): Promise<void> {
    loading.value = true
    try {
      items.value = await getRuntime().list()
      loaded.value = true
    } finally {
      loading.value = false
    }
  }

  async function ensureLoaded(): Promise<void> {
    if (loaded.value || loading.value) return
    await refresh()
  }

  function markExtensionDirty(id: string, dirty: boolean): void {
    const next = new Set(dirtyExtensionIds.value)
    if (dirty) next.add(id)
    else next.delete(id)
    dirtyExtensionIds.value = next
  }

  function isExtensionDirty(id: string): boolean {
    return dirtyExtensionIds.value.has(id)
  }

  async function setEnabled(id: string, enabled: boolean): Promise<void> {
    const nextToggling = new Set(togglingIds.value)
    nextToggling.add(id)
    togglingIds.value = nextToggling
    const revisionBefore = lastRevision.value
    try {
      await getRuntime().setEnabled(id, enabled)
      if (lastRevision.value === revisionBefore) {
        const idx = items.value.findIndex(item => item.manifest.id === id)
        if (idx >= 0) {
          const next = [...items.value]
          next[idx] = { ...next[idx]!, enabled }
          items.value = next
        }
      }
    } finally {
      const after = new Set(togglingIds.value)
      after.delete(id)
      togglingIds.value = after
    }
  }

  async function chooseExtensionPackage(): Promise<string | null> {
    return getRuntime().chooseExtensionPackage()
  }

  async function importPackage(zipPath: string, overwrite = false, expectedId = ''): Promise<ImportExtensionResult> {
    importing.value = true
    const revisionBefore = lastRevision.value
    try {
      const result = await getRuntime().importPackage(zipPath, overwrite, expectedId)
      if (result.status === 'imported') {
        const id = result.extension.manifest.id
        items.value = upsertExtensionState(items.value, result.extension)
        loaded.value = true
        markExtensionDirty(id, false)
        if (lastRevision.value === revisionBefore) {
          bumpAssetVersion(id)
          if (unbindEvents) {
            localImportPendingEvents.set(id, Date.now())
          }
        }
      }
      return result
    } finally {
      importing.value = false
    }
  }

  const enabledExtensions = computed(() => items.value.filter(item => item.enabled))

  return {
    items,
    loading,
    loaded,
    importing,
    isAvailable,
    togglingIds,
    assetVersionMap,
    enabledExtensions,
    getAssetVersion,
    bindEvents,
    ensureLoaded,
    refresh,
    dirtyExtensionIds,
    markExtensionDirty,
    isExtensionDirty,
    setEnabled,
    chooseExtensionPackage,
    importPackage,
    setRuntimeForTest
  }
})
