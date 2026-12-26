import { defineAckQueue, definePlugin } from '@greypan/js-kit'

import { defineLocal } from '@/storage'

import { registerTrackerInternals, type FlushHandler, type TrackHandler } from './internal'
import { beaconTransport } from './transport'

interface Options {
  url: string
  /**
   * 载荷变换。在传输前对即将发送的载荷执行变换；若与 batch-track 组合，
   * 仅会在分片体积估算与实际发送时对整批载荷调用，应保持幂等且无副作用。
   */
  transform?: (data: object) => object
  /**
   * 单条传输函数，接收 transform 后的载荷；默认使用 beaconTransport
   * （sendBeacon → fetch keepalive no-cors）。队列在其 Promise fulfilled
   * 后才移除条目，rejection 会保留条目等待 resume/flush 重试。
   */
  transport?: (item: object) => Promise<void> | void
  disablePersistence?: boolean
  /** 同一页面存在多个独立 Tracker 时使用的稳定持久化键。 */
  persistenceKey?: string
}

interface Config {
  url: string
  transform: (data: object) => object
  transport: (item: object) => Promise<void> | void
  disablePersistence: boolean
  persistenceKey: string
}

type LifecycleState = 'active' | 'stopping' | 'stopped'

const DEFAULT_OPTIONS = {
  transform: (data: object): object => data,
  disablePersistence: false
}

const INVALID_RESTORED_QUEUE_MESSAGE = 'Tracker 持久化数据不是有效的数组，已丢弃该快照。'
const INVALID_RESTORED_ITEM_MESSAGE = 'Tracker 持久化数据包含无效条目，已丢弃这些条目。'
const PERSISTENCE_FALLBACK_MESSAGE =
  'Tracker 持久化失败，已降级为内存模式；当前 localStorage 快照可能残留，并在下次初始化时导致重复发送。'

function isTrackData(value: unknown): value is object {
  return typeof value === 'object' && value !== null
}

/**
 * Tracker core。它负责单条传输、待传输 outbox、受控插件钩子与三态生命周期；
 * 批量、离线、退出冲刷与页面错误收集由上层插件按任意顺序组合。
 */
