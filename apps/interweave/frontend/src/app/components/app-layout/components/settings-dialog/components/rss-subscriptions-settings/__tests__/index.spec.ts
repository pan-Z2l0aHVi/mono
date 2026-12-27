// @vitest-environment jsdom
import '@greypan/web-ui'

import type { WebUiCheckbox, WebUiInput, WebUiSwitch } from '@greypan/web-ui'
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

    expect(host.querySelector('[data-rss-empty-state]')).not.toBeNull()

    host.querySelector<HTMLElement>('[data-rss-open-add-btn]')!.click()
    await nextTick()

    const urlInput = host.querySelector<WebUiInput>('web-ui-input[aria-label="RSS 订阅地址"]')!
    urlInput.value = 'https://tech.example.com/rss.xml'
    urlInput.dispatchEvent(new Event('input'))
    await nextTick()

    host.querySelector<HTMLElement>('[data-rss-preview-btn]')!.click()
    await flushPromises()

    expect(rss.previewFeed).toHaveBeenCalledWith('https://tech.example.com/rss.xml')
    expect(host.querySelector('[data-rss-preview-summary]')?.textContent).toContain('Tech Blog')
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

    // 手动刷新
    host.querySelector<HTMLElement>('[data-rss-refresh-btn]')!.click()
    await flushPromises()
    expect(rss.refreshFeed).toHaveBeenCalledWith('feed-1')
    expect(host.textContent).toContain('15 条')

    // 实时同步事件
    emitFeedChanged({ feed: makeFeed({ item_count: 18 }), syncing: true })
    await nextTick()
    expect(host.textContent).toContain('正在拉取')

    // 退订并勾选清理未编辑资源
    host.querySelector<HTMLElement>('[data-rss-remove-btn]')!.click()
    await nextTick()
    const checkbox = host.querySelector<WebUiCheckbox>('[data-rss-remove-unedited-checkbox]')!
    checkbox.checked = true
    checkbox.dispatchEvent(new Event('change'))
    await nextTick()

    host.querySelector<HTMLElement>('[data-rss-confirm-remove-btn]')!.click()
    await flushPromises()
    expect(rss.removeFeed).toHaveBeenCalledWith('feed-1', true)
    expect(host.querySelector('[data-rss-empty-state]')).not.toBeNull()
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
})
