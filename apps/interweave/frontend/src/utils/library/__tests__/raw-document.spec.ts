// @vitest-environment jsdom

import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vite-plus/test'

import type { ExtensionsRuntime } from '@/services/extensions'
import type { ResourceSourceView } from '@/stores/library'

import { TEXT_PREVIEW_BYTE_LIMIT } from '../preview'
import { loadRawDocument, textFailureDescription } from '../raw-document'

function makeSource(overrides: Partial<ResourceSourceView> = {}): ResourceSourceView {
  return fromPartial<ResourceSourceView>({
    id: 'src-1',
    type: 'file',
    location: '/tmp/note.txt',
    available: true,
    mediaUrl: '/resource-media/src-1',
    ...overrides
  })
}

function makeRuntime(overrides: Partial<ExtensionsRuntime> = {}): ExtensionsRuntime {
  return fromPartial<ExtensionsRuntime>({
    isAvailable: true,
    readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(async () => ({
      content: 'hello',
      revision: 'rev-1',
      lineEnding: '\n',
      hasBOM: false,
      readOnly: false
    })),
    ...overrides
  })
}

describe('loadRawDocument', () => {
  it('reads through runtime once and never touches the media URL on success', async () => {
    const runtime = makeRuntime()
    const fetchText = vi.fn<() => Promise<Response>>()

    const result = await loadRawDocument({
      runtime,
      resourceId: 'res-1',
      source: makeSource(),
      fetchText
    })

    expect(runtime.readResourceText).toHaveBeenCalledTimes(1)
    expect(runtime.readResourceText).toHaveBeenCalledWith('res-1', 'src-1')
    expect(fetchText).not.toHaveBeenCalled()
    expect(result).toEqual({
      status: 'ready',
      document: { content: 'hello', revision: 'rev-1', lineEnding: '\n', hasBOM: false, readOnly: false }
    })
  })

  it('falls back to a truncated read-only stream when the file exceeds the editable size limit', async () => {
    const runtime = makeRuntime({
      readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(async () => {
        throw new Error('file size exceeds 512KB limit')
      })
    })
    const fetchText = vi.fn<() => Promise<Response>>(
      async () => new Response('a'.repeat(TEXT_PREVIEW_BYTE_LIMIT + 64), { status: 200 })
    )

    const result = await loadRawDocument({
      runtime,
      resourceId: 'res-1',
      source: makeSource(),
      fetchText
    })

    expect(fetchText).toHaveBeenCalledWith('/resource-media/src-1', undefined)
    expect(result).toEqual({
      status: 'fallback',
      text: 'a'.repeat(TEXT_PREVIEW_BYTE_LIMIT),
      notice: '文件过大，仅显示开头部分。'
    })
  })

  it('reports invalid UTF-8 directly without attempting the media fallback', async () => {
    const runtime = makeRuntime({
      readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(async () => {
        throw new Error('file is not valid UTF-8 text')
      })
    })
    const fetchText = vi.fn<() => Promise<Response>>()

    const result = await loadRawDocument({
      runtime,
      resourceId: 'res-1',
      source: makeSource(),
      fetchText
    })

    expect(fetchText).not.toHaveBeenCalled()
    expect(result).toEqual({
      status: 'failed',
      failureKind: 'invalid-utf8',
      error: textFailureDescription('invalid-utf8')
    })
  })

  it('uses the media fallback as read-only snapshot for generic I/O failures', async () => {
    const runtime = makeRuntime({
      readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(async () => {
        throw new Error('disk temporarily busy')
      })
    })
    const fetchText = vi.fn<() => Promise<Response>>(async () => new Response('snapshot', { status: 200 }))

    const result = await loadRawDocument({
      runtime,
      resourceId: 'res-1',
      source: makeSource(),
      fetchText
    })

    expect(result).toEqual({ status: 'fallback', text: 'snapshot', notice: '' })
  })

  it('keeps the 512KB failure classification when the media fallback also fails', async () => {
    const runtime = makeRuntime({
      readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(async () => {
        throw new Error('file size exceeds 512KB limit')
      })
    })
    const fetchText = vi.fn<() => Promise<Response>>(async () => new Response('Forbidden', { status: 403 }))

    const result = await loadRawDocument({
      runtime,
      resourceId: 'res-1',
      source: makeSource(),
      fetchText
    })

    expect(result).toEqual({
      status: 'failed',
      failureKind: 'too-large',
      error: textFailureDescription('too-large')
    })
  })

  it('classifies an unavailable extensions host as transport when the media fallback fails', async () => {
    const runtime = makeRuntime({
      isAvailable: false,
      readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(async () => {
        throw new Error('Extensions host service is unavailable')
      })
    })
    const fetchText = vi.fn<() => Promise<Response>>(async () => new Response('Forbidden', { status: 403 }))

    const result = await loadRawDocument({
      runtime,
      resourceId: 'res-1',
      source: makeSource(),
      fetchText
    })

    expect(result).toEqual({
      status: 'failed',
      failureKind: 'transport',
      error: textFailureDescription('transport')
    })
  })

  it('propagates abort instead of reporting a stale failure', async () => {
    const runtime = makeRuntime({
      readResourceText: vi.fn<ExtensionsRuntime['readResourceText']>(async () => {
        throw new Error('disk temporarily busy')
      })
    })
    const controller = new AbortController()
    let markFetchStarted!: () => void
    const fetchStarted = new Promise<void>(resolve => {
      markFetchStarted = resolve
    })
    const fetchText = vi.fn<(url: string, signal?: AbortSignal) => Promise<Response>>((_url, signal) => {
      markFetchStarted()
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      })
    })

    const pending = loadRawDocument({
      runtime,
      resourceId: 'res-1',
      source: makeSource(),
      signal: controller.signal,
      fetchText
    })
    await fetchStarted
    controller.abort()

    await expect(pending).rejects.toThrow('Aborted')
    expect(fetchText).toHaveBeenCalledTimes(1)
  })
})
