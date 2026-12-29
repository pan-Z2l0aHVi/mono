import {
  experimental_streamedQuery,
  type QueryFunction,
  type QueryFunctionContext,
  type QueryKey
} from '@tanstack/query-core'

import type { AppHttpError } from '../errors'

import { defineQueryOptions, type TaggedQueryOptions } from './options'

export type StreamedRefetchMode = 'append' | 'reset' | 'replace'

export interface CreateStreamedQueryBaseParams<TChunk, TQueryKey extends QueryKey> {
  streamFn: (context: QueryFunctionContext<TQueryKey>) => AsyncIterable<TChunk> | Promise<AsyncIterable<TChunk>>
  refetchMode?: StreamedRefetchMode
}

export interface CreateStreamedQueryArrayParams<
  TChunk,
  TQueryKey extends QueryKey
> extends CreateStreamedQueryBaseParams<TChunk, TQueryKey> {
  reducer?: undefined
  initialValue?: undefined
}

export interface CreateStreamedQueryReducedParams<
  TChunk,
  TData,
  TQueryKey extends QueryKey
> extends CreateStreamedQueryBaseParams<TChunk, TQueryKey> {
  /** Must be a pure function without side effects. */
  reducer: (acc: TData, chunk: TChunk) => TData
  initialValue: TData
}

/**
 * Single-point facade over `@tanstack/query-core`'s `experimental_streamedQuery`
 * so migrating to `streamedQuery` in v6 touches only this file.
 */
export function createStreamedQuery<TChunk = unknown, TQueryKey extends QueryKey = QueryKey>(
  params: CreateStreamedQueryArrayParams<TChunk, TQueryKey>
): QueryFunction<TChunk[], TQueryKey>
export function createStreamedQuery<TChunk = unknown, TData = TChunk[], TQueryKey extends QueryKey = QueryKey>(
  params: CreateStreamedQueryReducedParams<TChunk, TData, TQueryKey>
): QueryFunction<TData, TQueryKey>
export function createStreamedQuery<TChunk = unknown, TData = TChunk[], TQueryKey extends QueryKey = QueryKey>(
  params: CreateStreamedQueryArrayParams<TChunk, TQueryKey> | CreateStreamedQueryReducedParams<TChunk, TData, TQueryKey>
): QueryFunction<TData, TQueryKey> {
  if (params.reducer !== undefined) {
    return experimental_streamedQuery<TChunk, TData, TQueryKey>({
      streamFn: params.streamFn,
      refetchMode: params.refetchMode,
      reducer: params.reducer,
      initialValue: params.initialValue
    })
  }

  return experimental_streamedQuery<TChunk, TChunk[], TQueryKey>({
    streamFn: params.streamFn,
    refetchMode: params.refetchMode
  }) as QueryFunction<TData, TQueryKey>
}

export interface DefineStreamedQueryArrayOptions<
  TChunk,
  TQueryKey extends QueryKey
> extends CreateStreamedQueryArrayParams<TChunk, TQueryKey> {
  queryKey: TQueryKey
  staleTime?: number
  gcTime?: number
}

export interface DefineStreamedQueryReducedOptions<
  TChunk,
  TData,
  TQueryKey extends QueryKey
> extends CreateStreamedQueryReducedParams<TChunk, TData, TQueryKey> {
  queryKey: TQueryKey
  staleTime?: number
  gcTime?: number
}

/**
 * Convenience helper pairing `createStreamedQuery` with `retry: false` (streaming queries
 * should never be automatically retried mid-stream).
 */
export function defineStreamedQueryOptions<TChunk = unknown, TQueryKey extends QueryKey = QueryKey>(
  options: DefineStreamedQueryArrayOptions<TChunk, TQueryKey>
): TaggedQueryOptions<TChunk[], AppHttpError, TChunk[], TQueryKey>
export function defineStreamedQueryOptions<TChunk = unknown, TData = TChunk[], TQueryKey extends QueryKey = QueryKey>(
  options: DefineStreamedQueryReducedOptions<TChunk, TData, TQueryKey>
): TaggedQueryOptions<TData, AppHttpError, TData, TQueryKey>
export function defineStreamedQueryOptions<TChunk = unknown, TData = TChunk[], TQueryKey extends QueryKey = QueryKey>(
  options:
    | DefineStreamedQueryArrayOptions<TChunk, TQueryKey>
    | DefineStreamedQueryReducedOptions<TChunk, TData, TQueryKey>
): TaggedQueryOptions<TData, AppHttpError, TData, TQueryKey> {
  const queryFn =
    options.reducer !== undefined
      ? createStreamedQuery<TChunk, TData, TQueryKey>({
          streamFn: options.streamFn,
          refetchMode: options.refetchMode,
          reducer: options.reducer,
          initialValue: options.initialValue
        })
      : (createStreamedQuery<TChunk, TQueryKey>({
          streamFn: options.streamFn,
          refetchMode: options.refetchMode
        }) as QueryFunction<TData, TQueryKey>)

  return defineQueryOptions<TData, AppHttpError, TData, TQueryKey>({
    queryKey: options.queryKey,
    queryFn,
    retry: false,
    staleTime: options.staleTime,
    gcTime: options.gcTime
  })
}
