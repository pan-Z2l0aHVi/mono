import type { DataTag, FetchQueryOptions, MutationOptions, QueryKey } from '@tanstack/query-core'

import type { AppHttpError } from '../errors'

export type TaggedQueryOptions<
  TQueryFnData = unknown,
  TError = AppHttpError,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey
> = FetchQueryOptions<TQueryFnData, TError, TData, TQueryKey> & {
  queryKey: DataTag<TQueryKey, TData, TError>
}

/**
 * Framework-agnostic query options factory that preserves `DataTag<TQueryKey, TData, TError>`
 * so `queryClient.getQueryData(opts.queryKey)` and `setQueryData` stay strongly typed across
 * Vanilla, React, and Vue consumers.
 */
export function defineQueryOptions<
  TQueryFnData = unknown,
  TError = AppHttpError,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey
>(
  options: FetchQueryOptions<TQueryFnData, TError, TData, TQueryKey> & { queryKey: TQueryKey }
): TaggedQueryOptions<TQueryFnData, TError, TData, TQueryKey> {
  return options as TaggedQueryOptions<TQueryFnData, TError, TData, TQueryKey>
}

/**
 * Framework-agnostic mutation options factory defaulting `TError` to `AppHttpError`.
 */
export function defineMutationOptions<
  TData = unknown,
  TError = AppHttpError,
  TVariables = void,
  TOnMutateResult = unknown
>(
  options: MutationOptions<TData, TError, TVariables, TOnMutateResult>
): MutationOptions<TData, TError, TVariables, TOnMutateResult> {
  return options
}
