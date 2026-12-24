import '@greypan/web-ui'

import type { WebUiCombobox } from '@greypan/web-ui'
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
        includeTags: ['design'],
        excludeTags: [],
        tagMatchMode: 'and',
        untaggedOnly: false,
        selectedFormats: ['png'],
        allTagNames: ['design', 'travel', 'archive'],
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

        const headerSlot = drawer!.querySelector('[slot="header"]')
        expect(headerSlot?.textContent?.trim()).toBe('高级筛选')

        const tagCard = mounted.host.querySelector(
          scope === 'library' ? '[data-library-tag-filter-card]' : '[data-gallery-tag-filter-card]'
        )
        expect(tagCard).not.toBeNull()

        const segmentedList = [...mounted.host.querySelectorAll('web-ui-segmented')]
        expect(segmentedList).toHaveLength(2)
        for (const seg of segmentedList) {
          expect(seg.getAttribute('variant')).toBe('raised')
        }
        // 高级筛选抽屉已统一移除来源区块，并更新桌面端排除提示文案
        expect(mounted.host.querySelector('web-ui-segmented[aria-label="来源筛选"]')).toBeNull()
        expect(mounted.host.textContent).not.toContain('资源来源')
        expect(mounted.host.textContent).toContain('点选标签可快速切换排除')
        expect(mounted.host.textContent).not.toContain('右键点击标签可快速切换排除')
      } finally {
        mounted.unmount()
      }
    }
  )

  it.each(['library', 'gallery'] as const)(
    '%s 作用域在桌面端与移动端正确配置 placement、draggable 与 fullable',
    async scope => {
      const desktop = await mountDrawer(scope, { mobile: false })
      try {
        const drawer = desktop.host.querySelector('web-ui-drawer')!
        expect(drawer.getAttribute('placement')).toBe('right')
        expect(drawer.hasAttribute('draggable')).toBe(false)
        expect(drawer.hasAttribute('fullable')).toBe(true)
      } finally {
        desktop.unmount()
      }

      const mobile = await mountDrawer(scope, { mobile: true })
      try {
        const drawer = mobile.host.querySelector('web-ui-drawer')!
        expect(drawer.getAttribute('placement')).toBe('bottom')
        expect(drawer.hasAttribute('draggable')).toBe(true)
        expect(drawer.hasAttribute('fullable')).toBe(true)
      } finally {
        mobile.unmount()
      }
    }
  )

  it.each(['library', 'gallery'] as const)(
    '%s 作用域在 untaggedOnly=true 时折叠标签筛选区并保留「无标签」开关行',
    async scope => {
      const mounted = await mountDrawer(scope, {
        untaggedOnly: true,
        includeTags: [],
        excludeTags: []
      })
      try {
        const collapse = mounted.host.querySelector<HTMLElement & { open?: boolean }>('web-ui-collapse')!
        expect(collapse).not.toBeNull()
        expect(collapse.open).toBe(false)
        expect(collapse.hasAttribute('open')).toBe(false)

        const untaggedSwitch = mounted.host.querySelector<HTMLElement>('web-ui-switch[aria-label="无标签"]')
        expect(untaggedSwitch).not.toBeNull()
        expect(mounted.host.textContent).toContain('无标签')
        expect(mounted.host.textContent).not.toContain('仅看未打标')
        expect(mounted.host.textContent).not.toContain('仅未打标')
      } finally {
        mounted.unmount()
      }
    }
  )

  it.each(['library', 'gallery'] as const)(
    '%s 作用域标签 combobox 在包含/排除模式间同步 value、触发对应 toggle 事件并支持输入过滤标签云',
    async scope => {
      const included: string[] = []
      const excluded: string[] = []
      const mounted = await mountDrawer(scope, {
        includeTags: ['design'],
        excludeTags: ['archive'],
        onToggleIncludeTag: (tag: string) => included.push(tag),
        onToggleExcludeTag: (tag: string) => excluded.push(tag)
      })

      try {
        const combobox = mounted.host.querySelector<WebUiCombobox>('web-ui-combobox[aria-label="筛选标签"]')!
        expect(combobox).not.toBeNull()
        expect(combobox.value).toEqual(['design'])

        // 包含模式下通过 combobox 新增 travel
        combobox.value = ['design', 'travel']
        combobox.dispatchEvent(new CustomEvent('change', { bubbles: true }))
        await nextTick()
        expect(included).toEqual(['travel'])
        expect(excluded).toEqual([])

        // 输入关键词过滤下方标签云
        combobox.dispatchEvent(new CustomEvent('input-value-change', { detail: { value: 'travel' }, bubbles: true }))
        await nextTick()
        const visibleTags = [...mounted.host.querySelectorAll<HTMLElement>('button[data-tag-pill="tag"]')].map(el =>
          el.textContent?.trim()
        )
        expect(visibleTags).toEqual(['travel'])

        // 切换点选操作到排除模式：combobox.value 同步切换为 excludeTags，变更触发 toggleExcludeTag
        const actionModeSeg = mounted.host.querySelector<HTMLElement & { value?: string }>(
          'web-ui-segmented[aria-label="标签点选操作"]'
        )!
        expect(actionModeSeg).not.toBeNull()
        actionModeSeg.value = 'exclude'
        actionModeSeg.dispatchEvent(new CustomEvent('change', { bubbles: true }))
        await nextTick()
        expect(combobox.value).toEqual(['archive'])

        combobox.value = ['archive', 'travel']
        combobox.dispatchEvent(new CustomEvent('change', { bubbles: true }))
        await nextTick()
        expect(excluded).toEqual(['travel'])
      } finally {
        mounted.unmount()
      }
    }
  )

  it.each(['library', 'gallery'] as const)(
    '%s 作用域标签按钮呈现包含/排除/未选中三态 aria-pressed、aria-label 与对应视觉类',
    async scope => {
      const mounted = await mountDrawer(scope, {
        includeTags: ['design'],
        excludeTags: ['archive']
      })

      try {
        const includeBtn = mounted.host.querySelector<HTMLButtonElement>('[aria-label="标签 design（已包含）"]')!
        const excludeBtn = mounted.host.querySelector<HTMLButtonElement>('[aria-label="标签 archive（已排除）"]')!
        const idleBtn = mounted.host.querySelector<HTMLButtonElement>('[aria-label="标签 travel（未选中）"]')!

        expect(includeBtn).not.toBeNull()
        expect(excludeBtn).not.toBeNull()
        expect(idleBtn).not.toBeNull()

        expect(includeBtn.getAttribute('aria-pressed')).toBe('true')
        expect(excludeBtn.getAttribute('aria-pressed')).toBe('mixed')
        expect(idleBtn.getAttribute('aria-pressed')).toBe('false')

        // 排除态使用 danger 语义色，包含态与未选中态不使用 danger 语义色且彼此样式不同
        expect(excludeBtn.className).toContain('--wui-color-danger')
        expect(includeBtn.className).not.toContain('--wui-color-danger')
        expect(idleBtn.className).not.toContain('--wui-color-danger')
        expect(includeBtn.className).not.toBe(idleBtn.className)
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
