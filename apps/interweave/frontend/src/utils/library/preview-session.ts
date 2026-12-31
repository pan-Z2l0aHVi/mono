import { computed, effectScope, ref, watch, type ComputedRef } from 'vue'

import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { resolvePreviewTarget, type PreviewEmptyReason, type PreviewMode } from './preview'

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
  | { kind: 'text' | 'markdown' | 'code'; status: 'loading' }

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
  reload(): void
  dispose(): void
}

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

/**
 * 预览会话状态机：负责媒体/空态与文本类资源的模式判定。
 * 文本/Markdown/代码的实际读取与编辑由 PreviewRawEditor 独占（一次 readResourceText），
 * 这里只给出 loading 占位，不再预取全文或做 Markdown AST / shiki 高亮。
 */
export function createPreviewSession(input: PreviewSessionInput): PreviewSession {
  const scope = effectScope(true)
  const currentState = ref<PreviewState>({ kind: 'closed' })
  const reloadEpoch = ref(0)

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
        () => reloadEpoch.value
      ],
      ([open]) => {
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
        if (resolved.mode === 'text' || resolved.mode === 'markdown' || resolved.mode === 'code') {
          currentState.value = { kind: resolved.mode, status: 'loading' }
          return
        }
        currentState.value = { kind: 'closed' }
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

  function reload() {
    reloadEpoch.value += 1
  }

  function dispose() {
    scope.stop()
  }

  return {
    state,
    mode,
    source,
    onMediaLoaded,
    onMediaError,
    onVideoMetadata,
    reload,
    dispose
  }
}
