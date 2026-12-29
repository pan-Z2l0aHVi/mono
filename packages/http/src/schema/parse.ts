import type { z } from 'zod'

import { AppHttpError } from '../errors'

export type ValidationMode = 'strict' | 'resilient'

export interface SchemaMismatchInfo {
  endpoint?: string
  error: z.ZodError
  rawData: unknown
  index?: number
}

export interface SchemaValidationConfig {
  /** Validation mode. Defaults to `'strict'`; pass `'resilient'` explicitly for non-critical display endpoints. */
  mode?: ValidationMode
  /**
   * Whether running in development/test mode.
   * Defaults to `false` (fail-safe for production, browser, and Worker runtimes without relying on `process`).
   */
  isDev?: boolean
  endpoint?: string
  onMismatch?: (info: SchemaMismatchInfo) => void
  /** Optional throttle window (ms) per `endpoint + issue paths` to prevent duplicate mismatch reports. */
  dedupeWindowMs?: number
}

const mismatchReportTimestamps = new Map<string, number>()

function buildDedupeKey(endpoint: string | undefined, error: z.ZodError): string {
  const paths = error.issues
    .map(issue => `${issue.path.join('.')}:${issue.code}`)
    .sort()
    .join('|')
  return `${endpoint ?? '<unknown>'}::${paths}`
}

export function reportSchemaMismatch(
  info: SchemaMismatchInfo,
  onMismatch: ((info: SchemaMismatchInfo) => void) | undefined,
  dedupeWindowMs: number | undefined
): void {
  if (!onMismatch) return
  if (dedupeWindowMs && dedupeWindowMs > 0) {
    const now = Date.now()
    const key = buildDedupeKey(info.endpoint, info.error)
    const last = mismatchReportTimestamps.get(key)
    if (last !== undefined && now - last < dedupeWindowMs) return
    mismatchReportTimestamps.set(key, now)
    if (mismatchReportTimestamps.size > 512) {
      for (const [k, ts] of mismatchReportTimestamps) {
        if (now - ts >= dedupeWindowMs) mismatchReportTimestamps.delete(k)
      }
    }
  }
  onMismatch(info)
}

export function clearSchemaMismatchDedupeCache(): void {
  mismatchReportTimestamps.clear()
}

export function validateResponse<TSchema extends z.ZodType>(
  schema: TSchema,
  rawData: unknown,
  config?: SchemaValidationConfig
): z.output<TSchema> {
  const mode = config?.mode ?? 'strict'
  const isDev = config?.isDev ?? false

  const parsed = schema.safeParse(rawData)
  if (parsed.success) {
    return parsed.data
  }

  if (mode === 'strict') {
    throw new AppHttpError({
      kind: 'schema',
      message: parsed.error.message || 'Response schema validation failed',
      code: 'schema_validation_error',
      issues: parsed.error.issues,
      endpoint: config?.endpoint,
      rawData,
      cause: parsed.error
    })
  }

  reportSchemaMismatch(
    {
      endpoint: config?.endpoint,
      error: parsed.error,
      rawData
    },
    config?.onMismatch,
    config?.dedupeWindowMs
  )

  if (isDev) {
    throw new AppHttpError({
      kind: 'schema',
      message: parsed.error.message || 'Response schema validation failed',
      code: 'schema_validation_error',
      issues: parsed.error.issues,
      endpoint: config?.endpoint,
      rawData,
      cause: parsed.error
    })
  }

  return rawData as z.output<TSchema>
}
