import type { WebUiButton, WebUiDialog, WebUiEditableText, WebUiSegmented, WebUiTextarea } from '@greypan/web-ui'
import { fromPartial } from '@total-typescript/shoehorn'
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import type { LibraryRuntime } from '@/services/library'
import { userMessage } from '@/services/library/user-message'
import type { ResourceSourceView, ResourceView } from '@/stores/library'
import { createPreviewLease } from '@/utils/library/preview-lease'

import { SourceLocationConflictDTO } from '../../../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import {
  ResourceKind,
  SourceType
} from '../../../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import ReplaceResourceDialog from '../index.vue'

function sampleSource(overrides: Partial<ResourceSourceView> = {}): ResourceSourceView {
  return {
    id: 'src-1',
    type: 'file',
    location: '/tmp/old.png',
    available: true,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: '/resource-media/src-1',
    thumbnailUrl: null,
    metadata: null,
    ...overrides
  }
}

function sampleResource(source: ResourceSourceView = sampleSource()): ResourceView {
  return {
    id: 'res-1',
    title: '演示资源',
    kind: ResourceKind.ResourceKindImage,
    note: '',
    tags: [],
    tagNames: [],
    createdAt: 1,
    updatedAt: 1,
    available: source.available,
    sizeBytes: null,
    preferred: source,
    sources: [source]
  }
}

function findButton(host: HTMLElement, label: string): WebUiButton {
  const match = [...host.querySelectorAll<WebUiButton>('web-ui-button')].find(
    btn => btn.textContent?.trim().includes(label) || btn.getAttribute('aria-label') === label
  )
  if (!match) throw new Error(`button "${label}" not found`)
  return match
}

