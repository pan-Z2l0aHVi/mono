import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiCombobox } from '@greypan/web-ui'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref } from 'vue'

import type { ResourceView, TagView } from '@/stores/library'
import type { BatchTagsSubmitPayload } from '@/utils/library/tags'

import {
  ResourceKind,
  TagColor
} from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import BatchTagsDialog from '../index.vue'

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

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

describe('BatchTagsDialog 浏览器交互与响应式布局', () => {
  it('360px 移动端视口下移除模式无横向溢出，受保护标签隔离展示且 busy 时 Escape 不关闭弹窗', async () => {
    await page.viewport(360, 740)
    const onUpdateOpen = vi.fn<(open: boolean) => void>()
    const onSubmit = vi.fn<(payload: BatchTagsSubmitPayload) => void>()
    const busy = ref(false)
    const host = createThemedHost()

    const r1 = makeResource('r-1', true, [
      makeTag('t-rss', '极客周刊 RSS', true),
      makeTag('t-a', '设计灵感'),
      makeTag('t-b', '归档')
    ])
    const r2 = makeResource('r-2', true, [makeTag('t-a', '设计灵感')])
    const r3 = makeResource('r-3', false, [makeTag('t-old', '已失效')])

    const app = createApp({
      render: () =>
        h(BatchTagsDialog, {
          open: true,
          mode: 'remove',
          selectedResources: [r1, r2, r3],
          hiddenSelectedCount: 1,
          allTagNames: ['极客周刊 RSS', '设计灵感', '归档'],
          busy: busy.value,
          'onUpdate:open': onUpdateOpen,
          onSubmit
        })
    })
    apps.push(app)
    app.mount(host)
    await nextTick()

    const dialogEl = mustQuery<HTMLElement>(host, 'web-ui-dialog')
    const nativeDialog = mustQuery<HTMLDialogElement>(dialogEl.shadowRoot, 'dialog')
    await vi.waitFor(() => expect(nativeDialog.open).toBe(true), { timeout: 2000 })

    // 360px 视口下对话框本身不超出可视区宽度且内容区无横向溢出
    const dialogRect = nativeDialog.getBoundingClientRect()
    expect(dialogRect.left).toBeGreaterThanOrEqual(0)
    expect(dialogRect.right).toBeLessThanOrEqual(window.innerWidth + 1)
    const summaryEl = mustQuery<HTMLElement>(host, '[data-batch-tags-summary]')
    expect(summaryEl.scrollWidth).toBeLessThanOrEqual(summaryEl.clientWidth + 1)

    // 受保护标签区块可见，combobox 仅包含普通标签
    const protectedEl = mustQuery<HTMLElement>(host, '[data-batch-tags-protected]')
    expect(protectedEl.textContent).toContain('极客周刊 RSS')

    const combobox = mustQuery<WebUiCombobox>(host, 'web-ui-combobox')
    combobox.value = ['设计灵感']
    combobox.dispatchEvent(new Event('change'))
    await nextTick()

    // busy=true 时 Escape 不触发关闭
    busy.value = true
    await nextTick()
    await userEvent.keyboard('{Escape}')
    await nextTick()
    expect(onUpdateOpen).not.toHaveBeenCalled()

    // busy=false 后可正常提交
    busy.value = false
    await nextTick()
    const submitBtn = [...host.querySelectorAll<HTMLElement>('web-ui-button')].find(btn =>
      btn.textContent?.includes('移除标签')
    )
    if (!submitBtn) throw new Error('Expected submit button "移除标签"')
    await userEvent.click(submitBtn)
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1), { timeout: 2000 })
    expect(onSubmit).toHaveBeenCalledWith({
      mode: 'remove',
      resourceIds: ['r-1', 'r-2'],
      tagNames: ['设计灵感']
    })
  })
})
