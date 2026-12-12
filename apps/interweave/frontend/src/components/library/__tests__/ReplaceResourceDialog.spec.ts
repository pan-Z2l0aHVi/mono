import type { WebUiButton, WebUiInput } from '@greypan/web-ui'
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import { userMessage } from '@/services/library/userMessage'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { SourceLocationConflictDTO } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import {
  ResourceKind,
  SourceType
} from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import ReplaceResourceDialog from '../ReplaceResourceDialog.vue'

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
  const match = [...host.querySelectorAll<WebUiButton>('web-ui-button')].find(btn =>
    btn.textContent?.trim().includes(label)
  )
  if (!match) throw new Error(`button "${label}" not found`)
  return match
}

afterEach(() => vi.restoreAllMocks())

describe('ReplaceResourceDialog', () => {
  it('支持切换为网络链接并提交 forceTakeover=false', async () => {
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
      const tabs = [...host.querySelectorAll<HTMLButtonElement>('button[role="tab"]')]
      expect(tabs.map(t => t.textContent?.trim())).toEqual(['本地文件', '网络链接'])

      tabs[1]!.click()
      await nextTick()

      const input = host.querySelector<WebUiInput>('web-ui-input')!
      input.value = 'https://example.com/new-page'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()

      findButton(host, '确认更换').click()
      expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
        targetType: SourceType.SourceTypeURL,
        location: 'https://example.com/new-page',
        forceTakeover: false
      })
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
      await vi.waitFor(() => expect(host.textContent).toContain('/tmp/taken.png'))

      findButton(host, '确认更换').click()
      expect(onSubmit).toHaveBeenLastCalledWith({
        targetType: SourceType.SourceTypeFile,
        location: '/tmp/taken.png',
        forceTakeover: false
      })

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
      findButton(host, '确认接管并更换').click()
      expect(onSubmit).toHaveBeenLastCalledWith({
        targetType: SourceType.SourceTypeFile,
        location: '/tmp/taken.png',
        forceTakeover: true
      })

      findButton(host, '返回修改').click()
      expect(onClearConflicts).toHaveBeenCalledOnce()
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
})
