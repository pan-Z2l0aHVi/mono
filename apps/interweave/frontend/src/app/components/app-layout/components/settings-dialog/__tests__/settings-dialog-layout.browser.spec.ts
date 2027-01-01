import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiDialog, WebUiEmpty, WebUiRadio, WebUiSegmented } from '@greypan/web-ui'
import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref } from 'vue'

import { query } from '@/__tests__/test-utils'
import type {
  McpSettingsLibrarySubPage as LibrarySubPage,
  McpSettingsTab as SettingsTab
} from '@/composables/use-mcp-ui-filter-sync'
import { applyLocale } from '@/i18n'
import { RSSFeedStatus, type LibraryRuntime, type RSSFeedDTO } from '@/services/library'
import { useSettingsStore } from '@/stores/settings'

import RssAddDialog from '../components/rss-subscriptions-settings/components/rss-add-dialog/index.vue'
import RssSubscriptionsSettings from '../components/rss-subscriptions-settings/index.vue'
import SettingsDialog from '../index.vue'

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

async function mountSettingsDialog(viewportHeight = 520) {
  await page.viewport(1280, viewportHeight)
  setActivePinia(createPinia())
  const settings = useSettingsStore()
  settings.snapshot = { ...settings.snapshot, mcpEnabled: true }
  const host = document.createElement('div')
  document.body.append(host)
  hosts.push(host)

  const tab = ref<SettingsTab>('general')
  const librarySubPage = ref<LibrarySubPage>('root')
  const app = createApp({
    render: () =>
      h(SettingsDialog, {
        open: true,
        tab: tab.value,
        librarySubPage: librarySubPage.value,
        'onUpdate:tab': (next: SettingsTab) => {
          tab.value = next
        },
        'onUpdate:librarySubPage': (next: LibrarySubPage) => {
          librarySubPage.value = next
        }
      })
  })
  apps.push(app)
  app.mount(host)
  await nextTick()

  const dialog = query<WebUiDialog>(host, 'web-ui-dialog')
  await dialog.updateComplete
  const dialogBody = query<HTMLElement>(dialog.shadowRoot, '.wui-dialog-body')
  await vi.waitFor(() => {
    expect(dialogBody.getAnimations().length).toBe(0)
    // 等入场缩放从 1.1 收敛到 1，否则几何测量会被 transform 放大。
    expect(Math.abs(dialogBody.getBoundingClientRect().width - 480)).toBeLessThanOrEqual(1)
  })
  return { host, dialog, dialogBody }
}

async function mountRssAddDialog() {
  await page.viewport(1280, 520)
  const host = document.createElement('div')
  document.body.append(host)
  hosts.push(host)

  const runtime = fromPartial<LibraryRuntime>({ isAvailable: true })
  const app = createApp({
    render: () => h(RssAddDialog, { open: true, runtime, busy: false })
  })
  apps.push(app)
  app.mount(host)
  await nextTick()

  const dialog = query<WebUiDialog>(host, 'web-ui-dialog')
  await dialog.updateComplete
  const dialogBody = query<HTMLElement>(dialog.shadowRoot, '.wui-dialog-body')
  await vi.waitFor(() => {
    expect(dialogBody.getAnimations().length).toBe(0)
    // 等入场缩放从 1.1 收敛到 1，否则几何测量会被 transform 放大。
    expect(Math.abs(dialogBody.getBoundingClientRect().width - dialogBody.offsetWidth)).toBeLessThanOrEqual(0.5)
  })
  return { host, dialog, dialogBody }
}

function findTabTrigger(segmented: WebUiSegmented, value: string): WebUiRadio {
  const trigger = [...segmented.querySelectorAll<WebUiRadio>('web-ui-segmented-trigger')].find(
    item => item.value === value
  )
  if (!trigger) throw new Error(`tab trigger "${value}" not found`)
  return trigger
}

async function nextFrame() {
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
}

