import '../../../assets/global.css'
import '@greypan/web-ui'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { createApp, h, nextTick } from 'vue'

import { query } from '@/__tests__/test-utils'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import type { LibraryQueueItem } from '../../../services/library'
import AddDialog from '../AddDialog.vue'

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function queueItem(overrides: Partial<LibraryQueueItem> = {}): LibraryQueueItem {
  return {
    id: 'queue-item',
    kind: 'file',
    resourceKind: ResourceKind.ResourceKindImage,
    title: '待添加图片',
    location: '/tmp/photo.png',
    tags: [],
    previewToken: 'opaque-token',
    mediaUrl: PIXEL,
    ...overrides
  }
}

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

/**
 * 双栏工作区 dialog（导入 / 找回）的 chrome 收紧回归：
 * 栏标题（待导入 / 已找到）要贴近弹窗顶部，title-gap 与卡片上 padding 用公开 token
 * 显式收紧；内容区高度公式的 chrome 常数必须与 token 同步（130），否则
 * 内容区会悄悄偏离卡片预算。
 */
describe('双栏 dialog 的 chrome 收紧', () => {
  it('导入弹窗收紧 title-gap 与卡片上 padding，内容预算同步到 130', async () => {
    // 宽视口保证 location 单行：文本块（标题行 24 + 地址 16 = 40px）与缩略图等高的
    // 对齐契约只在单行成立，窄视口换行会破坏前提。
    const original = { width: window.innerWidth, height: window.innerHeight }
    await page.viewport(1280, 800)
    try {
      const host = document.createElement('div')
      document.body.append(host)
      hosts.push(host)
      const app = createApp({
        render: () =>
          h(AddDialog, {
            open: true,
            queue: [queueItem(), queueItem({ id: 'queue-item-2', title: '第二张', location: '/tmp/second.png' })],
            busy: false,
            mobile: false,
            tagColors: {},
            previews: {},
            progress: { done: 0, total: 0 }
          })
      })
      apps.push(app)
      app.mount(host)
      await nextTick()
      await new Promise(resolve => requestAnimationFrame(() => resolve(null)))

      const dialog = host.querySelector('web-ui-dialog')!
      // token 直接落在宿主 inline style：值本身即契约，不随字体度量漂移。
      expect(dialog.style.getPropertyValue('--wui-dialog-title-gap')).toBe('8px')
      expect(getComputedStyle(dialog).getPropertyValue('--wui-dialog-padding-top').trim()).toBe('16px')
      const body = query<HTMLElement>(dialog.shadowRoot, '.wui-dialog-body')
      const bodyStyle = getComputedStyle(body)
      expect(bodyStyle.paddingTop).toBe('16px')
      expect(bodyStyle.paddingBottom).toBe('24px')
      expect(dialog.style.getPropertyValue('--wui-dialog-max-height')).toBe('calc(min(82vh, 560px) - 130px)')

      // 几何护栏：header 底到栏标题顶的实距上限，锁住「token 收紧确实落到布局」。
      // 收紧后实测 ≈11px；上限放宽到 13 留字体渲染余量，回退到默认 16 会到 ≈19。
      const header = query<HTMLElement>(dialog.shadowRoot, '.header')
      const title = [...host.querySelectorAll('h3')].find(el => el.textContent?.trim() === '待导入')!
      const gap = title.getBoundingClientRect().top - header.getBoundingClientRect().bottom
      expect(gap).toBeGreaterThan(5)
      expect(gap).toBeLessThan(13)

      // 首行顶部收紧：首行行盒 pt 收到 6px（焦点环裁切余量下限）；非首行维持
      // py-2 的行间节奏（分隔线→内容 8px）。行内操作按钮统一 24px 后，单行
      // 文本块（标题行 24 + 地址 16 = 40px）与缩略图（40px）等高，上下沿对齐。
      const rows = [...host.querySelectorAll<HTMLElement>('[data-dialog-row]')]
      expect(rows.length).toBeGreaterThanOrEqual(2)
      expect(getComputedStyle(rows[0]!).paddingTop).toBe('6px')
      expect(getComputedStyle(rows[1]!).paddingTop).toBe('8px')
      const firstThumb = rows[0]!.querySelector<HTMLElement>('[data-queue-thumbnail]')!
      const textBlock = firstThumb.nextElementSibling as HTMLElement | null
      expect(textBlock).not.toBeNull()
      expect(
        Math.abs(firstThumb.getBoundingClientRect().height - textBlock!.getBoundingClientRect().height)
      ).toBeLessThan(1.5)
    } finally {
      await page.viewport(original.width, original.height)
    }
  })
})
