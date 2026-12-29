import type { Input, KyInstance, Options } from 'ky'

import { AppHttpError, createHttpStatusErrorFromResponse, normalizeHttpError } from '../errors'

export interface OpenStreamOptions {
  client?: KyInstance
  fetch?: typeof globalThis.fetch
  requestOptions?: Omit<Options, 'retry' | 'timeout' | 'totalTimeout' | 'signal' | 'throwHttpErrors'>
  signal?: AbortSignal
}

export function resolveInputUrl(input: Input): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.toString()
  return input.url
}

export async function openStreamResponse(
  input: Input,
  options: OpenStreamOptions,
  label: 'SSE' | 'NDJSON'
): Promise<Response> {
  const { client, fetch: customFetch, requestOptions, signal } = options
  const url = resolveInputUrl(input)

  if (signal?.aborted) {
    throw new AppHttpError({
      kind: 'abort',
      message: `${label} stream aborted before start`,
      url
    })
  }

  let response: Response
  try {
    if (client) {
      response = await client(input, {
        ...requestOptions,
        signal,
        retry: { limit: 0 },
        timeout: false,
        totalTimeout: false,
        throwHttpErrors: false
      })
    } else {
      const fetchFn = customFetch ?? globalThis.fetch
      const init: RequestInit = {
        method: requestOptions?.method,
        headers: requestOptions?.headers as HeadersInit | undefined,
        body:
          requestOptions?.json !== undefined
            ? JSON.stringify(requestOptions.json)
            : (requestOptions?.body as BodyInit | null | undefined),
        credentials: requestOptions?.credentials,
        signal
      }
      if (requestOptions?.json !== undefined) {
        const headers = new Headers(init.headers)
        if (!headers.has('content-type')) {
          headers.set('content-type', 'application/json')
        }
        init.headers = headers
      }
      response = await fetchFn(input as RequestInfo | URL, init)
    }
  } catch (error) {
    throw normalizeHttpError(error, {
      url,
      method: requestOptions?.method
    })
  }

  if (!response.ok) {
    throw await createHttpStatusErrorFromResponse(response, {
      url,
      method: requestOptions?.method
    })
  }

  if (!response.body) {
    throw new AppHttpError({
      kind: 'schema',
      code: 'empty_stream_body',
      message: `${label} stream response has no readable body`,
      issues: [{ message: 'Response body is null' }],
      url,
      method: requestOptions?.method
    })
  }

  return response
}
