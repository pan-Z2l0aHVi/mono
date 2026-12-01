import { ref } from 'vue'

import type { LibraryRuntime } from '@/services/library'
import type { useLibraryStore } from '@/stores/library'

import { createLibraryChangeConsumer } from './libraryChangeConsumer'
import { createSyncBatchConsumer } from './syncBatchConsumer'

export interface LibraryEventSyncOptions {
  reportError?: (cause: unknown, fallback?: string) => void
  onLibraryChangedError?: (error: unknown) => void
}

/**
 * 资料库页独占的事件同步协调器：
 * - 将首次 `loadResources()` 与 `onSourceAvailability` / `onSyncBatchApplied` / `onLibraryChanged`
 *   纳入同一单调递增 `fullRefreshSeq`，防止慢速全量拉取覆盖更新快照；
 * - 首屏加载在途期间统一用 `dirtyWhileLoading` 门控三类事件，落定后补跑一次受控全量刷新；
 * - 保持 `stores/library.ts` 100% 无头，由页面 `onScopeDispose` 显式释放监听。
 */
export function createLibraryEventSync(
  runtime: LibraryRuntime,
  store: ReturnType<typeof useLibraryStore>,
  options?: LibraryEventSyncOptions
) {
  const isLoading = ref(false)
  let disposed = false
  let initialLoadInFlight = false
  let dirtyWhileLoading = false
  let fullRefreshSeq = 0
  let appliedFullRefreshSeq = 0

  function createGuardedFullRefresh() {
    let latestSeq = 0
    return {
      fetchAll: async () => {
        latestSeq = ++fullRefreshSeq
        return runtime.resources.list()
      },
      applyAll: (resources: Awaited<ReturnType<typeof runtime.resources.list>>) => {
        if (disposed || latestSeq < appliedFullRefreshSeq) return
        appliedFullRefreshSeq = latestSeq
        store.setResources(resources)
      }
    }
  }

  async function runGuardedFullRefresh() {
    if (disposed || !runtime.isAvailable) return
    const seq = ++fullRefreshSeq
    try {
      const resources = await runtime.resources.list()
      if (disposed || seq < appliedFullRefreshSeq) return
      appliedFullRefreshSeq = seq
      store.setResources(resources)
    } catch (error) {
      options?.onLibraryChangedError?.(error)
    }
  }

  async function loadResources() {
    if (!runtime.isAvailable) {
      store.setResources([])
      return
    }

    isLoading.value = true
    initialLoadInFlight = true
    dirtyWhileLoading = false
    const seq = ++fullRefreshSeq
    let loadSucceeded = false
    try {
      const resources = await runtime.resources.list()
      if (!disposed && seq >= appliedFullRefreshSeq) {
        appliedFullRefreshSeq = seq
        store.setResources(resources)
      }
      loadSucceeded = true
    } catch (cause) {
      options?.reportError?.(cause)
      throw cause
    } finally {
      isLoading.value = false
      initialLoadInFlight = false
      if (!disposed && dirtyWhileLoading && loadSucceeded) {
        dirtyWhileLoading = false
        void runGuardedFullRefresh()
      } else {
        dirtyWhileLoading = false
      }
    }
  }

  const syncFullRefresh = createGuardedFullRefresh()
  const syncBatchConsumer = createSyncBatchConsumer({
    fetchByIds: ids => runtime.resources.getByIds(ids),
    fetchAll: syncFullRefresh.fetchAll,
    applyUpsert: resources => {
      if (!disposed) store.upsertResources(resources)
    },
    applyRemove: ids => {
      if (!disposed) store.removeResources(ids)
    },
    applyAll: syncFullRefresh.applyAll
  })

  const libraryChangeFullRefresh = createGuardedFullRefresh()
  const libraryChangeConsumer = createLibraryChangeConsumer({
    fetchAll: libraryChangeFullRefresh.fetchAll,
    applyAll: libraryChangeFullRefresh.applyAll,
    onError: error => {
      if (options?.onLibraryChangedError) {
        options.onLibraryChangedError(error)
      } else {
        console.error('library:changed refresh failed:', error)
      }
    }
  })

  const stopSourceAvailability = runtime.events.onSourceAvailability(event => {
    if (disposed) return
    if (initialLoadInFlight) {
      dirtyWhileLoading = true
      return
    }
    store.applySourceAvailability(event.source_id, event.available, event.size_bytes)
  })

  const stopSyncBatchApplied = runtime.events.onSyncBatchApplied(event => {
    if (disposed) return
    if (initialLoadInFlight) {
      dirtyWhileLoading = true
      return
    }
    syncBatchConsumer.enqueue(event)
  })

  const stopLibraryChanged = runtime.events.onLibraryChanged(event => {
    if (disposed) return
    if (initialLoadInFlight) {
      dirtyWhileLoading = true
      return
    }
    libraryChangeConsumer.enqueue(event)
  })

  function dispose() {
    if (disposed) return
    disposed = true
    stopSourceAvailability()
    stopSyncBatchApplied()
    syncBatchConsumer.dispose()
    stopLibraryChanged()
    libraryChangeConsumer.dispose()
  }

  return {
    isLoading,
    loadResources,
    dispose
  }
}
