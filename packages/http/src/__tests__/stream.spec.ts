import { describe, expect, it, vi } from 'vite-plus/test'
import { z } from 'zod'

import { AppHttpError, isAbortHttpError, isSchemaHttpError } from '../errors'
import { createAppQueryClient, defineStreamedQueryOptions } from '../query'
import { batchAsyncIterable, streamNDJSON, streamSSE } from '../stream'

function streamFromChunks(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    }
  })
}

describe('streamSSE', () => {
  it('reassembles split chunks, multi-line data, event/id metadata, and stops on doneToken', async () => {
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(
        new Response(
          streamFromChunks([
            'id: 1\nevent: delta\ndata: {"text":"hel',
            'lo"}\n\nid: 2\ndata: {"text":"world"}\n\ndata: [DONE]\n\ndata: {"text":"ignored"}\n\n'
          ]),
          { status: 200, headers: { 'content-type': 'text/event-stream' } }
        )
      )

    const ChunkSchema = z.object({ text: z.string() })
    const ids: string[] = []
    const events = []
    for await (const ev of streamSSE('https://api.example.com/sse', {
      fetch: fetchMock,
      dataSchema: ChunkSchema,
      doneToken: '[DONE]',
      onId: id => ids.push(id)
    })) {
      events.push(ev)
    }

    expect(events).toEqual([
      { id: '1', event: 'delta', data: { text: 'hello' } },
      { id: '2', event: undefined, data: { text: 'world' } }
    ])
    expect(ids).toEqual(['1', '2'])
  })

  it('aborts with stream_buffer_exceeded when SSE line exceeds maxBufferSize', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(streamFromChunks([`data: ${'x'.repeat(200)}\n\n`]), {
        status: 200,
        headers: { 'content-type': 'text/event-stream' }
      })
    )

    const consume = async () => {
      for await (const _ev of streamSSE('https://api.example.com/sse', {
        fetch: fetchMock,
        maxBufferSize: 64
      })) {
        // consume
      }
    }

    await expect(consume()).rejects.toSatisfy(
      (err: unknown) => isSchemaHttpError(err) && err.code === 'stream_buffer_exceeded'
    )
  })

  it('actively cancels reader when AbortSignal triggers during an idle read', async () => {
    let cancelCalled = false
    const stalledStream = new ReadableStream<Uint8Array>({
      cancel() {
        cancelCalled = true
      }
    })
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response(stalledStream, { status: 200, headers: { 'content-type': 'text/event-stream' } }))

    const controller = new AbortController()
    const consume = async () => {
      for await (const _ev of streamSSE('https://api.example.com/sse', {
        fetch: fetchMock,
        signal: controller.signal
      })) {
        // wait
      }
    }

    const promise = consume()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    controller.abort()

    await expect(promise).rejects.toSatisfy((err: unknown) => isAbortHttpError(err))
    expect(cancelCalled).toBe(true)
  })
})

describe('streamNDJSON', () => {
  it('parses CRLF, split chunks, and trailing line without newline with Zod validation', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(streamFromChunks(['{"n":1}\r\n{"n":', '2}\n{"n":3}']), {
        status: 200,
        headers: { 'content-type': 'application/x-ndjson' }
      })
    )

    const items = []
    for await (const item of streamNDJSON('https://api.example.com/ndjson', {
      fetch: fetchMock,
      schema: z.object({ n: z.number() })
    })) {
      items.push(item)
    }

    expect(items).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }])
  })

  it('rejects oversized NDJSON lines before concatenation with stream_buffer_exceeded', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(streamFromChunks(['{"data":"', 'a'.repeat(120), '"}\n']), {
        status: 200,
        headers: { 'content-type': 'application/x-ndjson' }
      })
    )

    const consume = async () => {
      for await (const _item of streamNDJSON('https://api.example.com/ndjson', {
        fetch: fetchMock,
        maxLineLength: 64
      })) {
        // consume
      }
    }

    await expect(consume()).rejects.toSatisfy(
      (err: unknown) => isSchemaHttpError(err) && err.code === 'stream_buffer_exceeded'
    )
  })
})

