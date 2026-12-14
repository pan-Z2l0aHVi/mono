import { safeCall } from '@/shortcut'

import { definePlugin, type Plugin } from '../core'

type Resolve<S> = (queue: S[]) => void

export interface BatchEmitterOptions<S> {
  onFlushed?: (queue: S[]) => void | Promise<void>
}

export interface BatchEmitterController<S> {
  batchEmit(data: S, batchingDelay?: number): Promise<S[]>
  flush(): void
}

export function defineBatchEmitter<S>(options?: BatchEmitterOptions<S>): Plugin<BatchEmitterController<S>, object> {
  return definePlugin<BatchEmitterController<S>, object>(() => {
    const config = { onFlushed: () => {}, ...options }
    let queue: S[] = []
    let resolves: Resolve<S>[] = []
    let timerId: ReturnType<typeof globalThis.setTimeout> | null = null

    /**
     * 批量发出，延迟执行
     */
    function batchEmit(data: S, batchingDelay = 0): Promise<S[]> {
      if (batchingDelay <= 0) {
        safeCall(() => config.onFlushed([data]))
        return Promise.resolve([data])
      }

      return new Promise(resolve => {
        resolves.push(resolve)

        if (queue.push(data) === 1) {
          timerId = globalThis.setTimeout(flush, batchingDelay)
        }
      })
    }

    /**
     * 立即清空并执行当前的队列
     * 先 resolve promises（同步），再调 onFlushed（不阻塞通知）
     */
    function flush() {
      if (!queue.length) return

      // 先快照一份，防止后续 push 污染当前批次
      const currentQueue = [...queue]
      const currentResolves = [...resolves]
      queue = []
      resolves = []
      if (timerId !== null) {
        globalThis.clearTimeout(timerId)
        timerId = null
      }

      let fn: Resolve<S> | undefined
      while ((fn = currentResolves.shift())) {
        fn(currentQueue)
      }

      safeCall(() => config.onFlushed(currentQueue))
    }

    return { batchEmit, flush }
  })
}
