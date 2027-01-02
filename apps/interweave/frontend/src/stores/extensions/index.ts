import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'

import {
  createExtensionsRuntime,
  type ExtensionCustomEvent,
  type ExtensionEvent,
  type ExtensionInstallProgressPayload,
  type ExtensionsRuntime,
  type ExtensionState,
  type ExtensionUpdateInfo,
  type ImportExtensionResult,
  type PreviewSlotConfig,
  type UpdateExtensionResult
} from '@/services/extensions'

export interface MatchedExtensionSlot {
  extension: ExtensionState
  slot: PreviewSlotConfig
}

export interface InactivePreviewExtensionMatch {
  extension: ExtensionState
  slot: PreviewSlotConfig
  reason: 'disabled' | 'not-installed'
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

function normalizeFileExtensions(fileExtensions: readonly string[] | undefined): string[] {
  if (!Array.isArray(fileExtensions)) return []
  const result: string[] = []
  for (const item of fileExtensions) {
    if (typeof item !== 'string') continue
    const clean = item.trim().toLowerCase()
    if (!clean) continue
    result.push(clean.startsWith('.') ? clean : `.${clean}`)
  }
  return result
}

/**
 * 按 preview 槽位匹配规则挑选接管扩展：
 * 1. 仅考虑已安装且已启用并声明了 `frontend.preview` 的扩展；
 * 2. `fileExtensions` 中的文件后缀（归一化为小写含前导点）命中目标文件后缀；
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
    if (!item.installed || !item.enabled) continue
    const slot = item.manifest.frontend?.preview
    if (!slot || !slot.entry) continue
    const supported = normalizeFileExtensions(slot.fileExtensions)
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

/**
 * 在无已启用预览扩展时，探测是否有匹配当前文件后缀但处于未启用或未安装状态的预览扩展。
 * 优先返回已安装但未启用（disabled），次之返回未安装（not-installed）。
 */
export function findInactivePreviewExtension(
  extensions: readonly ExtensionState[],
  filePathOrName: string
): InactivePreviewExtensionMatch | null {
  const ext = extractNormalizedExtension(filePathOrName)
  if (!ext) return null

  const candidates: InactivePreviewExtensionMatch[] = []
  for (const item of extensions) {
    if (item.installed && item.enabled) continue
    const slot = item.manifest.frontend?.preview
    if (!slot || !slot.entry) continue
    const supported = normalizeFileExtensions(slot.fileExtensions)
    if (supported.includes(ext)) {
      candidates.push({
        extension: item,
        slot,
        reason: item.installed ? 'disabled' : 'not-installed'
      })
    }
  }

  if (candidates.length === 0) return null
  candidates.sort((a, b) => {
    if (a.reason !== b.reason) {
      return a.reason === 'disabled' ? -1 : 1
    }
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

function parseInstallProgress(payload: unknown): ExtensionInstallProgressPayload | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  if (typeof record.id !== 'string' || !record.id) return null
  const rawDownloaded = Number(record.downloaded ?? 0)
  const rawTotal = Number(record.total ?? 0)
  const rawPercent = Number(record.percent ?? 0)
  const phase = record.phase === 'update' ? 'update' : record.phase === 'install' ? 'install' : undefined
  return {
    id: record.id,
    downloaded: Number.isFinite(rawDownloaded) ? Math.max(0, rawDownloaded) : 0,
    total: Number.isFinite(rawTotal) ? Math.max(0, rawTotal) : 0,
    percent: Number.isFinite(rawPercent) ? Math.max(0, Math.min(100, rawPercent)) : 0,
    phase
  }
}

export const useExtensionsStore = defineStore('extensions', () => {
  const items = ref<ExtensionState[]>([])
  const loading = ref(false)
  const loaded = ref(false)
  const importing = ref(false)
  const togglingIds = ref<Set<string>>(new Set())
  const installingIds = ref<Set<string>>(new Set())
  const updatingIds = ref<Set<string>>(new Set())
  const checkingUpdates = ref(false)
  const availableUpdates = ref<Record<string, ExtensionUpdateInfo>>({})
  const installingProgressMap = ref<Record<string, ExtensionInstallProgressPayload>>({})
  const uninstallingIds = ref<Set<string>>(new Set())
  const dirtyExtensionIds = ref<Set<string>>(new Set())
  const assetVersionMap = ref<Record<string, string>>({})
  const lastRevision = ref(0)

  const runtimeOverride = shallowRef<ExtensionsRuntime | null>(null)
  let unbindEvents: (() => void) | null = null
  let unbindCustomEvents: (() => void) | null = null
  const customEventListeners = new Set<(event: ExtensionCustomEvent) => void>()
  let assetBumpCounter = 0
  let refreshSeq = 0
  let checkUpdatesSeq = 0
  let inflightCheckUpdates: { promise: Promise<ExtensionUpdateInfo[]>; snapshotKey: string } | null = null
  const LOCAL_EVENT_DEDUPE_TTL_MS = 10_000
  const localImportPendingEvents = new Map<string, number>()
  const localInstallPendingEvents = new Map<string, number>()
  const inflightInstalls = new Map<string, Promise<ExtensionState>>()
  const inflightUpdates = new Map<string, Promise<UpdateExtensionResult>>()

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

  function clearInstallProgress(id: string) {
    if (id in installingProgressMap.value) {
      const next = { ...installingProgressMap.value }
      delete next[id]
      installingProgressMap.value = next
    }
  }

  function clearAvailableUpdate(id: string) {
    if (id in availableUpdates.value) {
      const next = { ...availableUpdates.value }
      delete next[id]
      availableUpdates.value = next
    }
  }

  function hasAvailableUpdate(id: string): boolean {
    return Boolean(availableUpdates.value[id]?.hasUpdate)
  }

  function getAvailableUpdate(id: string): ExtensionUpdateInfo | undefined {
    return availableUpdates.value[id]
  }

  function installedBuiltinSnapshotKey(): string {
    return items.value
      .filter(item => item.source === 'builtin' && item.installed)
      .map(item => `${item.manifest.id}@${item.manifest.version}`)
      .sort()
      .join(',')
  }

  function setRuntimeForTest(rt: ExtensionsRuntime | null) {
    if (unbindEvents) {
      unbindEvents()
      unbindEvents = null
    }
    if (unbindCustomEvents) {
      unbindCustomEvents()
      unbindCustomEvents = null
    }
    customEventListeners.clear()
    runtimeOverride.value = rt
    items.value = []
    loading.value = false
    loaded.value = false
    importing.value = false
    togglingIds.value = new Set()
    installingIds.value = new Set()
    updatingIds.value = new Set()
    checkingUpdates.value = false
    availableUpdates.value = {}
    installingProgressMap.value = {}
    uninstallingIds.value = new Set()
    dirtyExtensionIds.value = new Set()
    assetVersionMap.value = {}
    lastRevision.value = 0
    assetBumpCounter = 0
    refreshSeq = 0
    checkUpdatesSeq = 0
    inflightCheckUpdates = null
    localImportPendingEvents.clear()
    localInstallPendingEvents.clear()
    inflightInstalls.clear()
    inflightUpdates.clear()
  }

  function applyEvent(event: ExtensionEvent) {
    if (event.action === 'install_progress') {
      const progress = parseInstallProgress(event.payload)
      if (!progress) return
      // 按阶段严格配对，防止乱序尾包或跨阶段事件复活进度条。
      const existing = items.value.find(item => item.manifest.id === progress.id)
      const isActiveUpdate = progress.phase === 'update' && updatingIds.value.has(progress.id)
      const isActiveInstall =
        progress.phase !== 'update' && installingIds.value.has(progress.id) && !existing?.installed
      if (!isActiveUpdate && !isActiveInstall) {
        return
      }
      installingProgressMap.value = {
        ...installingProgressMap.value,
        [progress.id]: progress
      }
      return
    }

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
      const alreadyHandledLocally = recordedAt !== undefined && Date.now() - recordedAt <= LOCAL_EVENT_DEDUPE_TTL_MS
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
    if (event.action === 'installed' || event.action === 'updated') {
      const payload = event.payload && typeof event.payload === 'object' ? (event.payload as { id?: unknown }) : null
      const targetId = typeof payload?.id === 'string' ? payload.id : ''
      const recordedAt = targetId !== '' ? localInstallPendingEvents.get(targetId) : undefined
      if (targetId !== '') {
        localInstallPendingEvents.delete(targetId)
        clearInstallProgress(targetId)
        if (event.action === 'updated') {
          clearAvailableUpdate(targetId)
        }
      }
      const alreadyHandledLocally = recordedAt !== undefined && Date.now() - recordedAt <= LOCAL_EVENT_DEDUPE_TTL_MS
      void refresh()
        .then(() => {
          if (targetId) {
            markExtensionDirty(targetId, false)
            if (!alreadyHandledLocally) {
              bumpAssetVersion(targetId)
            }
          }
        })
        .catch(() => {})
      return
    }
    if (event.action === 'uninstalled') {
      const payload = event.payload && typeof event.payload === 'object' ? (event.payload as { id?: unknown }) : null
      const uninstalledId = typeof payload?.id === 'string' ? payload.id : ''
      if (uninstalledId !== '') {
        clearInstallProgress(uninstalledId)
        clearAvailableUpdate(uninstalledId)
      }
      // 卸载时严禁调用 bumpAssetVersion(id) 或清除 dirtyExtensionIds，
      // 确保预览抽屉存在未保存编辑时能够维持只读抢救态且不触发重新挂载丢失草稿。
      void refresh().catch(() => {})
      return
    }
    void refresh().catch(() => {})
  }

  function dispatchCustomEvent(event: ExtensionCustomEvent) {
    for (const listener of Array.from(customEventListeners)) {
      listener(event)
    }
  }

  function subscribeCustomEvent(extensionId: string, handler: (event: ExtensionCustomEvent) => void): () => void {
    const wrapped = (event: ExtensionCustomEvent) => {
      if (event.extensionId !== extensionId) return
      handler(event)
    }
    customEventListeners.add(wrapped)
    return () => {
      customEventListeners.delete(wrapped)
    }
  }

  function bindEvents(): () => void {
    if (!unbindEvents) {
      unbindEvents = getRuntime().onEvent(applyEvent)
    }
    if (!unbindCustomEvents && getRuntime().onCustomEvent) {
      unbindCustomEvents = getRuntime().onCustomEvent!(dispatchCustomEvent)
    }
    return () => {
      if (unbindEvents) {
        unbindEvents()
        unbindEvents = null
      }
      if (unbindCustomEvents) {
        unbindCustomEvents()
        unbindCustomEvents = null
      }
      localImportPendingEvents.clear()
      localInstallPendingEvents.clear()
    }
  }

  async function refresh(): Promise<void> {
    const seq = ++refreshSeq
    loading.value = true
    try {
      const nextItems = await getRuntime().list()
      if (seq !== refreshSeq) return
      items.value = nextItems
      loaded.value = true
    } finally {
      if (seq === refreshSeq) {
        loading.value = false
      }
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

  function installBuiltin(id: string): Promise<ExtensionState> {
    const existing = inflightInstalls.get(id)
    if (existing) return existing

    const nextInstalling = new Set(installingIds.value)
    nextInstalling.add(id)
    installingIds.value = nextInstalling
    installingProgressMap.value = {
      ...installingProgressMap.value,
      [id]: { id, downloaded: 0, total: 0, percent: 0 }
    }
    const revisionBefore = lastRevision.value
    const task = (async () => {
      try {
        const installed = await getRuntime().installBuiltin(id)
        items.value = upsertExtensionState(items.value, installed)
        loaded.value = true
        markExtensionDirty(id, false)
        if (lastRevision.value === revisionBefore) {
          bumpAssetVersion(id)
          if (unbindEvents) {
            localInstallPendingEvents.set(id, Date.now())
          }
        }
        return installed
      } finally {
        inflightInstalls.delete(id)
        const after = new Set(installingIds.value)
        after.delete(id)
        installingIds.value = after
        clearInstallProgress(id)
      }
    })()
    inflightInstalls.set(id, task)
    return task
  }

  function checkUpdates(options?: { force?: boolean }): Promise<ExtensionUpdateInfo[]> {
    const snapshotKey = installedBuiltinSnapshotKey()
    if (!options?.force && inflightCheckUpdates && inflightCheckUpdates.snapshotKey === snapshotKey) {
      return inflightCheckUpdates.promise
    }
    const seq = ++checkUpdatesSeq
    checkingUpdates.value = true
    const task = (async () => {
      try {
        const list = await getRuntime().checkUpdates()
        if (seq === checkUpdatesSeq) {
          const nextMap: Record<string, ExtensionUpdateInfo> = {}
          for (const entry of list) {
            if (!entry.hasUpdate) continue
            const current = items.value.find(item => item.manifest.id === entry.id)
            if (
              current &&
              current.source === 'builtin' &&
              current.installed &&
              entry.currentVersion === current.manifest.version
            ) {
              nextMap[entry.id] = entry
            }
          }
          availableUpdates.value = nextMap
        }
        return list
      } finally {
        if (seq === checkUpdatesSeq) {
          checkingUpdates.value = false
          inflightCheckUpdates = null
        }
      }
    })()
    inflightCheckUpdates = { promise: task, snapshotKey }
    return task
  }

  function updateBuiltin(id: string): Promise<UpdateExtensionResult> {
    const existing = inflightUpdates.get(id)
    if (existing) return existing

    const nextUpdating = new Set(updatingIds.value)
    nextUpdating.add(id)
    updatingIds.value = nextUpdating
    installingProgressMap.value = {
      ...installingProgressMap.value,
      [id]: { id, downloaded: 0, total: 0, percent: 0, phase: 'update' }
    }
    const revisionBefore = lastRevision.value
    const task = (async () => {
      try {
        const result = await getRuntime().updateBuiltin(id)
        clearAvailableUpdate(id)
        if (result.updated) {
          items.value = upsertExtensionState(items.value, result.extension)
          loaded.value = true
          markExtensionDirty(id, false)
          if (lastRevision.value === revisionBefore) {
            bumpAssetVersion(id)
            if (unbindEvents) {
              localInstallPendingEvents.set(id, Date.now())
            }
          }
        }
        return result
      } finally {
        inflightUpdates.delete(id)
        const after = new Set(updatingIds.value)
        after.delete(id)
        updatingIds.value = after
        clearInstallProgress(id)
      }
    })()
    inflightUpdates.set(id, task)
    return task
  }

  async function uninstall(id: string): Promise<void> {
    if (uninstallingIds.value.has(id)) return
    const nextUninstalling = new Set(uninstallingIds.value)
    nextUninstalling.add(id)
    uninstallingIds.value = nextUninstalling
    try {
      await getRuntime().uninstall(id)
      await refresh()
    } finally {
      const after = new Set(uninstallingIds.value)
      after.delete(id)
      uninstallingIds.value = after
    }
  }

  async function chooseExtensionPackages(): Promise<string[]> {
    return getRuntime().chooseExtensionPackages()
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

  const installedExtensions = computed(() => items.value.filter(item => item.installed))
  const uninstalledExtensions = computed(() => items.value.filter(item => !item.installed))
  const enabledExtensions = computed(() => items.value.filter(item => item.installed && item.enabled))

  return {
    items,
    loading,
    loaded,
    importing,
    isAvailable,
    togglingIds,
    installingIds,
    updatingIds,
    checkingUpdates,
    availableUpdates,
    installingProgressMap,
    uninstallingIds,
    assetVersionMap,
    installedExtensions,
    uninstalledExtensions,
    enabledExtensions,
    getAssetVersion,
    hasAvailableUpdate,
    getAvailableUpdate,
    bindEvents,
    subscribeCustomEvent,
    ensureLoaded,
    refresh,
    dirtyExtensionIds,
    markExtensionDirty,
    isExtensionDirty,
    setEnabled,
    installBuiltin,
    checkUpdates,
    updateBuiltin,
    uninstall,
    chooseExtensionPackages,
    importPackage,
    setRuntimeForTest
  }
})
