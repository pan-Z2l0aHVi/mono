import type { LibraryChangedEventDTO } from '@/services/library'

import type { ResourceDTO } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'

export type MergedChangeScope = 'resources' | 'tags' | 'all'

export interface LibraryChangeConsumerDeps {
  fetchAll: () => Promise<ResourceDTO[]>
  applyAll: (resources: ResourceDTO[]) => void
  onTagsChanged?: () => void
  onError?: (error: unknown) => void
  debounceMs?: number
}

export interface LibraryChangeConsumer {
  enqueue(event: LibraryChangedEventDTO): void
  dispose(): void
  /** 仅用于测试等待防抖定时器与在途刷新完成。 */
  whenIdle(): Promise<void>
}

function mergeScope(prev: MergedChangeScope | null, next: string): MergedChangeScope {
  const normalized: MergedChangeScope = next === 'tags' || next === 'all' ? next : 'resources'
  if (!prev) return normalized
  if (prev === 'all' || normalized === 'all') return 'all'
  if (prev !== normalized) return 'all'
  return prev
}

/**
 * 资源库粗粒度变更事件（library:changed）的防抖并集合并消费者：
 * - 忽略 origin === 'gui'（GUI 自身写路径已直接回流 store，避免重复拉取或覆盖编辑态）；
 * - 防抖窗口内到达的多个事件做并集合并（resources + tags -> all）；
 * - 单飞排空：在途请求未完成时新到的事件继续在防抖窗口内累合并，待当前请求完成且防抖到期后再触发下一轮刷新；
 * - 卸载后静默丢弃在途结果与错误回调。
 */
export function createLibraryChangeConsumer(deps: LibraryChangeConsumerDeps): LibraryChangeConsumer {
  const debounceMs = deps.debounceMs ?? 80
  let pendingScope: MergedChangeScope | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let inFlight: Promise<void> | null = null
  let disposed = false

  async function flushOnce(): Promise<void> {
    if (disposed || pendingScope === null) return
    const scope = pendingScope
    pendingScope = null

    try {
      const all = await deps.fetchAll()
      if (!disposed) {
        deps.applyAll(all)
        if (scope === 'tags' || scope === 'all') {
          deps.onTagsChanged?.()
        }
      }
    } catch (error) {
      if (!disposed) {
        deps.onError?.(error)
      }
    }
  }

  function startFlush() {
    if (inFlight || disposed || pendingScope === null) return
    const run = flushOnce().finally(() => {
      if (inFlight === run) inFlight = null
      // 若在途期间已有新事件且防抖定时器已到期（timer === null），立即衔接下一轮；
      // 若防抖定时器仍在计时，则交给定时器到期后再触发，避免绕过防抖窗口。
      if (!disposed && pendingScope !== null && timer === null) {
        startFlush()
      }
    })
    inFlight = run
  }

  function schedule() {
    if (disposed) return
    if (timer !== null) {
      clearTimeout(timer)
    }
    timer = setTimeout(() => {
      timer = null
      startFlush()
    }, debounceMs)
  }

  return {
    enqueue(event: LibraryChangedEventDTO) {
      if (disposed) return
      if (event.origin === 'gui') return
      pendingScope = mergeScope(pendingScope, event.scope)
      schedule()
    },
    dispose() {
      disposed = true
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      pendingScope = null
    },
    async whenIdle() {
      while (!disposed && (timer !== null || inFlight !== null)) {
        if (timer !== null && inFlight === null) {
          clearTimeout(timer)
          timer = null
          startFlush()
        }
        if (inFlight !== null) {
          await inFlight
        }
      }
    }
  }
}