describe('batchAsyncIterable', () => {
  it('flushes by count and time window without losing or duplicating items across timer boundaries', async () => {
    let releaseSecond!: () => void
    const secondGate = new Promise<void>(resolve => {
      releaseSecond = resolve
    })

    async function* source() {
      yield 1
      await secondGate
      yield 2
      yield 3
      yield 4
    }

    const batches: number[][] = []
    const iter = batchAsyncIterable(source(), { flushIntervalMs: 25, maxBatchSize: 2 })

    // First batch should flush via timer containing [1] while iterator.next() stays pending for 2.
    const first = await iter.next()
    expect(first.done).toBe(false)
    if (!first.done) batches.push(first.value)

    // Now release remaining 3 items: should emit [2, 3] by maxBatchSize and [4] on completion.
    releaseSecond()
    for await (const batch of iter) {
      batches.push(batch)
    }

    expect(batches).toEqual([[1], [2, 3], [4]])
  })

  it('sets content-type: application/json when streamNDJSON uses requestOptions.json without client', async () => {
    let capturedContentType: string | null = null
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockImplementation(async (_input, init) => {
      capturedContentType = new Headers(init?.headers).get('content-type')
      return new Response('{"ok":true}\n', { status: 200 })
    })

    const items: Array<{ ok: boolean }> = []
    for await (const item of streamNDJSON<{ ok: boolean }>('https://api.example.com/ndjson', {
      fetch: fetchMock,
      requestOptions: { method: 'POST', json: { query: 'hello' } }
    })) {
      items.push(item)
    }

    expect(capturedContentType).toBe('application/json')
    expect(items).toEqual([{ ok: true }])
  })

  it('flushes batchAsyncIterable on max-wait interval instead of resetting timer on every item', async () => {
    async function* trickleSource() {
      for (let i = 1; i <= 5; i += 1) {
        yield i
        await new Promise(resolve => setTimeout(resolve, 20))
      }
    }

    const batches: number[][] = []
    for await (const batch of batchAsyncIterable(trickleSource(), {
      flushIntervalMs: 35,
      maxBatchSize: 50
    })) {
      batches.push(batch)
    }

    expect(batches.length).toBeGreaterThanOrEqual(2)
    expect(batches.flat()).toEqual([1, 2, 3, 4, 5])
  })

  it('surfaces non-2xx HTTP error in streamSSE and rejects pre-aborted signal', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'rate_limited', message: 'slow down' } }), {
        status: 429,
        headers: { 'content-type': 'application/json', 'x-request-id': 'req-429' }
      })
    )

    const consumeError = async () => {
      for await (const _event of streamSSE('https://api.example.com/events', { fetch: fetchMock })) {
        // consume
      }
    }
    await expect(consumeError()).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AppHttpError && err.kind === 'http' && err.status === 429 && err.requestId === 'req-429'
    )

    const controller = new AbortController()
    controller.abort()
    const consumeAborted = async () => {
      for await (const _event of streamSSE('https://api.example.com/events', {
        fetch: fetchMock,
        signal: controller.signal
      })) {
        // consume
      }
    }
    await expect(consumeAborted()).rejects.toSatisfy((err: unknown) => isAbortHttpError(err))
  })

  it('aborts cleanly and closes underlying iterator when signal fires', async () => {
    let returned = false
    async function* hangingSource() {
      try {
        yield 'a'
        await new Promise<void>(() => {})
      } finally {
        returned = true
      }
    }

    const controller = new AbortController()
    const consume = async () => {
      for await (const _batch of batchAsyncIterable(hangingSource(), {
        flushIntervalMs: 5000,
        maxBatchSize: 10,
        signal: controller.signal
      })) {
        // consume
      }
    }

    const promise = consume()
    queueMicrotask(() => controller.abort())
    await expect(promise).rejects.toSatisfy((err: unknown) => isAbortHttpError(err))
    expect(returned).toBe(true)
  })
})

describe('defineStreamedQueryOptions', () => {
  it('invokes pure reducer once per chunk and supports refetchMode replace', async () => {
    const queryClient = createAppQueryClient()
    let run = 0
    const reducer = vi.fn<(acc: string, chunk: string) => string>((acc, chunk) => acc + chunk)

    const options = defineStreamedQueryOptions({
      queryKey: ['ai-chat', 'msg-1'] as const,
      refetchMode: 'replace',
      initialValue: '',
      reducer,
      streamFn: async function* () {
        run += 1
        yield run === 1 ? 'Hello' : 'Second'
        yield run === 1 ? ' World' : ' Run'
      }
    })

    const firstResult = await queryClient.fetchQuery(options)
    expect(firstResult).toBe('Hello World')
    expect(reducer).toHaveBeenCalledTimes(2)

    const secondResult = await queryClient.fetchQuery({ ...options, staleTime: 0 })
    expect(secondResult).toBe('Second Run')
    expect(reducer).toHaveBeenCalledTimes(4)
  })
})
