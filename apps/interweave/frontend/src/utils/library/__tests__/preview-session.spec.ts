// @vitest-environment jsdom

import { describe, expect, it } from 'vite-plus/test'
import { nextTick, ref } from 'vue'

import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import { createPreviewSession } from '../preview-session'

function fileSource(overrides: Partial<ResourceSourceView> = {}): ResourceSourceView {
  return {
    id: 'source-1',
    type: 'file',
    location: '/tmp/a.txt',
    available: true,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: '/resource-media/source-1',
    thumbnailUrl: null,
    metadata: null,
    ...overrides
  }
}

function resourceOf(preferred: ResourceSourceView | null, kind: ResourceKind, id = 'resource-1'): ResourceView {
  return {
    id,
    title: '预览目标',
    note: '',
    createdAt: 0,
    updatedAt: 0,
    sources: preferred ? [preferred] : [],
    preferred,
    tags: [],
    tagNames: [],
    available: preferred?.available ?? false,
    kind,
    sizeBytes: 1024
  }
}

describe('createPreviewSession', () => {
  it('open 为 false 时保持 closed，打开后文本类模式仅进入 loading 并在关闭时回到 closed', async () => {
    const open = ref(false)
    const resource = ref<ResourceView | null>(resourceOf(fileSource(), ResourceKind.ResourceKindDocument))
    const session = createPreviewSession({ open: () => open.value, resource: () => resource.value })

    try {
      expect(session.state.value).toEqual({ kind: 'closed' })
      expect(session.mode.value).toBe('text')

      open.value = true
      await nextTick()
      expect(session.state.value).toEqual({ kind: 'text', status: 'loading' })

      open.value = false
      await nextTick()
      expect(session.state.value).toEqual({ kind: 'closed' })
    } finally {
      session.dispose()
    }
  })

  it('Markdown 与源码文件只产出对应 loading 占位，不预取或解析内容', () => {
    const markdown = createPreviewSession({
      open: () => true,
      resource: () => resourceOf(fileSource({ location: '/tmp/doc.md' }), ResourceKind.ResourceKindDocument)
    })
    const code = createPreviewSession({
      open: () => true,
      resource: () => resourceOf(fileSource({ location: '/tmp/app.ts' }), ResourceKind.ResourceKindDocument)
    })
    try {
      expect(markdown.state.value).toEqual({ kind: 'markdown', status: 'loading' })
      expect(code.state.value).toEqual({ kind: 'code', status: 'loading' })
    } finally {
      markdown.dispose()
      code.dispose()
    }
  })

  it('dispose 停止 effectScope，后续资源切换不再更新状态', async () => {
    const resource = ref<ResourceView | null>(resourceOf(fileSource(), ResourceKind.ResourceKindDocument))
    const session = createPreviewSession({ open: () => true, resource: () => resource.value })
    expect(session.state.value).toEqual({ kind: 'text', status: 'loading' })

    session.dispose()
    resource.value = resourceOf(null, ResourceKind.ResourceKindDocument)
    await nextTick()
    expect(session.state.value).toEqual({ kind: 'text', status: 'loading' })
  })

  it('直链图片模式同 source.id 经 ReplaceSource 替换 location 时重建 mediaKey 与 src', async () => {
    const resource = ref<ResourceView | null>(
      resourceOf(
        fileSource({ id: 'src-url', type: 'url', location: 'https://example.com/v1.png', mediaUrl: null }),
        ResourceKind.ResourceKindImage
      )
    )
    const session = createPreviewSession({ open: () => true, resource: () => resource.value })

    try {
      expect(session.state.value).toEqual({
        kind: 'image',
        mediaKey: 'src-url|url|0|https://example.com/v1.png',
        src: 'https://example.com/v1.png',
        status: 'loading'
      })
      session.onMediaLoaded('src-url|url|0|https://example.com/v1.png')
      expect(session.state.value).toMatchObject({ kind: 'image', status: 'ready' })

      resource.value = resourceOf(
        fileSource({ id: 'src-url', type: 'url', location: 'https://example.com/v2.png', mediaUrl: null }),
        ResourceKind.ResourceKindImage
      )
      await nextTick()

      expect(session.state.value).toEqual({
        kind: 'image',
        mediaKey: 'src-url|url|0|https://example.com/v2.png',
        src: 'https://example.com/v2.png',
        status: 'loading'
      })
      // 迟到的旧 mediaKey 事件必须被丢弃。
      session.onMediaLoaded('src-url|url|0|https://example.com/v1.png')
      expect(session.state.value).toMatchObject({ kind: 'image', status: 'loading' })
    } finally {
      session.dispose()
    }
  })

  it('同资源 empty -> empty 切换与本地 file 来源 ReplaceSource 均能触发刷新', async () => {
    // 1. empty -> empty: source-unavailable -> no-source -> 另一个失效来源
    const missingA = fileSource({ id: 'missing-a', available: false, mediaUrl: null })
    const missingB = fileSource({ id: 'missing-b', available: false, mediaUrl: null })
    const emptyResource = ref<ResourceView | null>(resourceOf(missingA, ResourceKind.ResourceKindDocument))
    const emptySession = createPreviewSession({ open: () => true, resource: () => emptyResource.value })

    try {
      expect(emptySession.state.value).toMatchObject({
        kind: 'empty',
        reason: 'source-unavailable',
        canRecover: true,
        source: missingA
      })

      emptyResource.value = resourceOf(null, ResourceKind.ResourceKindDocument)
      await nextTick()
      expect(emptySession.state.value).toMatchObject({
        kind: 'empty',
        reason: 'no-source',
        canRecover: false,
        source: null
      })

      emptyResource.value = resourceOf(missingB, ResourceKind.ResourceKindDocument)
      await nextTick()
      expect(emptySession.state.value).toMatchObject({
        kind: 'empty',
        reason: 'source-unavailable',
        canRecover: true,
        source: missingB
      })
    } finally {
      emptySession.dispose()
    }

    // 2. 本地 file 来源 ReplaceSource 仅改 location 时重新解析预览模式
    const codeResource = ref<ResourceView | null>(
      resourceOf(
        fileSource({ id: 'src-file', location: '/tmp/a.ts', mediaUrl: '/resource-media/src-file' }),
        ResourceKind.ResourceKindDocument
      )
    )
    const codeSession = createPreviewSession({ open: () => true, resource: () => codeResource.value })

    try {
      expect(codeSession.state.value).toEqual({ kind: 'code', status: 'loading' })

      codeResource.value = resourceOf(
        fileSource({ id: 'src-file', location: '/tmp/b.txt', mediaUrl: '/resource-media/src-file' }),
        ResourceKind.ResourceKindDocument
      )
      await nextTick()
      expect(codeSession.state.value).toEqual({ kind: 'text', status: 'loading' })
    } finally {
      codeSession.dispose()
    }

    // 3. 本地 file image 来源 ReplaceSource 仅改 location 时重建 mediaKey 并回到 loading
    const imageResource = ref<ResourceView | null>(
      resourceOf(
        fileSource({ id: 'src-img', location: '/tmp/a.png', mediaUrl: '/resource-media/src-img' }),
        ResourceKind.ResourceKindImage
      )
    )
    const imageSession = createPreviewSession({ open: () => true, resource: () => imageResource.value })
    try {
      expect(imageSession.state.value).toEqual({
        kind: 'image',
        mediaKey: 'src-img|file|0|/resource-media/src-img|/tmp/a.png',
        src: '/resource-media/src-img',
        status: 'loading'
      })
      imageSession.onMediaLoaded('src-img|file|0|/resource-media/src-img|/tmp/a.png')
      expect(imageSession.state.value).toMatchObject({ status: 'ready' })

      imageResource.value = resourceOf(
        fileSource({ id: 'src-img', location: '/tmp/b.png', mediaUrl: '/resource-media/src-img' }),
        ResourceKind.ResourceKindImage
      )
      await nextTick()
      expect(imageSession.state.value).toEqual({
        kind: 'image',
        mediaKey: 'src-img|file|0|/resource-media/src-img|/tmp/b.png',
        src: '/resource-media/src-img',
        status: 'loading'
      })
    } finally {
      imageSession.dispose()
    }
  })

  it('远程 URL 图像忽略 resource.updatedAt 波动，reload() 仅对代理路径追加 refresh=1 且关闭/切换后归零', async () => {
    const remoteLoc = 'https://' + 'example.test/pic.jpg?sig=abc'
    const open = ref(true)
    const remoteImg = ref<ResourceView | null>(
      resourceOf(
        {
          ...fileSource({
            id: 'url-img-1',
            type: 'url',
            location: remoteLoc,
            mediaUrl: '/resource-media/url-img-1',
            available: true
          })
        },
        ResourceKind.ResourceKindImage
      )
    )
    const session = createPreviewSession({ open: () => open.value, resource: () => remoteImg.value })
    try {
      expect(session.state.value).toMatchObject({
        kind: 'image',
        src: '/resource-media/url-img-1',
        status: 'loading'
      })
      const initialKey = session.state.value.kind === 'image' ? session.state.value.mediaKey : ''
      session.onMediaLoaded(initialKey)
      expect(session.state.value).toMatchObject({ status: 'ready' })

      // 元数据/标签更新引起 updatedAt 变化，远程图像不应退回 loading
      remoteImg.value = { ...remoteImg.value!, updatedAt: 9999 }
      await nextTick()
      expect(session.state.value).toMatchObject({
        kind: 'image',
        mediaKey: initialKey,
        src: '/resource-media/url-img-1',
        status: 'ready'
      })

      // ReplaceSource 保留 source.id 与 mediaUrl 但更换 location 时，mediaKey 必须变化以触发重挂载加载新图
      const replacedLoc = 'https://' + 'example.test/pic-v2.jpg?sig=def'
      remoteImg.value = resourceOf(
        fileSource({
          id: 'url-img-1',
          type: 'url',
          location: replacedLoc,
          mediaUrl: '/resource-media/url-img-1',
          available: true
        }),
        ResourceKind.ResourceKindImage
      )
      await nextTick()
      const replacedKey = session.state.value.kind === 'image' ? session.state.value.mediaKey : ''
      expect(replacedKey).not.toBe(initialKey)
      expect(session.state.value).toMatchObject({
        kind: 'image',
        src: '/resource-media/url-img-1',
        status: 'loading'
      })
      session.onMediaLoaded(replacedKey)
      expect(session.state.value).toMatchObject({ status: 'ready' })

      // 手动 reload() 递增 epoch 并追加 refresh=1&r=1
      session.reload()
      await nextTick()
      expect(session.state.value).toMatchObject({
        kind: 'image',
        src: '/resource-media/url-img-1?refresh=1&r=1',
        status: 'loading'
      })
      expect(session.state.value.kind === 'image' ? session.state.value.mediaKey : '').not.toBe(initialKey)

      // 关闭再打开后 reloadEpoch 归零，重新命中缓存而不带 refresh=1
      open.value = false
      await nextTick()
      open.value = true
      await nextTick()
      expect(session.state.value).toMatchObject({
        kind: 'image',
        src: '/resource-media/url-img-1',
        status: 'loading'
      })

      // LocalServer 绝对代理地址也识别 /s/<token>/resource-media/
      const localProxyUrl = 'http://' + '127.0.0.1:43210/s/tok/resource-media/url-img-2'
      remoteImg.value = resourceOf(
        fileSource({ id: 'url-img-2', type: 'url', location: remoteLoc, mediaUrl: localProxyUrl }),
        ResourceKind.ResourceKindImage
      )
      await nextTick()
      session.reload()
      await nextTick()
      expect(session.state.value).toMatchObject({
        kind: 'image',
        src: `${localProxyUrl}?refresh=1&r=1`
      })

      // 无后端回退到外链签名 URL 时，reload() 绝不篡改外部 query
      remoteImg.value = resourceOf(
        fileSource({ id: 'url-img-3', type: 'url', location: remoteLoc, mediaUrl: null }),
        ResourceKind.ResourceKindImage
      )
      await nextTick()
      session.reload()
      await nextTick()
      expect(session.state.value).toMatchObject({
        kind: 'image',
        src: remoteLoc
      })
    } finally {
      session.dispose()
    }
  })

  it('覆盖全部 5 种 emptyReason 与 canRecover 判定', () => {
    const cases: Array<{
      resource: ResourceView
      reason: 'no-source' | 'empty-location' | 'source-unavailable' | 'media-unavailable' | 'unsupported-kind'
      canRecover: boolean
      canOpenExternal: boolean
    }> = [
      {
        resource: resourceOf(null, ResourceKind.ResourceKindDocument),
        reason: 'no-source',
        canRecover: false,
        canOpenExternal: false
      },
      {
        resource: resourceOf(fileSource({ type: 'url', location: '', mediaUrl: null }), ResourceKind.ResourceKindWeb),
        reason: 'empty-location',
        canRecover: false,
        canOpenExternal: false
      },
      {
        resource: resourceOf(fileSource({ available: false, mediaUrl: null }), ResourceKind.ResourceKindImage),
        reason: 'source-unavailable',
        canRecover: true,
        canOpenExternal: false
      },
      {
        resource: resourceOf(fileSource({ available: true, mediaUrl: null }), ResourceKind.ResourceKindImage),
        reason: 'media-unavailable',
        canRecover: false,
        canOpenExternal: true
      },
      {
        resource: resourceOf(
          fileSource({ available: true, location: '/tmp/archive.zip' }),
          ResourceKind.ResourceKindFile
        ),
        reason: 'unsupported-kind',
        canRecover: false,
        canOpenExternal: true
      }
    ]

    for (const item of cases) {
      const session = createPreviewSession({ open: () => true, resource: () => item.resource })
      try {
        expect(session.state.value).toMatchObject({
          kind: 'empty',
          reason: item.reason,
          canRecover: item.canRecover,
          canOpenExternal: item.canOpenExternal
        })
      } finally {
        session.dispose()
      }
    }
  })

  it('媒体状态支持 video 竖屏元信息与错误状态，并丢弃迟到 mediaKey 回调', async () => {
    const resource = ref<ResourceView | null>(
      resourceOf(fileSource({ id: 'v1', location: '/tmp/v.mp4', mediaUrl: '/m/v1' }), ResourceKind.ResourceKindVideo)
    )
    const session = createPreviewSession({ open: () => true, resource: () => resource.value })

    try {
      expect(session.state.value).toEqual({
        kind: 'video',
        mediaKey: 'v1|file|0|/m/v1|/tmp/v.mp4',
        src: '/m/v1',
        status: 'loading',
        portrait: false
      })
      session.onVideoMetadata('wrong-key', 100, 200)
      expect(session.state.value).toMatchObject({ portrait: false })

      session.onVideoMetadata('v1|file|0|/m/v1|/tmp/v.mp4', 100, 200)
      session.onMediaLoaded('v1|file|0|/m/v1|/tmp/v.mp4')
      expect(session.state.value).toMatchObject({ status: 'ready', portrait: true })

      session.onMediaError('wrong-key')
      expect(session.state.value).toMatchObject({ status: 'ready' })

      session.onMediaError('v1|file|0|/m/v1|/tmp/v.mp4')
      expect(session.state.value).toMatchObject({ status: 'failed' })
    } finally {
      session.dispose()
    }
  })
})
