import { QueryObserver } from '@tanstack/query-core'
import { describe, expect, it, vi } from 'vite-plus/test'

import { createHttpClient } from '../client'
import { AppHttpError } from '../errors'
import { calculateHttpRetryDelay, createAppQueryClient, defineQueryOptions, shouldRetryHttpQuery } from '../query'

describe('createAppQueryClient retry and error observer policy', () => {
  it('retries retryable 500 exactly 1 + 2 = 3 total times without Ky double-retry amplification', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => {
      return new Response(JSON.stringify({ error: { code: 'internal_error', message: 'fail' } }), {
        status: 500,
        headers: { 'content-type': 'application/json' }
      })
    })
    const client = createHttpClient({ baseUrl: 'https://api.example.com', fetch: fetchMock })
    const onQueryError = vi.fn<(error: Error) => void>()
    const queryClient = createAppQueryClient({
      queries: { retryDelay: () => 0 },
      onQueryError
    })

    const opts = defineQueryOptions({
      queryKey: ['items', 'list'] as const,
      queryFn: ({ signal }) => client.ky.get('v1/items', { signal }).json<string[]>()
    })

    await expect(queryClient.fetchQuery(opts)).rejects.toBeInstanceOf(AppHttpError)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(onQueryError).toHaveBeenCalledTimes(1)
  })

  it('never retries 400, schema errors, abort errors, or non-AppHttpError (e.g. Wails RPC)', () => {
    const client400 = new AppHttpError({ kind: 'http', status: 400, message: 'bad request', url: '/x', method: 'GET' })
    const schemaErr = new AppHttpError({ kind: 'schema', message: 'bad shape', issues: [] })
    const abortErr = new AppHttpError({ kind: 'abort', message: 'aborted' })
    const wailsErr = new Error('wails rpc: workspace not found')

    expect(shouldRetryHttpQuery(0, client400)).toBe(false)
    expect(shouldRetryHttpQuery(0, schemaErr)).toBe(false)
    expect(shouldRetryHttpQuery(0, abortErr)).toBe(false)
    expect(shouldRetryHttpQuery(0, wailsErr)).toBe(false)

    // Positive control: 408, 429, 503, network, timeout are retried within limit.
    expect(shouldRetryHttpQuery(0, new AppHttpError({ kind: 'network', message: 'offline' }))).toBe(true)
    expect(shouldRetryHttpQuery(1, new AppHttpError({ kind: 'timeout', message: 'timeout' }))).toBe(true)
    expect(shouldRetryHttpQuery(2, new AppHttpError({ kind: 'timeout', message: 'timeout' }))).toBe(false)
    expect(
      shouldRetryHttpQuery(
        0,
        new AppHttpError({ kind: 'http', status: 429, message: 'limit', url: '/x', method: 'GET' })
      )
    ).toBe(true)
  })

  it('prefers Retry-After delay over exponential backoff and clamps to maxRetryDelayMs', () => {
    const err429 = new AppHttpError({
      kind: 'http',
      status: 429,
      retryAfterMs: 4200,
      message: 'limit',
      url: '/x',
      method: 'GET'
    })
    expect(calculateHttpRetryDelay(0, err429)).toBe(4200)
    expect(calculateHttpRetryDelay(0, err429, 2000)).toBe(2000)
    expect(calculateHttpRetryDelay(0, new AppHttpError({ kind: 'network', message: 'offline' }))).toBe(1000)
    expect(calculateHttpRetryDelay(1, new AppHttpError({ kind: 'network', message: 'offline' }))).toBe(2000)
  })

  it('suppresses onQueryError when meta.silentError is true or when error is abort', async () => {
    const onQueryError = vi.fn<(error: Error) => void>()
    const queryClient = createAppQueryClient({
      queries: { retry: false },
      onQueryError
    })

    await expect(
      queryClient.fetchQuery({
        queryKey: ['silent'],
        meta: { silentError: true },
        queryFn: async () => {
          throw new AppHttpError({ kind: 'http', status: 500, message: 'silent', url: '/s', method: 'GET' })
        }
      })
    ).rejects.toThrow('silent')

    await expect(
      queryClient.fetchQuery({
        queryKey: ['aborted'],
        queryFn: async () => {
          throw new AppHttpError({ kind: 'abort', message: 'aborted' })
        }
      })
    ).rejects.toThrow('aborted')

    expect(onQueryError).not.toHaveBeenCalled()
  })

  it('aborts in-flight queryFn signal when QueryObserver unsubscribes and preserves DataTag types', async () => {
    const queryClient = createAppQueryClient({ queries: { retry: false } })
    let capturedSignal: AbortSignal | undefined

    const opts = defineQueryOptions({
      queryKey: ['cancellable', 1] as const,
      queryFn: ({ signal }) => {
        capturedSignal = signal
        return new Promise<{ count: number }>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
        })
      }
    })

    const observer = new QueryObserver(queryClient, opts)
    const unsubscribe = observer.subscribe(() => {})

    await vi.waitFor(() => {
      expect(capturedSignal).toBeDefined()
    })

    unsubscribe()
    queryClient.removeQueries({ queryKey: opts.queryKey })
    expect(capturedSignal?.aborted).toBe(true)

    // Verify DataTag typing works cleanly with getQueryData / setQueryData.
    queryClient.setQueryData(opts.queryKey, { count: 7 })
    const cached = queryClient.getQueryData(opts.queryKey)
    expect(cached?.count).toBe(7)
  })
})
