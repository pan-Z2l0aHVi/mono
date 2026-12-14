import type { CheckUseCompatibility, MakeArgs, MergeDeps, Overwrite, Prettify, RemainingDeps } from './internal/types'

export interface Plugin<C extends object, D extends object> {
  /** 纯类型逆变锚点，用于锁死依赖类型 D 的逆变性，运行时不存在 */
  readonly '~pluginDeps'?: (ctx: D) => void
  use<U extends object, E extends object>(
    plugin: CheckUseCompatibility<C, D, U, E>
  ): Plugin<Overwrite<C, U>, MergeDeps<D, RemainingDeps<C, E>>>
  make<T extends D = D>(...args: MakeArgs<T>): Overwrite<T, C>
}

export function definePlugin<C extends object, D extends object>(setup: (ctx: D) => C): Plugin<C, D> {
  function use<U extends object, E extends object>(
    plugin: CheckUseCompatibility<C, D, U, E>
  ): Plugin<Overwrite<C, U>, MergeDeps<D, RemainingDeps<C, E>>> {
    return definePlugin<Overwrite<C, U>, MergeDeps<D, RemainingDeps<C, E>>>(ctx => {
      return (plugin as Plugin<U, E>).make({
        ...ctx,
        ...setup(ctx as unknown as D)
      } as unknown as E) as unknown as Overwrite<C, U>
    })
  }

  function make<T extends D = D>(...args: MakeArgs<T>): Overwrite<T, C> {
    const ctx = (args[0] ?? {}) as T
    return {
      ...ctx,
      ...setup(ctx)
    } as unknown as Overwrite<T, C>
  }

  return {
    use,
    make
  }
}

/**
 * 提取插件实例化的类型（`C` 覆盖 `D` 中同名键）
 * T 可以是 Plugin 实例，也可以是返回 Plugin 实例的函数
 */
export type PluginMade<T> = T extends (...args: never[]) => Plugin<infer C, infer D>
  ? Prettify<Overwrite<D, C>>
  : T extends Plugin<infer C, infer D>
    ? Prettify<Overwrite<D, C>>
    : never