describe('SettingsDialog 布局稳定性与边缘对齐', () => {
  it('三个分页对话框高度一致；滚动视口底缘与卡片左右留白对齐且滚到底时无额外底部空白', async () => {
    const { host, dialogBody } = await mountSettingsDialog()

    const segmented = query<WebUiSegmented>(host, 'web-ui-segmented[aria-label="设置分区"]')
    const assertCardsAligned = () => {
      const segRect = segmented.getBoundingClientRect()
      const cards = [...host.querySelectorAll<HTMLElement>('[data-overlayscrollbars-viewport] .rounded-\\[18px\\]')]
      expect(cards.length).toBeGreaterThan(0)
      for (const card of cards) {
        const cardRect = card.getBoundingClientRect()
        expect(Math.abs(cardRect.left - segRect.left)).toBeLessThanOrEqual(1)
        expect(Math.abs(cardRect.right - segRect.right)).toBeLessThanOrEqual(1)
      }
    }

    const assertViewportBottomAligned = () => {
      const bodyRect = dialogBody.getBoundingClientRect()
      const viewport = query<HTMLElement>(host, '[data-overlayscrollbars-viewport]')
      const viewportRect = viewport.getBoundingClientRect()
      const firstCard = query<HTMLElement>(host, '[data-overlayscrollbars-viewport] .rounded-\\[18px\\]')
      const sideGap = firstCard.getBoundingClientRect().left - bodyRect.left
      const viewportBottomInset = bodyRect.bottom - viewportRect.bottom
      expect(sideGap).toBeGreaterThan(0)
      expect(Math.abs(viewportBottomInset - sideGap)).toBeLessThanOrEqual(1)
    }

    const assertScrollBottomAligned = async () => {
      const bodyRect = dialogBody.getBoundingClientRect()
      const viewport = query<HTMLElement>(host, '[data-overlayscrollbars-viewport]')
      viewport.scrollTop = viewport.scrollHeight
      await nextFrame()
      const cards = [...host.querySelectorAll<HTMLElement>('[data-overlayscrollbars-viewport] .rounded-\\[18px\\]')]
      const firstCardRect = cards[0]!.getBoundingClientRect()
      const resetButton = host.querySelector<HTMLElement>(
        '[data-overlayscrollbars-viewport] [data-settings-reset-section]'
      )
      const lastItemRect = (resetButton ?? cards.at(-1)!).getBoundingClientRect()
      const sideGap = firstCardRect.left - bodyRect.left
      const bottomGap = bodyRect.bottom - lastItemRect.bottom
      expect(Math.abs(bottomGap - sideGap)).toBeLessThanOrEqual(1)
    }

    const initialHeight = dialogBody.getBoundingClientRect().height
    assertCardsAligned()
    assertViewportBottomAligned()
    await assertScrollBottomAligned()
    assertCardsAligned()
    assertViewportBottomAligned()

    await userEvent.click(findTabTrigger(segmented, 'appearance'))
    await vi.waitFor(() => {
      expect(host.textContent).toContain('界面缩放')
    })
    await nextFrame()
    expect(Math.abs(dialogBody.getBoundingClientRect().height - initialHeight)).toBeLessThanOrEqual(1)
    assertCardsAligned()
    assertViewportBottomAligned()
    await assertScrollBottomAligned()

    await userEvent.click(findTabTrigger(segmented, 'library'))
    await vi.waitFor(() => {
      expect(host.textContent).toContain('自动同步文件夹')
    })
    await nextFrame()
    expect(Math.abs(dialogBody.getBoundingClientRect().height - initialHeight)).toBeLessThanOrEqual(1)
    assertCardsAligned()
    assertViewportBottomAligned()
  })

  it('资源库子页空态撑满并保持等边距；RSS 空态复用 web-ui-empty 默认外观', async () => {
    const { host, dialogBody } = await mountSettingsDialog(720)
    const segmented = query<WebUiSegmented>(host, 'web-ui-segmented[aria-label="设置分区"]')

    await userEvent.click(findTabTrigger(segmented, 'library'))
    await vi.waitFor(() => {
      expect(host.querySelector('[data-settings-library-entry="sync"]')).not.toBeNull()
    })
    await userEvent.click(query<HTMLButtonElement>(host, '[data-settings-library-entry="sync"]'))
    await vi.waitFor(() => {
      expect(host.querySelector('[data-sync-empty-state]')).not.toBeNull()
    })
    await nextFrame()

    const viewport = query<HTMLElement>(host, '[data-overlayscrollbars-viewport]')
    const subpage = query<HTMLElement>(host, '[data-settings-library-subpage]')
    const emptyCard = query<HTMLElement>(host, '[data-sync-empty-state]')
    const actionGroup = query<HTMLElement>(subpage, 'web-ui-button-group')
    const viewportRect = viewport.getBoundingClientRect()
    const subpageRect = subpage.getBoundingClientRect()
    const emptyRect = emptyCard.getBoundingClientRect()
    const actionGroupRect = actionGroup.getBoundingClientRect()
    const bodyRect = dialogBody.getBoundingClientRect()
    const sideGap = emptyRect.left - bodyRect.left
    const bottomGap = bodyRect.bottom - actionGroupRect.bottom
    expect(Math.abs(subpageRect.bottom - viewportRect.bottom)).toBeLessThanOrEqual(1)
    expect(sideGap).toBeGreaterThan(0)
    expect(Math.abs(bottomGap - sideGap)).toBeLessThanOrEqual(1)
    expect(actionGroupRect.top - emptyRect.bottom).toBeGreaterThan(0)
    expect(emptyRect.height).toBeGreaterThan(120)

    const backButton = query<HTMLElement>(host, '[data-settings-library-back]')
    expect(backButton.getAttribute('aria-label')).toBe('返回上级')
    expect(query<HTMLElement>(host, '[data-settings-dialog-title]').textContent?.trim()).toBe('自动同步文件夹')
    await userEvent.click(backButton)
    await vi.waitFor(() => {
      expect(query<HTMLElement>(host, '[data-settings-dialog-title]').textContent?.trim()).toBe('设置')
    })
    await userEvent.click(query<HTMLButtonElement>(host, '[data-settings-library-entry="rss"]'))
    await vi.waitFor(() => {
      expect(host.querySelector('[data-rss-empty-state]')).not.toBeNull()
    })

    const rssEmpty = query<HTMLElement>(host, '[data-rss-empty-state]')
    const emptyElement = query<WebUiEmpty>(rssEmpty, 'web-ui-empty')
    await emptyElement.updateComplete
    const emptySection = query<HTMLElement>(emptyElement.shadowRoot, '.empty')
    const emptyStyle = getComputedStyle(emptySection)
    expect(emptyStyle.minHeight).toBe('0px')
    expect(emptyStyle.paddingTop).toBe('32px')
    expect(emptyStyle.paddingLeft).toBe('24px')

    const iconBox = query<HTMLElement>(emptyElement.shadowRoot, '.empty-icon')
    const iconStyle = getComputedStyle(iconBox)
    expect(['transparent', 'rgba(0, 0, 0, 0)']).toContain(iconStyle.backgroundColor)
    expect(iconStyle.borderTopWidth).toBe('0px')
    expect(query<HTMLElement>(rssEmpty, 'web-ui-icon[slot="icon"]')).toBeTruthy()

    // 空态撑满卡片区且不触发外层滚动，底部操作区固定在卡片外
    const rssEmptyRect = rssEmpty.getBoundingClientRect()
    const rssActionGroup = query<HTMLElement>(host, '[data-rss-subscriptions-settings] web-ui-button-group')
    const rssActionGroupRect = rssActionGroup.getBoundingClientRect()
    expect(rssEmptyRect.height).toBeGreaterThan(120)
    expect(rssActionGroupRect.top - rssEmptyRect.bottom).toBeGreaterThan(0)
    expect(viewport.scrollHeight).toBeLessThanOrEqual(viewport.clientHeight + 1)
    const rssButtons = [...rssActionGroup.querySelectorAll<HTMLElement>('web-ui-button')]
    expect(rssButtons).toHaveLength(2)
  })

  it('RSS 订阅列表在卡片内部滚动，底部操作区不随列表滚动', async () => {
    await page.viewport(1280, 520)
    const feeds: RSSFeedDTO[] = Array.from({ length: 8 }, (_, index) =>
      fromPartial<RSSFeedDTO>({
        id: `feed-${index}`,
        feed_url: `https://example.com/${index}.xml`,
        title: `Feed ${index}`,
        enabled: true,
        status: RSSFeedStatus.RSSFeedStatusActive,
        item_count: 12
      })
    )
    const runtime = fromPartial<LibraryRuntime>({
      isAvailable: true,
      rss: fromPartial<LibraryRuntime['rss']>({
        listFeeds: async () => feeds
      }),
      events: fromPartial<LibraryRuntime['events']>({})
    })

    const host = document.createElement('div')
    host.style.cssText = 'display:flex;flex-direction:column;width:440px;height:280px'
    document.body.append(host)
    const app = createApp({
      render: () => h(RssSubscriptionsSettings, { runtime })
    })
    apps.push(app)
    app.mount(host)
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-rss-feed-row]')).toHaveLength(8)
    })
    await nextFrame()

    const card = query<HTMLElement>(host, '[data-rss-feed-list]')
    const viewport = query<HTMLElement>(card, '[data-overlayscrollbars-viewport]')
    const actionGroup = query<HTMLElement>(host, 'web-ui-button-group')
    const cardRect = card.getBoundingClientRect()
    const actionGroupRect = actionGroup.getBoundingClientRect()
    const hostRect = host.getBoundingClientRect()
    expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight)
    expect(cardRect.height).toBeLessThan(hostRect.height)
    expect(actionGroupRect.top - cardRect.bottom).toBeGreaterThan(0)
    expect(Math.abs(hostRect.bottom - actionGroupRect.bottom)).toBeLessThanOrEqual(1)
    expect(host.scrollHeight).toBeLessThanOrEqual(host.clientHeight + 1)

    viewport.scrollTop = viewport.scrollHeight
    await nextFrame()
    expect(Math.abs(card.getBoundingClientRect().top - cardRect.top)).toBeLessThanOrEqual(1)
    expect(Math.abs(actionGroup.getBoundingClientRect().top - actionGroupRect.top)).toBeLessThanOrEqual(1)
    expect(viewport.scrollTop).toBeGreaterThan(0)
  })

  it('添加 RSS 弹窗与设置弹窗尺寸一致，且两个选项在卡片内左右对齐排列并使用 ghost 控件', async () => {
    const { dialogBody: settingsBody } = await mountSettingsDialog()
    const { host, dialogBody: rssBody } = await mountRssAddDialog()

    const sRect = settingsBody.getBoundingClientRect()
    const rRect = rssBody.getBoundingClientRect()
    expect(Math.abs(rRect.width - sRect.width)).toBeLessThanOrEqual(1.5)
    expect(Math.abs(rRect.height - sRect.height)).toBeLessThanOrEqual(1.5)

    const optionsCard = query<HTMLElement>(host, '[data-rss-add-options]')
    const optionRows = [...optionsCard.querySelectorAll<HTMLElement>('[data-rss-add-option]')]
    expect(optionRows).toHaveLength(2)
    const firstRect = optionRows[0]!.getBoundingClientRect()
    const secondRect = optionRows[1]!.getBoundingClientRect()
    const cardRect = optionsCard.getBoundingClientRect()
    expect(Math.abs(firstRect.left - cardRect.left)).toBeLessThanOrEqual(1)
    expect(Math.abs(secondRect.left - cardRect.left)).toBeLessThanOrEqual(1)
    expect(Math.abs(firstRect.right - cardRect.right)).toBeLessThanOrEqual(1)
    expect(Math.abs(secondRect.right - cardRect.right)).toBeLessThanOrEqual(1)
    expect(secondRect.top).toBeGreaterThanOrEqual(firstRect.bottom - 1)

    const limitInput = query<HTMLElement>(host, 'web-ui-input-number[aria-label="首次入库上限"]')
    const pollSelect = query<HTMLElement>(host, 'web-ui-select[aria-label="轮询间隔"]')
    const limitLabel = query<HTMLElement>(optionRows[0]!, 'span')
    const pollLabel = query<HTMLElement>(optionRows[1]!, 'span')
    expect(limitLabel.getBoundingClientRect().right).toBeLessThanOrEqual(limitInput.getBoundingClientRect().left)
    expect(pollLabel.getBoundingClientRect().right).toBeLessThanOrEqual(pollSelect.getBoundingClientRect().left)
    expect(
      Math.abs(limitInput.getBoundingClientRect().right - pollSelect.getBoundingClientRect().right)
    ).toBeLessThanOrEqual(1)
    expect(limitInput.getAttribute('variant')).toBe('ghost')
    expect(pollSelect.getAttribute('variant')).toBe('ghost')
  })

  it('英文长文案下资源库总览不撑破弹窗宽度', async () => {
    await applyLocale('en')
    try {
      const { host, dialogBody } = await mountSettingsDialog(720)
      const segmented = query<WebUiSegmented>(host, 'web-ui-segmented')
      await userEvent.click(findTabTrigger(segmented, 'library'))
      await vi.waitFor(() => {
        expect(host.querySelector('[data-settings-library-entry="sync"]')?.textContent).toContain('Auto-Sync Folders')
      })
      await nextFrame()

      const bodyRect = dialogBody.getBoundingClientRect()
      const segRect = segmented.getBoundingClientRect()
      expect(segRect.right).toBeLessThanOrEqual(bodyRect.right + 1)
      expect(host.textContent).toContain('Automatic Ingestion')
      expect(host.textContent).toContain('RSS Subscriptions')
      for (const entry of host.querySelectorAll<HTMLElement>('[data-settings-library-entry]')) {
        const rect = entry.getBoundingClientRect()
        expect(rect.left).toBeGreaterThanOrEqual(bodyRect.left - 1)
        expect(rect.right).toBeLessThanOrEqual(bodyRect.right + 1)
        const desc = entry.querySelectorAll<HTMLElement>('span.text-xs')[0]
        expect(desc).toBeTruthy()
        expect(getComputedStyle(desc!).textOverflow).not.toBe('ellipsis')
        expect(desc!.scrollWidth).toBeLessThanOrEqual(desc!.clientWidth + 1)
      }
      await userEvent.click(findTabTrigger(segmented, 'appearance'))
      await vi.waitFor(() => {
        expect(host.textContent).toContain('Text Size')
      })
      expect(host.textContent).toContain('Code Size')
      expect(host.textContent).toContain('Random Video Thumbnail Frame')
    } finally {
      await applyLocale('zh-CN')
    }
  })

  it('常规标签页动态开启 MCP 展开后滚动容器即时可滚动到底部看到服务地址', async () => {
    await page.viewport(1280, 800)
    setActivePinia(createPinia())
    const settings = useSettingsStore()
    settings.snapshot = { ...settings.snapshot, mcpEnabled: false }
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)

    const app = createApp({
      render: () => h(SettingsDialog, { open: true })
    })
    apps.push(app)
    app.mount(host)
    await nextTick()

    const dialog = query<WebUiDialog>(host, 'web-ui-dialog')
    await dialog.updateComplete
    const dialogBody = query<HTMLElement>(dialog.shadowRoot, '.wui-dialog-body')
    await vi.waitFor(() => {
      expect(dialogBody.getAnimations().length).toBe(0)
    })

    const viewport = query<HTMLElement>(host, '[data-overlayscrollbars-viewport]')

    // 动态开启 MCP 并上报运行中状态（含服务地址行）
    settings.snapshot = { ...settings.snapshot, mcpEnabled: true }
    settings.mcpStatus = {
      state: 'running',
      listenAddr: '127.0.0.1:52384',
      desiredPort: 52384,
      lastError: '',
      updatedAt: ''
    }
    await nextTick()
    const collapse = query<HTMLElement>(host, 'web-ui-collapse')
    await vi.waitFor(
      () => {
        expect(collapse.hasAttribute('data-wui-transitioning')).toBe(false)
        expect(collapse.getBoundingClientRect().height).toBeGreaterThan(80)
      },
      { timeout: 2000 }
    )
    await nextFrame()

    expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight)
    expect(['auto', 'scroll']).toContain(getComputedStyle(viewport).overflowY)
    viewport.scrollTop = viewport.scrollHeight
    await nextFrame()
    expect(viewport.scrollTop).toBeGreaterThan(0)
    const endpointCode = query<HTMLElement>(host, 'code')
    expect(endpointCode.getBoundingClientRect().bottom).toBeLessThanOrEqual(viewport.getBoundingClientRect().bottom + 1)
  })
})
