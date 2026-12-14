import type { Plugin } from '../core'

type IsAny<T> = 0 extends 1 & T ? true : false

type BuiltinOpaque =
  | EventTarget
  | Date
  | RegExp
  | Error
  | URL
  | URLSearchParams
  | Headers
  | Request
  | Response
  | Blob
  | AbortController
  | AbortSignal
  | ReadonlyMap<unknown, unknown>
  | ReadonlySet<unknown>
  | WeakMap<object, unknown>
  | WeakSet<object>
  | PromiseLike<unknown>
  | ArrayBufferView
  | ArrayBuffer

type OpaqueType = ((...args: never[]) => unknown) | (abstract new (...args: never[]) => unknown) | BuiltinOpaque

type KnownKeys<T> = keyof {
  [K in keyof T as Record<never, never> extends Record<K, 1> ? never : K]: 1
}

type PatternKeys<T> = Exclude<keyof T, KnownKeys<T>>

type HasPatternKeys<T> = [PatternKeys<T>] extends [never] ? false : true

type RequiredKnownKeys<T extends object> = {
  [K in KnownKeys<T>]-?: Record<never, never> extends Pick<T, K> ? never : K
}[KnownKeys<T>]

type OptionalKnownKeys<T extends object> = Exclude<KnownKeys<T>, RequiredKnownKeys<T>>

type PatternValueForKey<T extends object, K extends PropertyKey> = {
  [P in PatternKeys<T>]-?: K extends P ? T[P] : never
}[PatternKeys<T>]

type ValuesMatchingPattern<T extends object, P extends PropertyKey> =
  | { [K in KnownKeys<T>]-?: K extends P ? T[K] : never }[KnownKeys<T>]
  | { [Q in PatternKeys<T>]-?: [Q & P] extends [never] ? never : T[Q] }[PatternKeys<T>]

type WidenedPatterns<Base extends object, Override extends object> = [
  PatternKeys<Base> | PatternKeys<Override>
] extends [never]
  ? unknown
  : {
      [P in PatternKeys<Base> | PatternKeys<Override>]:
        | ValuesMatchingPattern<Base, P>
        | ValuesMatchingPattern<Override, P>
    }

export type Prettify<T> = HasPatternKeys<T> extends true ? T : T extends OpaqueType ? T : { [K in keyof T]: T[K] } & {}

type OverwriteSlow<Base extends object, Override extends object> = {
  [
    K in keyof Base as K extends KnownKeys<Base> ? (K extends KnownKeys<Override> ? never : K) : never
  ]: HasPatternKeys<Override> extends true ? Base[K] | PatternValueForKey<Override, K> : Base[K]
} & {
  [
    K in keyof Base as K extends OptionalKnownKeys<Override> & RequiredKnownKeys<Base> ? K : never
  ]: K extends keyof Override ? Base[K] | Override[K] : Base[K]
} & {
  [
    K in keyof Base as K extends OptionalKnownKeys<Override> & OptionalKnownKeys<Base> ? K : never
  ]?: K extends keyof Override ? Base[K] | Override[K] : Base[K]
} & Pick<Override, RequiredKnownKeys<Override>> & {
    [
      K in keyof Override as K extends Exclude<OptionalKnownKeys<Override>, KnownKeys<Base>> ? K : never
    ]?: HasPatternKeys<Base> extends true ? Override[K] | PatternValueForKey<Base, K> : Override[K]
  } & WidenedPatterns<Base, Override>

type OverwriteSingle<Base extends object, Override extends object> =
  IsAny<Base> extends true
    ? Base
    : IsAny<Override> extends true
      ? Override
      : [PatternKeys<Base> | PatternKeys<Override> | OptionalKnownKeys<Override>] extends [never]
        ? Omit<Base, keyof Override> & Override
        : OverwriteSlow<Base, Override>

export type Overwrite<Base extends object, Override extends object> = Base extends object
  ? Override extends object
    ? OverwriteSingle<Base, Override>
    : never
  : never

type SubtractProvided<Required extends object, Provided extends object> = Required extends object
  ? Omit<Required, RequiredKnownKeys<Provided>>
  : never

type IsEmptyObject<T> = [T] extends [never]
  ? false
  : [T extends unknown ? ([keyof T] extends [never] ? true : false) : never] extends [true]
    ? true
    : false

export type MergeDeps<A extends object, B extends object> =
  IsEmptyObject<A> extends true ? (IsEmptyObject<B> extends true ? A : B) : IsEmptyObject<B> extends true ? A : A & B

