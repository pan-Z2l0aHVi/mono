// @vitest-environment jsdom

import type { WebUiCombobox, WebUiDialog } from '@greypan/web-ui'
import { describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import type { LibraryQueueItem } from '@/services/library'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import EditTagsDialog from '../index.vue'

function mountDialog(
  target: LibraryQueueItem,
  onSave: (resourceId: string, tagNames: string[]) => void,
  onClose = vi.fn<(open: boolean) => void>()
) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({
    render: () =>
      h(EditTagsDialog, {
        open: true,
        target,
        allTagNames: ['设计', '旅行'],
        tagColors: {},
        busy: false,
        onSave,
        'onUpdate:open': onClose
      })
  })
  app.mount(host)
  return {
    host,
    close: () => {
      app.unmount()
      host.remove()
    }
  }
}

const TARGET: LibraryQueueItem = {
  id: 'queue-item',
  kind: 'file',
  resourceKind: ResourceKind.ResourceKindImage,
  title: '待添加图片',
  location: '/tmp/photo.png',
  tags: ['设计'],
  previewToken: 'opaque-token',
  mediaUrl: '/pending-resource-media/opaque-token'
}

function getCombobox(host: HTMLElement): WebUiCombobox {
  const combobox = host.querySelector<WebUiCombobox>('web-ui-combobox')
  if (!combobox) throw new Error('tag combobox was not rendered')
  return combobox
}

async function emitComboboxChange(host: HTMLElement, nextTags: string[]): Promise<void> {
  const combobox = getCombobox(host)
  combobox.value = nextTags
  combobox.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
  await nextTick()
}

async function emitComboboxInput(host: HTMLElement, inputText: string): Promise<void> {
  const combobox = getCombobox(host)
  combobox.inputValue = inputText
  combobox.dispatchEvent(new CustomEvent('input-value-change', { detail: { value: inputText }, bubbles: true }))
  await nextTick()
}

function clickButtonByText(host: HTMLElement, text: string): void {
  const button = [...host.querySelectorAll('web-ui-button')].find(node => node.textContent?.trim() === text)
  if (!button) throw new Error(`${text} button was not rendered`)
  ;(button as HTMLElement).click()
}

describe('EditTagsDialog', () => {
  it('使用 web-ui-combobox 统一承载已选标签，不渲染下方冗余标签卡片', async () => {
    const save = vi.fn<(resourceId: string, tagNames: string[]) => void>()
    const mounted = mountDialog(TARGET, save)

    try {
      await nextTick()
      const combobox = getCombobox(mounted.host)
      expect(combobox.value).toEqual(['设计'])
      expect(combobox.hasAttribute('allow-custom-value')).toBe(true)
      expect(combobox.hasAttribute('filter-selected')).toBe(false)
      expect(combobox.hasAttribute('clearable')).toBe(true)
      expect(mounted.host.querySelector('[data-tag-pill="tag"]')).toBeNull()
    } finally {
      mounted.close()
    }
  })

  it('通过 combobox 增删标签只更新草稿并按大小写不敏感去重，点击更新时一次保存', async () => {
    const save = vi.fn<(resourceId: string, tagNames: string[]) => void>()
    const mounted = mountDialog(TARGET, save)

    try {
      await nextTick()
      await emitComboboxChange(mounted.host, ['设计', '旅行', 'DESIGN', 'design'])
      expect(save).not.toHaveBeenCalled()
      expect(getCombobox(mounted.host).value).toEqual(['设计', '旅行', 'DESIGN'])

      await emitComboboxChange(mounted.host, ['旅行'])
      expect(save).not.toHaveBeenCalled()

      clickButtonByText(mounted.host, '更新标签')
      await vi.waitFor(() => expect(save).toHaveBeenCalledOnce())
      expect(save).toHaveBeenCalledWith('queue-item', ['旅行'])
    } finally {
      mounted.close()
    }
  })

  it('更新时自动合并输入框中未回车确认的文本，并忽略重复标签', async () => {
    const save = vi.fn<(resourceId: string, tagNames: string[]) => void>()
    const mounted = mountDialog(TARGET, save)

    try {
      await nextTick()
      await emitComboboxInput(mounted.host, '  新   标签  ')
      clickButtonByText(mounted.host, '更新标签')
      await vi.waitFor(() => expect(save).toHaveBeenLastCalledWith('queue-item', ['设计', '新 标签']))
      expect(getCombobox(mounted.host).inputValue).toBe('')

      await emitComboboxInput(mounted.host, '设计')
      clickButtonByText(mounted.host, '更新标签')
      await vi.waitFor(() => expect(save).toHaveBeenLastCalledWith('queue-item', ['设计', '新 标签']))
    } finally {
      mounted.close()
    }
  })

  it('关闭时不保存尚未提交的草稿', async () => {
    const save = vi.fn<(resourceId: string, tagNames: string[]) => void>()
    const close = vi.fn<(open: boolean) => void>()
    const mounted = mountDialog(TARGET, save, close)

    try {
      await nextTick()
      await emitComboboxChange(mounted.host, ['设计', '旅行'])
      clickButtonByText(mounted.host, '取消')
      expect(close).toHaveBeenCalledWith(false)
      expect(save).not.toHaveBeenCalled()
    } finally {
      mounted.close()
    }
  })

  it('busy 期间禁止 Escape 关闭并忽略关闭请求，空闲时恢复', async () => {
    const busy = ref(true)
    const close = vi.fn<(open: boolean) => void>()
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      setup: () => () =>
        h(EditTagsDialog, {
          open: true,
          target: TARGET,
          allTagNames: ['设计'],
          tagColors: {},
          busy: busy.value,
          onSave: () => {},
          'onUpdate:open': close
        })
    })
    app.mount(host)
    try {
      await nextTick()
      const dialog = host.querySelector<WebUiDialog>('web-ui-dialog')!
      expect(dialog.noEscapeClose).toBe(true)
      dialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()
      expect(close).not.toHaveBeenCalled()

      busy.value = false
      await nextTick()
      expect(dialog.noEscapeClose).toBe(false)
      dialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
      await nextTick()
      expect(close).toHaveBeenCalledWith(false)
    } finally {
      app.unmount()
      host.remove()
    }
  })
})
