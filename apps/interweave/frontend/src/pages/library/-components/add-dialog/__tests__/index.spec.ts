// @vitest-environment jsdom

import type * as WebUiModule from '@greypan/web-ui'
import type { WebUiButton, WebUiDialog, WebUiDropdownItem, WebUiTextarea } from '@greypan/web-ui'
import { imagePreview } from '@greypan/web-ui/components/image-preview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import { stubLayout } from '@/__tests__/fixtures/virtual-layout'
import type { LibraryQueueItem } from '@/services/library'
import type { PreviewLeaseEntry } from '@/utils/library/preview-lease'

import {
  ResourceKind,
  TagColor
} from '../../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import AddDialog from '../index.vue'

const toastError = vi.hoisted(() => vi.fn<(message: string, options: { position: string }) => string>())
const readClipboardText = vi.hoisted(() => vi.fn<() => Promise<string>>())
const readClipboardContent = vi.hoisted(() =>
  vi.fn<() => Promise<{ text: string; html?: string; base_url?: string }>>()
)

vi.mock('@greypan/web-ui/components/toast', async importOriginal => {
  const actual = await importOriginal<{ toast: typeof WebUiModule.toast }>()
  return {
    ...actual,
    toast: { ...actual.toast, error: toastError }
  }
})

vi.mock('@greypan/web-ui/components/image-preview', () => ({
  imagePreview: vi.fn<(options: WebUiModule.ImagePreviewOptions) => WebUiModule.ImagePreviewHandle>()
}))

// 浏览器预览不再由产品 mock runtime 提供剪贴板；组件用例只替换这组系统能力。
vi.mock('@/services/library', () => ({
  createLibraryRuntime: () => ({ isAvailable: true, system: { readClipboardText, readClipboardContent } })
}))

const openPreview = vi.mocked(imagePreview)

function queueItem(overrides: Partial<LibraryQueueItem> = {}): LibraryQueueItem {
  return {
    id: 'queue-item',
    kind: 'file',
    resourceKind: ResourceKind.ResourceKindImage,
    title: '待添加图片',
    location: '/tmp/photo.png',
    tags: [],
    previewToken: 'opaque-token',
    mediaUrl: '/pending-resource-media/opaque-token',
    ...overrides
  }
}

/** 渲染读 lease.entries：单测按队列项的结算簿记构造等价条目。 */
function previewsFor(queue: LibraryQueueItem[]) {
  const previews: Record<string, PreviewLeaseEntry | undefined> = {}
  for (const item of queue) {
    if (item.previewToken && item.mediaUrl) {
      previews[item.id] = {
        kind: item.resourceKind,
        token: item.previewToken,
        mediaUrl: item.mediaUrl,
        path: item.location
      }
    }
  }
  return previews
}

function mountDialog(
  queue: LibraryQueueItem[],
  listeners: {
    onRename?: (itemId: string, title: string) => void
    onEditTags?: (item: LibraryQueueItem) => void
    onRequestFilePaths?: (clipboardText?: string) => void
    onAddUrl?: (urls: string[]) => void
    onPickFiles?: () => void
    onPickFilesOnly?: () => void
    onPickDirectories?: () => void
    onClosed?: () => void
    'onUpdate:open'?: (open: boolean) => void
  } = {},
  options: {
    mobile?: boolean
    open?: boolean
    tagColors?: Record<string, TagColor>
    busy?: boolean
    progress?: { done: number; total: number }
  } = {}
) {
  const host = document.createElement('div')
  document.body.append(host)
  const open = ref(options.open ?? true)
  const app = createApp({
    render: () =>
      h(AddDialog, {
        open: open.value,
        queue,
        busy: options.busy ?? false,
        mobile: options.mobile ?? false,
        tagColors: options.tagColors ?? {},
        previews: previewsFor(queue),
        progress: options.progress ?? { done: 0, total: 0 },
        ...listeners
      })
  })
  app.mount(host)
  return {
    host,
    setOpen: async (value: boolean) => {
      open.value = value
      await nextTick()
    },
    close: () => {
      app.unmount()
      host.remove()
    }
  }
}

