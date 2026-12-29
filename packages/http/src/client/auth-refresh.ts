import ky, { isForceRetryError } from 'ky'
import type { AfterResponseHook, BeforeRequestHook, BeforeRetryHook, Hooks } from 'ky'

import { extractAdr0018ErrorEnvelope } from '../errors'

export const AUTH_REFRESH_RETRY_CODE = 'greypan-auth-refresh'

export interface AuthFailureReason {
  status: number
  code?: string
  error?: unknown
}

export interface AuthRefreshConfig {
  getAccessToken: () => string | null | undefined | Promise<string | null | undefined>
  /**
   * Contract: must persist the refreshed token before resolving so subsequent `getAccessToken()`
   * calls observe the new token immediately.
   */
  refreshToken: () => Promise<string | null | undefined>
  onAuthFailed?: (reason: AuthFailureReason) => void | Promise<void>
  /**
   * Controls whether the access token is attached to an outgoing request.
   * Defaults to same-origin matching against `allowedOrigin` (derived from `baseUrl` / `prefix`).
   */
  shouldAttachToken?: (request: Request) => boolean
  /**
   * Controls whether a 401 response should trigger token refresh.
   * Note: Pass streaming upload bodies via `options.body` (not pre-built `Request`) so non-replayable bodies are detected.
   * Defaults to refreshing for `unauthenticated` or absent `error.code`, while skipping
   * `invalid_credentials`, `invalid_refresh_token`, and `token_reused`.
   */
  shouldRefresh?: (context: { response: Response; request: Request; errorCode?: string }) => boolean
  headerName?: string
  tokenScheme?: string
  /** Timeout (ms) protecting the shared single-flight `refreshToken()` from hanging indefinitely. Default: 15_000. */
  refreshTimeoutMs?: number
  /** Expected API origin for default same-origin token protection (auto-populated by `createHttpClient`). */
  allowedOrigin?: string
}

export interface AuthHooksController {
  hooks: Pick<Hooks, 'beforeRequest' | 'afterResponse' | 'beforeRetry'>
  /** Clears cached refresh/failure state on logout or account switch. */
  reset: () => void
}

interface SentAuthMeta {
  token: string
  refreshEpoch: number
  sessionEpoch: number
}

interface RefreshOutcome {
  token: string | undefined
  error?: unknown
}

const TERMINAL_AUTH_ERROR_CODES = new Set(['invalid_refresh_token', 'token_reused'])
const NON_REFRESHABLE_AUTH_ERROR_CODES = new Set(['invalid_credentials'])
const JSON_CONTENT_TYPE_RE = /application\/(?:[^;\s]+\+)?json/i
const DEFAULT_REFRESH_TIMEOUT_MS = 15_000

function tryParseOrigin(value: string | URL | undefined): string | undefined {
  if (!value) return undefined
  try {
    return new URL(value).origin
  } catch {
    return undefined
  }
}

function getRuntimeOrigin(): string | undefined {
  const loc = (globalThis as { location?: { origin?: unknown } }).location
  if (typeof loc?.origin === 'string' && loc.origin !== 'null' && loc.origin.length > 0) {
    return loc.origin
  }
  return undefined
}

function defaultShouldAttachToken(request: Request, allowedOrigin: string | undefined): boolean {
  const targetOrigin = allowedOrigin ?? getRuntimeOrigin()
  if (!targetOrigin) return false
  return tryParseOrigin(request.url) === targetOrigin
}

