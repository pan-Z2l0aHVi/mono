import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vite-plus/test'

import { definePlugin, type Plugin, type PluginMade } from '../core'

describe('definePlugin 测试', () => {
  const localStorageMock = (() => {
    let store: Record<string, string> = {}
    return {
      getItem: (key: string) => store[key] ?? null,
      setItem: (key: string, value: string) => {
        store[key] = value.toString()
      },
      removeItem: (key: string) => {
        delete store[key]
      },
      clear: () => {
        store = {}
      }
    }
  })()
  beforeEach(() => {
    vi.stubGlobal('localStorage', localStorageMock)
    localStorage.clear()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  describe('make', () => {
    it('把工厂函数的返回值原样暴露为实例方法', () => {
      const tracker = definePlugin(() => ({ track: (event: string) => `tracked:${event}` })).make()

      // 插件实例就是消费面：所有 wrapper 插件都靠 make() 拿到可调用的成员
      expect(tracker.track('evt')).toBe('tracked:evt')
    })
  })

  describe('key 冲突的优先级（运行时语义，wrapper 插件依赖它）', () => {
    it('后 use 的插件在同名 key 上覆盖前者（last-wins）', () => {
      const base = definePlugin(() => ({
        who: 'base',
        send: (data: string) => `base:${data}`
      }))
      const wrapper = definePlugin(() => ({
        send: (data: string) => `wrapped:${data}`
      }))

      // batch-track 等 wrapper 插件依赖这一行为：自己的 track/flush 覆盖 core 的。
      // 写错会静默变成「核心方法被空插件顶掉」，上报整体失效。
      const composed = base.use(wrapper).make()
      expect(composed.send('x')).toBe('wrapped:x')
      // 未被覆盖的成员仍从 base 取到
      expect(composed.who).toBe('base')

      // 覆盖关系跟随 use 顺序，不是固定某一方优先
      const reversed = wrapper.use(base).make()
      expect(reversed.send('x')).toBe('base:x')
    })

    it('make() 显式 ctx 与插件成员同名时，插件成员覆盖 ctx', () => {
      const plugin = definePlugin(() => ({ a: 2 }))
      expect(plugin.make({ a: 1 }).a).toBe(2)
    })
  })

  describe('use', () => {
    const defineStore = (initial: Record<string, number>) =>
      definePlugin(() => {
        let store: Record<string, number> = initial
        return {
          setStore(newStore: Record<string, number>) {
            store = newStore
          },
          get(key: string) {
            return store[key]
          },
          set(key: string, val: number) {
            store[key] = val
          }
        }
      })

    const defineLogger = () =>
      definePlugin((ctx: PluginMade<typeof defineStore>) => ({
        set: (key: string, val: number) => {
          ctx.set(key, val)
          console.log(`set ${key} = ${val}.`)
        }
      }))

    const definePersist = (persitKey = 'persit-store') =>
      definePlugin((ctx: PluginMade<typeof defineStore>) => {
        const cache = localStorage.getItem(persitKey)
        if (cache) ctx.setStore(JSON.parse(cache))
        return {
          setStore(newStore: Record<string, number>) {
            ctx.setStore(newStore)
            localStorage.setItem(persitKey, JSON.stringify(newStore))
          },
          set(key: string, val: number) {
            ctx.set(key, val)
            const cache: Record<string, number> = JSON.parse(localStorage.getItem(persitKey) ?? '{}')
            cache[key] = val
            localStorage.setItem(persitKey, JSON.stringify(cache))
          }
        }
      })

    it('组合后写入穿透到 base，同时经过中间插件', () => {
      const logSpy = vi.spyOn(console, 'log')

      const store = defineStore({ a: 1, b: 2 }).use(defineLogger()).use(definePersist()).make()

      expect(store.get('a')).toBe(1)

      // 调用链 Persist.set → Logger.set → Store.set：最外层插件必须能调用到 base 的能力
      store.set('a', 100)

      expect(store.get('a')).toBe(100)
      expect(logSpy).toHaveBeenCalledWith('set a = 100.')
      expect(JSON.parse(localStorage.getItem('persit-store') || '{}').a).toBe(100)
    })

    it('组合时从持久化恢复数据，覆盖 base 的初始值', () => {
      localStorage.setItem('persit-store', JSON.stringify({ a: 999 }))

      const store = defineStore({ a: 1 }).use(definePersist()).make()

      // 恢复发生在工厂函数执行期：漏掉这一步会让用户每次刷新都丢掉上次的状态
      expect(store.get('a')).toBe(999)
    })
  })

  describe('类型约束', () => {
    it('依赖已被前置插件满足时，make() 不再要求外部传参', () => {
      const base = definePlugin(() => ({ a: 1 }))
      const consumer = definePlugin((ctx: { a: number }) => ({ doubled: ctx.a * 2 }))

      const made = base.use(consumer).make()
      expect(made).toEqual({ a: 1, doubled: 2 })
      expectTypeOf(made.a).toEqualTypeOf<number>()
      expectTypeOf(made.doubled).toEqualTypeOf<number>()
    })

    it('未满足依赖时，make() 要求传入 ctx；可选依赖或无依赖时可省略', () => {
      const needsA = definePlugin((ctx: { a: number }) => ({ doubled: ctx.a * 2 }))
      const optionalA = definePlugin((ctx: { a?: number }) => ({ value: ctx.a ?? 0 }))
      const noDeps = definePlugin(() => ({ ok: true }))

      const checkMissingCtx = () => {
        // @ts-expect-error 缺少必需依赖 { a: number }
        return needsA.make()
      }
      expect(typeof checkMissingCtx).toBe('function')

      expect(needsA.make({ a: 3 })).toEqual({ a: 3, doubled: 6 })
      expect(optionalA.make()).toEqual({ value: 0 })
      expect(optionalA.make({ a: 4 })).toEqual({ a: 4, value: 4 })
      expect(noDeps.make()).toEqual({ ok: true })
    })

    it('last-wins 覆盖在 .use()、make() 与 PluginMade<T> 上保持一致', () => {
      const base = definePlugin(() => ({ id: 'a', value: 1 }))
      const override = definePlugin(() => ({ value: 'one' }))

      const composed = base.use(override)
      const instance = composed.make()
      expectTypeOf(instance.value).toEqualTypeOf<string>()
      expectTypeOf(instance.id).toEqualTypeOf<string>()
      expectTypeOf<PluginMade<typeof composed>['value']>().toEqualTypeOf<string>()

      const fromMake = override.make({ value: 123, extra: true })
      expectTypeOf(fromMake.value).toEqualTypeOf<string>()
      expectTypeOf(fromMake.extra).toEqualTypeOf<boolean>()
      expect(fromMake).toEqual({ value: 'one', extra: true })
    })

    it('前置提供与后置依赖类型冲突，或前后外部依赖冲突时在 .use() 报错', () => {
      const providesNumber = definePlugin(() => ({ a: 1 }))
      const expectsString = definePlugin((ctx: { a: string }) => ({ len: ctx.a.length }))

      const checkProvideConflict = () => {
        // @ts-expect-error C['a'] (number) 不满足 E['a'] (string)
        return providesNumber.use(expectsString)
      }

      const needsNum = definePlugin((ctx: { x: number }) => ({ n: ctx.x }))
      const needsStr = definePlugin((ctx: { x: string }) => ({ s: ctx.x }))

      const checkDepsConflict = () => {
        // @ts-expect-error D['x'] (number) 与 E['x'] (string) 互斥
        return needsNum.use(needsStr)
      }

      expect(typeof checkProvideConflict).toBe('function')
      expect(typeof checkDepsConflict).toBe('function')
    })

    it('索引签名不会把 Omit 折叠成空对象，且兼容通用 Plugin<object, Ctx> 约束', () => {
      const dictProvider = definePlugin((): Record<string, number> => ({ a: 1 }))
      const needsKeys = definePlugin((ctx: { a: number; b: number }) => ({ sum: ctx.a + ctx.b }))

      const composed = dictProvider.use(needsKeys)
      const checkStillNeedsKeys = () => {
        // @ts-expect-error dictProvider 含索引签名，不能免除 needsKeys 的具名依赖
        return composed.make()
      }
      expect(typeof checkStillNeedsKeys).toBe('function')

      const made = composed.make({ a: 2, b: 3 })
      expect(made.sum).toBe(4)

      const acceptGeneric = <Ctx extends object>(p: Plugin<object, Ctx>, ctx: Ctx) => p.make(ctx)
      expect(acceptGeneric(needsKeys, { a: 2, b: 3 })).toEqual({ a: 2, b: 3, sum: 5 })
    })
  })
})
