import type { Input, KyInstance, Options } from 'ky'
import type { z } from 'zod'

import { AppHttpError, normalizeHttpError } from '../errors'
import { validateResponse, type SchemaValidationConfig } from '../schema/parse'

import { openStreamResponse, resolveInputUrl } from './open-stream'

export const DEFAULT_NDJSON_MAX_LINE_LENGTH = 1024 * 1024

export interface StreamNDJSONBaseOptions {
  client?: KyInstance
  fetch?: typeof globalThis.fetch
  requestOptions?: Omit<Options, 'retry' | 'timeout' | 'totalTimeout' | 'signal' | 'throwHttpErrors'>
  signal?: AbortSignal
  /** Max single-line length in UTF-16 code units before throwing `stream_buffer_exceeded`. Default: 1 MiB. */
  maxLineLength?: number
  validation?: SchemaValidationConfig
}

export interface StreamNDJSONRawOptions extends StreamNDJSONBaseOptions {
  schema?: undefined
}

export interface StreamNDJSONSchemaOptions<TSchema extends z.ZodType> extends StreamNDJSONBaseOptions {
  schema: TSchema
}

function createBufferOverflowError(maxLineLength: number, url: string): AppHttpError {
  return new AppHttpError({
    kind: 'schema',
    code: 'stream_buffer_exceeded',
    message: `NDJSON line exceeded maxLineLength (${maxLineLength})`,
    issues: [{ message: `Line length exceeded ${maxLineLength}` }],
    url
  })
}

function parseLine<T>(
  rawLine: string,
  schema: z.ZodType | undefined,
  validation: SchemaValidationConfig | undefined,
  url: string
): T {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawLine)
  } catch (error) {
    throw normalizeHttpError(error, {
      endpoint: validation?.endpoint ?? url,
      rawData: rawLine,
      url
    })
  }

  if (!schema) {
    return parsed as T
  }

  return validateResponse(schema, parsed, {
    ...validation,
    endpoint: validation?.endpoint ?? url
  }) as T
}

export function streamNDJSON<T = unknown>(input: Input, options?: StreamNDJSONRawOptions): AsyncGenerator<T>
export function streamNDJSON<TSchema extends z.ZodType>(
  input: Input,
  options: StreamNDJSONSchemaOptions<TSchema>
): AsyncGenerator<z.output<TSchema>>
export async function* streamNDJSON(
  input: Input,
  options: StreamNDJSONRawOptions | StreamNDJSONSchemaOptions<z.ZodType> = {}
): AsyncGenerator<unknown> {
  const { signal, maxLineLength = DEFAULT_NDJSON_MAX_LINE_LENGTH, schema, validation } = options
  const url = resolveInputUrl(input)
  const response = await openStreamResponse(input, options, 'NDJSON')
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()

  const onAbort = () => {
    void reader.cancel().catch(() => {})
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  let buffer = ''

  try {
    while (true) {
      if (signal?.aborted) {
        throw new AppHttpError({
          kind: 'abort',
          message: 'NDJSON stream aborted',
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
        buffer += decoder.decode()
        const tail = buffer.trim()
        if (tail.length > 0) {
          if (tail.length > maxLineLength) {
            throw createBufferOverflowError(maxLineLength, url)
          }
          yield parseLine(tail, schema, validation, url)
        }
        return
      }

      buffer += decoder.decode(result.value, { stream: true })

      let newlineIndex = buffer.indexOf('\n')
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex).replace(/\r$/, '')
        buffer = buffer.slice(newlineIndex + 1)

        if (line.length > maxLineLength) {
          throw createBufferOverflowError(maxLineLength, url)
        }

        const trimmed = line.trim()
        if (trimmed.length > 0) {
          yield parseLine(trimmed, schema, validation, url)
        }

        newlineIndex = buffer.indexOf('\n')
      }

      if (buffer.length > maxLineLength) {
        throw createBufferOverflowError(maxLineLength, url)
      }
    }
  } finally {
    signal?.removeEventListener('abort', onAbort)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
