import { computed, effectScope, ref, watch, type ComputedRef } from 'vue'

import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { allowedImageTarget, allowedLinkTarget, sanitizeInlineHtml } from './markdown-html'
import {
  readTextPreview,
  resolvePreviewTarget,
  TEXT_PREVIEW_BYTE_LIMIT,
  type PreviewEmptyReason,
  type PreviewMode,
  type TextPreviewBody
} from './preview'
import { createDefaultPreviewRenderer, type PreviewRendererPort, type RawPreviewMarkdownNode } from './preview-runtime'

export type { PreviewRendererPort, RawPreviewMarkdownNode } from './preview-runtime'

export type SafeMarkdownNode =
  | { label: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'; id?: string; html: string }
  | { label: 'p' | 'th' | 'td'; html: string }
  | { label: 'ul' | 'ol' | 'blockquote' | 'table' | 'tr'; children: SafeMarkdownNode[] }
  | { label: 'li'; html?: string; children?: SafeMarkdownNode[] }
  | { label: 'hr' }
  | { label: 'img'; src: string; alt: string; href?: string }
  | { label: 'codeblock'; html: string }

export type PreviewState =
  | { kind: 'closed' }
  | {
      kind: 'empty'
      reason: PreviewEmptyReason
      title: string
      description: string
      source: ResourceSourceView | null
      canRecover: boolean
      canReplace: boolean
      canOpenExternal: boolean
      externalTarget: string | null
    }
  | { kind: 'image'; mediaKey: string; src: string; status: 'loading' | 'ready' | 'failed' }
  | { kind: 'video'; mediaKey: string; src: string; status: 'loading' | 'ready' | 'failed'; portrait: boolean }
  | { kind: 'audio'; mediaKey: string; src: string; status: 'loading' | 'ready' | 'failed' }
  | { kind: 'text'; status: 'loading' }
  | { kind: 'text'; status: 'failed'; error: string; failureKind?: PreviewTextFailureKind }
  | { kind: 'text'; status: 'ready'; text: string; truncated: boolean; notice: string }
  | { kind: 'markdown'; status: 'loading' }
  | { kind: 'markdown'; status: 'failed'; error: string; fallbackText?: string; failureKind?: PreviewTextFailureKind }
  | { kind: 'markdown'; status: 'ready'; nodes: SafeMarkdownNode[]; truncated: boolean; notice: string }
  | { kind: 'code'; status: 'loading' }
  | { kind: 'code'; status: 'failed'; error: string; failureKind?: PreviewTextFailureKind }
  | {
      kind: 'code'
      status: 'ready'
      code: string
      highlightedHtml: string | null
      overHighlightLimit: boolean
      truncated: boolean
      notice: string
    }

export type PreviewTextFailureKind = 'io' | 'too-large' | 'invalid-utf8' | 'transport'

export interface PreviewTextFetchContext {
  resourceId: string
  sourceId: string
  sourceType: 'file' | 'url'
  location: string
  available: boolean
}

export class PreviewTextFetchError extends Error {
  readonly failureKind: PreviewTextFailureKind

  constructor(failureKind: PreviewTextFailureKind, message: string) {
    super(message)
    this.name = 'PreviewTextFetchError'
    this.failureKind = failureKind
  }
}

export interface PreviewTextResponse extends TextPreviewBody {
  ok: boolean
  status: number
}

export interface PreviewSessionPorts {
  fetchText(url: string, signal: AbortSignal, context?: PreviewTextFetchContext): Promise<PreviewTextResponse>
  renderer: PreviewRendererPort
  openExternal(target: string): Promise<void>
  limits?: {
    textByteLimit?: number
    highlightByteLimit?: number
    highlightLineLimit?: number
  }
}

export interface PreviewSessionInput {
  open: () => boolean
  resource: () => ResourceView | null
}

export interface PreviewSession {
  readonly state: ComputedRef<PreviewState>
  readonly mode: ComputedRef<PreviewMode>
  readonly source: ComputedRef<ResourceSourceView | null>
  onMediaLoaded(mediaKey: string): void
  onMediaError(mediaKey: string): void
  onVideoMetadata(mediaKey: string, width: number, height: number): void
  openMarkdownLink(href: string): void
  reload(): void
  dispose(): void
}

const DEFAULT_HIGHLIGHT_BYTE_LIMIT = 128 * 1024
const DEFAULT_HIGHLIGHT_LINE_LIMIT = 5000
const EXTERNAL_OPEN_EMPTY_REASONS = new Set<PreviewEmptyReason>(['unsupported-kind', 'media-unavailable'])

function isRemoteImageProxyPathname(pathname: string): boolean {
  return pathname.startsWith('/resource-media/') || /^\/s\/[^/]+\/resource-media\//.test(pathname)
}

function buildImagePreviewSrc(mediaUrl: string, reloadEpoch: number): string {
  if (!mediaUrl || reloadEpoch <= 0) return mediaUrl
  const isRelative = mediaUrl.startsWith('/')
  const base = typeof window !== 'undefined' && window.location?.href ? window.location.href : 'http://localhost'
  try {
    const parsed = new URL(mediaUrl, base)
    if (!isRemoteImageProxyPathname(parsed.pathname)) {
      return mediaUrl
    }
    parsed.searchParams.set('refresh', '1')
    parsed.searchParams.set('r', String(reloadEpoch))
    return isRelative ? `${parsed.pathname}${parsed.search}${parsed.hash}` : parsed.toString()
  } catch {
    return mediaUrl
  }
}

function getEmptyCopy(reason: PreviewEmptyReason): { title: string; description: string } {
  const map: Record<PreviewEmptyReason, { title: string; description: string }> = {
    'no-source': { title: '暂无可用来源', description: '该资源未关联有效文件或链接，请在详情中检查或删除此条目。' },
    'empty-location': {
      title: '暂无有效来源',
      description: '当前来源地址已清空，点击下方「更换资源」重新指定本地文件或网络链接。'
    },
    'source-unavailable': {
      title: '原文件已失效',
      description: '文件可能已被移动或重命名，点击下方「找回资源」重新定位。'
    },
    'media-unavailable': { title: '暂时无法加载预览', description: '请稍后重试，或使用系统默认应用直接打开文件。' },
    'unsupported-kind': {
      title: '暂不支持应用内预览',
      description: '当前文件格式无法直接预览，可在系统默认应用中打开查看。'
    }
  }
  return map[reason]
}

function noticeFor(_mode: 'text' | 'markdown' | 'code', truncated: boolean): string {
  return truncated ? '文件过大，仅显示开头部分。' : ''
}

function textFailureDescription(kind: PreviewTextFailureKind): string {
  if (kind === 'too-large') {
    return '文件体积超出内置预览限制（512KB），可在系统默认应用中打开查看。'
  }
  if (kind === 'invalid-utf8') {
    return '文件不是有效的 UTF-8 文本，无法在应用内预览。'
  }
  return '请检查文件是否仍在原位置，或尝试找回文件后重新预览。'
}

function sanitizeMarkdownNode(node: RawPreviewMarkdownNode): SafeMarkdownNode | null {
  switch (node.label) {
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6':
      return {
        label: node.label,
        id: node.id,
        html: sanitizeInlineHtml(node.content ?? '').html
      }
    case 'p':
    case 'th':
    case 'td':
      return {
        label: node.label,
        html: sanitizeInlineHtml(node.content ?? '').html
      }
    case 'ul':
    case 'ol':
    case 'blockquote':
    case 'table':
    case 'tr':
      return {
        label: node.label,
        children: sanitizeMarkdownNodes(node.children ?? [])
      }
    case 'li':
      if (node.children) {
        return { label: 'li', children: sanitizeMarkdownNodes(node.children) }
      }
      return { label: 'li', html: sanitizeInlineHtml(node.content ?? '').html }
    case 'hr':
      return { label: 'hr' }
    case 'img': {
      const src = allowedImageTarget(node.src ?? '')
      if (src === null) return null
      const href = node.href === undefined ? null : allowedLinkTarget(node.href)
      return { label: 'img', src, alt: node.alt ?? '', ...(href ? { href } : {}) }
    }
    case 'codeblock':
      return { label: 'codeblock', html: node.content ?? '' }
    default:
      return null
  }
}

function sanitizeMarkdownNodes(nodes: readonly RawPreviewMarkdownNode[]): SafeMarkdownNode[] {
  const result: SafeMarkdownNode[] = []
  for (const node of nodes) {
    const safe = sanitizeMarkdownNode(node)
    if (safe) result.push(safe)
  }
  return result
}

async function defaultFetchText(url: string, signal: AbortSignal): Promise<PreviewTextResponse> {
  return await fetch(url, { signal })
}

export function createPreviewSession(
  input: PreviewSessionInput,
  ports: Partial<PreviewSessionPorts> = {}
): PreviewSession {
  const fetchText = ports.fetchText ?? defaultFetchText
  const renderer = ports.renderer ?? createDefaultPreviewRenderer()
  const openExternal = ports.openExternal ?? (async () => {})
  const textByteLimit = ports.limits?.textByteLimit ?? TEXT_PREVIEW_BYTE_LIMIT
  const highlightByteLimit = ports.limits?.highlightByteLimit ?? DEFAULT_HIGHLIGHT_BYTE_LIMIT
  const highlightLineLimit = ports.limits?.highlightLineLimit ?? DEFAULT_HIGHLIGHT_LINE_LIMIT

  const scope = effectScope(true)
  const currentState = ref<PreviewState>({ kind: 'closed' })
  const reloadEpoch = ref(0)
  let generation = 0
  let abortController: AbortController | null = null

  function cancelInFlight(): number {
    generation += 1
    abortController?.abort()
    abortController = null
    return generation
  }

  const target = scope.run(() => computed(() => resolvePreviewTarget(input.resource())))!
  const effectiveSrc = scope.run(() => computed(() => target.value.mediaUrl ?? target.value.externalTarget ?? ''))!
  const isRemoteUrlImage = scope.run(() =>
    computed(() => target.value.source?.type === 'url' && target.value.mode === 'image')
  )!
  // 远程图像仅按 source 身份/地址与手动 reloadEpoch 变更；元数据/标签/标题刷新引起的 updatedAt 变化不重建 <img>。
  const updatedAtKey = scope.run(() =>
    computed(() => (isRemoteUrlImage.value ? 0 : (input.resource()?.updatedAt ?? 0)))
  )!
  const currentMediaKey = scope.run(() =>
    computed(() => {
      const source = target.value.source
      const locationPart =
        source?.type === 'file' || (source?.type === 'url' && source.location !== effectiveSrc.value)
          ? `|${source.location}`
          : ''
      const reloadPart = reloadEpoch.value > 0 ? `|r${reloadEpoch.value}` : ''
      return `${source?.id ?? ''}|${source?.type ?? ''}|${updatedAtKey.value}|${effectiveSrc.value}${locationPart}${reloadPart}`
    })
  )!
  const state = scope.run(() => computed(() => currentState.value))!
  const mode = scope.run(() => computed(() => target.value.mode))!
  const source = scope.run(() => computed(() => target.value.source))!

  async function loadTextPipeline(
    mode: 'text' | 'markdown' | 'code',
    mediaUrl: string,
    language: string | undefined,
    request: number,
    context?: PreviewTextFetchContext
  ): Promise<void> {
    const controller = new AbortController()
    abortController = controller
    currentState.value = { kind: mode, status: 'loading' }

    let previewText: string
    let truncated: boolean
    let byteLength: number
    try {
      const response = await fetchText(mediaUrl, controller.signal, context)
      if (!response.ok) throw new PreviewTextFetchError('transport', `读取失败（HTTP ${response.status}）`)
      const preview = await readTextPreview(response, textByteLimit)
      if (request !== generation) return
      previewText = preview.text
      truncated = preview.truncated
      byteLength = preview.byteLength
    } catch (cause) {
      if (request !== generation) return
      console.error('读取文件预览失败', cause)
      const failureKind: PreviewTextFailureKind =
        cause instanceof PreviewTextFetchError ? cause.failureKind : cause instanceof TypeError ? 'transport' : 'io'
      currentState.value = {
        kind: mode,
        status: 'failed',
        error: textFailureDescription(failureKind),
        failureKind
      }
      return
    }

    const notice = noticeFor(mode, truncated)

    if (mode === 'text') {
      currentState.value = { kind: 'text', status: 'ready', text: previewText, truncated, notice }
      return
    }

    if (mode === 'markdown') {
      try {
        const parsed = await renderer.parseMarkdown(previewText)
        if (request !== generation) return
        const nodes = sanitizeMarkdownNodes(parsed.nodes)
        currentState.value = { kind: 'markdown', status: 'ready', nodes, truncated, notice }
      } catch (cause) {
        if (request !== generation) return
        console.error('解析 Markdown 预览失败', cause)
        currentState.value = {
          kind: 'markdown',
          status: 'failed',
          error: '无法按文档渲染，请改用纯文本预览。',
          fallbackText: previewText
        }
      }
      return
    }

    const overHighlightLimit = byteLength > highlightByteLimit || previewText.split('\n').length > highlightLineLimit
    if (!language || overHighlightLimit) {
      currentState.value = {
        kind: 'code',
        status: 'ready',
        code: previewText,
        highlightedHtml: null,
        overHighlightLimit,
        truncated,
        notice
      }
      return
    }

    try {
      const highlightedHtml = await renderer.highlightCode(previewText, language)
      if (request !== generation) return
      currentState.value = {
        kind: 'code',
        status: 'ready',
        code: previewText,
        highlightedHtml,
        overHighlightLimit: false,
        truncated,
        notice
      }
    } catch {
      if (request !== generation) return
      currentState.value = {
        kind: 'code',
        status: 'ready',
        code: previewText,
        highlightedHtml: null,
        overHighlightLimit: false,
        truncated,
        notice
      }
    }
  }

  scope.run(() => {
    watch(
      [() => input.open(), () => target.value.source?.id ?? null, () => target.value.source?.location ?? ''],
      () => {
        if (reloadEpoch.value !== 0) {
          reloadEpoch.value = 0
        }
      },
      { flush: 'sync' }
    )

    watch(
      [
        () => input.open(),
        () => input.resource()?.id ?? null,
        () => target.value.mode,
        () => effectiveSrc.value,
        () => target.value.source?.id ?? null,
        () => target.value.source?.type ?? null,
        () => target.value.source?.location ?? '',
        () => updatedAtKey.value,
        () => target.value.emptyReason ?? null,
        () => target.value.language ?? '',
        () => reloadEpoch.value
      ],
      ([open]) => {
        const request = cancelInFlight()
        if (!open) {
          currentState.value = { kind: 'closed' }
          return
        }
        const resolved = target.value
        if (resolved.mode === 'empty' && resolved.emptyReason) {
          const copy = getEmptyCopy(resolved.emptyReason)
          currentState.value = {
            kind: 'empty',
            reason: resolved.emptyReason,
            title: copy.title,
            description: copy.description,
            source: resolved.source,
            canRecover: resolved.emptyReason === 'source-unavailable' && resolved.source !== null,
            canReplace: resolved.emptyReason === 'empty-location' && resolved.source !== null,
            canOpenExternal: EXTERNAL_OPEN_EMPTY_REASONS.has(resolved.emptyReason) && Boolean(resolved.externalTarget),
            externalTarget: resolved.externalTarget
          }
          return
        }
        if (resolved.mode === 'image') {
          currentState.value = {
            kind: 'image',
            mediaKey: currentMediaKey.value,
            src: buildImagePreviewSrc(resolved.mediaUrl ?? '', reloadEpoch.value),
            status: 'loading'
          }
          return
        }
        if (resolved.mode === 'video') {
          currentState.value = {
            kind: 'video',
            mediaKey: currentMediaKey.value,
            src: resolved.mediaUrl ?? '',
            status: 'loading',
            portrait: false
          }
          return
        }
        if (resolved.mode === 'audio') {
          currentState.value = {
            kind: 'audio',
            mediaKey: currentMediaKey.value,
            src: resolved.mediaUrl ?? '',
            status: 'loading'
          }
          return
        }
        if (
          (resolved.mode === 'text' || resolved.mode === 'markdown' || resolved.mode === 'code') &&
          resolved.mediaUrl
        ) {
          const currentResource = input.resource()
          const context: PreviewTextFetchContext | undefined =
            currentResource && resolved.source
              ? {
                  resourceId: currentResource.id,
                  sourceId: resolved.source.id,
                  sourceType: resolved.source.type,
                  location: resolved.source.location,
                  available: Boolean(resolved.source.available)
                }
              : undefined
          void loadTextPipeline(resolved.mode, resolved.mediaUrl, resolved.language, request, context)
        }
      },
      { immediate: true }
    )
  })

  function onMediaLoaded(mediaKey: string) {
    const state = currentState.value
    if ((state.kind === 'image' || state.kind === 'video' || state.kind === 'audio') && state.mediaKey === mediaKey) {
      currentState.value = { ...state, status: 'ready' }
    }
  }

  function onMediaError(mediaKey: string) {
    const state = currentState.value
    if ((state.kind === 'image' || state.kind === 'video' || state.kind === 'audio') && state.mediaKey === mediaKey) {
      currentState.value = { ...state, status: 'failed' }
    }
  }

  function onVideoMetadata(mediaKey: string, width: number, height: number) {
    const state = currentState.value
    if (state.kind === 'video' && state.mediaKey === mediaKey) {
      currentState.value = { ...state, portrait: height > width }
    }
  }

  function openMarkdownLink(href: string) {
    const targetHref = allowedLinkTarget(href)
    if (targetHref === null) return
    void openExternal(targetHref)
  }

  function reload() {
    reloadEpoch.value += 1
  }

  function dispose() {
    cancelInFlight()
    scope.stop()
  }

  return {
    state,
    mode,
    source,
    onMediaLoaded,
    onMediaError,
    onVideoMetadata,
    openMarkdownLink,
    reload,
    dispose
  }
}
