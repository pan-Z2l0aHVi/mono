import { describe, expect, it, vi } from 'vite-plus/test'

import { createHttpClient, type AuthFailureReason } from '../client'
import { isHttpStatusError } from '../errors'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

describe('auth-refresh single-flight and ADR-0018 semantics', () => {
  it('coalesces 3 concurrent 401s into a single refreshToken call and replays GET and POST JSON with new token', async () => {
    let currentToken = 'expired-token'
    let releaseRefresh!: () => void
    const refreshGate = new Promise<void>(resolve => {
      releaseRefresh = resolve
    })

    const refreshToken = vi.fn<() => Promise<string>>(async () => {
      await refreshGate
      currentToken = 'fresh-token'
      return currentToken
    })
    const onAuthFailed = vi.fn<(reason: AuthFailureReason) => void>()

    const seenAuthHeaders: Array<{ url: string; method: string; auth: string | null; body?: string }> = []
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockImplementation(async input => {
      const request = input as Request
      const auth = request.headers.get('authorization')
      const body = request.method === 'POST' ? await request.clone().text() : undefined
      seenAuthHeaders.push({ url: request.url, method: request.method, auth, body })

      if (auth === 'Bearer expired-token') {
        return jsonResponse({ error: { code: 'unauthenticated', message: 'token expired' } }, 401)
      }
      if (auth === 'Bearer fresh-token') {
        return jsonResponse({ ok: true, method: request.method, body }, 200)
      }
      return jsonResponse({ error: { code: 'unauthenticated', message: 'missing token' } }, 401)
    })

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock,
      auth: {
        getAccessToken: () => currentToken,
        refreshToken,
        onAuthFailed
      }
    })

    const p1 = client.ky.get('v1/a').json<{ ok: boolean }>()
    const p2 = client.ky.get('v1/b').json<{ ok: boolean }>()
    const p3 = client.ky.post('v1/c', { json: { hello: 'world' } }).json<{ ok: boolean; body?: string }>()

    await vi.waitFor(() => {
      expect(refreshToken).toHaveBeenCalledTimes(1)
    })
    releaseRefresh()

    const [r1, r2, r3] = await Promise.all([p1, p2, p3])
    expect(r1.ok).toBe(true)
    expect(r2.ok).toBe(true)
    expect(r3.ok).toBe(true)
    expect(r3.body).toBe(JSON.stringify({ hello: 'world' }))
    expect(refreshToken).toHaveBeenCalledTimes(1)
    expect(onAuthFailed).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(6)
    expect(seenAuthHeaders.filter(entry => entry.auth === 'Bearer fresh-token')).toHaveLength(3)
  })

  it('does not auto-retry 5xx when auth is enabled (retry slot is strictly reserved for 401 forced replay)', async () => {
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(jsonResponse({ error: { code: 'internal_error', message: 'boom' } }, 500))
    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock,
      auth: {
        getAccessToken: () => 'valid-token',
        refreshToken: vi.fn<() => Promise<string>>(async () => 'new-token')
      }
    })

    await expect(client.ky.get('v1/fail').json()).rejects.toSatisfy(
      (err: unknown) => isHttpStatusError(err) && err.status === 500
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('skips token attachment and refresh for third-party origins', async () => {
    const refreshToken = vi.fn<() => Promise<string>>(async () => 'fresh-token')
    const onAuthFailed = vi.fn<(reason: AuthFailureReason) => void>()
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockImplementation(async input => {
      const request = input as Request
      expect(request.headers.get('authorization')).toBeNull()
      return jsonResponse({ error: { code: 'unauthenticated', message: 'nope' } }, 401)
    })

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock,
      auth: {
        getAccessToken: () => 'secret-token',
        refreshToken,
        onAuthFailed
      }
    })

    await expect(client.ky.get('https://third-party.other.dev/data').json()).rejects.toSatisfy(
      (err: unknown) => isHttpStatusError(err) && err.status === 401
    )
    expect(refreshToken).not.toHaveBeenCalled()
    expect(onAuthFailed).not.toHaveBeenCalled()
  })

  it('does not refresh or trigger onAuthFailed for ADR-0018 invalid_credentials', async () => {
    const refreshToken = vi.fn<() => Promise<string>>(async () => 'fresh-token')
    const onAuthFailed = vi.fn<(reason: AuthFailureReason) => void>()
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(jsonResponse({ error: { code: 'invalid_credentials', message: 'wrong password' } }, 401))

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock,
      auth: {
        getAccessToken: () => 'token-1',
        refreshToken,
        onAuthFailed
      }
    })

    await expect(client.ky.post('v1/auth/login', { json: { email: 'a@b.c' } }).json()).rejects.toSatisfy(
      (err: unknown) => isHttpStatusError(err) && err.code === 'invalid_credentials'
    )
    expect(refreshToken).not.toHaveBeenCalled()
    expect(onAuthFailed).not.toHaveBeenCalled()
  })

  it('triggers onAuthFailed immediately on terminal ADR-0018 token_reused without calling refreshToken', async () => {
    const refreshToken = vi.fn<() => Promise<string>>(async () => 'fresh-token')
    const onAuthFailed = vi.fn<(reason: AuthFailureReason) => void>()
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(jsonResponse({ error: { code: 'token_reused', message: 'refresh reuse detected' } }, 401))

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock,
      auth: {
        getAccessToken: () => 'token-1',
        refreshToken,
        onAuthFailed
      }
    })

    await expect(client.ky.get('v1/me').json()).rejects.toSatisfy(
      (err: unknown) => isHttpStatusError(err) && err.code === 'token_reused'
    )
    expect(refreshToken).not.toHaveBeenCalled()
    expect(onAuthFailed).toHaveBeenCalledTimes(1)
    expect(onAuthFailed.mock.calls[0]?.[0]?.code).toBe('token_reused')
  })

  it('triggers onAuthFailed once when refresh fails or replay still returns 401, and resets cleanly across sessions', async () => {
    let token = 'token-1'
    const refreshToken = vi.fn<() => Promise<string>>(async () => {
      token = 'token-2'
      return token
    })
    const onAuthFailed = vi.fn<(reason: AuthFailureReason) => void>()
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async () =>
        jsonResponse({ error: { code: 'unauthenticated', message: 'still rejected' } }, 401)
      )

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock,
      auth: {
        getAccessToken: () => token,
        refreshToken,
        onAuthFailed
      }
    })

    await expect(client.ky.get('v1/protected').json()).rejects.toSatisfy(
      (err: unknown) => isHttpStatusError(err) && err.status === 401
    )
    expect(refreshToken).toHaveBeenCalledTimes(1)
    expect(onAuthFailed).toHaveBeenCalledTimes(1)

    // After reset (e.g. re-login), a new session can refresh and notify again independently.
    client.resetAuthState()
    token = 'session-2-token'
    await expect(client.ky.get('v1/protected').json()).rejects.toSatisfy(
      (err: unknown) => isHttpStatusError(err) && err.status === 401
    )
    expect(refreshToken).toHaveBeenCalledTimes(2)
    expect(onAuthFailed).toHaveBeenCalledTimes(2)
  })

  it('does not replay non-replayable ReadableStream request bodies on 401', async () => {
    let token = 'expired-token'
    const refreshToken = vi.fn<() => Promise<string>>(async () => {
      token = 'fresh-token'
      return token
    })
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(jsonResponse({ error: { code: 'unauthenticated', message: 'expired' } }, 401))

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock,
      auth: {
        getAccessToken: () => token,
        refreshToken
      }
    })

    const bodyStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('chunk-data'))
        controller.close()
      }
    })

    await expect(
      client.ky.post('v1/upload', { body: bodyStream, duplex: 'half' } as Record<string, unknown>).json()
    ).rejects.toSatisfy((err: unknown) => isHttpStatusError(err) && err.status === 401)

    expect(refreshToken).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('aborts hanging refreshToken via refreshTimeoutMs and calls onAuthFailed', async () => {
    const onAuthFailed = vi.fn<(reason: AuthFailureReason) => void>()
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(jsonResponse({ error: { code: 'unauthenticated', message: 'expired' } }, 401))

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock,
      auth: {
        getAccessToken: () => 'expired-token',
        refreshToken: () => new Promise<string>(() => {}),
        refreshTimeoutMs: 40,
        onAuthFailed
      }
    })

    await expect(client.ky.get('v1/me').json()).rejects.toSatisfy(
      (err: unknown) => isHttpStatusError(err) && err.status === 401
    )
    expect(onAuthFailed).toHaveBeenCalledTimes(1)
    expect(onAuthFailed.mock.calls[0]?.[0]?.error).toBeInstanceOf(Error)
  })

  it('replays 401 refresh immediately without Ky default 300ms backoff delay', async () => {
    let token = 'expired-token'
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockImplementation(async request => {
      if (new Request(request).headers.get('authorization') === 'Bearer fresh-token') {
        return jsonResponse({ ok: true })
      }
      return jsonResponse({ error: { code: 'unauthenticated', message: 'expired' } }, 401)
    })

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock,
      auth: {
        getAccessToken: () => token,
        refreshToken: async () => {
          token = 'fresh-token'
          return token
        }
      }
    })

    const start = Date.now()
    const result = await client.ky.get('v1/fast').json<{ ok: boolean }>()
    const elapsed = Date.now() - start

    expect(result).toEqual({ ok: true })
    expect(elapsed).toBeLessThan(200)
  })

  it('calls onAuthFailed exactly once when refreshToken rejects across concurrent 401s', async () => {
    let rejectRefresh!: (err: Error) => void
    const refreshToken = vi.fn<() => Promise<string>>(
      () =>
        new Promise<string>((_resolve, reject) => {
          rejectRefresh = reject
        })
    )
    const onAuthFailed = vi.fn<(reason: AuthFailureReason) => void>()
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async () => jsonResponse({ error: { code: 'unauthenticated', message: 'expired' } }, 401))

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock,
      auth: {
        getAccessToken: () => 'expired-token',
        refreshToken,
        onAuthFailed
      }
    })

    const requests = [client.ky.get('v1/a').json(), client.ky.get('v1/b').json(), client.ky.get('v1/c').json()]
    await vi.waitFor(() => expect(refreshToken).toHaveBeenCalledTimes(1))
    rejectRefresh(new Error('refresh failed'))

    const results = await Promise.allSettled(requests)
    expect(results.every(r => r.status === 'rejected')).toBe(true)
    expect(refreshToken).toHaveBeenCalledTimes(1)
    expect(onAuthFailed).toHaveBeenCalledTimes(1)
  })

  it('does not overwrite caller-supplied Authorization header or refresh on its 401', async () => {
    const refreshToken = vi.fn<() => Promise<string>>(async () => 'fresh-token')
    const onAuthFailed = vi.fn<(reason: AuthFailureReason) => void>()
    let seenAuth: string | null = null
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockImplementation(async request => {
      seenAuth = new Request(request).headers.get('authorization')
      return jsonResponse({ error: { code: 'unauthenticated', message: 'bad custom token' } }, 401)
    })

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock,
      auth: {
        getAccessToken: () => 'default-token',
        refreshToken,
        onAuthFailed
      }
    })

    await expect(
      client.ky.get('v1/custom', { headers: { Authorization: 'Bearer caller-token' } }).json()
    ).rejects.toSatisfy((err: unknown) => isHttpStatusError(err) && err.status === 401)

    expect(seenAuth).toBe('Bearer caller-token')
    expect(refreshToken).not.toHaveBeenCalled()
    expect(onAuthFailed).not.toHaveBeenCalled()
  })

  it('does not attach stale token if resetAuthState runs while getAccessToken is pending', async () => {
    let resolveToken!: (value: string) => void
    let seenAuth: string | null = 'unset'
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockImplementation(async request => {
      seenAuth = new Request(request).headers.get('authorization')
      return jsonResponse({ ok: true })
    })

    let markTokenRequested!: () => void
    const tokenRequested = new Promise<void>(resolve => {
      markTokenRequested = resolve
    })

    const client = createHttpClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock,
      auth: {
        getAccessToken: () =>
          new Promise<string>(resolve => {
            resolveToken = resolve
            markTokenRequested()
          }),
        refreshToken: async () => 'fresh-token'
      }
    })

    const requestPromise = client.ky.get('v1/profile').json<{ ok: boolean }>()
    await tokenRequested
    client.resetAuthState()
    resolveToken('stale-token-before-logout')

    await requestPromise
    expect(seenAuth).toBeNull()
  })

  it('resolves Ky v2 prefix option and attaches Authorization header to matching origin', async () => {
    let seenUrl = ''
    let seenAuth: string | null = null
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockImplementation(async request => {
      const req = new Request(request)
      seenUrl = req.url
      seenAuth = req.headers.get('authorization')
      return jsonResponse({ ok: true })
    })

    const client = createHttpClient({
      prefix: 'https://api.example.com/v2',
      fetch: fetchMock,
      auth: {
        getAccessToken: () => 'prefix-token',
        refreshToken: async () => 'fresh-token'
      }
    })

    await client.ky.get('/items').json<{ ok: boolean }>()
    expect(seenUrl).toBe('https://api.example.com/v2/items')
    expect(seenAuth).toBe('Bearer prefix-token')
  })
})
