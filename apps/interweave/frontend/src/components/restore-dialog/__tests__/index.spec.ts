// @vitest-environment jsdom
import { toast } from '@greypan/web-ui/components/toast'
import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

// 缩略图高清预览走 web-ui 的顶层 imagePreview：用例只验接线，替换成可观察的句柄。
const imagePreviewMock = vi.hoisted(() =>
  vi.fn<
    (options: { images: { src: string; alt: string }[]; index: number }) => { close: () => void; closed: Promise<void> }
  >()
)
vi.mock('@greypan/web-ui/components/image-preview', () => ({
  imagePreview: imagePreviewMock
}))

import type { WebUiButton, WebUiDialog, WebUiTextarea } from '@greypan/web-ui'

import { createTestRestoreSession } from '@/__tests__/fixtures/test-restore-session'
import { stubLayout } from '@/__tests__/fixtures/virtual-layout'
import type { LibraryRuntime } from '@/services/library'
import { createPreviewLease } from '@/utils/library/preview-lease'
import type { LibraryRestoreQueueItem, RecoveryScanUpdate } from '@/utils/library/restore'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import RestoreRow from '../components/restore-row/index.vue'
import RestoreDialog from '../index.vue'

function createLease(
  prepareFilePreview: LibraryRuntime['resources']['prepareFilePreview'],
  releaseFilePreview: LibraryRuntime['resources']['releaseFilePreview']
) {
  const runtime = fromPartial<LibraryRuntime>({
    isAvailable: true,
    resources: { prepareFilePreview, releaseFilePreview },
    events: { onPreviewRevoked: () => () => {} }
  })
  return createPreviewLease(runtime)
}

const items: LibraryRestoreQueueItem[] = [
  {
    id: 'file',
    sourceId: 'file',
    resourceId: 'a',
    resourceTitle: '文件',
    resourceKind: ResourceKind.ResourceKindImage,
    kind: 'file',
    location: '/old',
    replacementLocation: ''
  },
  {
    id: 'url',
    sourceId: 'url',
    resourceId: 'b',
    resourceTitle: '网页',
    resourceKind: ResourceKind.ResourceKindWeb,
    kind: 'url',
    location: 'https://old.example/',
    replacementLocation: 'https://old.example/'
  }
]

