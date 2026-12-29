import { isErr, isOk } from '@greypan/js-kit/rust'
import { describe, expect, it, vi } from 'vite-plus/test'

import { createHttpClient, runNormalizedHttp, toHttpResult } from '../client'
import { isAbortHttpError, isHttpStatusError, isNetworkHttpError, isTimeoutHttpError } from '../errors'

describe('createHttpClient', () => {
  it('resolves baseUrl and parses ADR-0018 error envelope without Ky auto-retries on 5xx', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          error: {
            code: 'internal_error',
            message: 'database unavailable'
          }
        }),
        {
          status: 503,
          headers: {
            'content-type': 'application/json',
            'x-request-id': 'req_503',
            'retry-after': '5'
          }
        }
      )
    })

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock
    })

    const result = await toHttpResult(client.ky.get('v1/health').json())
    expect(fetchMock).toHaveBeenCalledTimes(1)
    if (!isErr(result)) {
      throw new Error('Expected Err result')
    }
    expect(isHttpStatusError(result.error)).toBe(true)
    expect(result.error.status).toBe(503)
    expect(result.error.code).toBe('internal_error')
    expect(result.error.serverMessage).toBe('database unavailable')
    expect(result.error.requestId).toBe('req_503')
    expect(result.error.retryAfterMs).toBe(5000)
  })

  it('normalizes network errors without retrying inside Ky', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new TypeError('Failed to fetch'))
    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock
    })

    await expect(runNormalizedHttp(() => client.ky.get('v1/ping').json())).rejects.toSatisfy((err: unknown) =>
      isNetworkHttpError(err)
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('normalizes timeout errors without retrying inside Ky', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockImplementation((input, init) => {
      const signal = input instanceof Request ? input.signal : init?.signal
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
        })
      })
    })

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      timeout: 30,
      fetch: fetchMock
    })

    const result = await toHttpResult(client.ky.get('v1/slow').json())
    expect(fetchMock).toHaveBeenCalledTimes(1)
    if (!isErr(result)) {
      throw new Error('Expected Err result')
    }
    expect(isTimeoutHttpError(result.error)).toBe(true)
  })

  it('normalizes user AbortSignal cancellation as kind: abort', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockImplementation((input, init) => {
      const signal = input instanceof Request ? input.signal : init?.signal
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new DOMException('User cancelled', 'AbortError'))
        })
      })
    })

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock
    })

    const controller = new AbortController()
    const promise = toHttpResult(client.ky.get('v1/cancellable', { signal: controller.signal }).json())
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    controller.abort()

    const result = await promise
    if (!isErr(result)) {
      throw new Error('Expected Err result')
    }
    expect(isAbortHttpError(result.error)).toBe(true)
  })

  it('returns Ok Result on successful response', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    )

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock
    })

    const result = await toHttpResult(client.ky.get('v1/status').json<{ ok: boolean }>())
    if (!isOk(result)) {
      throw new Error('Expected Ok result')
    }
    expect(result.value).toEqual({ ok: true })
  })
})
