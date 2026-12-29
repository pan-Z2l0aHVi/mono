import { isHTTPError, isNetworkError, isTimeoutError, SchemaValidationError } from 'ky'
import { ZodError } from 'zod'

export type AppHttpErrorKind = 'http' | 'network' | 'timeout' | 'abort' | 'schema'

export interface Adr0018ErrorEnvelope {
  code?: string
  serverMessage?: string
  details?: readonly unknown[]
}

export interface AppHttpErrorOptions {
  kind: AppHttpErrorKind
  message: string
  status?: number
  url?: string
  method?: string
  data?: unknown
  code?: string
  serverMessage?: string
  details?: readonly unknown[]
  requestId?: string
  retryAfterMs?: number
  issues?: readonly unknown[]
  endpoint?: string
  rawData?: unknown
  cause?: unknown
}

export const DEFAULT_MAX_RETRY_AFTER_MS = 30_000

const MAX_RETRY_AFTER_SECONDS = 31_536_000

/**
 * Parse RFC 9110 `Retry-After` header (integer seconds or HTTP-date) into milliseconds.
 * Negative or expired values clamp to `0`; values above `maxMs` clamp to `maxMs`.
 */
export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  options?: { now?: number; maxMs?: number }
): number | undefined {
  if (!headerValue) return undefined
  const trimmed = headerValue.trim()
  if (!trimmed) return undefined

  const maxMs = options?.maxMs ?? DEFAULT_MAX_RETRY_AFTER_MS
  if (/^-?\d+$/.test(trimmed)) {
    const seconds = Number(trimmed)
    if (!Number.isFinite(seconds)) return undefined
    if (seconds <= 0) return 0
    const boundedSeconds = Math.min(seconds, MAX_RETRY_AFTER_SECONDS)
    return Math.min(boundedSeconds * 1000, maxMs)
  }

  const parsedDateMs = Date.parse(trimmed)
  if (Number.isNaN(parsedDateMs)) return undefined
  const now = options?.now ?? Date.now()
  const delta = parsedDateMs - now
  if (delta <= 0) return 0
  return Math.min(delta, maxMs)
}

/**
 * Strictly extract ADR-0018 error envelope `{ error: { code, message, details? } }`.
 * Non-conforming payloads or invalid field types are ignored rather than polluting fields.
 */
export function extractAdr0018ErrorEnvelope(data: unknown): Adr0018ErrorEnvelope {
  if (typeof data !== 'object' || data === null) return {}
  const record = data as Record<string, unknown>
  const nested = record.error
  if (typeof nested !== 'object' || nested === null) return {}
  const errorObj = nested as Record<string, unknown>

  const envelope: Adr0018ErrorEnvelope = {}
  if (typeof errorObj.code === 'string' && errorObj.code.length > 0) {
    envelope.code = errorObj.code
  }
  if (typeof errorObj.message === 'string' && errorObj.message.length > 0) {
    envelope.serverMessage = errorObj.message
  }
  if (Array.isArray(errorObj.details)) {
    envelope.details = errorObj.details
  }
  return envelope
}

export class AppHttpError extends Error {
  readonly isAppHttpError = true
  readonly kind: AppHttpErrorKind
  readonly status?: number
  readonly url?: string
  readonly method?: string
  readonly data?: unknown
  readonly code?: string
  readonly serverMessage?: string
  readonly details?: readonly unknown[]
  readonly requestId?: string
  readonly retryAfterMs?: number
  readonly issues?: readonly unknown[]
  readonly endpoint?: string
  readonly rawData?: unknown

  constructor(options: AppHttpErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined)
    this.name = 'AppHttpError'
    this.kind = options.kind
    this.status = options.status
    this.url = options.url
    this.method = options.method
    this.data = options.data
    this.code = options.code
    this.serverMessage = options.serverMessage
    this.details = options.details
    this.requestId = options.requestId
    this.retryAfterMs = options.retryAfterMs
    this.issues = options.issues
    this.endpoint = options.endpoint
    this.rawData = options.rawData
  }
}

export type HttpStatusError = AppHttpError & {
  readonly kind: 'http'
  readonly status: number
  readonly url: string
  readonly method: string
}

export type NetworkHttpError = AppHttpError & {
  readonly kind: 'network'
}

export type TimeoutHttpError = AppHttpError & {
  readonly kind: 'timeout'
}

export type AbortHttpError = AppHttpError & {
  readonly kind: 'abort'
}

export type SchemaHttpError = AppHttpError & {
  readonly kind: 'schema'
  readonly issues: readonly unknown[]
}

export function isAppHttpError(error: unknown): error is AppHttpError {
  return (
    error instanceof AppHttpError ||
    (typeof error === 'object' && error !== null && (error as { isAppHttpError?: unknown }).isAppHttpError === true)
  )
}

export function isHttpStatusError(error: unknown): error is HttpStatusError {
  return isAppHttpError(error) && error.kind === 'http' && typeof error.status === 'number'
}