describe('RestoreDialog', () => {
  let restoreLayout: (() => void) | null = null

  beforeEach(() => {
    restoreLayout = stubLayout()
  })

  afterEach(() => {
    restoreLayout?.()
    restoreLayout = null
  })
  it('取消文件选择保留失效项，选择后可撤回，确认只提交已准备项', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const chooseFilePath = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('/new/file')
    const replaceSource = vi.fn<(sourceId: string, input: string) => Promise<unknown>>(async () => undefined)
    const releaseFilePreview = vi.fn<(token: string) => Promise<void>>(async () => undefined)
    const prepareFilePreview = vi.fn<
      (path: string) => Promise<{ kind: ResourceKind; token?: string; media_url?: string }>
    >(async () => ({
      kind: ResourceKind.ResourceKindImage,
      token: 'preview-token',
      media_url: '/preview'
    }))
    const { session, dispose } = createTestRestoreSession({
      queue: items,
      allUnavailableFiles: [{ ...items[0]!, id: 'other', sourceId: 'other' }],
      ports: {
        chooseFilePath,
        replaceSource,
        lease: createLease(prepareFilePreview, releaseFilePreview)
      }
    })
    const app = createApp({
      render: () =>
        h(RestoreDialog, {
          open: session.open.value,
          mobile: false,
          session
        })
    })
    app.mount(host)
    try {
      const scan = [...host.querySelectorAll<WebUiButton>('web-ui-button')].find(button =>
        button.textContent?.includes('一键扫描')
      )!
      scan.click()
      await nextTick()
      expect(host.textContent).toContain('扫描范围')
      const scanDialog = host.querySelectorAll('web-ui-dialog')[1]
      ;[...scanDialog.querySelectorAll<WebUiButton>('web-ui-button')]
        .find(button => button.textContent?.trim() === '取消')!
        .click()
      await nextTick()
      scan.click()
      await nextTick()
      ;[...scanDialog.querySelectorAll<WebUiButton>('web-ui-button')]
        .find(button => button.textContent?.trim() === '扫描选定文件夹')!
        .click()
      await nextTick()
      expect(host.querySelector('[role="alert"]')).toBeNull()
      const find = (label: string) => host.querySelector<WebUiButton>(`web-ui-button[aria-label="${label}"]`)
      find('手动选择 文件')!.click()
      await vi.waitFor(() => expect(chooseFilePath).toHaveBeenCalledTimes(1))
      await nextTick()
      expect(find('手动选择 文件')).not.toBeNull()
      find('手动选择 文件')!.click()
      await vi.waitFor(() => expect(find('撤回 文件')).not.toBeNull())
      await vi.waitFor(() => expect(host.querySelector('img')?.getAttribute('src')).toBe('/preview'))
      find('撤回 文件')!.click()
      await vi.waitFor(() => expect(releaseFilePreview).toHaveBeenCalledWith('preview-token'))
      await nextTick()
      expect(find('手动选择 文件')).not.toBeNull()
      find('手动选择 网页')!.click()
      await nextTick()
      expect(find('手动选择 网页')).not.toBeNull()
      const dialogs = host.querySelectorAll('web-ui-dialog')
      const urlDialog = dialogs[3]
      const cancelUrl = [...urlDialog.querySelectorAll<WebUiButton>('web-ui-button')].find(
        button => button.textContent?.trim() === '取消'
      )!
      cancelUrl.click()
      await nextTick()
      expect(find('手动选择 网页')).not.toBeNull()
      expect(find('撤回 网页')).toBeNull()
      find('手动选择 网页')!.click()
      await nextTick()
      const complete = [...host.querySelectorAll<WebUiButton>('web-ui-button')].find(
        button => button.textContent?.trim() === '更新链接'
      )!
      const input = host.querySelector<WebUiTextarea>('web-ui-textarea[aria-label="新链接"]')!
      expect(input.querySelector('[slot="suffix"] web-ui-button[aria-label="粘贴链接"]')).not.toBeNull()
      expect(input.value).toBe('')
      input.value = 'https://new.example/'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
      complete.click()
      await vi.waitFor(() => expect(find('撤回 网页')).not.toBeNull())
      const confirm = [...host.querySelectorAll<WebUiButton>('web-ui-button')].find(button =>
        button.textContent?.includes('确认找回')
      )!
      confirm.click()
      await vi.waitFor(() => expect(replaceSource).toHaveBeenCalledWith('url', 'https://new.example/'))
      expect(chooseFilePath).toHaveBeenCalledTimes(2)
    } finally {
      app.unmount()
      dispose()
      host.remove()
    }
  })
  it('扫描增量多候选仍保留在已找到并可切换，停止后仍接收末批结果且不污染待找回', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const candidate = (path: string) => ({
      sourceID: 'file',
      path,
      size: 10,
      modifiedAt: 1,
      matchReasons: ['name'],
      snapshot: path
    })
    const startScan = vi.fn<(ids: string[], directory: string) => Promise<string>>(async () => 'scan')
    const notification = vi.spyOn(toast, 'info').mockReturnValue('scan-toast')
    const cancelScan = vi.fn<(id: string) => Promise<void>>(async () => undefined)
    let finish!: (value: {
      candidates: ReturnType<typeof candidate>[]
      checked: number
      currentDirectory: string
      skipped: number
      done: boolean
      cancelled: boolean
      error: string
    }) => void
    const pollScan = vi
      .fn<(id: string) => Promise<RecoveryScanUpdate>>()
      .mockResolvedValueOnce({
        candidates: [candidate('/a')],
        checked: 1,
        currentDirectory: '/',
        skipped: 0,
        done: false,
        cancelled: false,
        error: ''
      })
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            finish = resolve
          })
      )
    const replaceScannedFileSource = vi.fn<(sourceId: string, inputPath: string, snapshot: string) => Promise<unknown>>(
      async () => undefined
    )
    const { session, dispose } = createTestRestoreSession({
      queue: [items[0]!],
      allUnavailableFiles: [{ ...items[0]!, id: 'other', sourceId: 'other' }],
      ports: {
        startScan,
        pollScan,
        cancelScan,
        replaceScannedFileSource,
        lease: createLease(
          async () => ({ kind: ResourceKind.ResourceKindImage }),
          async () => undefined
        )
      }
    })
    const app = createApp({
      render: () =>
        h(RestoreDialog, {
          open: session.open.value,
          mobile: false,
          session
        })
    })
    app.mount(host)
    try {
      const button = (text: string) =>
        [...host.querySelectorAll<HTMLElement>('button, web-ui-button')].find(el => el.textContent?.trim() === text)!
      button('一键扫描').click()
      await nextTick()
      expect(host.textContent).toContain('同时查找其他 1 条失效文件')
      button('扫描全盘').click()
      expect(startScan).toHaveBeenCalledWith(['file', 'other'], '')
      await vi.waitFor(() => expect(host.querySelector('[aria-label="撤回 文件"]')).not.toBeNull())
      await vi.waitFor(() => expect(pollScan).toHaveBeenCalledTimes(2))
      expect(host.textContent).not.toContain('一键扫描')
      expect(button('停止扫描').getAttribute('slot')).toBe('footer')
      expect(button('取消').hasAttribute('disabled')).toBe(true)
      expect(button('确认找回').hasAttribute('disabled')).toBe(true)
      button('停止扫描').click()
      expect(cancelScan).toHaveBeenCalledWith('scan')
      finish({
        candidates: [candidate('/b')],
        checked: 2,
        currentDirectory: '/',
        skipped: 0,
        done: true,
        cancelled: true,
        error: ''
      })
      await vi.waitFor(() => expect(host.textContent).toContain('共 2 个候选'))
      expect(host.textContent).toContain('扫描未完成')
      // 多候选依然留在右侧「已找到」列表（存在撤回按钮，且可以直接切换候选）
      expect(host.querySelector('[aria-label="撤回 文件"]')).not.toBeNull()
      expect(button('共 2 个候选，切换文件')).toBeDefined()
      // 撤回回「待找回」后仍保留候选选择入口，可直接从已扫出的候选中重新选取
      host.querySelector<HTMLElement>('[aria-label="撤回 文件"]')!.click()
      await nextTick()
      expect(host.querySelector('[aria-label="手动选择 文件"]')).not.toBeNull()
      button('共 2 个候选，选择文件').click()
      await nextTick()
      expect(host.textContent).toContain('文件名一致')
      const choice = [...host.querySelectorAll<HTMLButtonElement>('button')].find(el => el.textContent?.includes('/b'))!
      choice.click()
      await nextTick()
      expect(host.querySelector('[aria-label="撤回 文件"]')).not.toBeNull()
      expect(button('共 2 个候选，切换文件')).toBeDefined()
      button('确认找回').click()
      await vi.waitFor(() => expect(replaceScannedFileSource).toHaveBeenCalledWith('file', '/b', '/b'))
    } finally {
      notification.mockRestore()
      app.unmount()
      dispose()
      host.remove()
    }
  })

  it('待找回列表优先展示原来源缩略图，无缩略图或加载失败时回退图标', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const itemWithThumb: LibraryRestoreQueueItem = {
      ...items[0],
      source: {
        id: 'file',
        type: 'file',
        location: '/old',
        available: false,
        isPreferred: true,
        orderIndex: 0,
        mediaUrl: null,
        thumbnailUrl: '/media/thumbnails/file.jpg',
        metadata: null
      }
    }
    const app = createApp({
      render: () =>
        h(RestoreRow, {
          item: itemWithThumb,
          pending: true,
          location: '',
          source: null,
          locked: false,
          active: false,
          candidateCount: 0,
          matchReasons: []
        })
    })
    app.mount(host)
    try {
      await nextTick()
      const thumbImg = host.querySelector<HTMLImageElement>('img[src="/media/thumbnails/file.jpg"]')
      expect(thumbImg).toBeTruthy()
      thumbImg!.dispatchEvent(new Event('load'))
      await nextTick()
      expect(host.querySelector('img[src="/media/thumbnails/file.jpg"]')).toBeTruthy()
      expect(host.querySelector('[data-dialog-row] > div web-ui-icon')).toBeNull()

      thumbImg!.dispatchEvent(new Event('error'))
      await nextTick()
      expect(host.querySelector('img[src="/media/thumbnails/file.jpg"]')).toBeNull()
      expect(host.querySelector('[data-dialog-row] > div web-ui-icon')).toBeTruthy()
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('大批量失效资源列表通过虚拟滚动只挂载窗口内的行', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const bulkItems: LibraryRestoreQueueItem[] = Array.from({ length: 200 }, (_, index) => ({
      id: `missing-${index}`,
      sourceId: `missing-${index}`,
      resourceId: `res-${index}`,
      resourceTitle: `失效资源 ${index}`,
      resourceKind: ResourceKind.ResourceKindImage,
      kind: 'file',
      location: `/old/file-${index}.png`,
      replacementLocation: ''
    }))
    const { session, dispose } = createTestRestoreSession({ queue: bulkItems })
    const app = createApp({
      render: () =>
        h(RestoreDialog, {
          open: session.open.value,
          mobile: false,
          session
        })
    })
    app.mount(host)
    try {
      await nextTick()
      await Promise.resolve()
      await nextTick()
      const renderedRows = host.querySelectorAll('[data-dialog-row]')
      expect(renderedRows.length).toBeGreaterThan(0)
      expect(renderedRows.length).toBeLessThan(bulkItems.length)
      const tooltips = [...host.querySelectorAll('[data-dialog-row] web-ui-tooltip')]
      expect(tooltips.length).toBeGreaterThan(0)
      expect(tooltips.every(tooltip => tooltip.hasAttribute('portal'))).toBe(true)
    } finally {
      app.unmount()
      dispose()
      host.remove()
    }
  })

  it('找回弹窗空态均带有标题（heading），且找回中状态在右侧覆盖显示', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const { session, dispose } = createTestRestoreSession({ queue: [items[0]!] })
    session.busy.value = true
    session.activeItemId.value = items[0]!.id
    const app = createApp({
      render: () =>
        h(RestoreDialog, {
          open: session.open.value,
          mobile: false,
          session
        })
    })
    app.mount(host)
    try {
      await nextTick()
      const empties = [...host.querySelectorAll('web-ui-empty')]
      expect(empties.length).toBeGreaterThan(0)
      expect(empties.every(empty => Boolean(empty.getAttribute('title')?.trim()))).toBe(true)
      const status = host.querySelector('[data-dialog-row][data-restoring="true"] [role="status"]')
      expect(status?.textContent).toContain('找回中')
    } finally {
      app.unmount()
      dispose()
      host.remove()
    }
  })

  it('已找到的图像资源点击缩略图打开高清预览，卸载时收起预览', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const chooseFilePath = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('/new/file')
    const close = vi.fn<() => void>()
    imagePreviewMock.mockReturnValue({ close, closed: new Promise<void>(() => {}) })
    const prepareFilePreview = vi.fn<
      (path: string) => Promise<{ kind: ResourceKind; token?: string; media_url?: string }>
    >(async () => ({
      kind: ResourceKind.ResourceKindImage,
      token: 'preview-token',
      media_url: '/preview'
    }))
    const { session, dispose } = createTestRestoreSession({
      queue: items,
      allUnavailableFiles: [{ ...items[0]!, id: 'other', sourceId: 'other' }],
      ports: {
        chooseFilePath,
        lease: createLease(prepareFilePreview, async () => undefined)
      }
    })
    const app = createApp({
      render: () =>
        h(RestoreDialog, {
          open: session.open.value,
          mobile: false,
          session
        })
    })
    app.mount(host)
    try {
      const find = (label: string) => host.querySelector<WebUiButton>(`web-ui-button[aria-label="${label}"]`)
      find('手动选择 文件')!.click()
      await vi.waitFor(() => expect(chooseFilePath).toHaveBeenCalledTimes(1))
      await nextTick()
      find('手动选择 文件')!.click()
      await vi.waitFor(() => expect(host.querySelector('img')?.getAttribute('src')).toBe('/preview'))

      const thumbnail = host.querySelector<HTMLButtonElement>('button[data-queue-thumbnail]')
      if (!thumbnail) throw new Error('缺少可点开的缩略图')
      thumbnail.click()
      await nextTick()

      expect(imagePreviewMock).toHaveBeenCalledTimes(1)
      expect(imagePreviewMock.mock.calls[0]![0].images[0]!.src).toBe('/preview')

      app.unmount()
      expect(close).toHaveBeenCalledTimes(1)
    } finally {
      dispose()
      host.remove()
    }
  })

  it('busy 或扫描停止期间禁止 Escape 关闭，空闲时恢复', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const { session, dispose } = createTestRestoreSession({ queue: [items[0]!] })
    const onOpenChange = vi.fn<(open: boolean) => void>()
    const app = createApp({
      render: () =>
        h(RestoreDialog, {
          open: session.open.value,
          mobile: false,
          session,
          'onUpdate:open': onOpenChange
        })
    })
    app.mount(host)
    try {
      await nextTick()
      const dialog = host.querySelector<WebUiDialog>('web-ui-dialog')!
      expect(dialog.noEscapeClose).toBe(false)

      session.busy.value = true
      await nextTick()
      expect(dialog.noEscapeClose).toBe(true)
      dialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()
      expect(onOpenChange).not.toHaveBeenCalled()

      session.busy.value = false
      await nextTick()
      expect(dialog.noEscapeClose).toBe(false)
      dialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()
      expect(onOpenChange).toHaveBeenCalledWith(false)
    } finally {
      app.unmount()
      dispose()
      host.remove()
    }
  })
})
