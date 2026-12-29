import {
  MutationCache,
  QueryCache,
  QueryClient,
  type DefaultOptions,
  type Mutation,
  type Query,
  type QueryClientConfig
} from '@tanstack/query-core'

import {
  DEFAULT_MAX_RETRY_AFTER_MS,
  isAbortHttpError,
  isAppHttpError,
  isHttpStatusError,
  isNativeAbortError
} from '../errors'

export const DEFAULT_QUERY_STALE_TIME_MS = 30_000
export const DEFAULT_QUERY_GC_TIME_MS = 5 * 60_000
export const DEFAULT_QUERY_MAX_RETRIES = 2

export interface AppQueryMeta extends Record<string, unknown> {
  silentError?: boolean
  errorMessage?: string
}

export interface AppMutationMeta extends Record<string, unknown> {
  silentError?: boolean
  successMessage?: string
  errorMessage?: string
}

export interface CreateAppQueryClientOptions {
  /** Maximum retry count for retryable HTTP errors (network, timeout, 408, 429, 5xx). Default: 2. */
  maxRetries?: number
  /** Upper bound (ms) for exponential backoff and `Retry-After` delays. Default: 30_000. */
  maxRetryDelayMs?: number
  /** Overrides merged onto `defaultOptions.queries`. */
  queries?: DefaultOptions['queries']
  /** Overrides merged onto `defaultOptions.mutations`. */
  mutations?: DefaultOptions['mutations']
  /** Global observer invoked for non-aborted, non-silent query failures. */
  onQueryError?: (error: Error, query: Query<unknown, unknown, unknown>) => void
  /** Global observer invoked for non-aborted, non-silent mutation failures. */
  onMutationError?: (
    error: Error,
    variables: unknown,
    onMutateResult: unknown,
    mutation: Mutation<unknown, unknown, unknown, unknown>
  ) => void
}

function isSilentMeta(meta: Record<string, unknown> | undefined): boolean {
  return meta?.silentError === true
}

/**
 * Whitelist retry predicate for HTTP queries:
 * - Only retries `AppHttpError` with `network`, `timeout`, or HTTP `408` / `429` / `5xx`.
 * - Never retries `abort` (including native `AbortError`), `schema`, other `4xx`, or non-HTTP errors (e.g. Wails RPC).
 */
export function shouldRetryHttpQuery(
  failureCount: number,
  error: unknown,
  maxRetries = DEFAULT_QUERY_MAX_RETRIES
): boolean {
  if (failureCount >= maxRetries) return false
  if (isAbortHttpError(error) || isNativeAbortError(error)) return false
  if (!isAppHttpError(error)) return false

  switch (error.kind) {
    case 'network':
    case 'timeout':
      return true
    case 'http':
      return error.status === 408 || error.status === 429 || (error.status !== undefined && error.status >= 500)
    case 'abort':
    case 'schema':
      return false
  }
}

export function calculateHttpRetryDelay(
  attemptIndex: number,
  error: unknown,
  maxRetryDelayMs = DEFAULT_MAX_RETRY_AFTER_MS
): number {
  if (isHttpStatusError(error) && error.retryAfterMs !== undefined) {
    return Math.min(Math.max(0, error.retryAfterMs), maxRetryDelayMs)
  }
  return Math.min(1000 * 2 ** attemptIndex, maxRetryDelayMs)
}

/**
 * Builds a framework-agnostic `QueryClientConfig` that can be passed directly into
 * `@tanstack/query-core`, `@tanstack/vue-query`, or `@tanstack/react-query` `new QueryClient(config)`.
 */
export function createAppQueryClientConfig(options: CreateAppQueryClientOptions = {}): QueryClientConfig {
  const maxRetries = options.maxRetries ?? DEFAULT_QUERY_MAX_RETRIES
  const maxRetryDelayMs = options.maxRetryDelayMs ?? DEFAULT_MAX_RETRY_AFTER_MS

  const queryCache = new QueryCache({
    onError: (error, query) => {
      if (isAbortHttpError(error) || isNativeAbortError(error)) return
      if (isSilentMeta(query.meta)) return
      options.onQueryError?.(error, query)
    }
  })

  const mutationCache = new MutationCache({
    onError: (error, variables, onMutateResult, mutation) => {
      if (isAbortHttpError(error) || isNativeAbortError(error)) return
      if (isSilentMeta(mutation.meta)) return
      options.onMutationError?.(error, variables, onMutateResult, mutation)
    }
  })

  return {
    queryCache,
    mutationCache,
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_QUERY_STALE_TIME_MS,
        gcTime: DEFAULT_QUERY_GC_TIME_MS,
        retry: (failureCount, error) => shouldRetryHttpQuery(failureCount, error, maxRetries),
        retryDelay: (attemptIndex, error) => calculateHttpRetryDelay(attemptIndex, error, maxRetryDelayMs),
        ...options.queries
      },
      mutations: {
        retry: false,
        ...options.mutations
      }
    }
  }
}

/**
 * Creates a Vanilla `@tanstack/query-core` `QueryClient` with app defaults.
 * For Vue (`@tanstack/vue-query`), pass `createAppQueryClientConfig(...)` to Vue's `QueryClient` constructor.
 */
export function createAppQueryClient(options: CreateAppQueryClientOptions = {}): QueryClient {
  return new QueryClient(createAppQueryClientConfig(options))
}