async function runWithTimeout<T>(fn: () => Promise<T>, timeoutMs: number): Promise<T> {
  if (timeoutMs <= 0 || !Number.isFinite(timeoutMs)) {
    return fn()
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  const workPromise = Promise.resolve().then(fn)
  // Prevent unhandled rejection if timeout settles before workPromise rejects.
  workPromise.catch(() => {})

  try {
    return await Promise.race([
      workPromise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Auth token refresh timed out after ${timeoutMs}ms`))
        }, timeoutMs)
      })
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

async function probeAdr0018ErrorCode(response: Response): Promise<string | undefined> {
  const contentType = response.headers.get('content-type') ?? ''
  if (!JSON_CONTENT_TYPE_RE.test(contentType)) return undefined
  const payload = await response
    .clone()
    .json()
    .catch(() => undefined)
  return extractAdr0018ErrorEnvelope(payload).code
}

export function createAuthHooks(config: AuthRefreshConfig): AuthHooksController {
  const headerName = config.headerName ?? 'Authorization'
  const tokenScheme = config.tokenScheme ?? 'Bearer'
  const refreshTimeoutMs = config.refreshTimeoutMs ?? DEFAULT_REFRESH_TIMEOUT_MS
  const allowedOrigin = tryParseOrigin(config.allowedOrigin)

  let sessionEpoch = 0
  let refreshEpoch = 0
  let notifiedFailedKey: string | undefined
  let inFlightRefresh: { sessionEpoch: number; promise: Promise<RefreshOutcome> } | null = null
  let lastRefresh: { sessionEpoch: number; fromToken: string; toToken: string; epoch: number } | null = null

  // Key per-request metadata on Ky v2's per-request `options.context` object, which survives
  // `request.clone()` and `#withManagedSignal()` across `beforeRequest` -> `afterResponse` -> `beforeRetry`.
  const sentAuthByContext = new WeakMap<object, SentAuthMeta>()
  const pendingRetryTokenByContext = new WeakMap<object, string>()

  const formatHeaderValue = (token: string): string => (tokenScheme ? `${tokenScheme} ${token}` : token)

  const notifyAuthFailedOnce = async (
    targetSessionEpoch: number,
    targetRefreshEpoch: number,
    reason: AuthFailureReason
  ): Promise<void> => {
    if (targetSessionEpoch !== sessionEpoch) return
    const dedupeKey = `${targetSessionEpoch}:${targetRefreshEpoch}`
    if (notifiedFailedKey === dedupeKey) return
    notifiedFailedKey = dedupeKey
    await config.onAuthFailed?.(reason)
  }

  const startOrJoinRefresh = (sentToken: string, targetSessionEpoch: number): Promise<RefreshOutcome> => {
    if (inFlightRefresh && inFlightRefresh.sessionEpoch === targetSessionEpoch) {
      return inFlightRefresh.promise
    }

    const activePromise: Promise<RefreshOutcome> = runWithTimeout(() => config.refreshToken(), refreshTimeoutMs)
      .then(nextToken => {
        if (targetSessionEpoch !== sessionEpoch) {
          return { token: undefined }
        }
        if (typeof nextToken !== 'string' || nextToken.length === 0 || nextToken === sentToken) {
          return { token: undefined }
        }
        refreshEpoch += 1
        notifiedFailedKey = undefined
        lastRefresh = {
          sessionEpoch: targetSessionEpoch,
          fromToken: sentToken,
          toToken: nextToken,
          epoch: refreshEpoch
        }
        return { token: nextToken }
      })
      .catch((error: unknown) => ({ token: undefined, error }))
      .finally(() => {
        if (inFlightRefresh?.promise === activePromise) {
          inFlightRefresh = null
        }
      })

    inFlightRefresh = { sessionEpoch: targetSessionEpoch, promise: activePromise }
    return activePromise
  }

  const beforeRequest: BeforeRequestHook = async ({ request, options }) => {
    const canAttach = config.shouldAttachToken
      ? config.shouldAttachToken(request)
      : defaultShouldAttachToken(request, allowedOrigin)
    if (!canAttach) return
    if (request.headers.has(headerName)) return

    const currentSession = sessionEpoch
    const currentRefresh = refreshEpoch
    const token = await config.getAccessToken()
    if (!token || currentSession !== sessionEpoch || request.signal.aborted) return

    request.headers.set(headerName, formatHeaderValue(token))
    sentAuthByContext.set(options.context, {
      token,
      refreshEpoch: currentRefresh,
      sessionEpoch: currentSession
    })
  }

  const afterResponse: AfterResponseHook = async ({ request, options, response, retryCount }) => {
    if (response.status !== 401) return

    const sent = sentAuthByContext.get(options.context)
    if (!sent) {
      // Request was not authenticated by this client (e.g. third-party origin or caller-supplied header).
      return
    }
    if (sent.sessionEpoch !== sessionEpoch) {
      // Session was reset (logout / account switch) while this request was in flight.
      return
    }

    const errorCode = await probeAdr0018ErrorCode(response)

    if (retryCount > 0) {
      await notifyAuthFailedOnce(sent.sessionEpoch, refreshEpoch, { status: 401, code: errorCode })
      return
    }

    if (errorCode && TERMINAL_AUTH_ERROR_CODES.has(errorCode)) {
      await notifyAuthFailedOnce(sent.sessionEpoch, refreshEpoch, { status: 401, code: errorCode })
      return
    }

    if (errorCode && NON_REFRESHABLE_AUTH_ERROR_CODES.has(errorCode)) {
      return
    }

    const allowRefresh = config.shouldRefresh
      ? config.shouldRefresh({ response, request, errorCode })
      : errorCode === undefined || errorCode === 'unauthenticated'
    if (!allowRefresh) return

    // Never replay consumed bodies or caller-provided streaming upload bodies.
    if (request.bodyUsed || options.body instanceof ReadableStream) {
      return
    }

    // Fast path: another concurrent request already refreshed the token for this session.
    let nextToken: string | undefined
    if (
      lastRefresh &&
      lastRefresh.sessionEpoch === sent.sessionEpoch &&
      lastRefresh.fromToken === sent.token &&
      lastRefresh.epoch > sent.refreshEpoch
    ) {
      nextToken = lastRefresh.toToken
    } else {
      const latestToken = await config.getAccessToken()
      if (typeof latestToken === 'string' && latestToken.length > 0 && latestToken !== sent.token) {
        nextToken = latestToken
      }
    }

    if (!nextToken) {
      const outcome = await startOrJoinRefresh(sent.token, sent.sessionEpoch)
      if (!outcome.token) {
        await notifyAuthFailedOnce(sent.sessionEpoch, refreshEpoch, {
          status: 401,
          code: errorCode,
          error: outcome.error
        })
        return
      }
      nextToken = outcome.token
    }

    if (request.signal.aborted || sent.sessionEpoch !== sessionEpoch) {
      return
    }

    pendingRetryTokenByContext.set(options.context, nextToken)
    return ky.retry({ code: AUTH_REFRESH_RETRY_CODE, delay: 0 })
  }

  const beforeRetry: BeforeRetryHook = async ({ request, options, error }) => {
    if (!isForceRetryError(error) || error.code !== AUTH_REFRESH_RETRY_CODE) return

    const nextToken = pendingRetryTokenByContext.get(options.context) ?? (await config.getAccessToken()) ?? undefined
    pendingRetryTokenByContext.delete(options.context)
    if (!nextToken) return

    request.headers.set(headerName, formatHeaderValue(nextToken))
    sentAuthByContext.set(options.context, {
      token: nextToken,
      refreshEpoch,
      sessionEpoch
    })
  }

  const reset = (): void => {
    sessionEpoch += 1
    refreshEpoch = 0
    notifiedFailedKey = undefined
    inFlightRefresh = null
    lastRefresh = null
  }

  return {
    hooks: {
      beforeRequest: [beforeRequest],
      afterResponse: [afterResponse],
      beforeRetry: [beforeRetry]
    },
    reset
  }
}
