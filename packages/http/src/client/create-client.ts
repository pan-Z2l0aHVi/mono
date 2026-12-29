import ky from 'ky'
import type { Hooks, KyInstance, Options } from 'ky'

import { normalizeHttpError } from '../errors'

import { createAuthHooks, type AuthRefreshConfig } from './auth-refresh'

export const DEFAULT_HTTP_TIMEOUT_MS = 15_000
export const DEFAULT_HTTP_TOTAL_TIMEOUT_MS = 30_000

export interface CreateHttpClientOptions extends Omit<Options, 'retry'> {
  /** Native Ky v2 `baseUrl` option (replaces Ky v1 `prefixUrl`). */
  baseUrl?: string | URL
  /** Native Ky v2 `prefix` option (prepended before resolving against `baseUrl`). */
  prefix?: string | URL
  timeout?: number | false
  totalTimeout?: number | false
  auth?: Omit<AuthRefreshConfig, 'allowedOrigin'> & { allowedOrigin?: string }
  /**
   * Explicit retry override. By default, Ky-level retries for normal errors are disabled
   * so TanStack Query remains the single retry orchestrator (preventing double-retry storms).
   */
  retry?: Options['retry']
}

export interface AppHttpClient {
  /**
   * Configured Ky v2 instance.
   * Note: in `ky@2.3.0`, calling `.json()` / `.json(schema)` directly bypasses `beforeError` for
   * `SyntaxError` and `SchemaValidationError`. Wrap those calls with `runNormalizedHttp(...)` or
   * `toHttpResult(...)` to guarantee `AppHttpError` normalization on every failure path.
   */
  readonly ky: KyInstance
  /** Resets internal auth single-flight state when `auth` is configured (e.g. on logout). */
  resetAuthState: () => void
}

function mergeHooks(base: Hooks | undefined, extra: Hooks | undefined): Hooks {
  return {
    init: [...(base?.init ?? []), ...(extra?.init ?? [])],
    beforeRequest: [...(base?.beforeRequest ?? []), ...(extra?.beforeRequest ?? [])],
    beforeRetry: [...(base?.beforeRetry ?? []), ...(extra?.beforeRetry ?? [])],
    afterResponse: [...(base?.afterResponse ?? []), ...(extra?.afterResponse ?? [])],
    beforeError: [...(base?.beforeError ?? []), ...(extra?.beforeError ?? [])]
  }
}

function deriveAllowedOrigin(options: CreateHttpClientOptions): string | undefined {
  if (options.auth?.allowedOrigin) return options.auth.allowedOrigin
  const candidate = options.baseUrl ?? options.prefix
  if (!candidate) return undefined
  try {
    return new URL(candidate).origin
  } catch {
    return undefined
  }
}

export function createHttpClient(options: CreateHttpClientOptions = {}): AppHttpClient {
  const { auth, hooks: userHooks, retry: userRetry, timeout, totalTimeout, ...restOptions } = options

  const authController = auth
    ? createAuthHooks({
        ...auth,
        allowedOrigin: deriveAllowedOrigin(options)
      })
    : undefined

  // Prevent double-retry storms: Ky never auto-retries normal 5xx / network / timeout errors.
  // When auth is enabled, allow exactly 1 retry slot exclusively for forced `ky.retry()` 401 replays.
  const defaultRetry: Options['retry'] = authController
    ? {
        limit: 1,
        methods: [],
        statusCodes: [],
        retryOnTimeout: false,
        shouldRetry: () => false
      }
    : {
        limit: 0
      }

  const normalizeErrorHook: NonNullable<Hooks['beforeError']>[number] = ({ error }) => normalizeHttpError(error)

  const combinedHooks = mergeHooks(
    authController?.hooks,
    mergeHooks(userHooks, {
      beforeError: [normalizeErrorHook]
    })
  )

  const instance = ky.create({
    ...restOptions,
    timeout: timeout ?? DEFAULT_HTTP_TIMEOUT_MS,
    totalTimeout: totalTimeout ?? DEFAULT_HTTP_TOTAL_TIMEOUT_MS,
    retry: userRetry ?? defaultRetry,
    hooks: combinedHooks
  })

  return {
    ky: instance,
    resetAuthState: () => {
      authController?.reset()
    }
  }
}
