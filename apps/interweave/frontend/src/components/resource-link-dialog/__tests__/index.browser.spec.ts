import '@/assets/global.css'
import '@greypan/web-ui'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick } from 'vue'

import ReplaceResourceDialog from '@/app/components/app-layout/components/replace-resource-dialog/index.vue'
import AddDialog from '@/pages/library/-components/add-dialog/index.vue'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

async function settleFrame() {
  await nextTick()
  await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
}

function createThemedHost() {
  const host = document.createElement('web-ui-theme')
  host.setAttribute('appearance', 'light')
  document.body.append(host)
  hosts.push(host)
  return host
}

function mustQuery<T extends Element>(root: ParentNode | null | undefined, selector: string): T {
  const found = root?.querySelector<T>(selector)
  if (!found) throw new Error(`Expected element matching selector: ${selector}`)
  return found
}

describe('ResourceLinkDialog / ReplaceResourceDialog 交互与布局回归', () => {
  it('导入链接弹窗支持键入点击提交、Enter 正常换行以及 Ctrl/Cmd+Enter 快捷提交', async () => {
    const onAddUrl = vi.fn<(urls: string[]) => void>()
    const host = createThemedHost()

    const app = createApp({
      render: () =>
        h(AddDialog, {
          open: true,
          queue: [],
          busy: false,
          mobile: false,
          tagColors: {},
          previews: {},
          progress: { done: 0, total: 0 },
          onAddUrl
        })
    })
    apps.push(app)
    app.mount(host)
    await settleFrame()

    const openLinkBtn = mustQuery<HTMLElement>(host, 'web-ui-button[aria-label="导入链接"]')
    await userEvent.click(openLinkBtn)
    await settleFrame()

    const linkDialog = [...host.querySelectorAll<HTMLElement>('web-ui-dialog')].find(dialog =>
      dialog.textContent?.includes('导入链接')
    )
    if (!linkDialog) throw new Error('Expected link import dialog containing "导入链接"')
    const nativeLinkDialog = mustQuery<HTMLDialogElement>(linkDialog.shadowRoot, 'dialog')
    await vi.waitFor(() => expect(nativeLinkDialog.open).toBe(true), { timeout: 2000 })

    const textareaHost = mustQuery<HTMLElement & { value: string; shadowRoot: ShadowRoot | null }>(
      host,
      'web-ui-textarea[aria-label="新链接"]'
    )
    const nativeTextarea = mustQuery<HTMLTextAreaElement>(textareaHost.shadowRoot, 'textarea')
    await userEvent.click(nativeTextarea)
    await userEvent.fill(nativeTextarea, 'https://www.npmjs.com/package/@greypan/codeblock-sandbox?activeTab=versions')
    await settleFrame()

    const submitBtn = [...linkDialog.querySelectorAll<HTMLElement>('web-ui-button')].find(b =>
      b.textContent?.includes('添加')
    )
    if (!submitBtn) throw new Error('Expected submit button containing "添加"')
    await vi.waitFor(() => expect(submitBtn.hasAttribute('disabled')).toBe(false), { timeout: 2000 })
    await userEvent.click(submitBtn)
    await vi.waitFor(() => expect(onAddUrl).toHaveBeenCalledTimes(1), { timeout: 2000 })
    expect(onAddUrl).toHaveBeenLastCalledWith([
      'https://www.npmjs.com/package/@greypan/codeblock-sandbox?activeTab=versions'
    ])
    // 等待导入链接弹窗完成退场过渡并退出 top layer，避免下层 AddDialog 仍处于原生 modal inert 时点丢重开按钮。
    await vi.waitFor(() => expect(nativeLinkDialog.open).toBe(false), { timeout: 2000 })

    // 第二次打开：Enter 仅换行不误提交，Ctrl+Enter 提交全部链接
    await userEvent.click(openLinkBtn)
    await vi.waitFor(() => expect(nativeLinkDialog.open).toBe(true), { timeout: 2000 })
    await settleFrame()
    await userEvent.click(nativeTextarea)
    await userEvent.fill(nativeTextarea, 'https://github.com/pan-Z2l0aHVi/mono/pulls')
    await userEvent.keyboard('{Enter}')
    await settleFrame()
    expect(onAddUrl).toHaveBeenCalledTimes(1)
    await userEvent.type(nativeTextarea, 'localhost:3000/docs')
    await userEvent.keyboard('{Control>}{Enter}{/Control}')
    await vi.waitFor(() => expect(onAddUrl).toHaveBeenCalledTimes(2), { timeout: 2000 })
    expect(onAddUrl).toHaveBeenLastCalledWith([
      'https://github.com/pan-Z2l0aHVi/mono/pulls',
      'http://localhost:3000/docs'
    ])
  })

  it('ReplaceResourceDialog 空态预览区域填满主体剩余高度且字号满足 12px 下限与层级关系', async () => {
    const host = createThemedHost()
    const source: ResourceSourceView = {
      id: 'src-1',
      type: 'file',
      location: '/Users/demo/Movies/Media/Anime/玉衡星落.mp4',
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: '/resource-media/src-1',
      thumbnailUrl: null,
      metadata: null
    }
    const resource: ResourceView = {
      id: 'res-1',
      title: '玉衡星落',
      kind: ResourceKind.ResourceKindVideo,
      note: '',
      tags: [],
      tagNames: [],
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      available: true,
      sizeBytes: 1024,
      preferred: source,
      sources: [source]
    }

    const app = createApp({
      render: () =>
        h(ReplaceResourceDialog, {
          open: true,
          resource,
          source,
          busy: false,
          conflicts: [],
          chooseFilePath: async () => null
        })
    })
    apps.push(app)
    app.mount(host)
    await settleFrame()

    const body = mustQuery<HTMLElement>(host, '[data-replace-dialog-body]')
    const emptyPreview = mustQuery<HTMLElement>(host, '[data-replace-preview-empty]')
    const bodyRect = body.getBoundingClientRect()
    const emptyRect = emptyPreview.getBoundingClientRect()

    // 空态预览区域应贴合主体底部（无大块留白）并占据可观垂直空间
    expect(Math.abs(bodyRect.bottom - emptyRect.bottom)).toBeLessThanOrEqual(2)
    expect(emptyRect.height).toBeGreaterThan(bodyRect.height * 0.35)

    // 字号层级校验：正文 >= 14px，说明文本 >= 12px，且正文 > 说明文本
    const bodyFontSize = Number.parseFloat(getComputedStyle(document.body).fontSize)
    const emptyPrompt = mustQuery<HTMLElement>(emptyPreview, 'span:last-child')
    const caption = mustQuery<HTMLElement>(host, '[data-replace-dialog-body] p')
    const promptSize = Number.parseFloat(getComputedStyle(emptyPrompt).fontSize)
    const captionSize = Number.parseFloat(getComputedStyle(caption).fontSize)
    expect(captionSize).toBeGreaterThanOrEqual(12)
    expect(bodyFontSize).toBeGreaterThanOrEqual(14)
    expect(promptSize).toBeGreaterThan(captionSize)
  })
})
