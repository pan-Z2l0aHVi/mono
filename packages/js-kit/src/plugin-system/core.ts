type HasIndexSignature<T> = string extends keyof T
  ? true
  : number extends keyof T
    ? true
    : symbol extends keyof T
      ? true
      : false

type Overwrite<Base extends object, Override extends object> =
  HasIndexSignature<Override> extends true ? Base & Override : Omit<Base, keyof Override> & Override

type SubtractProvided<Required extends object, Provided extends object> =
  HasIndexSignature<Provided> extends true ? Required : Omit<Required, keyof Provided>

type IncompatibleKeys<Left extends object, Right extends object> = {
  [K in keyof Left & keyof Right]: Left[K] extends Right[K] ? never : K
}[keyof Left & keyof Right]

type MutuallyIncompatibleKeys<Left extends object, Right extends object> = {
  [K in keyof Left & keyof Right]: [Left[K]] extends [never]
    ? never
    : [Right[K]] extends [never]
      ? never
      : [Left[K] & Right[K]] extends [never]
        ? K
        : never
}[keyof Left & keyof Right]

type CheckUseCompatibility<C extends object, D extends object, U extends object, E extends object> = [
  IncompatibleKeys<C, E>
] extends [never]
  ? [MutuallyIncompatibleKeys<D, SubtractProvided<E, C>>] extends [never]
    ? Plugin<U, E>
    : never
  : never

type MakeArgs<D extends object, T extends D> = Record<never, never> extends D ? [ctx?: T] : [ctx: T]

export interface Plugin<C extends object, D extends object> {
  use<U extends object, E extends object>(
    plugin: CheckUseCompatibility<C, D, U, E>
  ): Plugin<Overwrite<C, U>, D & SubtractProvided<E, C>>
  make<T extends D = D>(...args: MakeArgs<D, T>): Overwrite<T, C>
}

export function definePlugin<C extends object, D extends object>(setup: (ctx: D) => C): Plugin<C, D> {
  function use<U extends object, E extends object>(
    plugin: CheckUseCompatibility<C, D, U, E>
  ): Plugin<Overwrite<C, U>, D & SubtractProvided<E, C>> {
    return definePlugin<Overwrite<C, U>, D & SubtractProvided<E, C>>(ctx => {
      return (plugin as Plugin<U, E>).make({
        ...ctx,
        ...setup(ctx as unknown as D)
      } as unknown as E) as unknown as Overwrite<C, U>
    })
  }

  function make<T extends D = D>(...args: MakeArgs<D, T>): Overwrite<T, C> {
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
  ? Overwrite<D, C>
  : T extends Plugin<infer C, infer D>
    ? Overwrite<D, C>
    : never
