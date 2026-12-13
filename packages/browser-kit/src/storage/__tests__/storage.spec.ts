import { definePlugin } from '@greypan/js-kit'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { defineLocal, defineSession, defineStorage } from '..'
import { createStorageCore, type StorageLike } from '../core'

const NS = 'mfe'

/** 复刻写入信封，用于构造「由外部代码或旧版本写入」的原始数据。 */
const pkg = (val: unknown, ttl?: number) => ({ m: '_pkg', v: val, t: ttl !== undefined ? Date.now() + ttl : undefined })

/** 让首次 setItem 抛配额错误，其后放行，用来看溢出重试是否真的生效。 */
function failFirstSetWithQuota() {
  const spy = vi.spyOn(Object.getPrototypeOf(window.localStorage), 'setItem')
  spy.mockImplementationOnce(() => {
    throw new DOMException('QuotaExceededError', 'QuotaExceededError')
  })
  return spy
}

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) as string) : null
    },
    setItem(key: string, value: string) {
      map.set(key, String(value))
    },
    removeItem(key: string) {
      map.delete(key)
    },
    clear() {
      map.clear()
    }
  }
}

describe('storage 测试', () => {
  const local = defineLocal(NS)

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  describe('基础存取', () => {
    it('各类值往返后与写入时一致，且 has(null) 返回 true', () => {
      const cases = [
        { key: 'obj', val: { a: 1 } },
        { key: 'arr', val: [1, 2] },
        { key: 'num', val: 123 },
        { key: 'str', val: 'hello' },
        { key: 'false', val: false },
        { key: 'null', val: null }
      ]

      for (const { key, val } of cases) {
        expect(local.set(key, val)).toBe(true)
        expect(local.has(key)).toBe(true)
        expect(local.get(key)).toEqual(val)
      }
    })

    it('写入 undefined 等价于删除该 key', () => {
      local.set('test', 'data')
      local.set('test', undefined)

      expect(local.has('test')).toBe(false)
      expect(localStorage.getItem(`${NS}:test`)).toBeNull()
    })

    it('key 不存在时返回调用方给的默认值', () => {
      expect(local.get('non-existent', { a: 1 })).toEqual({ a: 1 })
      expect(local.get('non-existent')).toBeNull()
    })

    it('set / has / remove 的返回值反映底层是否真的生效，且不再公开 clearUseless', () => {
      expect(local.set('k', 'v')).toBe(true)
      expect(local.has('k')).toBe(true)
      expect(local.remove('k')).toBe(true)
      expect(local.has('k')).toBe(false)
      expect('clearUseless' in local).toBe(false)
    })

    it('不可序列化值（循环引用 / BigInt）保持同步抛错契约', () => {
      const circular: Record<string, unknown> = {}
      circular.self = circular
      expect(() => local.set('circular', circular)).toThrow(TypeError)
      expect(() => local.set('bigint', 1n)).toThrow(TypeError)
    })
  })

  describe('深核心插件扩展（defineStorage）', () => {
    it('支持通过 defineStorage(...).use(...) 组合自定义插件扩展', () => {
      const defineJsonCount = () =>
        definePlugin((ctx: { get: <T>(key: string) => T | null; set: <T>(key: string, val: T) => boolean }) => ({
          increment(key: string) {
            const next = (ctx.get<number>(key) ?? 0) + 1
            ctx.set(key, next)
            return next
          }
        }))

      const counterStore = defineStorage('local', { namespace: 'plugin-ext' }).use(defineJsonCount()).make()
      expect(counterStore.increment('hits')).toBe(1)
      expect(counterStore.increment('hits')).toBe(2)
      expect(counterStore.get<number>('hits')).toBe(2)
    })
  })

  describe('命名空间与单例', () => {
    it('同类型同命名空间返回同一实例，不同命名空间互相隔离', () => {
      expect(defineLocal('app')).toBe(defineLocal('app'))
      expect(defineLocal('A')).not.toBe(defineLocal('B'))

      const storageA = defineLocal('A')
      const storageB = defineLocal('B')
      storageA.set('key', 'valA')
      storageB.set('key', 'valB')

      expect(storageA.get('key')).toBe('valA')
      expect(storageB.get('key')).toBe('valB')
      expect(localStorage.getItem('A:key')).toContain('valA')
    })

    it('defineSession 落到 sessionStorage，与 localStorage 互不可见', () => {
      const session = defineSession('session-ns')

      expect(session).toBe(defineSession('session-ns'))

      session.set('key', { a: 1 })
      expect(session.get('key')).toEqual({ a: 1 })
      expect(localStorage.getItem('session-ns:key')).toBeNull()
    })

    it('clear() 只清当前命名空间', () => {
      local.set('data', 1)
      localStorage.setItem('other_data', 'keep')
      localStorage.setItem('unrelated', 'keep')

      local.clear()

      expect(local.has('data')).toBe(false)
      expect(localStorage.getItem('other_data')).toBe('keep')
      expect(localStorage.getItem('unrelated')).toBe('keep')
    })

    it('无命名空间的实例 clear() 清空整个存储', () => {
      const unscoped = defineLocal()
      unscoped.set('data', 1)
      localStorage.setItem('unrelated', '1')

      unscoped.clear()

      expect(localStorage.getItem('unrelated')).toBeNull()
    })

    it('在标准 Map 内存 Storage 上 clear 与过期回收同样生效（不依赖 Reflect.ownKeys）', () => {
      vi.useFakeTimers()
      const mem = createMemoryStorage()
      const s = createStorageCore(mem, 'mem-ns', null)
      s.set('a', 1, 100)
      s.set('b', 2)
      mem.setItem('other:x', 'keep')

      vi.advanceTimersByTime(200)
      expect(s.has('a')).toBe(false)
      expect(mem.getItem('mem-ns:a')).toBeNull()

      s.clear()
      expect(s.has('b')).toBe(false)
      expect(mem.getItem('other:x')).toBe('keep')
    })
  })

  describe('有效期 (TTL)', () => {
    beforeEach(() => vi.useFakeTimers())

    it('未到期正常读取，到期后返回默认值并清理底层条目', () => {
      local.set('temp', 'data', 1000)

      vi.advanceTimersByTime(999)
      expect(local.get('temp')).toBe('data')

      vi.advanceTimersByTime(1)
      expect(local.get('temp')).toBe(null)
      expect(localStorage.getItem(`${NS}:temp`)).toBeNull()
    })

    it('ttl 为 0 表示立即过期（含 Date.now() === 0 边界）', () => {
      vi.setSystemTime(0)
      local.set('zero_ttl', 'data', 0)
      expect(local.get('zero_ttl')).toBe(null)
      expect(local.has('zero_ttl')).toBe(false)
    })

    it('过期的 key 不会让 has() 误报为存在且会惰性清理', () => {
      local.set('temp', 'data', 1000)
      vi.advanceTimersByTime(1001)

      expect(local.has('temp')).toBe(false)
      expect(localStorage.getItem(`${NS}:temp`)).toBeNull()
    })
  })

  describe('与外部数据共存', () => {
    it('非 JSON 字符串按原文返回，不做隐式解析', () => {
      localStorage.setItem(`${NS}:raw`, 'legacy_string')
      expect(local.get('raw')).toBe('legacy_string')
    })

    it('合法 JSON 但缺少本库信封时返回原始字符串，而不是解析后的对象', () => {
      localStorage.setItem(`${NS}:plain_json`, JSON.stringify({ a: 1 }))
      expect(local.get('plain_json')).toBe('{"a":1}')
    })
  })

  describe('异常处理', () => {
    beforeEach(() => vi.useFakeTimers())

    it('配额溢出时清理过期条目后重试写入', () => {
      local.set('expired', 'stale', 1000)
      local.set('keep', 'fresh')
      vi.advanceTimersByTime(1001)

      const setItemSpy = failFirstSetWithQuota()

      expect(local.set('after_overflow', 'value')).toBe(true)
      expect(setItemSpy).toHaveBeenCalledTimes(2)
      expect(local.get('after_overflow')).toBe('value')
      expect(localStorage.getItem(`${NS}:keep`)).not.toBeNull()
      expect(localStorage.getItem(`${NS}:expired`)).toBeNull()
    })

    it('配额溢出且重试仍失败时返回 false', () => {
      const spy = vi.spyOn(Object.getPrototypeOf(window.localStorage), 'setItem').mockImplementation(() => {
        throw new DOMException('QuotaExceededError', 'QuotaExceededError')
      })

      expect(local.set('k', 'v')).toBe(false)
      expect(local.has('k')).toBe(false)

      spy.mockRestore()
    })
  })

  describe('blocked storage 降级', () => {
    it('get 在存储被禁时返回默认值而非抛错', () => {
      vi.spyOn(Object.getPrototypeOf(window.localStorage), 'getItem').mockImplementation(() => {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      })

      expect(() => local.get('blocked-key', 'def')).not.toThrow()
      expect(local.get('blocked-key', 'def')).toBe('def')
    })

    it('set / remove 在存储被禁时返回 false 而非抛错', () => {
      vi.spyOn(Object.getPrototypeOf(window.localStorage), 'setItem').mockImplementation(() => {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      })
      vi.spyOn(Object.getPrototypeOf(window.localStorage), 'removeItem').mockImplementation(() => {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      })

      expect(local.set('blocked-key', 'value')).toBe(false)
      expect(local.remove('blocked-key')).toBe(false)
    })

    it('获取 Storage 对象本身被禁时也降级而非抛错，且 watch 返回幂等 noop', () => {
      vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      })

      const blocked = defineLocal('blocked-object')
      expect(() => blocked.get('blocked-key', 'def')).not.toThrow()
      expect(blocked.get('blocked-key', 'def')).toBe('def')
      const unwatch = blocked.watch('blocked-key', vi.fn())
      expect(() => unwatch()).not.toThrow()
    })

    it('clear 在存储被禁时不抛错', () => {
      vi.spyOn(Object.getPrototypeOf(window.localStorage), 'removeItem').mockImplementation(() => {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      })

      expect(() => local.clear()).not.toThrow()
    })
  })

  describe('watch 监听', () => {
    const cleanups: Array<() => void> = []
    afterEach(() => {
      for (const unwatch of cleanups.splice(0)) unwatch()
    })

    const watchTracked = <T>(key: string, cb: (next: T | null, prev: T | null) => void) => {
      const unwatch = local.watch<T>(key, cb)
      cleanups.push(unwatch)
      return unwatch
    }

    const dispatchStorage = (key: string, newValue: unknown, oldValue?: unknown, storageArea?: Storage | null) => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: `${NS}:${key}`,
          newValue: typeof newValue === 'string' ? newValue : JSON.stringify(newValue),
          oldValue: typeof oldValue === 'string' ? oldValue : oldValue === undefined ? null : JSON.stringify(oldValue),
          ...(storageArea !== undefined ? { storageArea } : {})
        })
      )
    }

    it('把 storage 事件解包成本库的值变化传给回调', () => {
      const callback = vi.fn<(newValue: unknown, oldValue: unknown) => void>()
      const unwatch = watchTracked('msg', callback)

      dispatchStorage('msg', pkg('new'), pkg('old'))
      expect(callback).toHaveBeenCalledWith('new', 'old')

      unwatch()
      dispatchStorage('msg', pkg('again'), pkg('new'))
      expect(callback).toHaveBeenCalledTimes(1)
    })

    it('过期的新旧值都归一为 null', () => {
      const callback = vi.fn<(newValue: unknown, oldValue: unknown) => void>()
      watchTracked('expired', callback)

      dispatchStorage('expired', pkg('stale', -1000), pkg('older', -1000))
      expect(callback).toHaveBeenCalledWith(null, null)
    })

    it('忽略不匹配 key 的事件与 key === null 的清空事件', () => {
      const callback = vi.fn<(newValue: unknown, oldValue: unknown) => void>()
      watchTracked('target', callback)

      dispatchStorage('other', pkg('x'))
      window.dispatchEvent(new StorageEvent('storage', { key: null, storageArea: window.localStorage }))

      expect(callback).not.toHaveBeenCalled()
    })

    it('忽略来自不同 storageArea 的串扰事件（如 sessionStorage 不触发 local.watch）', () => {
      const callback = vi.fn<(newValue: unknown, oldValue: unknown) => void>()
      watchTracked('cross', callback)

      dispatchStorage('cross', pkg('from-session'), undefined, window.sessionStorage)
      expect(callback).not.toHaveBeenCalled()

      dispatchStorage('cross', pkg('from-local'), undefined, window.localStorage)
      expect(callback).toHaveBeenCalledWith('from-local', null)
    })

    it('删除事件（newValue 为 null）解包成 null 而非字符串 "null"', () => {
      const callback = vi.fn<(newValue: unknown, oldValue: unknown) => void>()
      watchTracked('removed', callback)

      window.dispatchEvent(
        new StorageEvent('storage', {
          key: `${NS}:removed`,
          newValue: null,
          oldValue: JSON.stringify(pkg('gone'))
        })
      )

      expect(callback).toHaveBeenCalledWith(null, 'gone')
    })
  })
})
