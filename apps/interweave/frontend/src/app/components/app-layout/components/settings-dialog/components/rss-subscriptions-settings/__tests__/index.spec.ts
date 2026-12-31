// @vitest-environment jsdom
import '@greypan/web-ui'

import type { WebUiButton, WebUiCheckbox, WebUiInput, WebUiSwitch } from '@greypan/web-ui'
import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import {
  RSSFeedStatus,
  type LibraryRuntime,
  type RSSFeedDTO,
  type RSSFeedEventDTO,
  type RSSFeedPreviewDTO
} from '@/services/library'

import { TagColor } from '../../../../../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import RssSubscriptionsSettings from '../index.vue'

function makeFeed(overrides: Partial<RSSFeedDTO> = {}): RSSFeedDTO {
  return {
    id: 'feed-1',
    feed_url: 'https://example.com/feed.xml',
    title: 'Example Feed',
    site_url: 'https://example.com',
    tag_id: 'tag-1',
    tag_name: 'Example',
    tag_color: TagColor.TagColorBlue,
    enabled: true,
    poll_interval_sec: 1800,
    initial_limit: 50,
    status: RSSFeedStatus.RSSFeedStatusActive,
    last_error: '',
    consecutive_errors: 0,
    last_polled_at: 1000,
    item_count: 12,
    created_at: 1000,
    ...overrides
  }
}

function makeRuntime(
  options: {
    feeds?: RSSFeedDTO[]
    preview?: RSSFeedPreviewDTO
  } = {}
) {
  let feedChangedListener: ((event: RSSFeedEventDTO) => void) | null = null
  const rss = {
    listFeeds: vi.fn<() => Promise<RSSFeedDTO[]>>(async () => options.feeds ?? []),
    previewFeed: vi.fn<(rawUrl: string) => Promise<RSSFeedPreviewDTO>>(
      async (rawUrl: string): Promise<RSSFeedPreviewDTO> =>
        options.preview ?? {
          feed_url: rawUrl,
          title: 'Tech Blog',
          site_url: 'https://tech.example.com',
          item_count: 24,
          suggested_tag_name: 'Tech Blog',
          existing_tag: true,
          tag_conflict: false
        }
    ),
    addFeed: vi.fn<
      (input: {
        feed_url: string
        tag_name?: string
        initial_limit?: number
        poll_interval_sec?: number
      }) => Promise<RSSFeedDTO>
    >(async input =>
      makeFeed({
        id: 'feed-new',
        feed_url: input.feed_url,
        title: 'Tech Blog',
        tag_name: input.tag_name || 'Tech Blog',
        initial_limit: input.initial_limit ?? 50,
        poll_interval_sec: input.poll_interval_sec ?? 1800
      })
    ),
    removeFeed: vi.fn<(feedId: string, removeUnedited: boolean) => Promise<string[]>>(async () => []),
    setFeedEnabled: vi.fn<(id: string, enabled: boolean) => Promise<RSSFeedDTO>>(
      async (_id: string, enabled: boolean) =>
        makeFeed({ enabled, status: enabled ? RSSFeedStatus.RSSFeedStatusActive : RSSFeedStatus.RSSFeedStatusPaused })
    ),
    refreshFeed: vi.fn<(id: string) => Promise<RSSFeedDTO>>(async () => makeFeed({ item_count: 15 }))
  }

  const runtime: LibraryRuntime = {
    isAvailable: true,
    resources: fromPartial<LibraryRuntime['resources']>({}),
    sources: fromPartial<LibraryRuntime['sources']>({}),
    sync: fromPartial<LibraryRuntime['sync']>({}),
    media: fromPartial<LibraryRuntime['media']>({}),
    system: fromPartial<LibraryRuntime['system']>({}),
    rss,
    events: {
      onFilesDropped: () => () => {},
      onURLsDropped: () => () => {},
      onSourceAvailability: () => () => {},
      onPreviewRevoked: () => () => {},
      onResourceBatchProgress: () => () => {},
      onSyncBatchApplied: () => () => {},
      onLibraryChanged: () => () => {},
      onSyncFolderChanged: () => () => {},
      onRSSFeedChanged: listener => {
        feedChangedListener = listener
        return () => {
          feedChangedListener = null
        }
      }
    }
  }

  return {
    runtime,
    rss,
    emitFeedChanged: (event: RSSFeedEventDTO) => feedChangedListener?.(event)
  }
}

