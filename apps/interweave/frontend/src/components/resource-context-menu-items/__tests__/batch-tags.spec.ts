// @vitest-environment jsdom
import '@greypan/web-ui'

import { lucideTagCog } from '@greypan/icons/lucide'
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

    const editTagsItem = host.querySelector('[data-testid="ctx-edit-tags"]')
    expect(editTagsItem).not.toBeNull()
    const editTagsIcon = editTagsItem?.querySelector('web-ui-icon') as (HTMLElement & { icon?: unknown }) | null
    expect(editTagsIcon?.icon).toEqual(lucideTagCog)
    expect(host.querySelector('[data-testid="ctx-batch-tags"]')).toBeNull()
    expect(host.querySelector('[data-testid="ctx-batch-add-tags"]')).toBeNull()
    expect(host.querySelector('[data-testid="ctx-batch-remove-tags"]')).toBeNull()
  })

  it('多选且存在可用资源时隐藏不可批量操作的选项，展示「标签」二级菜单（批量添加/批量移除）与「批量删除」', async () => {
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

    const topItems = [...host.querySelectorAll<HTMLElement>('.contents > web-ui-dropdown-item')]
    expect(topItems).toHaveLength(2)

    const batchTagsItem = host.querySelector<HTMLElement>('[data-testid="ctx-batch-tags"]')
    expect(batchTagsItem).not.toBeNull()
    expect(batchTagsItem?.hasAttribute('submenu')).toBe(true)
    const batchTagsOwnText = [...batchTagsItem!.childNodes]
      .filter(node => node.nodeType === Node.TEXT_NODE)
      .map(node => node.textContent?.trim() ?? '')
      .join('')
    expect(batchTagsOwnText).toBe('标签')
    const batchTagsIcon = batchTagsItem?.querySelector(':scope > web-ui-icon') as
      | (HTMLElement & { icon?: unknown })
      | null
    expect(batchTagsIcon?.icon).toEqual(lucideTagCog)

    const addItem = batchTagsItem?.querySelector<HTMLElement>('[data-testid="ctx-batch-add-tags"]')
    const removeItem = batchTagsItem?.querySelector<HTMLElement>('[data-testid="ctx-batch-remove-tags"]')
    expect(addItem).not.toBeNull()
    expect(removeItem).not.toBeNull()
    expect(addItem?.querySelector('web-ui-icon')).toBeNull()
    expect(removeItem?.querySelector('web-ui-icon')).toBeNull()
    expect(addItem?.textContent?.trim()).toBe('批量添加')
    expect(removeItem?.textContent?.trim()).toBe('批量移除')
    expect(addItem?.hasAttribute('disabled')).toBe(false)
    expect(removeItem?.hasAttribute('disabled')).toBe(false)

    // 确认仅有一条分割线（在「标签」与「批量删除」之间）
    expect(host.querySelectorAll('web-ui-dropdown-divider')).toHaveLength(1)
    expect(topItems[1].textContent?.trim()).toBe('批量删除')

    addItem!.click()
    removeItem!.click()
    expect(onBatchAddTags).toHaveBeenCalledTimes(1)
    expect(onBatchRemoveTags).toHaveBeenCalledTimes(1)
  })

  it('多选但全部资源不可用时隐藏非批量项与「标签」二级菜单及多余分割线，仅保留「批量删除」', async () => {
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
    expect(host.querySelector('[data-testid="ctx-batch-tags"]')).toBeNull()
    expect(host.querySelector('[data-testid="ctx-batch-add-tags"]')).toBeNull()
    expect(host.querySelector('[data-testid="ctx-batch-remove-tags"]')).toBeNull()
    expect(host.querySelectorAll('web-ui-dropdown-divider')).toHaveLength(0)
    const items = [...host.querySelectorAll('web-ui-dropdown-item')]
    expect(items).toHaveLength(1)
    expect(items[0].textContent?.trim()).toBe('批量删除')
  })
})
