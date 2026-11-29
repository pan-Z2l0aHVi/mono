import type { SyncBatchEventDTO } from '@/services/library'

import type { ResourceDTO } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'

export interface SyncBatchConsumerDeps {
  fetchByIds: (ids: string[]) => Promise<ResourceDTO[]>
  fetchAll: () => Promise<ResourceDTO[]>
  applyUpsert: (resources: ResourceDTO[]) => void
  applyRemove: (ids: string[]) => void
  applyAll: (resources: ResourceDTO[]) => void
  onError?: (error: unknown) => void
}

export interface SyncBatchConsumer {
  enqueue(event: SyncBatchEventDTO): void
  dispose(): void
  /** 仅用于测试等待当前队列排空。 */
  whenIdle(): Promise<void>
}

/**
 * 自动同步批量事件的 single-flight 合并消费者（v4 规范）：
 * - 任意时刻至多一个 IPC 请求在途，后续到达的事件先合并进 pendingUpsert / pendingRemove / pendingFullReload；
 * - 删除优先剥离同 ID 的待拉取记录，防止乱序回写已删资源；
 * - full_reload 触发时清空局部集合并整表拉取一次。
 */
export function createSyncBatchConsumer(deps: SyncBatchConsumerDeps): SyncBatchConsumer {
  const pendingUpsert = new Set<string>()
  const pendingRemove = new Set<string>()
  let pendingFullReload = false
  let inFlight: Promise<void> | null = null
  let disposed = false

  async function drain(): Promise<void> {
    while (!disposed && (pendingFullReload || pendingUpsert.size > 0 || pendingRemove.size > 0)) {
      if (pendingFullReload) {
        pendingFullReload = false
        pendingUpsert.clear()
        pendingRemove.clear()
        try {
          const all = await deps.fetchAll()
          if (!disposed) deps.applyAll(all)
        } catch (error) {
          deps.onError?.(error)
        }
        continue
      }

      const removeIds = [...pendingRemove]
      const upsertIds = [...pendingUpsert]
      pendingRemove.clear()
      pendingUpsert.clear()

      if (removeIds.length > 0 && !disposed) {
        deps.applyRemove(removeIds)
      }

      if (upsertIds.length > 0 && !disposed) {
        try {
          const fetched = await deps.fetchByIds(upsertIds)
          if (!disposed && !pendingFullReload && fetched.length > 0) {
            // 若在途拉取期间同 ID 又收到删除事件，剥离该条避免把已删资源写回列表。
            const safeFetched = pendingRemove.size > 0 ? fetched.filter(item => !pendingRemove.has(item.id)) : fetched
            if (safeFetched.length > 0) deps.applyUpsert(safeFetched)
          }
        } catch (error) {
          deps.onError?.(error)
        }
      }
    }
  }

  function scheduleDrain() {
    if (inFlight || disposed) return
    const run = drain().finally(() => {
      if (inFlight === run) inFlight = null
      if (!disposed && (pendingFullReload || pendingUpsert.size > 0 || pendingRemove.size > 0)) {
        scheduleDrain()
      }
    })
    inFlight = run
  }

  return {
    enqueue(event: SyncBatchEventDTO) {
      if (disposed) return
      if (event.full_reload) {
        pendingFullReload = true
        pendingUpsert.clear()
        pendingRemove.clear()
      } else if (!pendingFullReload) {
        for (const id of event.added_ids) {
          pendingRemove.delete(id)
          pendingUpsert.add(id)
        }
        for (const id of event.updated_ids) {
          pendingRemove.delete(id)
          pendingUpsert.add(id)
        }
        for (const id of event.removed_ids) {
          pendingUpsert.delete(id)
          pendingRemove.add(id)
        }
      }
      scheduleDrain()
    },
    dispose() {
      disposed = true
      pendingFullReload = false
      pendingUpsert.clear()
      pendingRemove.clear()
    },
    async whenIdle() {
      while (inFlight) {
        await inFlight
      }
    }
  }
}