// Note: 逐键检查不校验判别联合依赖 E 的跨键关联约束（已知边界，保持部分依赖可由外部 make() 补齐）
type IncompatibleKeys<Left extends object, Right extends object> = Left extends object
  ? {
      [K in keyof Left & keyof Right]: Left[K] extends Right[K] ? never : K
    }[keyof Left & keyof Right]
  : never

type IncompatibleKeysAllBranches<Left extends object, Right extends object> = Right extends object
  ? IncompatibleKeys<Left, Right>
  : never

type CompatibleDepBranches<C extends object, E extends object> = E extends object
  ? [IncompatibleKeys<C, E>] extends [never]
    ? E
    : never
  : never

export type RemainingDeps<C extends object, E extends object> = SubtractProvided<CompatibleDepBranches<C, E>, C>

type PrevDepth = [never, 0]

// Note:
// - 仅做 1 层对象/数组浅递归，避免 HTMLElement 等宿主类型触发 TS2589；更深层非判别式对象互斥由 .make() 兜底
// - 不对原始类型 vs 纯对象做互斥启发式拦截，避免误杀 branded type（如 string & { readonly __brand: 'id' }）
// - 将 string[] 与 number[] 判为互斥是刻意排除空数组 [] 的务实策略
type IsDisjointSingle<A, B, Depth extends number> = [A] extends [B]
  ? false
  : [B] extends [A]
    ? false
    : [A & B] extends [never]
      ? true
      : Depth extends 0
        ? false
        : A extends readonly (infer EA)[]
          ? B extends readonly (infer EB)[]
            ? IsDisjoint<EA, EB, PrevDepth[Depth]>
            : false
          : A extends OpaqueType
            ? false
            : B extends OpaqueType
              ? false
              : A extends object
                ? B extends object
                  ? [
                      {
                        [K in KnownKeys<A> & KnownKeys<B>]: IsDisjoint<A[K], B[K], PrevDepth[Depth]> extends true
                          ? K
                          : never
                      }[KnownKeys<A> & KnownKeys<B>]
                    ] extends [never]
                    ? false
                    : true
                  : false
                : false

type IsDisjointDist<A, B, Depth extends number> = A extends unknown
  ? B extends unknown
    ? IsDisjointSingle<A, B, Depth>
    : never
  : never

type IsDisjoint<A, B, Depth extends number = 1> =
  IsAny<A> extends true
    ? false
    : IsAny<B> extends true
      ? false
      : unknown extends A
        ? false
        : unknown extends B
          ? false
          : [A] extends [never]
            ? false
            : [B] extends [never]
              ? false
              : [IsDisjointDist<A, B, Depth>] extends [never]
                ? false
                : [IsDisjointDist<A, B, Depth>] extends [true]
                  ? true
                  : false

type MutuallyIncompatibleKeysSingle<Left extends object, Right extends object> = {
  [K in keyof Left & keyof Right]: IsDisjoint<Left[K], Right[K]> extends true ? K : never
}[keyof Left & keyof Right]

type HasCompatibleExternalBranch<Left extends object, Right extends object> = Left extends object
  ? Right extends object
    ? [MutuallyIncompatibleKeysSingle<Left, Right>] extends [never]
      ? true
      : never
    : never
  : never

type AllMutuallyIncompatibleKeys<Left extends object, Right extends object> = Left extends object
  ? Right extends object
    ? MutuallyIncompatibleKeysSingle<Left, Right>
    : never
  : never

type PluginCompatibilityError<Reason extends string, Keys extends PropertyKey> = {
  readonly __brand: never
  readonly __pluginCompatibilityError: Reason
  readonly __conflictingKeys: Keys
}

export type CheckUseCompatibility<
  C extends object,
  D extends object,
  U extends object,
  E extends object,
  RemE extends object = RemainingDeps<C, E>
> = [CompatibleDepBranches<C, E>] extends [never]
  ? PluginCompatibilityError<
      'Upstream plugin output does not satisfy downstream plugin dependency',
      IncompatibleKeysAllBranches<C, E>
    >
  : [HasCompatibleExternalBranch<D, RemE>] extends [never]
    ? PluginCompatibilityError<
        'External dependency conflict between upstream and downstream plugins',
        AllMutuallyIncompatibleKeys<D, RemE>
      >
    : Plugin<U, E>

export type MakeArgs<T extends object> = Record<never, never> extends T ? [ctx?: T] : [ctx: T]
