import '@/assets/global.css'
import '@greypan/web-ui'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { createApp, h, nextTick } from 'vue'

import { query } from '@/__tests__/test-utils'
import type { LibraryQueueItem } from '@/services/library'

import { ResourceKind } from '../../../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import AddDialog from '../index.vue'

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

      const dialog = query<HTMLElement>(host, 'web-ui-dialog')
      // token 透传与收紧契约：title-gap 严格小于 padding-top，padding-top 与 body 一致且底部留白更大，max-height 有效收敛在视口内。
      const computedDialog = getComputedStyle(dialog)
      const titleGapToken = computedDialog.getPropertyValue('--wui-dialog-title-gap').trim()
      const paddingTopToken = computedDialog.getPropertyValue('--wui-dialog-padding-top').trim()
      expect(parseFloat(titleGapToken)).toBeGreaterThan(0)
      expect(parseFloat(paddingTopToken)).toBeGreaterThan(0)
      expect(parseFloat(titleGapToken)).toBeLessThan(parseFloat(paddingTopToken))
      const body = query<HTMLElement>(dialog.shadowRoot, '.wui-dialog-body')
      const bodyStyle = getComputedStyle(body)
      expect(bodyStyle.paddingTop).toBe(paddingTopToken)
      expect(parseFloat(bodyStyle.paddingBottom)).toBeGreaterThan(parseFloat(bodyStyle.paddingTop))
      const description = query<HTMLElement>(dialog.shadowRoot, '.desc')
      const descMaxHeight = parseFloat(getComputedStyle(description).maxHeight)
      const cardCap = Math.min(window.innerHeight * 0.82, 560)
      const focusPad = parseFloat(computedDialog.getPropertyValue('--wui-dialog-desc-focus-padding')) || 6
      const maxHeightExpr = dialog.style.getPropertyValue('--wui-dialog-max-height').trim()
      expect(maxHeightExpr).toContain('calc(')
      // 内容区预算必须与 130px chrome 扣除同步（含 .desc 上下 focus-ring 余量）
      expect(descMaxHeight).toBeCloseTo(cardCap - 130 + focusPad * 2, 0)

      // 几何护栏：header 底到栏标题顶之间保留正间距且小于 body 顶部内边距。
      const header = query<HTMLElement>(dialog.shadowRoot, '.header')
      const title = [...host.querySelectorAll('h3')].find(el => el.textContent?.trim() === '待导入')
      if (!title) throw new Error('expected section title 待导入')
      const gap = title.getBoundingClientRect().top - header.getBoundingClientRect().bottom
      expect(gap).toBeGreaterThan(0)
      expect(gap).toBeLessThan(parseFloat(bodyStyle.paddingTop))

      // 首行顶部收紧：首行 padding-top 保持正值且小于非首行；单行文本块与缩略图等高对齐。
      const rows = [...host.querySelectorAll<HTMLElement>('[data-dialog-row]')]
      expect(rows.length).toBeGreaterThanOrEqual(2)
      const firstRowPt = parseFloat(getComputedStyle(rows[0]!).paddingTop)
      const secondRowPt = parseFloat(getComputedStyle(rows[1]!).paddingTop)
      expect(firstRowPt).toBeGreaterThan(0)
      expect(firstRowPt).toBeLessThan(secondRowPt)
      const firstThumb = query<HTMLElement>(rows[0]!, '[data-queue-thumbnail]')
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