export function isNetworkHttpError(error: unknown): error is NetworkHttpError {
  return isAppHttpError(error) && error.kind === 'network'
}

export function isTimeoutHttpError(error: unknown): error is TimeoutHttpError {
  return isAppHttpError(error) && error.kind === 'timeout'
}

export function isAbortHttpError(error: unknown): error is AbortHttpError {
  return isAppHttpError(error) && error.kind === 'abort'
}

export function isSchemaHttpError(error: unknown): error is SchemaHttpError {
  return isAppHttpError(error) && error.kind === 'schema'
}

export function isNativeAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return true
  if (error instanceof Error && error.name === 'AbortError') return true
  return false
}

export interface NormalizeErrorContext {
  endpoint?: string
  rawData?: unknown
  url?: string
  method?: string
}

export function normalizeHttpError(error: unknown, context?: NormalizeErrorContext): AppHttpError {
  if (isAppHttpError(error)) return error

  if (isNativeAbortError(error)) {
    return new AppHttpError({
      kind: 'abort',
      message: error instanceof Error && error.message ? error.message : 'Request aborted',
      url: context?.url,
      method: context?.method,
      endpoint: context?.endpoint,
      cause: error
    })
  }

  if (error instanceof ZodError) {
    return new AppHttpError({
      kind: 'schema',
      message: error.message || 'Response schema validation failed',
      code: 'schema_validation_error',
      issues: error.issues,
      endpoint: context?.endpoint,
      rawData: context?.rawData,
      url: context?.url,
      method: context?.method,
      cause: error
    })
  }

  if (error instanceof SchemaValidationError) {
    return new AppHttpError({
      kind: 'schema',
      message: error.message || 'Response schema validation failed',
      code: 'schema_validation_error',
      issues: error.issues,
      endpoint: context?.endpoint,
      rawData: context?.rawData,
      url: context?.url,
      method: context?.method,
      cause: error
    })
  }

  if (isTimeoutError(error)) {
    return new AppHttpError({
      kind: 'timeout',
      message: error.message || 'Request timed out',
      url: error.request?.url ?? context?.url,
      method: error.request?.method ?? context?.method,
      endpoint: context?.endpoint,
      cause: error
    })
  }

  if (isHTTPError(error)) {
    const { response, request, data } = error
    const envelope = extractAdr0018ErrorEnvelope(data)
    const requestId = response.headers.get('x-request-id') ?? undefined
    const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'))
    const message =
      envelope.serverMessage ??
      (envelope.code ? `HTTP ${response.status}: ${envelope.code}` : error.message || `HTTP ${response.status}`)

    return new AppHttpError({
      kind: 'http',
      message,
      status: response.status,
      url: request.url,
      method: request.method,
      data,
      code: envelope.code,
      serverMessage: envelope.serverMessage,
      details: envelope.details,
      requestId,
      retryAfterMs,
      endpoint: context?.endpoint,
      cause: error
    })
  }

  if (isNetworkError(error)) {
    return new AppHttpError({
      kind: 'network',
      message: error.message || 'Network request failed',
      url: error.request?.url ?? context?.url,
      method: error.request?.method ?? context?.method,
      endpoint: context?.endpoint,
      cause: error
    })
  }

  if (error instanceof SyntaxError) {
    return new AppHttpError({
      kind: 'schema',
      message: error.message || 'Invalid JSON payload',
      code: 'invalid_json',
      issues: [{ message: error.message }],
      endpoint: context?.endpoint,
      rawData: context?.rawData,
      url: context?.url,
      method: context?.method,
      cause: error
    })
  }

  return new AppHttpError({
    kind: 'network',
    message: error instanceof Error && error.message ? error.message : 'Unexpected HTTP error',
    url: context?.url,
    method: context?.method,
    endpoint: context?.endpoint,
    cause: error
  })
}

export async function createHttpStatusErrorFromResponse(
  response: Response,
  context?: { url?: string; method?: string; endpoint?: string }
): Promise<HttpStatusError> {
  let data: unknown
  const contentType = response.headers.get('content-type') ?? ''
  if (/application\/(?:[^;\s]+\+)?json/i.test(contentType)) {
    data = await response
      .clone()
      .json()
      .catch(() => undefined)
  } else {
    const text = await response
      .clone()
      .text()
      .catch(() => '')
    data = text || undefined
  }

  const envelope = extractAdr0018ErrorEnvelope(data)
  const requestId = response.headers.get('x-request-id') ?? undefined
  const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'))
  const message =
    envelope.serverMessage ??
    (envelope.code
      ? `HTTP ${response.status}: ${envelope.code}`
      : `HTTP ${response.status} ${response.statusText}`.trim())

  return new AppHttpError({
    kind: 'http',
    message,
    status: response.status,
    url: context?.url ?? response.url,
    method: context?.method ?? 'GET',
    data,
    code: envelope.code,
    serverMessage: envelope.serverMessage,
    details: envelope.details,
    requestId,
    retryAfterMs,
    endpoint: context?.endpoint
  }) as HttpStatusError
}
