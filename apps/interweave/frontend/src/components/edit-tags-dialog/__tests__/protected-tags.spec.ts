// @vitest-environment jsdom
import '@greypan/web-ui'

import type { WebUiCombobox } from '@greypan/web-ui'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import type { ResourceView } from '@/stores/library'

import {
  ResourceKind,
  TagColor
} from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import EditTagsDialog from '../index.vue'

function makeTarget(): ResourceView {
  return {
    id: 'res-rss-1',
    title: 'RSS Article',
    note: '',
    createdAt: 1000,
    updatedAt: 1000,
    sources: [],
    preferred: null,
    tags: [
      { id: 't-protected', name: '科技周刊', color: TagColor.TagColorBlue, protected: true },
      { id: 't-normal', name: '稍后阅读', color: TagColor.TagColorTeal, protected: false }
    ],
    tagNames: ['科技周刊', '稍后阅读'],
    available: true,
    manual: false,
    ingestionOrigin: 'rss',
    kind: ResourceKind.ResourceKindWeb,
    sizeBytes: null
  }
}

describe('EditTagsDialog 受保护标签只读隔离', () => {
  let host: HTMLElement | null = null
  let cleanup: (() => void) | null = null

  afterEach(() => {
    cleanup?.()
    cleanup = null
    host?.remove()
    host = null
  })

  it('将受保护标签渲染在只读区域、从可编辑 combobox 中排除，并在清空普通标签提交时自动保留受保护标签', async () => {
    const onSave = vi.fn<(resourceId: string, tagNames: string[]) => void>()
    host = document.createElement('div')
    document.body.append(host)

    const app = createApp({
      render: () =>
        h(EditTagsDialog, {
          open: true,
          target: makeTarget(),
          allTagNames: ['科技周刊', '稍后阅读', '收藏'],
          busy: false,
          onSave
        })
    })
    app.mount(host)
    cleanup = () => app.unmount()
    await nextTick()

    const protectedBox = host.querySelector('[data-edit-tags-protected]')
    expect(protectedBox).not.toBeNull()
    expect(protectedBox?.textContent).toContain('科技周刊')
    expect(protectedBox?.querySelector('[data-protected-tag-icon]')).not.toBeNull()

    const combobox = host.querySelector<WebUiCombobox>('web-ui-combobox')
    expect(combobox).not.toBeNull()
    expect(combobox?.value).toEqual(['稍后阅读'])

    // 模拟用户在 combobox 中清空全部普通标签并提交
    combobox!.value = []
    combobox!.dispatchEvent(new Event('change'))
    await nextTick()

    const submitButton = [...host.querySelectorAll('web-ui-button')].find(btn => btn.textContent?.includes('更新标签'))
    expect(submitButton).toBeDefined()
    submitButton!.click()
    await vi.waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1)
    })
    expect(onSave).toHaveBeenCalledWith('res-rss-1', ['科技周刊'])
  })
})
