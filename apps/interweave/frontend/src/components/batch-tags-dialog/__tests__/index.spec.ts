// @vitest-environment jsdom
import '@greypan/web-ui'

import type { WebUiCombobox } from '@greypan/web-ui'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import type { ResourceView, TagView } from '@/stores/library'
import type { BatchTagsMode, BatchTagsSubmitPayload } from '@/utils/library/tags'

import {
  ResourceKind,
  TagColor
} from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import BatchTagsDialog from '../index.vue'

function makeTag(id: string, name: string, protectedTag = false): TagView {
  return {
    id,
    name,
    color: protectedTag ? TagColor.TagColorBlue : TagColor.TagColorTeal,
    protected: protectedTag
  }
}

function makeResource(id: string, available: boolean, tags: TagView[]): ResourceView {
  return {
    id,
    title: `Resource ${id}`,
    note: '',
    createdAt: 1000,
    updatedAt: 1000,
    sources: [],
    preferred: null,
    tags,
    tagNames: tags.map(t => t.name),
    available,
    manual: true,
    ingestionOrigin: 'manual',
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 1024
  }
}

describe('BatchTagsDialog', () => {
  let host: HTMLElement | null = null
  let cleanup: (() => void) | null = null

  afterEach(() => {
    cleanup?.()
    cleanup = null
    host?.remove()
    host = null
  })

  it('添加模式展示可用/不可用/隐藏计数，自动规范化未回车输入并仅提交可用资源 ID', async () => {
    const onSubmit = vi.fn<(payload: BatchTagsSubmitPayload) => void>()
    const r1 = makeResource('r-avail-1', true, [makeTag('t1', 'Alpha')])
    const r2 = makeResource('r-avail-2', true, [])
    const r3 = makeResource('r-unavail-3', false, [makeTag('t2', 'Old')])

    host = document.createElement('div')
    document.body.append(host)

    const app = createApp({
      render: () =>
        h(BatchTagsDialog, {
          open: true,
          mode: 'add',
          selectedResources: [r1, r2, r3],
          hiddenSelectedCount: 1,
          allTagNames: ['Alpha', 'Beta'],
          busy: false,
          onSubmit
        })
    })
    app.mount(host)
    cleanup = () => app.unmount()
    await nextTick()

    const summary = host.querySelector('[data-batch-tags-summary]')
    expect(summary?.textContent).toContain('将为 2 个资源添加标签')
    expect(host.querySelector('[data-batch-tags-unavailable-hint]')?.textContent).toContain('已自动跳过 1 个不可用资源')
    expect(host.querySelector('[data-batch-tags-hidden-hint]')?.textContent).toContain(
      '含 1 个当前筛选未显示的可用已选资源'
    )

    const submitButton = [...host.querySelectorAll('web-ui-button')].find(btn => btn.textContent?.includes('添加标签'))
    expect(submitButton).toBeDefined()
    expect(submitButton?.hasAttribute('disabled')).toBe(true)

    const combobox = host.querySelector<WebUiCombobox>('web-ui-combobox')
    expect(combobox).not.toBeNull()
    combobox!.value = ['Alpha']
    combobox!.dispatchEvent(new Event('change'))
    combobox!.inputValue = '  New   Tag  '
    combobox!.dispatchEvent(new CustomEvent('input-value-change', { detail: { value: '  New   Tag  ' } }))
    await nextTick()

    expect(submitButton?.hasAttribute('disabled')).toBe(false)
    submitButton!.click()

    await vi.waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1)
    })
    expect(onSubmit).toHaveBeenCalledWith({
      mode: 'add',
      resourceIds: ['r-avail-1', 'r-avail-2'],
      tagNames: ['Alpha', 'New Tag']
    })
  })

  it('移除模式将受保护标签隔离至只读区，仅允许选择可用资源上的普通标签并按命中数降序排列', async () => {
    const onSubmit = vi.fn<(payload: BatchTagsSubmitPayload) => void>()
    const protectedTag = makeTag('t-rss', '科技周刊', true)
    const commonTag = makeTag('t-common', '精选')
    const rareTag = makeTag('t-rare', '草稿')
    const unavailableOnlyTag = makeTag('t-unavail', '失效专属')

    const r1 = makeResource('r-1', true, [protectedTag, commonTag, rareTag])
    const r2 = makeResource('r-2', true, [commonTag])
    const r3 = makeResource('r-3', false, [unavailableOnlyTag])

    host = document.createElement('div')
    document.body.append(host)

    const app = createApp({
      render: () =>
        h(BatchTagsDialog, {
          open: true,
          mode: 'remove',
          selectedResources: [r1, r2, r3],
          allTagNames: ['科技周刊', '精选', '草稿', '失效专属'],
          busy: false,
          onSubmit
        })
    })
    app.mount(host)
    cleanup = () => app.unmount()
    await nextTick()

    const protectedBox = host.querySelector('[data-batch-tags-protected]')
    expect(protectedBox?.textContent).toContain('科技周刊')
    expect(protectedBox?.querySelector('[data-protected-tag-icon]')).not.toBeNull()

    const options = [...host.querySelectorAll('web-ui-option')].map(el => el.getAttribute('value'))
    expect(options).toEqual(['精选', '草稿'])

    const combobox = host.querySelector<WebUiCombobox>('web-ui-combobox')
    expect(combobox).not.toBeNull()
    // 尝试注入受保护标签与不存在标签，应被过滤掉
    combobox!.value = ['科技周刊', '精选', '不存在']
    combobox!.dispatchEvent(new Event('change'))
    await nextTick()
    expect(combobox!.value).toEqual(['精选'])

    const submitButton = [...host.querySelectorAll('web-ui-button')].find(btn => btn.textContent?.includes('移除标签'))
    expect(submitButton?.hasAttribute('disabled')).toBe(false)
    submitButton!.click()

    await vi.waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1)
    })
    expect(onSubmit).toHaveBeenCalledWith({
      mode: 'remove',
      resourceIds: ['r-1', 'r-2'],
      tagNames: ['精选']
    })
  })

  it('移除模式下所选可用资源仅有受保护标签时展示空态并禁用提交按钮', async () => {
    const r1 = makeResource('r-rss', true, [makeTag('t-rss', 'RSS订阅', true)])

    host = document.createElement('div')
    document.body.append(host)

    const app = createApp({
      render: () =>
        h(BatchTagsDialog, {
          open: true,
          mode: 'remove',
          selectedResources: [r1],
          allTagNames: ['RSS订阅'],
          busy: false
        })
    })
    app.mount(host)
    cleanup = () => app.unmount()
    await nextTick()

    expect(host.querySelector('[data-batch-tags-protected]')?.textContent).toContain('RSS订阅')
    expect(host.querySelector('[data-batch-tags-empty]')?.textContent).toContain('所选可用资源暂无可移除标签')
    expect(host.querySelector('web-ui-combobox')).toBeNull()

    const submitButton = [...host.querySelectorAll('web-ui-button')].find(btn => btn.textContent?.includes('移除标签'))
    expect(submitButton?.hasAttribute('disabled')).toBe(true)
  })

  it('busy 为 true 时阻止关闭事件并禁用按钮，切换模式或选中变化时自动清理草稿', async () => {
    const onUpdateOpen = vi.fn<(open: boolean) => void>()
    const busy = ref(true)
    const mode = ref<BatchTagsMode>('remove')
    const selected = ref<ResourceView[]>([makeResource('r-1', true, [makeTag('t1', '待删')])])

    host = document.createElement('div')
    document.body.append(host)

    const app = createApp({
      render: () =>
        h(BatchTagsDialog, {
          open: true,
          mode: mode.value,
          selectedResources: selected.value,
          allTagNames: ['待删'],
          busy: busy.value,
          'onUpdate:open': onUpdateOpen
        })
    })
    app.mount(host)
    cleanup = () => app.unmount()
    await nextTick()

    const dialog = host.querySelector('web-ui-dialog')!
    dialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
    await nextTick()
    expect(onUpdateOpen).not.toHaveBeenCalled()

    busy.value = false
    await nextTick()

    const combobox = host.querySelector<WebUiCombobox>('web-ui-combobox')!
    combobox.value = ['待删']
    combobox.dispatchEvent(new Event('change'))
    await nextTick()
    expect(combobox.value).toEqual(['待删'])

    // 切换模式时自动清空草稿与输入框
    mode.value = 'add'
    await nextTick()
    const addCombobox = host.querySelector<WebUiCombobox>('web-ui-combobox')!
    expect(addCombobox.value).toEqual([])
    expect(addCombobox.inputValue).toBe('')

    mode.value = 'remove'
    await nextTick()
    // 后台事件移除该标签后，草稿中的失效项应被自动剔除
    selected.value = [makeResource('r-1', true, [])]
    await nextTick()
    expect(host.querySelector('[data-batch-tags-empty]')).not.toBeNull()

    dialog.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
    await nextTick()
    expect(onUpdateOpen).toHaveBeenCalledWith(false)
  })
})
