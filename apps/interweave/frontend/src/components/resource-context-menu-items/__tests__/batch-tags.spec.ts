// @vitest-environment jsdom
import '@greypan/web-ui'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import type { ResourceView } from '@/stores/library'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import ResourceContextMenuItems from '../index.vue'

function makeResource(available: boolean): ResourceView {
  return {
    id: available ? 'r-avail' : 'r-unavail',
    title: 'Sample',
    note: '',
    createdAt: 1000,
    updatedAt: 1000,
    sources: [],
    preferred: null,
    tags: [],
    tagNames: [],
    available,
    manual: true,
    ingestionOrigin: 'manual',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 1024
  }
}

describe('ResourceContextMenuItems 批量标签菜单项', () => {
  let host: HTMLElement | null = null
  let cleanup: (() => void) | null = null

  afterEach(() => {
    cleanup?.()
    cleanup = null
    host?.remove()
    host = null
  })

  it('单选可用资源仅渲染「标签」项，不渲染批量标签项', async () => {
    host = document.createElement('div')
    document.body.append(host)

    const app = createApp({
      render: () =>
        h(ResourceContextMenuItems, {
          resource: makeResource(true),
          batchCount: 0,
          batchAvailableCount: 0,
          defaultOpenWithName: null,
          defaultOpenWithIconUrl: null,
          fileManagerIconUrl: null,
          tagsTestId: 'ctx-edit-tags'
        })
    })
    app.mount(host)
    cleanup = () => app.unmount()
    await nextTick()

    expect(host.querySelector('[data-testid="ctx-edit-tags"]')).not.toBeNull()
    expect(host.querySelector('[data-testid="ctx-batch-add-tags"]')).toBeNull()
    expect(host.querySelector('[data-testid="ctx-batch-remove-tags"]')).toBeNull()
  })

  it('多选且存在可用资源时隐藏单项「标签」，展示可点击的「批量添加标签」和「批量移除标签」', async () => {
    const onBatchAddTags = vi.fn<() => void>()
    const onBatchRemoveTags = vi.fn<() => void>()

    host = document.createElement('div')
    document.body.append(host)

    const app = createApp({
      render: () =>
        h(ResourceContextMenuItems, {
          resource: makeResource(true),
          batchCount: 3,
          batchAvailableCount: 2,
          defaultOpenWithName: null,
          defaultOpenWithIconUrl: null,
          fileManagerIconUrl: null,
          tagsTestId: 'ctx-edit-tags',
          onBatchAddTags,
          onBatchRemoveTags
        })
    })
    app.mount(host)
    cleanup = () => app.unmount()
    await nextTick()

    expect(host.querySelector('[data-testid="ctx-edit-tags"]')).toBeNull()
    const addItem = host.querySelector<HTMLElement>('[data-testid="ctx-batch-add-tags"]')
    const removeItem = host.querySelector<HTMLElement>('[data-testid="ctx-batch-remove-tags"]')
    expect(addItem).not.toBeNull()
    expect(removeItem).not.toBeNull()
    expect(addItem?.hasAttribute('disabled')).toBe(false)
    expect(removeItem?.hasAttribute('disabled')).toBe(false)

    addItem!.click()
    removeItem!.click()
    expect(onBatchAddTags).toHaveBeenCalledTimes(1)
    expect(onBatchRemoveTags).toHaveBeenCalledTimes(1)
  })

  it('多选但全部资源不可用时隐藏两个批量标签项，保留「批量删除」', async () => {
    host = document.createElement('div')
    document.body.append(host)

    const app = createApp({
      render: () =>
        h(ResourceContextMenuItems, {
          resource: makeResource(false),
          batchCount: 2,
          batchAvailableCount: 0,
          defaultOpenWithName: null,
          defaultOpenWithIconUrl: null,
          fileManagerIconUrl: null,
          tagsTestId: 'ctx-edit-tags'
        })
    })
    app.mount(host)
    cleanup = () => app.unmount()
    await nextTick()

    expect(host.querySelector('[data-testid="ctx-edit-tags"]')).toBeNull()
    expect(host.querySelector('[data-testid="ctx-batch-add-tags"]')).toBeNull()
    expect(host.querySelector('[data-testid="ctx-batch-remove-tags"]')).toBeNull()
    const items = [...host.querySelectorAll('web-ui-dropdown-item')]
    expect(items.some(el => el.textContent?.includes('批量删除'))).toBe(true)
  })
})