function switchSegmented(host: HTMLElement, value: SourceType) {
  const segmented = host.querySelector<WebUiSegmented>('web-ui-segmented[aria-label="新来源类型"]')
  if (!segmented) throw new Error('web-ui-segmented not found')
  segmented.value = value
  segmented.dispatchEvent(new Event('change', { bubbles: true }))
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('ReplaceResourceDialog', () => {
  it('统一使用 web-ui-segmented / web-ui-textarea / 容器查询最小高度及上下堆叠的 full footer 按钮', async () => {
    const onSubmit = vi.fn<(payload: { targetType: SourceType; location: string; forceTakeover: boolean }) => void>()
    const source = sampleSource()
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () =>
        h(ReplaceResourceDialog, {
          open: true,
          resource: sampleResource(source),
          source,
          busy: false,
          conflicts: [],
          chooseFilePath: async () => null,
          onSubmit
        })
    })
    app.mount(host)
    try {
      await nextTick()
      const helpBtn = host.querySelector<WebUiButton>('web-ui-button[aria-label="替换资源说明"]')
      expect(helpBtn).not.toBeNull()

      const body = host.querySelector<HTMLElement>('[data-replace-dialog-body]')
      expect(body).not.toBeNull()
      expect(body?.className).toContain('@container')
      expect(body?.className).toContain('min-h-[268px]')
      expect(host.querySelector('[data-replace-preview-empty]')).not.toBeNull()

      const segmented = host.querySelector<WebUiSegmented>('web-ui-segmented[aria-label="新来源类型"]')
      expect(segmented).not.toBeNull()
      const triggers = [...segmented!.querySelectorAll('web-ui-segmented-trigger')]
      expect(triggers.map(t => t.textContent?.trim())).toEqual(['本地文件', '网络链接'])

      const fileInput = host.querySelector<WebUiTextarea>('web-ui-textarea[aria-label="新本地文件路径"]')
      expect(fileInput).not.toBeNull()
      expect(fileInput?.hasAttribute('autosize')).toBe(true)
      expect(fileInput?.getAttribute('rows')).toBe('1')
      expect(fileInput?.getAttribute('max-height')).toBe('63')

      const footerButtons = [...host.querySelectorAll<WebUiButton>('web-ui-button[slot="footer"]')]
      expect(footerButtons.map(b => b.textContent?.trim())).toEqual(['确认替换', '取消'])
      expect(footerButtons[0]?.getAttribute('variant')).toBe('primary')
      expect(footerButtons[1]?.getAttribute('variant')).toBe('secondary')
      expect(footerButtons.every(b => b.hasAttribute('full'))).toBe(true)

      switchSegmented(host, SourceType.SourceTypeURL)
      await nextTick()

      const urlInput = host.querySelector<WebUiTextarea>('web-ui-textarea[aria-label="新网络链接"]')!
      urlInput.value = 'https://example.com/report.pdf'
      urlInput.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()

      const previewWrap = host.querySelector<HTMLElement>('[data-replace-preview]')
      expect(previewWrap?.dataset.previewKind).toBe(ResourceKind.ResourceKindWeb)

      urlInput.value = 'https://example.com/photo.png'
      urlInput.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
      expect(host.querySelector<HTMLElement>('[data-replace-preview]')?.dataset.previewKind).toBe(
        ResourceKind.ResourceKindImage
      )

      const preview = host.querySelector('[data-replace-preview] [data-dialog-row]')
      expect(preview?.textContent).toContain('演示资源')
      expect(preview?.textContent).toContain('https://example.com/photo.png')
      expect(preview?.querySelector('web-ui-button[aria-label="重命名"]')).not.toBeNull()
      expect(preview?.querySelector('web-ui-button[aria-label="编辑标签"]')).not.toBeNull()
      expect(preview?.querySelector('web-ui-button[aria-label="清除已选来源"]')).not.toBeNull()

      findButton(host, '确认替换').click()
      await vi.waitFor(() =>
        expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
          targetType: SourceType.SourceTypeURL,
          location: 'https://example.com/photo.png',
          forceTakeover: false
        })
      )
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('接入 previewLease 时展示后端真实缩略图与点击预览按钮，并在清除选择时释放授权', async () => {
    const prepareFilePreview = vi.fn<LibraryRuntime['resources']['prepareFilePreview']>(async () => ({
      kind: ResourceKind.ResourceKindImage,
      token: 'tok-preview-1',
      media_url: '/preview/tok-preview-1',
      thumbnail_url: '/preview/tok-preview-1/thumb'
    }))
    const releaseFilePreview = vi.fn<LibraryRuntime['resources']['releaseFilePreview']>(async () => undefined)
    let lease: ReturnType<typeof createPreviewLease> | undefined
    let app: ReturnType<typeof createApp> | undefined
    const host = document.createElement('div')
    try {
      vi.useFakeTimers()
      lease = createPreviewLease(
        {
          isAvailable: true,
          resources: fromPartial({ prepareFilePreview, releaseFilePreview }),
          events: fromPartial({ onPreviewRevoked: () => () => undefined })
        },
        { maxConcurrency: 1 }
      )
      const source = sampleSource()
      document.body.append(host)
      app = createApp({
        render: () =>
          h(ReplaceResourceDialog, {
            open: true,
            resource: sampleResource(source),
            source,
            busy: false,
            conflicts: [],
            chooseFilePath: async () => '/tmp/new-cover.png',
            previewLease: lease,
            onSubmit: () => undefined
          })
      })
      app.mount(host)
      await nextTick()
      findButton(host, '选择文件').click()
      // 推进 chooseFilePath 微任务与 180ms 预览防抖计时器，避免高并发负载下真实时钟与 waitFor 竞态
      await vi.advanceTimersByTimeAsync(180)
      await nextTick()

      expect(prepareFilePreview).toHaveBeenCalledWith('/tmp/new-cover.png')
      expect(host.querySelector('button[data-queue-thumbnail]')).not.toBeNull()

      findButton(host, '清除已选来源').click()
      await vi.advanceTimersByTimeAsync(0)
      await nextTick()

      expect(releaseFilePreview).toHaveBeenCalledWith('tok-preview-1')
    } finally {
      app?.unmount()
      lease?.dispose()
      host.remove()
      vi.useRealTimers()
    }
  })

  it('预览区支持行内重命名确认与取消，并将新标题随提交一并透传', async () => {
    const onSubmit =
      vi.fn<(payload: { targetType: SourceType; location: string; forceTakeover: boolean; title?: string }) => void>()
    const source = sampleSource()
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () =>
        h(ReplaceResourceDialog, {
          open: true,
          resource: sampleResource(source),
          source,
          busy: false,
          conflicts: [],
          chooseFilePath: async () => null,
          onSubmit
        })
    })
    app.mount(host)
    try {
      await nextTick()
      switchSegmented(host, SourceType.SourceTypeURL)
      await nextTick()

      const urlInput = host.querySelector<WebUiTextarea>('web-ui-textarea[aria-label="新网络链接"]')!
      urlInput.value = 'https://example.com/renamed'
      urlInput.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()

      findButton(host, '重命名').click()
      await nextTick()
      const editor = host.querySelector<WebUiEditableText>('web-ui-editable-text')
      expect(editor).not.toBeNull()

      editor!.value = '重命名后的标题'
      editor!.dispatchEvent(new Event('change', { bubbles: true }))
      await nextTick()

      expect(host.querySelector('web-ui-editable-text')).toBeNull()
      expect(host.querySelector('[data-replace-preview]')?.textContent).toContain('重命名后的标题')

      findButton(host, '重命名').click()
      await nextTick()
      host
        .querySelector<WebUiEditableText>('web-ui-editable-text')!
        .dispatchEvent(new Event('cancel', { bubbles: true }))
      await nextTick()
      expect(host.querySelector('web-ui-editable-text')).toBeNull()

      findButton(host, '确认替换').click()
      await vi.waitFor(() =>
        expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
          targetType: SourceType.SourceTypeURL,
          location: 'https://example.com/renamed',
          forceTakeover: false,
          title: '重命名后的标题'
        })
      )
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('命中来源冲突时展示占用资源并在确认接管后以 forceTakeover=true 提交', async () => {
    const onSubmit = vi.fn<(payload: { targetType: SourceType; location: string; forceTakeover: boolean }) => void>()
    const onClearConflicts = vi.fn<() => void>()
    const conflicts = ref<SourceLocationConflictDTO[]>([])
    const source = sampleSource()
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      setup: () => () =>
        h(ReplaceResourceDialog, {
          open: true,
          resource: sampleResource(source),
          source,
          busy: false,
          conflicts: conflicts.value,
          chooseFilePath: async () => '/tmp/taken.png',
          onSubmit,
          onClearConflicts
        })
    })
    app.mount(host)
    try {
      await nextTick()
      findButton(host, '选择文件').click()
      const fileInput = host.querySelector<WebUiTextarea>('web-ui-textarea[aria-label="新本地文件路径"]')!
      await vi.waitFor(() => expect(fileInput.value).toBe('/tmp/taken.png'))

      findButton(host, '确认替换').click()
      await vi.waitFor(() =>
        expect(onSubmit).toHaveBeenLastCalledWith({
          targetType: SourceType.SourceTypeFile,
          location: '/tmp/taken.png',
          forceTakeover: false
        })
      )

      conflicts.value = [
        new SourceLocationConflictDTO({
          resource_id: 'res-other',
          resource_title: '被占用的资源',
          source_id: 'src-other',
          location: '/tmp/taken.png'
        })
      ]
      await nextTick()

      expect(host.querySelector('[role="alert"]')?.textContent).toContain('被占用的资源')
      const conflictFooterButtons = [...host.querySelectorAll<WebUiButton>('web-ui-button[slot="footer"]')]
      expect(conflictFooterButtons.map(b => b.textContent?.trim())).toEqual(['仍要替换并接管', '返回修改'])
      expect(conflictFooterButtons[0]?.getAttribute('variant')).toBe('primary')
      expect(conflictFooterButtons[1]?.getAttribute('variant')).toBe('secondary')
      expect(conflictFooterButtons.every(b => b.hasAttribute('full'))).toBe(true)

      findButton(host, '仍要替换并接管').click()
      await vi.waitFor(() =>
        expect(onSubmit).toHaveBeenLastCalledWith({
          targetType: SourceType.SourceTypeFile,
          location: '/tmp/taken.png',
          forceTakeover: true
        })
      )

      findButton(host, '返回修改').click()
      expect(onClearConflicts).toHaveBeenCalledOnce()
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('替换网络链接来源时不把旧资源链接回填到表单，提交按钮保持禁用直到输入新链接', async () => {
    const onSubmit = vi.fn<(payload: { targetType: SourceType; location: string; forceTakeover: boolean }) => void>()
    const source = sampleSource({
      type: 'url',
      location: 'https://old.example.com/original-page'
    })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () =>
        h(ReplaceResourceDialog, {
          open: true,
          resource: sampleResource(source),
          source,
          busy: false,
          conflicts: [],
          chooseFilePath: async () => null,
          onSubmit
        })
    })
    app.mount(host)
    try {
      await nextTick()
      const segmented = host.querySelector<WebUiSegmented>('web-ui-segmented[aria-label="新来源类型"]')
      expect(segmented?.value).toBe(SourceType.SourceTypeURL)

      const urlInput = host.querySelector<WebUiTextarea>('web-ui-textarea[aria-label="新网络链接"]')
      expect(urlInput).not.toBeNull()
      expect(urlInput?.value).toBe('')
      expect(host.querySelector('[data-replace-preview]')).toBeNull()
      expect(host.querySelector('[data-replace-preview-empty]')).not.toBeNull()
      expect(findButton(host, '确认替换').disabled).toBe(true)
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('userMessage 准确映射后端 ErrFileNotServable 与 ErrEmptySourceLocation 哨兵文案', () => {
    expect(userMessage(new Error('file does not exist or is not readable'), 'fallback')).toBe(
      '所选本地文件不存在或无法读取'
    )
    expect(userMessage(new Error('source has no location'), 'fallback')).toBe('当前来源地址为空，请先更换资源')
  })

  it('busy 期间禁止 Escape 与遮罩关闭并忽略关闭请求，空闲时恢复', async () => {
    const busy = ref(true)
    const host = document.createElement('div')
    document.body.append(host)
    const source = sampleSource()
    const onOpenChange = vi.fn<(open: boolean) => void>()
    const app = createApp({
      setup: () => () =>
        h(ReplaceResourceDialog, {
          open: true,
          resource: sampleResource(source),
          source,
          busy: busy.value,
          conflicts: [],
          chooseFilePath: async () => null,
          'onUpdate:open': onOpenChange
        })
    })
    app.mount(host)
    try {
      await nextTick()
      const dialog = host.querySelector<WebUiDialog>('web-ui-dialog')!
      expect(dialog.noEscapeClose).toBe(true)
      expect(dialog.noBackdropClose).toBe(true)
      dialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()
      expect(onOpenChange).not.toHaveBeenCalled()

      busy.value = false
      await nextTick()
      expect(dialog.noEscapeClose).toBe(false)
      expect(dialog.noBackdropClose).toBe(false)
      dialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()
      expect(onOpenChange).toHaveBeenCalledWith(false)
    } finally {
      app.unmount()
      host.remove()
    }
  })
})
