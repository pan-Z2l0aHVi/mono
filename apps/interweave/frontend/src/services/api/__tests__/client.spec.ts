import { AppHttpError, isHttpStatusError } from '@greypan/http'
import { QueryClient, useQuery } from '@tanstack/vue-query'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import {
  clearPrefetchIntentCache,
  ensureRouteData,
  prefetchRouteIntent,
  registerRoutePrefetcher
} from '../../../router/prefetch'
import { createInterweaveQueryClient } from '../../../router/query-client'
import { createInterweaveApiClient, getApiBaseUrl, resetApiClient, resetAuthAdapter, setAuthAdapter } from '../index'

afterEach(() => {
  resetApiClient()
  resetAuthAdapter()
  clearPrefetchIntentCache()
})

describe('Interweave API config & client', () => {
  it('returns undefined when VITE_API_BASE_URL is unset and trims trailing slashes when set', () => {
    expect(getApiBaseUrl({})).toBeUndefined()
    expect(getApiBaseUrl({ VITE_API_BASE_URL: '   ' })).toBeUndefined()
    expect(getApiBaseUrl({ VITE_API_BASE_URL: 'https://api.greypan.com///' })).toBe('https://api.greypan.com')
  })

  it('normalizes ADR-0018 errors and refreshes 401 via active InterweaveAuthAdapter', async () => {
    let token = 'expired-token'
    const refreshToken = vi.fn<() => Promise<string>>(async () => {
      token = 'fresh-token'
      return token
    })
    setAuthAdapter({
      getAccessToken: () => token,
      refreshToken
    })

    const fetchMock = vi.fn<typeof globalThis.fetch>().mockImplementation(async input => {
      const req = input as Request
      if (req.headers.get('authorization') === 'Bearer fresh-token') {
        return new Response(JSON.stringify({ user: 'alice' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      }
      return new Response(JSON.stringify({ error: { code: 'unauthenticated', message: 'token expired' } }), {
        status: 401,
        headers: { 'content-type': 'application/json', 'x-request-id': 'req_1' }
      })
    })

    const client = createInterweaveApiClient({
      baseUrl: 'https://api.greypan.com',
      fetch: fetchMock
    })

    const data = await client.ky.get('v1/me').json<{ user: string }>()
    expect(data).toEqual({ user: 'alice' })
    expect(refreshToken).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('surfaces ADR-0018 metadata on HTTP failures', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'forbidden', message: 'no access' } }), {
        status: 403,
        headers: { 'content-type': 'application/json', 'x-request-id': 'req_403' }
      })
    )

    const client = createInterweaveApiClient({
      baseUrl: 'https://api.greypan.com',
      fetch: fetchMock,
      enableAuth: false
    })

    await expect(client.ky.get('v1/secret').json()).rejects.toSatisfy(
      (err: unknown) =>
        isHttpStatusError(err) && err.status === 403 && err.code === 'forbidden' && err.requestId === 'req_403'
    )
  })
})

describe('Interweave QueryClient & route prefetch integration', () => {
  it('creates a @tanstack/vue-query QueryClient subclass that supports reactive Ref query keys', async () => {
    const queryClient = createInterweaveQueryClient({ queries: { retryDelay: () => 0 } })
    expect(queryClient).toBeInstanceOf(QueryClient)

    const itemId = ref('a')
    const fetcher = vi.fn<(id: string) => Promise<string>>(async id => `item:${id}`)

    const Comp = defineComponent({
      setup() {
        const query = useQuery(
          {
            queryKey: ['item', itemId],
            queryFn: () => fetcher(itemId.value)
          },
          queryClient
        )
        return () => h('div', query.data.value ?? '')
      }
    })

    const host = document.createElement('div')
    const app = createApp(Comp)
    app.mount(host)

    try {
      await vi.waitFor(() => expect(host.textContent).toBe('item:a'))

      itemId.value = 'b'
      await nextTick()
      await vi.waitFor(() => expect(host.textContent).toBe('item:b'))
      expect(fetcher).toHaveBeenCalledTimes(2)
    } finally {
      app.unmount()
    }
  })

  it('does not retry non-HTTP Wails RPC errors while retrying retryable AppHttpError 503', async () => {
    const queryClient = createInterweaveQueryClient({ queries: { retryDelay: () => 0 } })

    const wailsFn = vi.fn<() => Promise<never>>(async () => {
      throw new Error('wails rpc failure')
    })
    await expect(queryClient.fetchQuery({ queryKey: ['wails'], queryFn: wailsFn })).rejects.toThrow('wails rpc failure')
    expect(wailsFn).toHaveBeenCalledTimes(1)

    const httpFn = vi.fn<() => Promise<never>>(async () => {
      throw new AppHttpError({ kind: 'http', status: 503, message: 'unavailable', url: '/v1/x', method: 'GET' })
    })
    await expect(queryClient.fetchQuery({ queryKey: ['http-503'], queryFn: httpFn })).rejects.toBeInstanceOf(
      AppHttpError
    )
    expect(httpFn).toHaveBeenCalledTimes(3)
  })

  it('disables retries in ensureRouteData and keeps prefetchRouteIntent silent and non-retrying', async () => {
    const onQueryError = vi.fn<(error: Error) => void>()
    const queryClient = createInterweaveQueryClient({
      queries: { retryDelay: () => 0 },
      onQueryError
    })
    const queryFn = vi.fn<() => Promise<never>>(async () => {
      throw new AppHttpError({ kind: 'http', status: 503, message: 'server error', url: '/v1/page', method: 'GET' })
    })

    const unregister = registerRoutePrefetcher('/demo-page', () => [
      {
        queryKey: ['demo-page-data'] as const,
        queryFn
      }
    ])

    try {
      const Page = defineComponent({ template: '<div />' })
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/demo-page', component: Page }]
      })

      // Hover intent prefetch: silent (no onQueryError) and 0 retries (1 call).
      prefetchRouteIntent(router, queryClient, '/demo-page')
      await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1))
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(queryFn).toHaveBeenCalledTimes(1)
      expect(onQueryError).not.toHaveBeenCalled()

      // Route guard ensureRouteData: 0 retries (1 additional call), rejects for guard to handle.
      await expect(ensureRouteData(queryClient, '/demo-page', {})).rejects.toBeInstanceOf(AppHttpError)
      expect(queryFn).toHaveBeenCalledTimes(2)
    } finally {
      unregister()
    }
  })
})