async function flushPromises() {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('RssSubscriptionsSettings', () => {
  let host: HTMLElement | null = null
  let cleanup: (() => void) | null = null

  afterEach(() => {
    cleanup?.()
    cleanup = null
    host?.remove()
    host = null
  })

  it('无订阅时展示空态，支持预览与新增订阅并实时渲染新订阅行', async () => {
    const { runtime, rss } = makeRuntime({ feeds: [] })
    host = document.createElement('div')
    document.body.append(host)

    const app = createApp({ render: () => h(RssSubscriptionsSettings, { runtime }) })
    app.mount(host)
    cleanup = () => app.unmount()
    await flushPromises()

    const emptyState = host.querySelector<HTMLElement>('[data-rss-empty-state]')
    expect(emptyState).not.toBeNull()
    expect(emptyState?.querySelector('web-ui-empty')?.getAttribute('title')).toBe('尚未添加 RSS 订阅')
    expect(emptyState?.querySelector('web-ui-icon[slot="icon"]')).not.toBeNull()
    expect(emptyState?.querySelector('.rounded-full')).toBeNull()

    const openAddButton = host.querySelector<HTMLElement>('[data-rss-open-add-btn]')!
    const removeButton = host.querySelector<WebUiButton>('[data-rss-remove-selected-btn]')!
    expect(openAddButton.closest('web-ui-button-group')?.getAttribute('aria-label')).toBe('RSS 订阅操作')
    expect(removeButton.closest('web-ui-button-group')).toBe(openAddButton.closest('web-ui-button-group'))
    expect(openAddButton.closest('web-ui-button-group')?.parentElement?.className).toContain('mt-2.5')
    expect(removeButton.hasAttribute('disabled') || removeButton.disabled).toBe(true)
    openAddButton.click()
    await nextTick()

    const addOptions = host.querySelector<HTMLElement>('[data-rss-add-options]')!
    const addOptionRows = addOptions.querySelectorAll<HTMLElement>('[data-rss-add-option]')
    expect(addOptionRows).toHaveLength(2)
    const limitInput = host.querySelector<HTMLElement>('web-ui-input-number[aria-label="首次入库上限"]')!
    const pollSelect = host.querySelector<HTMLElement>('web-ui-select[aria-label="轮询间隔"]')!
    expect(addOptionRows[0]?.contains(limitInput)).toBe(true)
    expect(addOptionRows[1]?.contains(pollSelect)).toBe(true)
    expect(limitInput.getAttribute('variant')).toBe('ghost')
    expect(pollSelect.getAttribute('variant')).toBe('ghost')

    const urlInput = host.querySelector<WebUiInput>('web-ui-input[aria-label="RSS 订阅地址"]')!
    urlInput.value = 'https://tech.example.com/rss.xml'
    urlInput.dispatchEvent(new Event('input'))
    await nextTick()

    host.querySelector<HTMLElement>('[data-rss-preview-btn]')!.click()
    await flushPromises()

    expect(rss.previewFeed).toHaveBeenCalledWith('https://tech.example.com/rss.xml')
    const previewSummary = host.querySelector<HTMLElement>('[data-rss-preview-summary]')!
    expect(previewSummary.textContent).toContain('Tech Blog')
    expect(previewSummary.textContent?.replace(/\s+/g, ' ')).toContain('当前包含 24 条内容')
    expect(
      [...previewSummary.querySelectorAll<HTMLElement>('.font-mono.tabular-nums')].map(
        node => node.textContent?.trim() ?? ''
      )
    ).toEqual(['24'])
    expect(host.textContent).toContain('转为受保护状态')

    host.querySelector<HTMLElement>('[data-rss-confirm-add-btn]')!.click()
    await flushPromises()

    expect(rss.addFeed).toHaveBeenCalledWith({
      feed_url: 'https://tech.example.com/rss.xml',
      tag_name: 'Tech Blog',
      poll_interval_sec: 1800,
      initial_limit: 50
    })
    expect(host.querySelectorAll('[data-rss-feed-row]')).toHaveLength(1)
    expect(host.querySelector('[data-protected-tag-icon]')).not.toBeNull()
    const createdRow = host.querySelector<HTMLElement>('[data-rss-feed-row]')!
    expect(createdRow.getAttribute('aria-selected')).toBe('true')
    expect(removeButton.hasAttribute('disabled')).toBe(false)
  })

  it('支持启停、手动刷新、实时状态事件更新与退订勾选清理未编辑资源', async () => {
    const { runtime, rss, emitFeedChanged } = makeRuntime({ feeds: [makeFeed()] })
    host = document.createElement('div')
    document.body.append(host)

    const app = createApp({ render: () => h(RssSubscriptionsSettings, { runtime }) })
    app.mount(host)
    cleanup = () => app.unmount()
    await flushPromises()

    // 切换停用
    const toggle = host.querySelector<WebUiSwitch>('[data-rss-enable-switch]')!
    toggle.checked = false
    toggle.dispatchEvent(new Event('change'))
    await flushPromises()
    expect(rss.setFeedEnabled).toHaveBeenCalledWith('feed-1', false)
    const pausedRow = host.querySelector<HTMLElement>('[data-rss-feed-row]')!
    expect(pausedRow.textContent?.replace(/\s+/g, ' ')).toContain('已暂停 · 12 条')
    expect(
      [...pausedRow.querySelectorAll<HTMLElement>('.font-mono.tabular-nums')].map(
        node => node.textContent?.trim() ?? ''
      )
    ).toEqual(['12'])

    // 手动刷新
    host.querySelector<HTMLElement>('[data-rss-refresh-btn]')!.click()
    await flushPromises()
    expect(rss.refreshFeed).toHaveBeenCalledWith('feed-1')
    const refreshedRow = host.querySelector<HTMLElement>('[data-rss-feed-row]')!
    expect(refreshedRow.textContent?.replace(/\s+/g, ' ')).toContain('15 条 · 每 30 分钟')
    expect(
      [...refreshedRow.querySelectorAll<HTMLElement>('.font-mono.tabular-nums')].map(
        node => node.textContent?.trim() ?? ''
      )
    ).toEqual(['15', '30'])

    // 实时同步事件
    emitFeedChanged({ feed: makeFeed({ item_count: 18 }), syncing: true })
    await nextTick()
    expect(host.textContent).toContain('正在拉取')

    // 未选中时底部「-」禁用；选中订阅行后启用
    const row = host.querySelector<HTMLElement>('[data-rss-feed-row]')!
    const removeButton = host.querySelector<WebUiButton>('[data-rss-remove-selected-btn]')!
    expect(removeButton.hasAttribute('disabled') || removeButton.disabled).toBe(true)
    row.click()
    await nextTick()
    expect(row.getAttribute('aria-selected')).toBe('true')
    expect(row.hasAttribute('data-active')).toBe(true)
    expect(removeButton.hasAttribute('disabled')).toBe(false)

    // 点击列表外清空选中态，底部「-」重新禁用
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await nextTick()
    expect(row.getAttribute('aria-selected')).toBe('false')
    expect(removeButton.hasAttribute('disabled') || removeButton.disabled).toBe(true)

    row.click()
    await nextTick()
    expect(removeButton.hasAttribute('disabled')).toBe(false)

    // 退订并勾选清理未编辑资源
    removeButton.click()
    await nextTick()
    const checkbox = host.querySelector<WebUiCheckbox>('[data-rss-remove-unedited-checkbox]')!
    checkbox.checked = true
    checkbox.dispatchEvent(new Event('change'))
    await nextTick()

    host.querySelector<HTMLElement>('[data-rss-confirm-remove-btn]')!.click()
    await flushPromises()
    expect(rss.removeFeed).toHaveBeenCalledWith('feed-1', true)
    expect(host.querySelector('[data-rss-empty-state]')).not.toBeNull()
    expect(removeButton.hasAttribute('disabled') || removeButton.disabled).toBe(true)
  })

  it('运行时不可用时增减入口自动禁用', async () => {
    const { runtime } = makeRuntime({ feeds: [] })
    const unavailableRuntime: LibraryRuntime = { ...runtime, isAvailable: false, rss: undefined }
    host = document.createElement('div')
    document.body.append(host)

    const app = createApp({ render: () => h(RssSubscriptionsSettings, { runtime: unavailableRuntime }) })
    app.mount(host)
    cleanup = () => app.unmount()
    await flushPromises()

    const addButton = host.querySelector<WebUiButton>('[data-rss-open-add-btn]')!
    const removeButton = host.querySelector<WebUiButton>('[data-rss-remove-selected-btn]')!
    expect(addButton.hasAttribute('disabled') || addButton.disabled).toBe(true)
    expect(removeButton.hasAttribute('disabled') || removeButton.disabled).toBe(true)
  })

  it('收到 removed=true 的订阅事件时从列表移除对应行而非渲染空占位行', async () => {
    const feed = makeFeed({ id: 'feed-rm-evt', title: 'Removed Via MCP' })
    const { runtime, emitFeedChanged } = makeRuntime({ feeds: [feed] })
    host = document.createElement('div')
    document.body.append(host)

    const app = createApp({ render: () => h(RssSubscriptionsSettings, { runtime }) })
    app.mount(host)
    cleanup = () => app.unmount()
    await flushPromises()

    expect(host.querySelectorAll('[data-rss-feed-row]')).toHaveLength(1)

    emitFeedChanged({
      feed: makeFeed({ id: 'feed-rm-evt', title: '', feed_url: '', tag_name: '' }),
      syncing: false,
      removed: true
    })
    await nextTick()

    expect(host.querySelectorAll('[data-rss-feed-row]')).toHaveLength(0)
    expect(host.querySelector('[data-rss-empty-state]')).not.toBeNull()
  })

  it('列表支持方向键/Home/End 导航，Tab 离开与弹窗内交互保持预期选中态', async () => {
    const feeds = [
      makeFeed({ id: 'feed-a', title: 'Feed A' }),
      makeFeed({ id: 'feed-b', title: 'Feed B' }),
      makeFeed({ id: 'feed-c', title: 'Feed C' })
    ]
    const { runtime } = makeRuntime({ feeds })
    host = document.createElement('div')
    document.body.append(host)

    const app = createApp({ render: () => h(RssSubscriptionsSettings, { runtime }) })
    app.mount(host)
    cleanup = () => app.unmount()
    await flushPromises()

    const rows = [...host.querySelectorAll<HTMLElement>('[data-rss-feed-row]')]
    expect(rows).toHaveLength(3)
    const removeButton = host.querySelector<WebUiButton>('[data-rss-remove-selected-btn]')!

    rows[0]!.focus()
    rows[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await nextTick()
    expect(rows[1]!.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(rows[1])

    rows[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    await nextTick()
    expect(rows[2]!.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(rows[2])

    rows[2]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    await nextTick()
    expect(rows[0]!.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(rows[0])

    // Delete 打开移除弹窗后，焦点移到弹窗内控件不清空选中态
    rows[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await nextTick()
    const dialogControl = host.querySelector<HTMLElement>('[data-rss-remove-unedited-checkbox]')
    expect(dialogControl).not.toBeNull()
    rows[0]!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: dialogControl }))
    await nextTick()
    expect(rows[0]!.getAttribute('aria-selected')).toBe('true')
    // 取消弹窗保留选中态
    const cancelButton = [...host.querySelectorAll<WebUiButton>('[data-rss-remove-dialog] web-ui-button')].find(
      button => button.textContent?.trim() === '取消'
    )
    expect(cancelButton).toBeTruthy()
    cancelButton!.click()
    await nextTick()
    expect(rows[0]!.getAttribute('aria-selected')).toBe('true')
    expect(removeButton.hasAttribute('disabled')).toBe(false)

    // Tab 离开列表末尾：清空选中态并立即禁用「-」，避免 Tab 误聚焦到移除按钮
    const lastSwitch = rows[2]!.querySelector<HTMLElement>('web-ui-switch')!
    lastSwitch.focus()
    lastSwitch.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    await nextTick()
    expect(rows[2]!.getAttribute('aria-selected')).toBe('false')
    expect(removeButton.hasAttribute('disabled') || removeButton.disabled).toBe(true)
  })
})
