import { err, ok, type Result } from '@greypan/js-kit/rust'

import { normalizeHttpError, type AppHttpError, type NormalizeErrorContext } from '../errors'

/**
 * Executes an async HTTP operation and normalizes any thrown error into `AppHttpError`.
 * Use inside TanStack Query `queryFn` / `mutationFn` where errors must be thrown/rejected.
 */
export async function runNormalizedHttp<T>(
  operation: Promise<T> | (() => Promise<T>),
  context?: NormalizeErrorContext
): Promise<T> {
  try {
    return typeof operation === 'function' ? await operation() : await operation
  } catch (error) {
    throw normalizeHttpError(error, context)
  }
}

/**
 * Converts an imperative HTTP promise into a `@greypan/js-kit/rust` `Result<T, AppHttpError>`.
 * Do NOT return `Result` from TanStack Query `queryFn`/`mutationFn` (those must throw on failure).
 */
export async function toHttpResult<T>(
  promise: Promise<T>,
  context?: NormalizeErrorContext
): Promise<Result<T, AppHttpError>> {
  try {
    const value = await promise
    return ok(value)
  } catch (error) {
    return err(normalizeHttpError(error, context))
  }
}
