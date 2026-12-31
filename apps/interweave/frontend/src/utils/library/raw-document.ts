import type { ExtensionsRuntime, ResourceTextDocument } from '@/services/extensions'
import type { ResourceSourceView } from '@/stores/library'

import { readTextPreview, TEXT_PREVIEW_BYTE_LIMIT } from './preview'

export type PreviewTextFailureKind = 'io' | 'too-large' | 'invalid-utf8' | 'transport'

/** 抽屉内联原始编辑器的加载态：由编辑器上报给 PreviewDrawer 驱动失败页、空文件与截断提示。 */
export type RawDocumentViewState =
  | { status: 'loading' }
  | { status: 'ready'; empty: boolean; notice: string }
  | { status: 'failed'; failureKind: PreviewTextFailureKind; error: string }

export type RawDocumentLoadResult =
  | { status: 'ready'; document: ResourceTextDocument }
  | { status: 'fallback'; text: string; notice: string }
  | { status: 'failed'; failureKind: PreviewTextFailureKind; error: string }

export type RawDocumentFetcher = (url: string, signal?: AbortSignal) => Promise<Response>

export interface LoadRawDocumentOptions {
  runtime: ExtensionsRuntime
  resourceId: string
  source: ResourceSourceView
  signal?: AbortSignal
  fetchText?: RawDocumentFetcher
}

const TRUNCATED_NOTICE = '文件过大，仅显示开头部分。'

export function textFailureDescription(kind: PreviewTextFailureKind): string {
  if (kind === 'too-large') {
    return '文件体积超出内置预览限制（512KB），可在系统默认应用中打开查看。'
  }
  if (kind === 'invalid-utf8') {
    return '文件不是有效的 UTF-8 文本，无法在应用内预览。'
  }
  return '请检查文件是否仍在原位置，或尝试找回文件后重新预览。'
}

function classifyReadError(error: unknown, runtimeAvailable: boolean): PreviewTextFailureKind {
  const msg = error instanceof Error ? error.message : String(error)
  if (msg.includes('exceeds 512KB')) return 'too-large'
  if (msg.includes('not valid UTF-8')) return 'invalid-utf8'
  if (!runtimeAvailable || msg.includes('Extensions host service is unavailable')) return 'transport'
  return 'io'
}

async function defaultFetchText(url: string, signal?: AbortSignal): Promise<Response> {
  return await fetch(url, signal ? { signal } : undefined)
}

/**
 * 本地文本类资源的唯一读取入口：
 * 1. 优先走 runtime.readResourceText（一次 RPC 同时拿到可编辑所需的 revision/换行/BOM/只读信息）；
 * 2. 仅在读取失败（超过 512KB、宿主不可用或 I/O 错误）时回退到媒体地址的流式截断读取，
 *    作为只读降级内容；UTF-8 非法文件直接进入失败态，不再解码出替换字符。
 */
export async function loadRawDocument(options: LoadRawDocumentOptions): Promise<RawDocumentLoadResult> {
  const fetchText = options.fetchText ?? defaultFetchText
  let failureKind: PreviewTextFailureKind

  try {
    const document = await options.runtime.readResourceText(options.resourceId, options.source.id)
    if (!document || typeof document.content !== 'string') {
      throw new Error('Invalid document response')
    }
    return { status: 'ready', document }
  } catch (error) {
    failureKind = classifyReadError(error, options.runtime.isAvailable)
  }

  if (failureKind === 'invalid-utf8') {
    return { status: 'failed', failureKind, error: textFailureDescription(failureKind) }
  }

  const mediaUrl = options.source.mediaUrl
  if (mediaUrl) {
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    try {
      const response = await fetchText(mediaUrl, options.signal)
      if (!response.ok) throw new Error(`读取失败（HTTP ${response.status}）`)
      const preview = await readTextPreview(response, TEXT_PREVIEW_BYTE_LIMIT)
      return {
        status: 'fallback',
        text: preview.text,
        notice: preview.truncated ? TRUNCATED_NOTICE : ''
      }
    } catch (error) {
      if (options.signal?.aborted) throw error
    }
  }

  return { status: 'failed', failureKind, error: textFailureDescription(failureKind) }
}
