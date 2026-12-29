import { describe, expect, it } from 'vite-plus/test'
import { z } from 'zod'

import {
  AppHttpError,
  DEFAULT_MAX_RETRY_AFTER_MS,
  createHttpStatusErrorFromResponse,
  extractAdr0018ErrorEnvelope,
  isAbortHttpError,
  isAppHttpError,
  isHttpStatusError,
  isNativeAbortError,
  isNetworkHttpError,
  isSchemaHttpError,
  isTimeoutHttpError,
  normalizeHttpError,
  parseRetryAfterMs
} from '../errors'

describe('parseRetryAfterMs', () => {
  it('parses integer seconds and clamps negative/zero/excessive values', () => {
    expect(parseRetryAfterMs('1')).toBe(1000)
    expect(parseRetryAfterMs('5')).toBe(5000)
    expect(parseRetryAfterMs(' 0 ')).toBe(0)
    expect(parseRetryAfterMs('-10')).toBe(0)
    expect(parseRetryAfterMs('120')).toBe(DEFAULT_MAX_RETRY_AFTER_MS)
    expect(parseRetryAfterMs('120', { maxMs: 60_000 })).toBe(60_000)
  })

  it('parses RFC 9110 HTTP-date and clamps expired or excessive dates', () => {
    const now = Date.UTC(2026, 0, 1, 12, 0, 0)
    const future5s = new Date(now + 5000).toUTCString()
    const future2m = new Date(now + 120_000).toUTCString()
    const past10s = new Date(now - 10_000).toUTCString()

    expect(parseRetryAfterMs(future5s, { now })).toBe(5000)
    expect(parseRetryAfterMs(future2m, { now })).toBe(DEFAULT_MAX_RETRY_AFTER_MS)
    expect(parseRetryAfterMs(past10s, { now })).toBe(0)
  })

  it('returns undefined for empty or invalid values', () => {
    expect(parseRetryAfterMs(null)).toBeUndefined()
    expect(parseRetryAfterMs(undefined)).toBeUndefined()
    expect(parseRetryAfterMs('   ')).toBeUndefined()
    expect(parseRetryAfterMs('not-a-date')).toBeUndefined()
  })
})

describe('extractAdr0018ErrorEnvelope', () => {
  it('extracts valid ADR-0018 error envelope fields', () => {
    const envelope = extractAdr0018ErrorEnvelope({
      error: {
        code: 'unauthenticated',
        message: 'missing bearer token',
        details: [{ field: 'authorization' }]
      }
    })
    expect(envelope).toEqual({
      code: 'unauthenticated',
      serverMessage: 'missing bearer token',
      details: [{ field: 'authorization' }]
    })
  })

  it('ignores non-conforming payloads and wrong field types', () => {
    expect(extractAdr0018ErrorEnvelope(null)).toEqual({})
    expect(extractAdr0018ErrorEnvelope('oops')).toEqual({})
    expect(extractAdr0018ErrorEnvelope({ error: 'string-error' })).toEqual({})
    expect(
      extractAdr0018ErrorEnvelope({
        error: { code: 123, message: '', details: 'not-an-array' }
      })
    ).toEqual({})
  })
})

describe('AppHttpError guards and normalization', () => {
  it('narrows all 5 error kinds accurately', () => {
    const httpErr = new AppHttpError({ kind: 'http', message: '404', status: 404, url: '/x', method: 'GET' })
    const netErr = new AppHttpError({ kind: 'network', message: 'offline' })
    const timeoutErr = new AppHttpError({ kind: 'timeout', message: 'timed out' })
    const abortErr = new AppHttpError({ kind: 'abort', message: 'aborted' })
    const schemaErr = new AppHttpError({ kind: 'schema', message: 'bad shape', issues: [{ path: ['id'] }] })

    expect(isAppHttpError(httpErr)).toBe(true)
    expect(isHttpStatusError(httpErr)).toBe(true)
    expect(isNetworkHttpError(netErr)).toBe(true)
    expect(isTimeoutHttpError(timeoutErr)).toBe(true)
    expect(isAbortHttpError(abortErr)).toBe(true)
    expect(isSchemaHttpError(schemaErr)).toBe(true)

    expect(isHttpStatusError(netErr)).toBe(false)
    expect(isAppHttpError(new Error('plain'))).toBe(false)
  })

  it('normalizes native AbortError, ZodError, and SyntaxError', () => {
    const domAbort = new DOMException('Aborted', 'AbortError')
    expect(isNativeAbortError(domAbort)).toBe(true)
    expect(normalizeHttpError(domAbort).kind).toBe('abort')

    const zodResult = z.object({ id: z.string() }).safeParse({ id: 42 })
    if (zodResult.success) {
      throw new Error('Expected Zod validation to fail')
    }
    const normalized = normalizeHttpError(zodResult.error, { endpoint: '/users' })
    expect(isSchemaHttpError(normalized)).toBe(true)
    expect(normalized.endpoint).toBe('/users')
    expect(normalized.issues?.length).toBeGreaterThan(0)

    const syntaxErr = new SyntaxError('Unexpected token')
    const normalizedSyntax = normalizeHttpError(syntaxErr, { endpoint: '/bad-json' })
    expect(normalizedSyntax.kind).toBe('schema')
    expect(normalizedSyntax.code).toBe('invalid_json')
  })

  it('creates ADR-0018 enriched HttpStatusError from Response headers and body', async () => {
    const response = new Response(
      JSON.stringify({
        error: {
          code: 'rate_limited',
          message: 'too many requests',
          details: [{ limit: 60 }]
        }
      }),
      {
        status: 429,
        headers: {
          'content-type': 'application/json',
          'x-request-id': 'req_abc123',
          'retry-after': '5'
        }
      }
    )

    const error = await createHttpStatusErrorFromResponse(response, {
      url: 'https://api.example.com/v1/items',
      method: 'POST'
    })

    expect(isHttpStatusError(error)).toBe(true)
    expect(error.status).toBe(429)
    expect(error.code).toBe('rate_limited')
    expect(error.serverMessage).toBe('too many requests')
    expect(error.details).toEqual([{ limit: 60 }])
    expect(error.requestId).toBe('req_abc123')
    expect(error.retryAfterMs).toBe(5000)
    expect(error.method).toBe('POST')
  })
})