function button(host: HTMLElement, label: string) {
  const element = [...host.querySelectorAll<WebUiModule.WebUiButton>('web-ui-button')].find(
    candidate => candidate.getAttribute('aria-label') === label
  )
  if (!element) throw new Error(`button ${label} not found`)
  return element
}

/** 按可见文案找按钮：弹窗主按钮只有文案，没有 aria-label。 */
function buttonByText(host: HTMLElement, text: string) {
  const element = [...host.querySelectorAll<WebUiButton>('web-ui-button')].find(
    candidate => candidate.textContent?.trim() === text
  )
  if (!element) throw new Error(`button ${text} not found`)
  return element
}

function previewHandle(): WebUiModule.ImagePreviewHandle {
  let settle: () => void = () => undefined
  const closed = new Promise<void>(resolve => {
    settle = resolve
  })
  return {
    index: 0,
    scale: 1,
    images: [],
    closed,
    next: vi.fn<() => void>(),
    prev: vi.fn<() => void>(),
    goTo: vi.fn<(index: number) => void>(),
    zoomIn: vi.fn<() => void>(),
    zoomOut: vi.fn<() => void>(),
    resetZoom: vi.fn<() => void>(),
    close: vi.fn<() => void>(() => settle())
  }
}

describe('AddDialog', () => {
  let restoreLayout: (() => void) | null = null

  beforeEach(() => {
    openPreview.mockReset()
    toastError.mockClear()
    readClipboardText.mockReset()
    restoreLayout = stubLayout()
  })

  afterEach(() => {
    restoreLayout?.()
    restoreLayout = null
  })

  it('内部 web-ui-dialog 的 closed 事件透传给宿主', async () => {
    const onClosed = vi.fn<() => void>()
    const mounted = mountDialog([queueItem()], { onClosed })
    try {
      mounted.host.querySelector('web-ui-dialog')!.dispatchEvent(new CustomEvent('closed'))
      await nextTick()
      expect(onClosed).toHaveBeenCalledOnce()
    } finally {
      mounted.close()
    }
  })

  it('点按上传区把文件与文件夹的选择意图统一交给页面', async () => {
    const onPickFiles = vi.fn<() => void>()
    const mounted = mountDialog([], { onPickFiles })
    try {
      const dropZone = mounted.host.querySelector<HTMLButtonElement>('[data-file-drop-target="library-add-files"]')
      expect(dropZone).toBeTruthy()
      expect(dropZone?.textContent).toContain('拖入文件或文件夹')
      expect(dropZone).not.toBeNull()
      dropZone!.click()
      await nextTick()
      expect(onPickFiles).toHaveBeenCalledOnce()
    } finally {
      mounted.close()
    }
  })

  it('Windows 端上传区通过下拉菜单分别触发选择文件与选择文件夹', async () => {
    vi.stubGlobal('_wails', { environment: { OS: 'windows', Arch: 'amd64' } })
    const onPickFiles = vi.fn<() => void>()
    const onPickFilesOnly = vi.fn<() => void>()
    const onPickDirectories = vi.fn<() => void>()
    const mounted = mountDialog([], { onPickFiles, onPickFilesOnly, onPickDirectories })
    try {
      const dropdown = mounted.host.querySelector('web-ui-dropdown')
      expect(dropdown).toBeTruthy()
      const dropZone = dropdown?.querySelector<HTMLButtonElement>(
        'button[slot="trigger"][data-file-drop-target="library-add-files"]'
      )
      expect(dropZone).toBeTruthy()
      const items = [...(dropdown?.querySelectorAll<WebUiDropdownItem>('web-ui-dropdown-item') ?? [])]
      const fileItem = items.find(el => el.textContent?.includes('选择文件'))
      const dirItem = items.find(el => el.textContent?.includes('选择文件夹'))
      expect(fileItem).toBeTruthy()
      expect(dirItem).toBeTruthy()
      const dropdownEl = dropdown as WebUiModule.WebUiDropdown
      dropdownEl.open = true
      expect(fileItem).toBeTruthy()
      fileItem!.click()
      expect(dropdownEl.open).toBe(false)
      dropdownEl.open = true
      expect(dirItem).toBeTruthy()
      dirItem!.click()
      expect(dropdownEl.open).toBe(false)
      await nextTick()
      expect(onPickFiles).not.toHaveBeenCalled()
      expect(onPickFilesOnly).toHaveBeenCalledOnce()
      expect(onPickDirectories).toHaveBeenCalledOnce()
    } finally {
      mounted.close()
      vi.unstubAllGlobals()
    }
  })

  it('加载中的确认按钮展示已导入/总数进度比，空闲时保留原文案', async () => {
    const busy = mountDialog([queueItem()], {}, { busy: true, progress: { done: 3, total: 8 } })
    const idle = mountDialog([queueItem()], {}, { progress: { done: 8, total: 8 } })
    try {
      const findByText = (host: HTMLElement, text: string) =>
        [...host.querySelectorAll<WebUiButton>('web-ui-button')].find(b => b.textContent?.trim() === text)
      expect(findByText(busy.host, '3 / 8')).toBeTruthy()
      expect(findByText(idle.host, '确认导入')).toBeTruthy()
      expect(findByText(idle.host, '8 / 8')).toBeUndefined()
    } finally {
      busy.close()
      idle.close()
    }
  })

  it('导入链接弹窗从混排文本提取多条链接，确认后批量入队，取消不导入', async () => {
    const addUrl = vi.fn<(urls: string[]) => void>()
    const mounted = mountDialog([], { onAddUrl: addUrl })
    try {
      button(mounted.host, '导入链接').click()
      await nextTick()
      const textarea = mounted.host.querySelector<WebUiTextarea>('web-ui-textarea[aria-label="新链接"]')!
      // 空输入时主按钮禁用，不会把空批次交给队列。
      const emptyConfirm = buttonByText(mounted.host, '添加链接')
      expect(emptyConfirm.hasAttribute('disabled')).toBe(true)

      textarea.value = '看看 https://example.com/a 和 example.com/b'
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
      const confirmButton = await vi.waitFor(() => buttonByText(mounted.host, '添加 2 条链接'))
      confirmButton.click()
      await vi.waitFor(() => expect(addUrl).toHaveBeenCalledOnce())
      expect(addUrl).toHaveBeenCalledWith(['https://example.com/a', 'https://example.com/b'])

      button(mounted.host, '导入链接').click()
      await nextTick()
      const dialogs = mounted.host.querySelectorAll('web-ui-dialog')
      const cancel = [...dialogs[1].querySelectorAll<WebUiButton>('web-ui-button')].find(
        candidate => candidate.textContent?.trim() === '取消'
      )!
      cancel.click()
      await nextTick()
      expect(addUrl).toHaveBeenCalledOnce()
    } finally {
      mounted.close()
    }
  })

  it('粘贴链接按钮读取剪贴板文本与 HTML 并填入输入框', async () => {
    readClipboardContent.mockResolvedValueOnce({ text: 'https://example.com/first' }).mockResolvedValueOnce({
      text: 'https://example.com/latest',
      html: '<a href="/docs/a">a</a>',
      base_url: 'https://example.com/base/'
    })
    const mounted = mountDialog([])
    try {
      button(mounted.host, '导入链接').click()
      await nextTick()
      const textarea = mounted.host.querySelector<WebUiTextarea>('web-ui-textarea[aria-label="新链接"]')!
      button(mounted.host, '粘贴链接').click()
      await vi.waitFor(() => expect(textarea.value).toBe('https://example.com/first'))
      button(mounted.host, '粘贴链接').click()
      await vi.waitFor(() => expect(textarea.value).toBe('https://example.com/latest'))
      expect(readClipboardContent).toHaveBeenCalledTimes(2)
      // HTML 锚点与相对链接在粘贴时一并进入预览：文本一条 + 锚点一条。
      await vi.waitFor(() => expect(buttonByText(mounted.host, '添加 2 条链接')).toBeTruthy())
    } finally {
      mounted.close()
    }
  })

  it('剪贴板仅包含 HTML 锚点且纯文本为空时，导入链接弹窗仍可直接提交', async () => {
    readClipboardContent.mockResolvedValueOnce({
      text: '',
      html: '<a href="https://www.npmjs.com/package/@greypan/codeblock-sandbox">codeblock-sandbox</a>'
    })
    const addUrl = vi.fn<(urls: string[]) => void>()
    const mounted = mountDialog([], { onAddUrl: addUrl })
    try {
      button(mounted.host, '导入链接').click()
      await nextTick()
      button(mounted.host, '粘贴链接').click()
      await vi.waitFor(() => expect(buttonByText(mounted.host, '添加 1 条链接')).toBeTruthy())
      buttonByText(mounted.host, '添加 1 条链接').click()
      await vi.waitFor(() => expect(addUrl).toHaveBeenCalledOnce())
      expect(addUrl).toHaveBeenCalledWith(['https://www.npmjs.com/package/@greypan/codeblock-sandbox'])
    } finally {
      mounted.close()
    }
  })

  it('图片加载后只显示真实缩略图，非媒体项显示 fallback', async () => {
    const imageItem = queueItem()
    const documentItem = queueItem({
      id: 'document-item',
      resourceKind: ResourceKind.ResourceKindDocument,
      title: '待添加文档',
      location: '/tmp/notes.md',
      previewToken: null,
      mediaUrl: null
    })
    const mounted = mountDialog([imageItem, documentItem])

    try {
      await nextTick()
      const thumbnails = mounted.host.querySelectorAll('[data-queue-thumbnail]')
      const imageThumbnail = thumbnails[0]
      const documentThumbnail = thumbnails[1]
      const image = imageThumbnail?.querySelector('img')
      if (!imageThumbnail || !documentThumbnail || !image) throw new Error('queue thumbnails were not rendered')

      expect(image.getAttribute('src')).toBe('/pending-resource-media/opaque-token')
      // 防闪烁：加载初期（<250ms）不先渲染 fallback icon 与 spinner
      expect(imageThumbnail.querySelector('web-ui-icon')).toBeNull()
      expect(imageThumbnail.querySelector('[data-thumbnail-spinner]')).toBeNull()
      image.dispatchEvent(new Event('load'))
      await nextTick()
      expect(imageThumbnail.querySelector('img')).toBe(image)
      expect(imageThumbnail.querySelector('web-ui-icon')).toBeNull()
      expect(documentThumbnail.querySelector('img')).toBeNull()
      expect(documentThumbnail.querySelector('web-ui-icon')).not.toBeNull()
    } finally {
      mounted.close()
    }
  })

  it('editable-text 同时只编辑一个队列项，change 提交而 cancel 放弃', async () => {
    const first = queueItem({ id: 'first', title: '第一项' })
    const second = queueItem({ id: 'second', title: '第二项', location: '/tmp/second.png' })
    const rename = vi.fn<(itemId: string, title: string) => void>()
    const mounted = mountDialog([first, second], { onRename: rename })

    try {
      await nextTick()
      button(mounted.host, '重命名').click()
      await nextTick()
      await nextTick()
      expect(mounted.host.querySelectorAll('web-ui-editable-text')).toHaveLength(1)

      button(mounted.host, '重命名').click()
      await nextTick()
      await nextTick()
      const editors = mounted.host.querySelectorAll<WebUiModule.WebUiEditableText>('web-ui-editable-text')
      expect(editors).toHaveLength(1)
      expect(editors[0]?.value).toBe('第二项')

      const editor = editors[0]
      if (!editor) throw new Error('editable text was not rendered')
      editor.value = '改名后的第二项'
      editor.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      await nextTick()
      expect(rename).toHaveBeenCalledOnce()
      expect(rename).toHaveBeenCalledWith('second', '改名后的第二项')
      expect(mounted.host.querySelector('web-ui-editable-text')).toBeNull()

      button(mounted.host, '重命名').click()
      await nextTick()
      await nextTick()
      const cancelled = mounted.host.querySelector<WebUiModule.WebUiEditableText>('web-ui-editable-text')
      if (!cancelled) throw new Error('editable text was not rendered')
      cancelled.value = '不会提交'
      cancelled.dispatchEvent(new Event('cancel'))
      await nextTick()
      expect(rename).toHaveBeenCalledOnce()
      expect(mounted.host.querySelector('web-ui-editable-text')).toBeNull()
    } finally {
      mounted.close()
    }
  })

  it('链接项的编辑框从显示的主机名起步，没改就不算改名', async () => {
    const linkItem = queueItem({
      id: 'link-item',
      kind: 'url',
      resourceKind: ResourceKind.ResourceKindWeb,
      title: '',
      location: 'https://example.com/article',
      previewToken: null,
      mediaUrl: null
    })
    const rename = vi.fn<(itemId: string, title: string) => void>()
    const mounted = mountDialog([linkItem], { onRename: rename })

    try {
      await nextTick()
      expect(mounted.host.textContent).toContain('example.com')

      button(mounted.host, '重命名').click()
      await nextTick()
      await nextTick()
      const editor = mounted.host.querySelector<WebUiModule.WebUiEditableText>('web-ui-editable-text')
      if (!editor) throw new Error('编辑态未渲染')
      expect(editor.value).toBe('example.com')

      editor.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      await nextTick()
      expect(rename).not.toHaveBeenCalled()

      button(mounted.host, '重命名').click()
      await nextTick()
      await nextTick()
      const renamed = mounted.host.querySelector<WebUiModule.WebUiEditableText>('web-ui-editable-text')
      if (!renamed) throw new Error('编辑态未渲染')
      renamed.value = '我起的名字'
      renamed.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      await nextTick()
      expect(rename).toHaveBeenCalledExactlyOnceWith('link-item', '我起的名字')
    } finally {
      mounted.close()
    }
  })

  /*
   * 回归（#188）：paste 事件要带上剪贴板文本，否则页面拿不到链接。工具栏 button 那条路径
   * 本来就没有文本（走 OS 剪贴板文件接口），因此只有事件路径需要把文本带上去。
   */
  it('paste 事件把剪贴板文本交给页面，弹窗关闭时不响应', async () => {
    const requestFilePaths = vi.fn<(clipboardText?: string) => void>()
    const mounted = mountDialog([], { onRequestFilePaths: requestFilePaths })

    function paste(text: string) {
      const event = new Event('paste', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } })
      window.dispatchEvent(event)
    }

    try {
      await nextTick()
      paste('https://example.com/article')
      expect(requestFilePaths).toHaveBeenCalledExactlyOnceWith('https://example.com/article')

      await mounted.setOpen(false)
      paste('https://example.com/other')
      expect(requestFilePaths).toHaveBeenCalledOnce()
    } finally {
      mounted.close()
    }
  })

  /*
   * 回归：监听器在 window 上，而编辑控件封在 web-ui 的 shadow 里（editable-text 的编辑层
   * 是 shadow 内的 <textarea>）。paste 是 composed 的，冒到 window 时 event.target 已被
   * retarget 成 shadow host，host 上的 closest() 不跨 shadow 边界——守卫漏掉真正的编辑
   * 控件，「在名称里按 Cmd+V」会当成往队列里粘贴，把剪贴板里的链接也顺带入队。
   */
  it('shadow 内的编辑控件里粘贴不触发入队', async () => {
    const requestFilePaths = vi.fn<(clipboardText?: string) => void>()
    const mounted = mountDialog([], { onRequestFilePaths: requestFilePaths })

    try {
      await nextTick()
      const host = document.createElement('div')
      const textarea = document.createElement('textarea')
      host.attachShadow({ mode: 'open' }).append(textarea)
      mounted.host.append(host)

      // composed 必须开：真实 paste 是 composed 的，事件要真的穿过 shadow 边界冒到
      // window 上，否则事件停在 shadow root 里，守卫压根没被调用，这条用例会空转。
      const event = new Event('paste', { bubbles: true, composed: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: { getData: () => 'https://example.com/pasted' } })
      textarea.dispatchEvent(event)

      expect(requestFilePaths).not.toHaveBeenCalled()
    } finally {
      mounted.close()
    }
  })

  it('标题旁 HelpTooltip 说明同时覆盖文件与链接两种入口', async () => {
    const mounted = mountDialog([])

    try {
      await nextTick()
      const header = mounted.host.querySelector('[slot="header"]')
      const tooltip = header?.querySelector<HTMLElement & { content?: string }>('web-ui-tooltip')
      const content = tooltip?.content ?? tooltip?.getAttribute('content') ?? ''
      expect(content).toContain('远程链接')
      expect(content).toContain('支持拖入或粘贴')
      expect(tooltip?.querySelector('web-ui-button')?.getAttribute('aria-label')).toBe('导入资源说明')
    } finally {
      mounted.close()
    }
  })

  it('有队列项时右侧渲染列表且不残留空态', async () => {
    const mounted = mountDialog([queueItem()])

    try {
      await nextTick()
      const aside = mounted.host.querySelector('aside[aria-labelledby="library-add-queue-title"]')
      expect(aside?.querySelector('web-ui-empty')).toBeNull()
      expect(aside?.querySelectorAll('ol > li')).toHaveLength(1)
    } finally {
      mounted.close()
    }
  })

  it('点编辑标签把目标队列项传给编辑事件', async () => {
    const item = queueItem({ tags: ['设计'] })
    const editTags = vi.fn<(target: LibraryQueueItem) => void>()
    const mounted = mountDialog([item], { onEditTags: editTags }, { tagColors: { 设计: TagColor.TagColorBlue } })

    try {
      await nextTick()
      const editButton = button(mounted.host, '编辑标签')
      expect(editButton.disabled).toBe(false)

      editButton.click()
      expect(editTags).toHaveBeenCalledOnce()
      expect(editTags).toHaveBeenCalledWith(item)
    } finally {
      mounted.close()
    }
  })

  it('队列里尚未落库的标签与已登记颜色的标签渲染成不同 chip', async () => {
    // 队列里的标签还没进库，本来就没有颜色；给它按名称套色会让预览与落库后的
    // 真实颜色对不上。这里只钉「两者渲染结果不同」，不钉具体色值。
    const mounted = mountDialog(
      [queueItem({ tags: ['设计', '待创建'] })],
      {},
      { tagColors: { 设计: TagColor.TagColorPink } }
    )

    try {
      await nextTick()
      const chipOf = (name: string) =>
        [...mounted.host.querySelectorAll('li [data-tag-pill="tag"]')].find(
          candidate => candidate.textContent?.trim() === name
        )

      const registered = chipOf('设计')
      const pending = chipOf('待创建')
      expect(registered).toBeTruthy()
      expect(pending).toBeTruthy()
      const registeredIconClass = registered?.querySelector('[aria-hidden="true"]')?.getAttribute('class')
      const pendingIconClass = pending?.querySelector('[aria-hidden="true"]')?.getAttribute('class')
      expect(registeredIconClass).toBeTruthy()
      expect(pendingIconClass).toBeTruthy()
      expect(registeredIconClass).not.toBe(pendingIconClass)
    } finally {
      mounted.close()
    }
  })

  it('图片项按队列顺序打开预览，桌面启用 toolbar 且非图片项不响应', async () => {
    const first = queueItem({
      id: 'first',
      title: '第一张',
      location: '/tmp/first.png',
      thumbnailUrl: '/pending-resource-media/first-thumb'
    })
    const video = queueItem({
      id: 'video',
      resourceKind: ResourceKind.ResourceKindVideo,
      title: '待添加视频',
      location: '/tmp/movie.mp4',
      previewToken: 'video-token',
      mediaUrl: '/pending-resource-media/video-token'
    })
    const second = queueItem({
      id: 'second',
      title: '第二张',
      location: '/tmp/second.png',
      previewToken: 'second-token',
      mediaUrl: '/pending-resource-media/second-token'
    })
    const handle = previewHandle()
    openPreview.mockReturnValue(handle)
    const mounted = mountDialog([first, video, second])

    try {
      await nextTick()
      const thumbnails = [...mounted.host.querySelectorAll<HTMLElement>('[data-queue-thumbnail]')]
      const [firstThumbnail, videoThumbnail, secondThumbnail] = thumbnails
      if (!firstThumbnail || !videoThumbnail || !secondThumbnail) throw new Error('queue thumbnails were not rendered')

      expect(firstThumbnail.tagName).toBe('BUTTON')
      expect(firstThumbnail.getAttribute('type')).toBe('button')
      expect(firstThumbnail.getAttribute('aria-label')).toBe('预览 第一张')
      expect(videoThumbnail.tagName).toBe('DIV')

      videoThumbnail.click()
      expect(openPreview).not.toHaveBeenCalled()

      secondThumbnail.click()
      expect(openPreview).toHaveBeenCalledOnce()
      expect(openPreview).toHaveBeenCalledWith({
        images: [
          {
            src: '/pending-resource-media/opaque-token',
            alt: '第一张',
            placeholder: '/pending-resource-media/first-thumb'
          },
          { src: '/pending-resource-media/second-token', alt: '第二张' }
        ],
        index: 1,
        target: secondThumbnail,
        toolbar: true,
        swipe: false
      })
    } finally {
      mounted.close()
    }
  })

  it('移动端 image preview 启用 swipe、关闭 toolbar，并在添加资源 dialog 关闭时释放 handle', async () => {
    const item = queueItem()
    const handle = previewHandle()
    openPreview.mockReturnValue(handle)
    const mounted = mountDialog([item], {}, { mobile: true })

    try {
      await nextTick()
      const thumbnail = mounted.host.querySelector<HTMLElement>('[data-queue-thumbnail]')
      if (!thumbnail) throw new Error('queue thumbnail was not rendered')

      thumbnail.click()
      expect(openPreview).toHaveBeenCalledWith(
        expect.objectContaining({
          images: [{ src: '/pending-resource-media/opaque-token', alt: '待添加图片' }],
          index: 0,
          toolbar: false,
          swipe: true
        })
      )

      await mounted.setOpen(false)
      expect(handle.close).toHaveBeenCalledOnce()
    } finally {
      mounted.close()
    }
  })

  it('大批量待导入队列通过虚拟滚动只挂载窗口内的行', async () => {
    const bulkQueue = Array.from({ length: 200 }, (_, index) =>
      queueItem({
        id: `bulk-${index}`,
        title: `批量资源 ${index}`,
        location: `/tmp/bulk-${index}.png`,
        previewToken: undefined,
        mediaUrl: undefined
      })
    )
    const mounted = mountDialog(bulkQueue)
    try {
      await nextTick()
      await Promise.resolve()
      await nextTick()
      const renderedRows = mounted.host.querySelectorAll('[data-dialog-row]')
      expect(renderedRows.length).toBeGreaterThan(0)
      expect(renderedRows.length).toBeLessThan(bulkQueue.length)
      const tooltips = [...mounted.host.querySelectorAll('web-ui-tooltip')]
      expect(tooltips.length).toBeGreaterThan(0)
      expect(tooltips.every(tooltip => tooltip.hasAttribute('portal'))).toBe(true)
    } finally {
      mounted.close()
    }
  })

  it('busy 期间禁止 Escape 关闭并忽略关闭请求，空闲时恢复', async () => {
    const busyClose = vi.fn<(open: boolean) => void>()
    const busy = mountDialog([queueItem()], { 'onUpdate:open': busyClose }, { busy: true })
    const idleClose = vi.fn<(open: boolean) => void>()
    const idle = mountDialog([queueItem()], { 'onUpdate:open': idleClose }, { busy: false })
    try {
      const busyDialog = busy.host.querySelector<WebUiDialog>('web-ui-dialog')!
      expect(busyDialog.noEscapeClose).toBe(true)
      busyDialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()
      expect(busyClose).not.toHaveBeenCalled()

      const idleDialog = idle.host.querySelector<WebUiDialog>('web-ui-dialog')!
      expect(idleDialog.noEscapeClose).toBe(false)
      idleDialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()
      expect(idleClose).toHaveBeenCalledWith(false)
    } finally {
      busy.close()
      idle.close()
    }
  })

  // 高度契约（--wui-dialog-max-height 语义）不在 jsdom 里钉 CSS 值：具体高度由浏览器
  // 验证与 packages/web-ui 的 dialog-content-height.browser.spec.ts 覆盖（test-authoring §4）。
})
