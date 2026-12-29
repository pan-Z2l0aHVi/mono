# `@greypan/http`

Framework-free HTTP (`ky` v2), SSE/NDJSON streaming (`eventsource-parser` v4), Zod v4 tiered validation, ADR-0018 error normalization, and TanStack Query v5 (`@tanstack/query-core`) server-state foundation for browsers, Node.js (`>=22.12.0`), and workers.

> Internal private workspace package (`"private": true`, zero UI framework dependencies, ESM-only, `"sideEffects": false`).

## Subpath Exports

- `@greypan/http` — Unified barrel export.
- `@greypan/http/client` — `createHttpClient`, `createAuthHooks`, `runNormalizedHttp`, `toHttpResult`.
- `@greypan/http/schema` — `validateResponse`, `parseResilientArray`.
- `@greypan/http/stream` — `streamSSE`, `streamNDJSON`, `batchAsyncIterable`.
- `@greypan/http/query` — `createAppQueryClientConfig`, `createAppQueryClient`, `defineQueryOptions`, `defineMutationOptions`, `createOptimisticMutationHandlers`, `createStreamedQuery`, `defineStreamedQueryOptions`.
- `@greypan/http/query/register` — Optional opt-in type augmentation (`import type {} from '@greypan/http/query/register'`) to set `DefaultError = AppHttpError` globally in pure-HTTP apps.

## Quick Usage

### 1. HTTP Client + ADR-0018 Auth Refresh

```ts
import { createHttpClient, runNormalizedHttp } from '@greypan/http/client'
import { validateResponse } from '@greypan/http/schema'
import { z } from 'zod'

const UserSchema = z.object({ id: z.string(), email: z.email() })

const api = createHttpClient({
  baseUrl: 'https://api.example.com',
  auth: {
    getAccessToken: () => tokenStore.accessToken,
    refreshToken: async () => {
      const next = await refreshAccessToken()
      tokenStore.accessToken = next
      return next
    },
    onAuthFailed: () => redirectToLogin()
  }
})

const user = await runNormalizedHttp(async () => {
  const raw = await api.ky.get('v1/users/me').json()
  return validateResponse(UserSchema, raw, { mode: 'strict', endpoint: 'GET /v1/users/me' })
})
```

### 2. Vue 3 (`@tanstack/vue-query`)

```ts
import { createAppQueryClientConfig, defineQueryOptions } from '@greypan/http/query'
import { QueryClient, useQuery } from '@tanstack/vue-query'
import type { Ref } from 'vue'

// Always instantiate Vue's QueryClient subclass with the shared config factory
export const queryClient = new QueryClient(
  createAppQueryClientConfig({
    queries: { refetchOnWindowFocus: false }
  })
)

const userQuery = (id: string) =>
  defineQueryOptions({
    queryKey: ['users', id] as const,
    queryFn: ({ signal }) => fetchUser(id, signal)
  })

// Pass a reactive getter in Vue components; never bind query data directly to v-model
export function useUser(id: Ref<string>) {
  return useQuery(() => userQuery(id.value))
}
```

### 3. SSE Streaming + Streamed Query

```ts
import { defineStreamedQueryOptions } from '@greypan/http/query'
import { streamSSE } from '@greypan/http/stream'

const chatStreamOptions = (sessionId: string) =>
  defineStreamedQueryOptions({
    queryKey: ['chat', sessionId] as const,
    refetchMode: 'reset',
    streamFn: ({ signal }) =>
      streamSSE('https://api.example.com/v1/chat/stream', {
        signal,
        doneToken: '[DONE]'
      })
  })
```
