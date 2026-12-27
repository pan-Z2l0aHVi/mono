import '@/assets/global.css'
import '@greypan/web-ui'

import { lucideShapes } from '@greypan/icons/lucide'
import type { WebUiButton, WebUiDrawer } from '@greypan/web-ui'
import { describe, expect, it, vi } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { createApp, h, nextTick } from 'vue'

import { query } from '@/__tests__/test-utils'

import MapResourceDrawer from '../index.vue'

function makeResources(count: number) {
  return Array.from({ length: count }, (_, index) => {
    const source = {
      id: `source-${index}`,
      type: 'file' as const,
      location: `/tmp/file-${index}.png`,
      available: true,
      isPreferred: true,
      orderIndex: 0,
      mediaUrl: null,
      thumbnailUrl: null,
      metadata: null
    }
    return {
      id: `resource-${index}`,
      title: `资源 ${index}`,
      note: '',
      createdAt: 0,
      updatedAt: 0,
      sources: [source],
      preferred: source,
      tags: [],
      tagNames: [],
      available: true,
      kind: 'image' as never,
      sizeBytes: 1024
    }
  })
}

async function mountDrawer(options: { resources?: ReturnType<typeof makeResources> } = {}) {
  await page.viewport(1280, 800)
  const host = document.createElement('div')
  document.body.append(host)
  const resources = options.resources ?? makeResources(12)
  const app = createApp({
    render: () =>
      h(MapResourceDrawer, {
        open: true,
        mode: { kind: 'tag', tagId: 'tag-1', tagName: '测试标签', tagColor: 'blue' as never },
        mobile: false,
        loading: false,
        resources,
        total: resources.length,
        cooccurringTags: [{ tag_id: 'tag-2', name: '关联标签', color: 'pink' as never, resource_count: 3 }],
        activeResourceId: null
      })
  })
  app.mount(host)
  await nextTick()

  const drawer = host.querySelector('web-ui-drawer') as WebUiDrawer
  await drawer.updateComplete
  const panel = query<HTMLDialogElement>(drawer.shadowRoot, 'dialog')
  const content = query<HTMLElement>(drawer.shadowRoot, '.wui-drawer-content')
  await vi.waitFor(() => {
    expect(panel.open).toBe(true)
    const panelRect = panel.getBoundingClientRect()
    const contentRect = content.getBoundingClientRect()
    expect(Math.abs(contentRect.left - panelRect.left)).toBeLessThanOrEqual(1)
    expect(Math.abs(contentRect.right - panelRect.right)).toBeLessThanOrEqual(1)
  })

  return {
    host,
    panel,
    cleanup: () => {
      app.unmount()
      host.remove()
    }
  }
}

describe('MapResourceDrawer 布局与可点击态（真实浏览器）', () => {
  it('列表滚动到底部时最后一行到底边的留白与左右间距一致', async () => {
    const { host, panel, cleanup } = await mountDrawer()
    try {
      const viewport = query<HTMLElement>(host, '[data-overlayscrollbars-viewport]')
      viewport.scrollTop = viewport.scrollHeight
      await nextTick()
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

      const rows = [...host.querySelectorAll<HTMLElement>('.map-drawer-row')]
      const lastRow = rows.at(-1)!
      const panelRect = panel.getBoundingClientRect()
      const lastRect = lastRow.getBoundingClientRect()
      const sideGap = lastRect.left - panelRect.left
      const bottomGap = panelRect.bottom - lastRect.bottom
      expect(bottomGap).toBeGreaterThan(0)
      expect(Math.abs(bottomGap - sideGap)).toBeLessThanOrEqual(1)
    } finally {
      cleanup()
    }
  })

  it('「在资源库中查看」使用 pointer 光标与新多图形图标，关联标签交互项同为 pointer', async () => {
    const { host, cleanup } = await mountDrawer()
    try {
      const openLibrary = query<WebUiButton>(host, '[data-testid="map-drawer-open-library"]')
      await openLibrary.updateComplete
      const innerButton = openLibrary.shadowRoot!.querySelector('button')!
      expect(getComputedStyle(innerButton).cursor).toBe('pointer')
      const icon = openLibrary.querySelector('web-ui-icon') as (HTMLElement & { icon?: unknown }) | null
      expect(icon?.icon).toEqual(lucideShapes)

      const tag = host.querySelector<HTMLElement>('button[data-tag-pill="tag"]')!
      expect(tag).not.toBeNull()
      expect(getComputedStyle(tag).cursor).toBe('pointer')
    } finally {
      cleanup()
    }
  })
})