export function defineTracker(options: Options) {
  return definePlugin(() => {
    const config: Config = {
      ...DEFAULT_OPTIONS,
      ...options,
      persistenceKey: options.persistenceKey ?? options.url,
      // transport 闭包惰性读取 config.url；首次消费发生在 make() 之后，config 已初始化。
      transport: options.transport ?? (data => beaconTransport(config.url, data))
    }

    const storage = defineLocal('tracker')
    const storageKey = `queue:${config.persistenceKey}`
    let persistenceEnabled = !config.disablePersistence
    let persistenceFrozen = false
    let hasReportedPersistenceFallback = false
    let lifecycle: LifecycleState = 'active'
    let stopFlushPromise: Promise<void> | undefined
    const stopCallbacks: Array<() => void> = []

    function warnTracker(message: string, error?: unknown) {
      try {
        if (error === undefined) console.warn(message, `[track: ${storageKey}]`)
        else console.warn(error, message, `[track: ${storageKey}]`)
      } catch {
        // console 被宿主替换时也不能让 track() 失败。
      }
    }

    function warnPersistenceFallback(error: unknown) {
      if (hasReportedPersistenceFallback) return
      hasReportedPersistenceFallback = true
      warnTracker(PERSISTENCE_FALLBACK_MESSAGE, error)
    }

    function disablePersistence(error: unknown) {
      persistenceEnabled = false
      warnPersistenceFallback(error)
    }

    /**
     * Tracker 的浏览器存储适配器采用 best-effort 降级，而不是让一次 storage 故障
     * 阻塞当前实例的传输。失败后不再访问 storage；因此旧快照可能残留，后续实例
     * 可能再次恢复同一条目，这是可接受的 at-least-once 风险。
     */
    function persistSnapshot(items: readonly object[]): void {
      if (!persistenceEnabled || persistenceFrozen) return

      try {
        const persisted = items.length > 0 ? storage.set(storageKey, items) : storage.remove(storageKey)
        if (!persisted) {
          throw new Error(`Tracker outbox 持久化失败: ${storageKey}`)
        }
      } catch (error) {
        // 通用 queue 仍保持 fail-closed；Tracker 在浏览器适配层明确降级为 memory-only。
        disablePersistence(error)
      }
    }

    function discardInvalidSnapshot() {
      try {
        if (!storage.remove(storageKey)) {
          disablePersistence(new Error(`无法清理无效的 Tracker outbox: ${storageKey}`))
        }
      } catch (error) {
        disablePersistence(error)
      }
    }

    function restoreQueue(): object[] {
      if (!persistenceEnabled) return []

      let stored: unknown
      try {
        stored = storage.get<unknown>(storageKey)
      } catch (error) {
        disablePersistence(error)
        return []
      }

      if (stored === null) return []
      if (!Array.isArray(stored)) {
        warnTracker(INVALID_RESTORED_QUEUE_MESSAGE)
        discardInvalidSnapshot()
        return []
      }

      const validItems = stored.filter(isTrackData)
      if (validItems.length !== stored.length) {
        warnTracker(INVALID_RESTORED_ITEM_MESSAGE)
        persistSnapshot(validItems)
      }
      return validItems
    }

    const queue = defineAckQueue<object>({
      initialItems: restoreQueue(),
      // transform 先于 transport 应用，使自定义 transport 也拿到转换后的载荷。
      onConsume: data => config.transport(config.transform(data)),
      // 这里故意使用 AckQueue：transport fulfilled 后才移除内存条目；这只是
      // 浏览器传输 Promise 的本地确认，不是服务端确认。storage 故障由上面的适配器
      // best-effort 吸收，允许当前 Tracker 继续发送，但可能留下旧快照。
      onPersist: config.disablePersistence ? undefined : persistSnapshot,
      onConsumeError: error => console.warn(error, '[track 上报失败]')
    }).make()

    function cloneTrackData(data: object): object {
      // 入队时固定数据快照，避免调用方在 transport 或持久化前修改同一个对象。
      const clone = (globalThis as typeof globalThis & { structuredClone?: <T>(value: T) => T }).structuredClone
      if (clone) {
        try {
          return clone(data)
        } catch {
          // 对不可 structured-clone 的值继续尝试 JSON 快照；最终浅拷贝只是最后兜底。
        }
      }

      try {
        return JSON.parse(JSON.stringify(data)) as object
      } catch {
        return Array.isArray(data) ? [...data] : { ...data }
      }
    }

    function rawTrack(data: object | object[]) {
      if (lifecycle === 'stopped' || !data) return
      queue.enqueue(cloneTrackData(data))
    }

    function rawFlush() {
      return queue.flush()
    }

    let trackHandler: TrackHandler = rawTrack
    let flushHandler: FlushHandler = rawFlush

    function track(data: object | object[]) {
      if (lifecycle !== 'active' || !data) return
      trackHandler(data)
    }

    function flush() {
      if (lifecycle !== 'active') return
      return flushHandler()
    }

    function pause() {
      if (lifecycle !== 'active') return
      queue.pause()
    }

    function resume() {
      if (lifecycle !== 'active') return
      return queue.resume()
    }

    function runStopCallbacks() {
      for (const cleanup of stopCallbacks.splice(0)) {
        try {
          cleanup()
        } catch {
          // 单个插件清理异常不能阻断其余监听器释放。
        }
      }
    }

    function stop(): void
    function stop(options: { flush: true }): Promise<void>
    function stop(options?: { flush?: false }): void
    function stop(options?: { flush?: boolean }): void | Promise<void> {
      const shouldFlush = options?.flush === true

      if (lifecycle !== 'active') {
        if (shouldFlush) return stopFlushPromise ?? Promise.resolve()
        return
      }

      lifecycle = 'stopping'

      if (!shouldFlush) {
        // 默认 stop() 先暂停 queue，再触发 onStop（如 batch-track 的批量队列 flush()）：
        // 缓冲数据同步落入已暂停的 AckQueue 并持久化，零网络请求。
        queue.pause()
        try {
          runStopCallbacks()
        } finally {
          lifecycle = 'stopped'
          persistenceFrozen = true
        }
        return
      }

      runStopCallbacks()
      stopFlushPromise = Promise.resolve(queue.flush()).finally(() => {
        queue.pause()
        lifecycle = 'stopped'
        persistenceFrozen = true
      })
      return stopFlushPromise
    }

    registerTrackerInternals(pause, {
      transform: config.transform,
      dispatchTrack(data, batchDelay) {
        if (lifecycle !== 'active' || !data) return
        trackHandler(data, batchDelay)
      },
      wrapTrack(wrapper) {
        const next = trackHandler
        trackHandler = wrapper(next)
      },
      wrapFlush(wrapper) {
        const next = flushHandler
        flushHandler = wrapper(next)
      },
      onStop(cleanup) {
        if (lifecycle !== 'active') {
          try {
            cleanup()
          } catch {
            // noop
          }
          return
        }
        stopCallbacks.push(cleanup)
      }
    })

    return {
      track,
      flush,
      pause,
      resume,
      stop
    }
  })
}
