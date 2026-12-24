import { canUseDOM } from '../env'

import { decodePkg, encodePkg } from './codec'

export type StorageLike = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem' | 'clear' | 'key' | 'length'>

const noop = () => {}

function isQuotaExceeded(err: unknown): boolean {
  return err instanceof DOMException && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED')
}

export function createStorageCore(
  store: StorageLike | null,
  namespace = '',
  watchTarget: EventTarget | null = canUseDOM() ? window : null
) {
  const prefix = namespace ? `${namespace}:` : ''

  function safeGetItem(key: string): string | null {
    if (!store) return null
    try {
      return store.getItem(key)
    } catch {
      return null
    }
  }

  function safeSetItem(key: string, value: string): boolean {
    if (!store) return false
    try {
      store.setItem(key, value)
      return true
    } catch {
      return false
    }
  }

  function safeRemoveItem(key: string): boolean {
    if (!store) return false
    try {
      store.removeItem(key)
      return true
    } catch {
      return false
    }
  }

  function getRealKey(key: string): string {
    return `${prefix}${key}`
  }

  function collectPrefixKeys(): string[] {
    if (!store) return []
    const keys: string[] = []
    try {
      const len = store.length
      for (let i = 0; i < len; i++) {
        const k = store.key(i)
        if (k !== null && k.startsWith(prefix)) {
          keys.push(k)
        }
      }
    } catch {
      return keys
    }
    return keys
  }

  function clearExpired(): void {
    for (const realKey of collectPrefixKeys()) {
      const decoded = decodePkg(safeGetItem(realKey))
      if (decoded.status === 'expired') {
        safeRemoveItem(realKey)
      }
    }
  }

  /**
   * @param key 存储键名
   * @param def 默认值：当 key 不存在或已过期时返回
   */
  function get<T>(key: string, def: T | null = null): T | null {
    const decoded = decodePkg<T>(safeGetItem(getRealKey(key)))
    if (decoded.status === 'missing') return def
    if (decoded.status === 'expired') {
      remove(key)
      return def
    }
    return decoded.value
  }

  function has(key: string): boolean {
    const decoded = decodePkg(safeGetItem(getRealKey(key)))
    if (decoded.status === 'expired') {
      remove(key)
      return false
    }
    return decoded.status === 'hit'
  }

  /**
   * @param key
   * @param val
   * @param ttl 有效期持续时间，单位 ms
   * @returns 底层存储成功写入或删除时返回 true；受限存储降级时返回 false
   */
  function set<T>(key: string, val: T, ttl?: number): boolean {
    if (val === undefined) return remove(key)

    const realKey = getRealKey(key)
    const json = encodePkg(val, ttl)
    if (!store) return false
    try {
      store.setItem(realKey, json)
      return true
    } catch (error) {
      // 溢出时清理当前命名空间过期条目后重试一次；存储被禁等 SecurityError 静默降级返回 false
      if (isQuotaExceeded(error)) {
        clearExpired()
        return safeSetItem(realKey, json)
      }
      return false
    }
  }

  /**
   * 删除指定键。
   * @returns 底层存储成功删除时返回 true；受限存储降级时返回 false
   */
  function remove(key: string): boolean {
    return safeRemoveItem(getRealKey(key))
  }

  function clear(): void {
    if (!store) return
    if (!prefix) {
      try {
        store.clear()
      } catch {
        // 受限存储静默忽略
      }
      return
    }

    for (const realKey of collectPrefixKeys()) {
      safeRemoveItem(realKey)
    }
  }

  // 当前 tab 的 storage 事件不会触发，仅监听跨 tab 变更
  function watch<T>(key: string, callback: (newValue: T | null, oldValue: T | null) => void): () => void {
    if (!store || !watchTarget) return noop

    const realKey = getRealKey(key)
    const controller = new AbortController()

    watchTarget.addEventListener(
      'storage',
      event => {
        const e = event as StorageEvent
        // 真实浏览器跨 tab 事件携带非 null storageArea，阻断 localStorage/sessionStorage 串扰；
        // 同时兼容测试或第三方派发时未传 storageArea（null）的合成 StorageEvent。
        if (e.storageArea !== null && e.storageArea !== store) return
        if (e.key === null || e.key !== realKey) return

        const nextDecoded = decodePkg<T>(e.newValue)
        const prevDecoded = decodePkg<T>(e.oldValue)
        callback(
          nextDecoded.status === 'hit' ? nextDecoded.value : null,
          prevDecoded.status === 'hit' ? prevDecoded.value : null
        )
      },
      { signal: controller.signal }
    )

    return function unwatch() {
      controller.abort()
    }
  }

  return { has, get, set, remove, clear, watch }
}
