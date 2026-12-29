import { createParser, type EventSourceMessage, type ParseError } from 'eventsource-parser'
import type { Input, KyInstance, Options } from 'ky'
import type { z } from 'zod'

import { AppHttpError, normalizeHttpError } from '../errors'
import { validateResponse, type SchemaValidationConfig } from '../schema/parse'

import { openStreamResponse, resolveInputUrl } from './open-stream'

export const DEFAULT_SSE_MAX_BUFFER_SIZE = 1024 * 1024

export interface SSEEvent<T = string> {
  event?: string
  id?: string
  data: T
}

export interface StreamSSEBaseOptions {
  /** Optional Ky instance (e.g. `client.ky`). When omitted, falls back to `fetch` or `globalThis.fetch`. */
  client?: KyInstance
  /** Custom fetch implementation when `client` is not provided. */
  fetch?: typeof globalThis.fetch
  /** Extra Ky/RequestInit options (headers, method, json, body, etc.). `retry` and `timeout` are forced off. */
  requestOptions?: Omit<Options, 'retry' | 'timeout' | 'totalTimeout' | 'signal' | 'throwHttpErrors'>
  signal?: AbortSignal
  /** Max buffered UTF-16 code units before aborting with `stream_buffer_exceeded`. Default: 1 MiB (1_048_576). */
  maxBufferSize?: number
  /** Stream sentinel data string that ends iteration gracefully (e.g. `'[DONE]'`). */
  doneToken?: string
  onId?: (id: string) => void
  onRetry?: (retryMs: number) => void
  onComment?: (comment: string) => void
  onParseError?: (error: ParseError) => void
  validation?: SchemaValidationConfig
}

export interface StreamSSEStringOptions extends StreamSSEBaseOptions {
  dataSchema?: undefined
}

export interface StreamSSESchemaOptions<TSchema extends z.ZodType> extends StreamSSEBaseOptions {
  dataSchema: TSchema
}

function decodeEventData<T>(
  rawData: string,
  schema: z.ZodType | undefined,
  validation: SchemaValidationConfig | undefined,
  url: string
): T {
  if (!schema) {
    return rawData as T
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawData)
  } catch (error) {
    throw normalizeHttpError(error, {
      endpoint: validation?.endpoint ?? url,
      rawData,
      url
    })
  }

  return validateResponse(schema, parsed, {
    ...validation,
    endpoint: validation?.endpoint ?? url
  }) as T
}

export function streamSSE(input: Input, options?: StreamSSEStringOptions): AsyncGenerator<SSEEvent<string>>
export function streamSSE<TSchema extends z.ZodType>(
  input: Input,
  options: StreamSSESchemaOptions<TSchema>
): AsyncGenerator<SSEEvent<z.output<TSchema>>>
export async function* streamSSE(
  input: Input,
  options: StreamSSEStringOptions | StreamSSESchemaOptions<z.ZodType> = {}
): AsyncGenerator<SSEEvent<unknown>> {
  const {
    signal,
    maxBufferSize = DEFAULT_SSE_MAX_BUFFER_SIZE,
    doneToken,
    dataSchema,
    onId,
    onRetry,
    onComment,
    onParseError,
    validation
  } = options

  const url = resolveInputUrl(input)
  const response = await openStreamResponse(input, options, 'SSE')
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()

  const queue: SSEEvent<unknown>[] = []
  let done = false
  let pendingError: unknown = null
  let hasPendingError = false

  const recordError = (error: unknown) => {
    if (!hasPendingError) {
      hasPendingError = true
      pendingError = error
    }
  }

  const onAbort = () => {
    void reader.cancel().catch(() => {})
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  const parser = createParser({
    maxBufferSize,
    onEvent(event: EventSourceMessage) {
      if (done || hasPendingError) return
      if (event.data.length > maxBufferSize) {
        recordError(
          new AppHttpError({
            kind: 'schema',
            code: 'stream_buffer_exceeded',
            message: `SSE event data exceeded maxBufferSize (${maxBufferSize})`,
            issues: [{ message: `Event data length exceeded ${maxBufferSize}` }],
            url
          })
        )
        return
      }
      if (event.id !== undefined) {
        onId?.(event.id)
      }
      if (doneToken !== undefined && event.data === doneToken) {
        done = true
        return
      }
      try {
        const data = decodeEventData(event.data, dataSchema, validation, url)
        queue.push({
          event: event.event,
          id: event.id,
          data
        })
      } catch (error) {
        recordError(error)
      }
    },
    onRetry(retryMs: number) {
      onRetry?.(retryMs)
    },
    onComment(comment: string) {
      onComment?.(comment)
    },
    onError(error: ParseError) {
      if (error.type === 'max-buffer-size-exceeded') {
        recordError(
          new AppHttpError({
            kind: 'schema',
            code: 'stream_buffer_exceeded',
            message: `SSE buffer exceeded maxBufferSize (${maxBufferSize})`,
            issues: [{ message: error.message }],
            url
          })
        )
        return
      }
      onParseError?.(error)
    }
  })

  try {
    while (true) {
      while (queue.length > 0) {
        yield queue.shift()!
      }
      if (hasPendingError) {
        throw pendingError
      }
      if (done) {
        return
      }
      if (signal?.aborted) {
        throw new AppHttpError({
          kind: 'abort',
          message: 'SSE stream aborted',
          url
        })
      }

      let result: ReadableStreamReadResult<Uint8Array>
      try {
        result = await reader.read()
      } catch (error) {
        throw normalizeHttpError(error, { url })
      }

      if (result.done) {
        const trailing = decoder.decode()
        if (trailing.length > 0) {
          parser.feed(trailing)
        }
        while (queue.length > 0) {
          yield queue.shift()!
        }
        if (hasPendingError) {
          throw pendingError
        }
        return
      }

      parser.feed(decoder.decode(result.value, { stream: true }))
    }
  } finally {
    signal?.removeEventListener('abort', onAbort)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
