import '@/assets/global.css'
import '@greypan/web-ui'

import { describe, expect, it } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import { query } from '@/__tests__/test-utils'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import PreviewDrawer from '../index.vue'

async function waitFor(predicate: () => boolean, label: string, maxFrames = 300) {
  const startedAt = performance.now()
  for (let frame = 0; frame < maxFrames; frame++) {
    if (predicate()) return
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  }
  const elapsedMs = Math.round(performance.now() - startedAt)
  throw new Error(`Timed out waiting for: ${label} (after ${maxFrames} frames / ${elapsedMs}ms)`)
}

describe('PreviewDrawer 失败态空视图垂直居中布局', () => {
  it('图片加载失败（404/无效链接）时，web-ui-empty 应在预览容器内垂直居中且图标不被顶边裁切', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const source = {
      id: 's-404',
      type: 'url' as const,
      location: 'https://example.invalid/nonexistent.webp',
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: 'data:image/webp;base64,INVALID_CORRUPT_PAYLOAD',
      thumbnailUrl: null,
      metadata: null
    }
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: true,
          mobile: false,
          openExternal: async () => {},
          resource: {
            id: 'r-404',
            title: '【无效-404】不存在的 WebP 图片',
            note: '',
            createdAt: 0,
            updatedAt: 0,
            sources: [source],
            preferred: source,
            tags: [],
            tagNames: [],
            available: true,
            kind: ResourceKind.ResourceKindImage,
            sizeBytes: null
          }
        })
    })
    try {
      app.mount(host)
      await nextTick()

      const drawer = host.querySelector('web-ui-drawer')!
      const panel = query<HTMLDialogElement>(drawer.shadowRoot, 'dialog')
      await waitFor(() => panel.open, 'drawer panel open')
      await waitFor(
        () => host.querySelector('web-ui-empty')?.getAttribute('title') === '无法显示这张图像',
        'image failed empty state'
      )
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

      const empty = host.querySelector<HTMLElement>('web-ui-empty')!
      const container = empty.parentElement!
      const containerRect = container.getBoundingClientRect()
      const emptyRect = empty.getBoundingClientRect()

      const containerCenterY = containerRect.top + containerRect.height / 2
      const emptyCenterY = emptyRect.top + emptyRect.height / 2

      // 垂直居中且距离顶边有合理留白（不会贴顶或被裁切）
      expect(containerRect.height).toBeGreaterThan(300)
      expect(emptyRect.top - containerRect.top).toBeGreaterThan(40)
      expect(Math.abs(emptyCenterY - containerCenterY)).toBeLessThan(20)
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('文本文件读取失败时，web-ui-empty 应在预览容器内垂直居中且不被顶边裁切', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const source = {
      id: 's-txt-404',
      type: 'file' as const,
      location: '/tmp/unreadable.txt',
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: 'http://127.0.0.1:1/nonexistent.txt',
      thumbnailUrl: null,
      metadata: null
    }
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: true,
          mobile: false,
          openExternal: async () => {},
          fetchText: async () => new Response('Not Found', { status: 404 }),
          resource: {
            id: 'r-txt-404',
            title: '无法读取的文本',
            note: '',
            createdAt: 0,
            updatedAt: 0,
            sources: [source],
            preferred: source,
            tags: [],
            tagNames: [],
            available: true,
            kind: ResourceKind.ResourceKindDocument,
            sizeBytes: null
          }
        })
    })
    try {
      app.mount(host)
      await nextTick()

      const drawer = host.querySelector('web-ui-drawer')!
      const panel = query<HTMLDialogElement>(drawer.shadowRoot, 'dialog')
      await waitFor(() => panel.open, 'drawer panel open')
      await waitFor(
        () => host.querySelector('web-ui-empty')?.getAttribute('title') === '无法读取这个文件',
        'text failed empty state'
      )
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

      const empty = host.querySelector<HTMLElement>('web-ui-empty')!
      const panelRect = panel.getBoundingClientRect()
      const emptyRect = empty.getBoundingClientRect()

      const panelCenterY = panelRect.top + panelRect.height / 2
      const emptyCenterY = emptyRect.top + emptyRect.height / 2

      expect(panelRect.height).toBeGreaterThan(300)
      expect(emptyRect.top - panelRect.top).toBeGreaterThan(40)
      expect(Math.abs(emptyCenterY - panelCenterY)).toBeLessThan(20)
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('打开视频预览时不会自动聚焦播放器容器导致出现焦点环，且容器仍支持键盘聚焦', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const source = {
      id: 's-video-focus',
      type: 'file' as const,
      location: '/tmp/sample.mp4',
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: 'data:video/mp4;base64,',
      thumbnailUrl: null,
      metadata: null
    }
    const app = createApp({
      render: () =>
        h(PreviewDrawer, {
          open: true,
          mobile: false,
          openExternal: async () => {},
          resource: {
            id: 'r-video-focus',
            title: '焦点环测试视频',
            note: '',
            createdAt: 0,
            updatedAt: 0,
            sources: [source],
            preferred: source,
            tags: [],
            tagNames: [],
            available: true,
            kind: ResourceKind.ResourceKindVideo,
            sizeBytes: 1024
          }
        })
    })
    try {
      app.mount(host)
      await nextTick()

      const drawer = host.querySelector('web-ui-drawer')!
      const panel = query<HTMLDialogElement>(drawer.shadowRoot, 'dialog')
      await waitFor(() => panel.open, 'drawer panel open')

      const videoBox = host.querySelector<HTMLElement>('[data-video-focus-box]')!
      const video = host.querySelector<HTMLVideoElement>('video')!
      expect(videoBox).toBeTruthy()
      expect(video).toBeTruthy()

      video.dispatchEvent(new Event('loadeddata'))
      await nextTick()
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

      expect(document.activeElement).not.toBe(videoBox)
      expect(videoBox.matches(':focus-visible')).toBe(false)
      expect(videoBox.getAttribute('tabindex')).toBe('0')
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('空态与失败态动作按是否跳转区分光标：外链打开保留 pointer，找回资源使用 default', async () => {
    const readEmptyActionCursor = async (
      resource: {
        id: string
        title: string
        available: boolean
        kind: ResourceKind
        source: {
          id: string
          type: 'url' | 'file'
          location: string
          available: boolean
          isPreferred: boolean
          orderIndex: number
          mediaUrl: string
          thumbnailUrl: null
          metadata: null
        }
      },
      expectedActionLabel: string
    ) => {
      const host = document.createElement('div')
      document.body.append(host)
      const app = createApp({
        render: () =>
          h(PreviewDrawer, {
            open: true,
            mobile: false,
            openExternal: async () => {},
            resource: {
              id: resource.id,
              title: resource.title,
              note: '',
              createdAt: 0,
              updatedAt: 0,
              sources: [resource.source],
              preferred: resource.source,
              tags: [],
              tagNames: [],
              available: resource.available,
              kind: resource.kind,
              sizeBytes: null
            }
          })
      })
      try {
        app.mount(host)
        await nextTick()

        const drawer = host.querySelector('web-ui-drawer')!
        const panel = query<HTMLDialogElement>(drawer.shadowRoot, 'dialog')
        await waitFor(() => panel.open, 'drawer panel open')
        await waitFor(
          () => host.querySelector('web-ui-empty web-ui-button')?.textContent?.includes(expectedActionLabel) ?? false,
          `empty action: ${expectedActionLabel}`
        )
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

        const actionBtn = host.querySelector<HTMLElement>('web-ui-empty web-ui-button')!
        expect(actionBtn).toBeTruthy()
        const nativeBtn = query<HTMLButtonElement>(actionBtn.shadowRoot, 'button')
        return getComputedStyle(nativeBtn).cursor
      } finally {
        app.unmount()
        host.remove()
      }
    }

    const externalCursor = await readEmptyActionCursor(
      {
        id: 'r-ext-cursor',
        title: '外链失败态',
        available: true,
        kind: ResourceKind.ResourceKindImage,
        source: {
          id: 's-ext-cursor',
          type: 'url',
          location: 'https://example.invalid/nonexistent.webp',
          available: true,
          isPreferred: true,
          orderIndex: 0,
          mediaUrl: 'data:image/webp;base64,INVALID_CORRUPT_PAYLOAD',
          thumbnailUrl: null,
          metadata: null
        }
      },
      '在系统默认应用中打开'
    )
    expect(externalCursor).toBe('pointer')

    const recoverCursor = await readEmptyActionCursor(
      {
        id: 'r-recover-cursor',
        title: '丢失文件',
        available: false,
        kind: ResourceKind.ResourceKindImage,
        source: {
          id: 's-recover-cursor',
          type: 'file',
          location: '/tmp/missing.png',
          available: false,
          isPreferred: true,
          orderIndex: 0,
          mediaUrl: '',
          thumbnailUrl: null,
          metadata: null
        }
      },
      '找回资源'
    )
    expect(recoverCursor).toBe('default')
  })
})
