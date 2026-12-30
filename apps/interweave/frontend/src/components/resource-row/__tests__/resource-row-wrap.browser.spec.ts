import '@/assets/global.css'
import '@greypan/web-ui/components/icon'
import '@greypan/web-ui/components/theme'

import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { createApp, h, nextTick } from 'vue'

import type { ResourceView } from '@/stores/library'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import ResourceRow from '../index.vue'

describe('ResourceRow 窄宽元信息折行分隔符', () => {
  let host: HTMLDivElement | null = null
  let cleanup: (() => void) | null = null

  afterEach(() => {
    cleanup?.()
    cleanup = null
    host?.remove()
    host = null
  })

  it('窄容器折行时不产生行尾或行首孤立分隔符', async () => {
    await page.viewport(800, 600)

    host = document.createElement('div')
    host.style.width = '210px'
    document.body.appendChild(host)

    const resource = fromPartial<ResourceView>({
      id: 'res-json-1',
      title: 'package-manifest.json',
      kind: ResourceKind.ResourceKindDocument,
      available: true,
      sizeBytes: 128,
      createdAt: Date.UTC(2026, 5, 1, 12, 0, 0),
      tags: [],
      preferred: {
        id: 'src-1',
        type: 'file',
        location: '/workspace/package-manifest.json',
        available: true,
        isPreferred: true
      },
      sources: [
        {
          id: 'src-1',
          type: 'file',
          location: '/workspace/package-manifest.json',
          available: true,
          isPreferred: true
        },
        {
          id: 'src-2',
          type: 'url',
          location: 'https://example.com/package-manifest.json',
          available: true,
          isPreferred: false
        }
      ]
    })

    const app = createApp({
      render: () =>
        h(
          'web-ui-theme',
          { appearance: 'light', 'no-reveal': '' },
          h(ResourceRow, {
            resource,
            index: 0,
            total: 1,
            mediaUrl: null,
            thumbnailUrl: null,
            active: false,
            checked: false,
            checkedAbove: false,
            checkedBelow: false,
            selectionMode: false,
            editingNameKey: null,
            editorRef: () => {},
            tabbable: true
          })
        )
    })
    app.mount(host)
    cleanup = () => app.unmount()

    await nextTick()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

    const metaRow = host.querySelector<HTMLElement>('[data-resource-meta-row]')
    const clipBox = metaRow?.parentElement
    const items = Array.from(host.querySelectorAll<HTMLElement>('[data-resource-meta-item]'))

    expect(metaRow).not.toBeNull()
    expect(clipBox).not.toBeNull()
    expect(items.length).toBeGreaterThanOrEqual(4)

    // 不再存在独立兄弟点号节点，杜绝折行后点号残留在上一行末尾
    expect(metaRow!.textContent).not.toContain('·')

    const clipRect = clipBox!.getBoundingClientRect()
    const itemRects = items.map(el => ({
      el,
      rect: el.getBoundingClientRect(),
      contentRect: el.firstElementChild!.getBoundingClientRect()
    }))

    // 窄宽下确实发生了多行折行
    const minTop = Math.min(...itemRects.map(item => item.rect.top))
    const maxTop = Math.max(...itemRects.map(item => item.rect.top))
    expect(maxTop).toBeGreaterThan(minTop)

    // 每一行首个元素的前置 ::before 分隔符均被外层 overflow-hidden 裁到左边界之外，
    // 而实际正文内容紧贴可见容器左边缘，既无行尾孤点也无行首孤点。
    const rowFirstItems = itemRects.filter(
      (item, idx) => idx === 0 || item.rect.top >= itemRects[idx - 1]!.rect.bottom - 1
    )
    expect(rowFirstItems.length).toBeGreaterThanOrEqual(2)
    for (const first of rowFirstItems) {
      expect(first.rect.left).toBeLessThan(clipRect.left)
      expect(first.contentRect.left).toBeGreaterThanOrEqual(clipRect.left - 1)
    }
  })
})
