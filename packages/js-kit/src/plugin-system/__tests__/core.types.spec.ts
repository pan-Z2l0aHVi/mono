import { describe, expectTypeOf, it } from 'vite-plus/test'

import { definePlugin, type Plugin, type PluginMade } from '../core'
import { type BatchQueueController, type BatchVoidQueueController, defineBatchQueue } from '../plugins/batch-queue'
import { type BatchEmitterController, defineBatchEmitter } from '../plugins/batching-emitter'

describe('plugin-system 类型收窄与健全性回归测试', () => {
  it('make() 保留回调上下文类型推导，且必填依赖不可省略', () => {
    const plugin = definePlugin<{ out: string }, { onEvent: (value: number) => void }>(ctx => {
      ctx.onEvent(1)
      return { out: 'ok' }
    })

    const run = () => {
      // @ts-expect-error 缺少必填依赖 onEvent
      plugin.make()
      return plugin.make({
        onEvent: value => {
          expectTypeOf(value).toEqualTypeOf<number>()
          value.toFixed()
        }
      })
    }

    expectTypeOf(run).returns.toMatchTypeOf<{ out: string; onEvent: (value: number) => void }>()
  })

  it('可选覆写保留基础字段值类型联合，不丢弃上游类型', () => {
    const base = definePlugin<{ k: number; keep: boolean }, object>(() => ({ k: 1, keep: true }))
    const optionalOverride = definePlugin<{ k?: string }, object>(() => ({}))

    const composed = base.use(optionalOverride).make()
    expectTypeOf(composed.k).toEqualTypeOf<number | string | undefined>()
    expectTypeOf(composed.keep).toEqualTypeOf<boolean>()
  })

  it('索引签名与交叉重叠模板字面量索引键保留并准确展宽，不坍缩为 never', () => {
    const dict = definePlugin<Record<string, number>, object>(() => ({ foo: 1 }))
    const lit = definePlugin<{ a: string }, object>(() => ({ a: 'ok' }))
    const dictMerged = dict.use(lit).make()
    expectTypeOf(dictMerged.a).toEqualTypeOf<string>()
    expectTypeOf(dictMerged['bar']).toEqualTypeOf<number | string | undefined>()

    const prefix = definePlugin<{ [k: `a_${string}`]: number }, object>(() => ({ a_x: 1 }))
    const suffix = definePlugin<{ [k: `${string}_b`]: string }, object>(() => ({ x_b: 's' }))
    const overlap = prefix.use(suffix).make()
    expectTypeOf(overlap['a_b']).toEqualTypeOf<number | string | undefined>()
  })

  it('上游可选键不满足下游必填键，且不会从剩余依赖中误扣', () => {
    const optionalProvider = definePlugin<{ token?: string }, object>(() => ({}))
    const strictConsumer = definePlugin<{ ok: boolean }, { token: string }>(ctx => ({ ok: ctx.token.length > 0 }))

    const check = () => {
      // @ts-expect-error 可选 token?: string 不满足必填 token: string
      return optionalProvider.use(strictConsumer)
    }
    expectTypeOf(check).toBeFunction()
  })

  it('联合外部依赖 D 全部分支均与 E 冲突时在 .use() 拦截，存在兼容分支时放行', () => {
    const unionDepPlugin = definePlugin<{ a: number }, { x: number } | { y: number }>(() => ({ a: 1 }))
    const allConflict = definePlugin<{ b: number }, { x: string; y: string }>(() => ({ b: 2 }))
    const partialCompatible = definePlugin<{ b: number }, { x: string }>(() => ({ b: 2 }))

    const checkAllConflict = () => {
      // @ts-expect-error D 的所有分支分别与 E 在 x/y 冲突
      return unionDepPlugin.use(allConflict)
    }
    expectTypeOf(checkAllConflict).toBeFunction()

    const allowed = unionDepPlugin.use(partialCompatible)
    expectTypeOf(allowed).toMatchTypeOf<
      Plugin<{ a: number; b: number }, ({ x: number } | { y: number }) & { x: string }>
    >()
  })

  it('Plugin<C, D> 在依赖 D 上严格逆变，禁止向更宽依赖不安全向上转型', () => {
    const strictDep = definePlugin<{ a: number }, { required: string }>(() => ({ a: 1 }))
    // @ts-expect-error 不能将依赖 { required: string } 的插件宽化为无依赖插件
    const widened: Plugin<{ a: number }, object> = strictDep
    expectTypeOf(widened).toMatchTypeOf<Plugin<{ a: number }, object>>()
  })

  it('PluginMade<T> 与 defineBatchEmitter<S> 返回类型精确收窄', () => {
    const override = definePlugin<{ x: string }, { x: number; keep: boolean }>(ctx => ({ x: String(ctx.x) }))
    expectTypeOf<PluginMade<typeof override>>().toEqualTypeOf<{ x: string; keep: boolean }>()

    const emitter = defineBatchEmitter<number>({
      onFlushed: async queue => {
        expectTypeOf(queue).toEqualTypeOf<number[]>()
      }
    })
    expectTypeOf(emitter).toEqualTypeOf<Plugin<BatchEmitterController<number>, object>>()
  })

  it('defineBatchQueue 的 result/void 重载精确收窄 controller 与 enqueue 返回类型', () => {
    const resultQueue = defineBatchQueue<number, string>({
      mode: 'result',
      onBatch: items => {
        expectTypeOf(items).toEqualTypeOf<readonly number[]>()
        return items.map(item => String(item))
      }
    })
    expectTypeOf(resultQueue).toEqualTypeOf<Plugin<BatchQueueController<number, string>, object>>()

    const voidQueue = defineBatchQueue<number>({
      mode: 'void',
      onBatch: items => {
        expectTypeOf(items).toEqualTypeOf<readonly number[]>()
      }
    })
    expectTypeOf(voidQueue).toEqualTypeOf<Plugin<BatchVoidQueueController<number>, object>>()

    const resultInstance = resultQueue.make()
    expectTypeOf(resultInstance.enqueue(1)).toEqualTypeOf<Promise<string>>()
    expectTypeOf(resultInstance.enqueue(1, { schedule: { mode: 'delay', ms: 10 } })).toEqualTypeOf<Promise<string>>()

    const voidInstance = voidQueue.make()
    expectTypeOf(voidInstance.enqueue(1)).toEqualTypeOf<void>()
    expectTypeOf(voidInstance.flush()).toEqualTypeOf<Promise<void>>()
  })

  it('defineBatchQueue 可在无显式泛型时从 options 推导类型', () => {
    const inferredResult = defineBatchQueue({
      mode: 'result',
      onBatch: (items: readonly string[]) => items.map(item => item.length)
    })
    expectTypeOf(inferredResult).toEqualTypeOf<Plugin<BatchQueueController<string, number>, object>>()

    const inferredVoid = defineBatchQueue({
      mode: 'void',
      onBatch: (_items: readonly string[]) => {}
    })
    expectTypeOf(inferredVoid).toEqualTypeOf<Plugin<BatchVoidQueueController<string>, object>>()
  })
})
