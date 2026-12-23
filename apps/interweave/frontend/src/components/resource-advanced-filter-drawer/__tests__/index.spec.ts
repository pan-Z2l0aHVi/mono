import '@greypan/web-ui'

import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import { TagColor } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import ResourceAdvancedFilterDrawer from '../index.vue'

const hosts: HTMLElement[] = []

afterEach(() => {
  for (const host of hosts.splice(0)) host.remove()
})

async function mountDrawer(scope: 'library' | 'gallery', overrides: Record<string, unknown> = {}) {
  const host = document.createElement('div')
  document.body.append(host)
  hosts.push(host)

  const app = createApp({
    render: () =>
      h(ResourceAdvancedFilterDrawer, {
        scope,
        open: true,
        mobile: false,
        filterSource: 'all',
        includeTags: ['design'],
        excludeTags: [],
        tagMatchMode: 'and',
        untaggedOnly: false,
        selectedFormats: ['png'],
        allTagNames: ['design', 'travel'],
        tagColors: { design: TagColor.TagColorBlue },
        availableFormats: ['png', 'mp4'],
        hasActiveFilter: true,
        ...overrides
      })
  })
  app.mount(host)
  await nextTick()

  return {
    host,
    unmount: () => {
      app.unmount()
      host.remove()
    }
  }
}

describe('ResourceAdvancedFilterDrawer', () => {
  it.each(['library', 'gallery'] as const)(
    '%s 作用域卡片内全部 web-ui-segmented 均使用 raised 凸 variant',
    async scope => {
      const mounted = await mountDrawer(scope)
      try {
        const drawer = mounted.host.querySelector(
          scope === 'library'
            ? 'web-ui-drawer[data-library-advanced-filter-drawer]'
            : 'web-ui-drawer[data-gallery-advanced-filter-drawer]'
        )
        expect(drawer).not.toBeNull()

        const tagCard = mounted.host.querySelector(
          scope === 'library' ? '[data-library-tag-filter-card]' : '[data-gallery-tag-filter-card]'
        )
        expect(tagCard).not.toBeNull()

        const segmentedList = [...mounted.host.querySelectorAll('web-ui-segmented')]
        expect(segmentedList).toHaveLength(3)
        for (const seg of segmentedList) {
          expect(seg.getAttribute('variant')).toBe('raised')
        }
      } finally {
        mounted.unmount()
      }
    }
  )

  it('触发标签包含/排除、格式切换与重置筛选事件', async () => {
    const included: string[] = []
    const excluded: string[] = []
    const formats: string[] = []
    let resetCount = 0

    const mounted = await mountDrawer('library', {
      onToggleIncludeTag: (tag: string) => included.push(tag),
      onToggleExcludeTag: (tag: string) => excluded.push(tag),
      onToggleFormat: (fmt: string) => formats.push(fmt),
      onReset: () => {
        resetCount += 1
      }
    })

    try {
      const travelBtn = mounted.host.querySelector<HTMLElement>('[aria-label="标签 travel（未选中）"]')
      expect(travelBtn).not.toBeNull()
      travelBtn!.click()
      travelBtn!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))

      const mp4Btn = [...mounted.host.querySelectorAll<HTMLElement>('button')].find(
        el => el.textContent?.trim() === '.mp4'
      )
      expect(mp4Btn).toBeDefined()
      mp4Btn!.click()

      const resetBtn = [...mounted.host.querySelectorAll<HTMLElement>('button')].find(el =>
        el.textContent?.includes('重置筛选')
      )
      expect(resetBtn).toBeDefined()
      resetBtn!.click()

      expect(included).toEqual(['travel'])
      expect(excluded).toEqual(['travel'])
      expect(formats).toEqual(['mp4'])
      expect(resetCount).toBe(1)
    } finally {
      mounted.unmount()
    }
  })
})
