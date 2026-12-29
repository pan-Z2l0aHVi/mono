import type { MutationOptions, QueryKey } from '@tanstack/query-core'

import type { AppHttpError } from '../errors'

export interface OptimisticSnapshot<TData> {
  previous: TData | undefined
}

export interface CreateOptimisticMutationHandlersConfig<TData, TVariables, TQueryKey extends QueryKey> {
  /**
   * Resolves the plain-value `QueryKey` to update optimistically (do not pass Vue `Ref` objects).
   */
  getQueryKey: (variables: TVariables) => TQueryKey
  /**
   * Pure immutable updater producing the next cache value from the previous snapshot.
   */
  applyOptimistic: (previous: TData | undefined, variables: TVariables) => TData
  /** Whether to invalidate the query in `onSettled`. Default: `true`. */
  invalidateOnSettled?: boolean
}

/**
 * Creates closure-free optimistic update handlers (`onMutate`, `onError`, `onSettled`)
 * using TanStack Query v5.89+ `MutationFunctionContext.client` — safe across multiple
 * QueryClient instances, tests, and frameworks without external singletons.
 * Note: for overlapping concurrent mutations targeting the same query key, keep
 * `invalidateOnSettled: true` (the default) because snapshot rollback on failure restores
 * the earlier mutation's `previous` snapshot until the settled invalidation refetches.
 */
export function createOptimisticMutationHandlers<
  TData,
  TVariables,
  TQueryKey extends QueryKey,
  TError = AppHttpError,
  TMutationData = unknown
>(
  config: CreateOptimisticMutationHandlersConfig<TData, TVariables, TQueryKey>
): Pick<
  MutationOptions<TMutationData, TError, TVariables, OptimisticSnapshot<TData>>,
  'onMutate' | 'onError' | 'onSettled'
> {
  const invalidateOnSettled = config.invalidateOnSettled ?? true

  return {
    onMutate: async (variables, context) => {
      const queryKey = config.getQueryKey(variables)
      await context.client.cancelQueries({ queryKey })
      const previous = context.client.getQueryData<TData>(queryKey)
      context.client.setQueryData<TData>(queryKey, old => config.applyOptimistic(old, variables))
      return { previous }
    },
    onError: (_error, variables, onMutateResult, context) => {
      if (onMutateResult === undefined) return
      const queryKey = config.getQueryKey(variables)
      context.client.setQueryData<TData | undefined>(queryKey, onMutateResult.previous)
    },
    onSettled: async (_data, _error, variables, _onMutateResult, context) => {
      if (!invalidateOnSettled) return
      const queryKey = config.getQueryKey(variables)
      await context.client.invalidateQueries({ queryKey })
    }
  }
}
