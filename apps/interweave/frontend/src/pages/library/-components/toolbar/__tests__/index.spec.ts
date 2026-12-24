import type { WebUiInput } from '@greypan/web-ui'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import Toolbar from '../index.vue'

const hosts: HTMLElement[] = []

afterEach(() => {
  for (const host of hosts.splice(0)) host.remove()
})

async function mountToolbar(onSearchOpen: (value: boolean) => void) {
  const host = document.createElement('div')
  document.body.append(host)
  hosts.push(host)

  const app = createApp({
    render: () =>
      h(Toolbar, {
        searchQuery: '',
        filterSource: 'all',
        filterKinds: [],
        filterAvailability: 'all',
        filterTags: [],
        sort: 'createdAt',
        sortDirection: 'desc',
        hasActiveFilter: false,
        filterOpen: false,
        // 搜索框展开态：用例关心的就是它的收起时机。
        searchOpen: true,
        selectionMode: false,
        selectedCount: 0,
        visibleCount: 0,
        allVisibleSelected: false,
        mobile: false,
        canGoBack: false,
        canGoForward: false,
        canRestore: false,
        'onUpdate:searchOpen': onSearchOpen
      })
  })
  app.mount(host)
  await nextTick()

  return {
    host,
    searchInput: () => host.querySelector<WebUiInput>('web-ui-input'),
    unmount: () => {
      app.unmount()
      host.remove()
    }
  }
}

/*
 * 搜索框收起会把输入框换回搜索按钮、让右侧簇整排位移。若在 focusout 里当场收起，这次点击的
 * mouseup 就落在挪走的元素上，click 不触发——点别的按钮等于只关掉搜索框。用例钉住的是：
 * 按在操作簇里时保持展开，按在簇外或键盘离开时才收起。
 */
describe('Toolbar：搜索框的收起时机', () => {
  function pressPointerDownOn(element: Element) {
    element.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  }

  function blurSearchInput(mounted: { searchInput: () => HTMLElement | null }) {
    mounted.searchInput()!.dispatchEvent(new FocusEvent('focusout'))
  }

  it('按在操作簇里的控件上时不收起，搜索框继续留着', async () => {
    const closes: boolean[] = []
    const mounted = await mountToolbar(value => closes.push(value))

    try {
      pressPointerDownOn(mounted.host.querySelector('[aria-label="筛选和排序"]')!)
      blurSearchInput(mounted)
      await nextTick()

      expect(closes).toEqual([])
    } finally {
      mounted.unmount()
    }
  })

  it('按在簇外时（列表、空白）照常收起', async () => {
    const closes: boolean[] = []
    const mounted = await mountToolbar(value => closes.push(value))

    try {
      // 簇外按下不会经过操作簇的 pointerdown，focusout 就是「真的离开了」。
      pressPointerDownOn(document.body)
      blurSearchInput(mounted)
      await nextTick()

      expect(closes).toEqual([false])
    } finally {
      mounted.unmount()
    }
  })

  it('Escape 收起搜索框', async () => {
    const closes: boolean[] = []
    const mounted = await mountToolbar(value => closes.push(value))

    try {
      mounted.searchInput()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await nextTick()

      expect(closes).toEqual([false])
    } finally {
      mounted.unmount()
    }
  })

  it('没有按下时（Tab 离开）立刻收起', async () => {
    const closes: boolean[] = []
    const mounted = await mountToolbar(value => closes.push(value))

    try {
      blurSearchInput(mounted)
      await nextTick()

      expect(closes).toEqual([false])
    } finally {
      mounted.unmount()
    }
  })

  // 簇内那一次交互结束后标记要清掉，否则下一次「真的离开」会被吞掉一次。
  it('簇内点击结束后清掉标记，后续离开输入框仍会收起', async () => {
    const closes: boolean[] = []
    const mounted = await mountToolbar(value => closes.push(value))

    try {
      pressPointerDownOn(mounted.host.querySelector('[aria-label="筛选和排序"]')!)
      mounted.host.querySelector('[aria-label="筛选和排序"]')!.dispatchEvent(new Event('click', { bubbles: true }))
      await nextTick()

      blurSearchInput(mounted)
      await nextTick()

      expect(closes).toEqual([false])
    } finally {
      mounted.unmount()
    }
  })
})

describe('Toolbar：来源筛选文案', () => {
  it('来源筛选中的 URL 选项文案为「网络链接」，与相册页保持一致', async () => {
    const mounted = await mountToolbar(() => undefined)
    try {
      const urlOption = mounted.host.querySelector<HTMLElement & { label?: string }>('web-ui-option[value="url"]')
      expect(urlOption).not.toBeNull()
      expect(urlOption?.getAttribute('label') ?? urlOption?.label).toBe('网络链接')
      expect(urlOption?.textContent?.trim()).toBe('网络链接')
    } finally {
      mounted.unmount()
    }
  })
})

describe('Toolbar：高级筛选入口、文件大小排序与激活条件标签', () => {
  it('展示高级筛选按钮计数、文件大小排序选项、激活条件芯片及由 Agent 应用标记', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)

    let opened = 0
    const removedExcludes: string[] = []
    const removedFormats: string[] = []

    const app = createApp({
      render: () =>
        h(Toolbar, {
          searchQuery: 'design',
          filterSource: 'file',
          filterKinds: ['document' as never],
          filterAvailability: 'available',
          filterTags: ['ui'],
          excludeTags: ['draft'],
          untaggedOnly: false,
          selectedFormats: ['pdf'],
          filterOrigin: 'mcp',
          sort: 'sizeBytes',
          sortDirection: 'desc',
          hasActiveFilter: true,
          filterOpen: true,
          searchOpen: false,
          selectionMode: false,
          selectedCount: 0,
          visibleCount: 2,
          allVisibleSelected: false,
          mobile: false,
          canGoBack: false,
          canGoForward: false,
          canRestore: false,
          onOpenAdvancedFilter: () => {
            opened += 1
          },
          onToggleExcludeTag: (tag: string) => removedExcludes.push(tag),
          onToggleFormat: (fmt: string) => removedFormats.push(fmt)
        })
    })
    app.mount(host)
    await nextTick()

    try {
      // 文件大小排序选项存在
      const sizeOption = host.querySelector<HTMLElement>('web-ui-option[value="sizeBytes"]')
      expect(sizeOption).not.toBeNull()

      // 高级筛选按钮通过右上角 web-ui-badge 展示计数并触发事件
      const advBtn = host.querySelector<HTMLElement>('[data-library-advanced-filter-trigger]')!
      expect(advBtn).not.toBeNull()
      const advBadge = advBtn.closest('web-ui-badge')!
      expect(advBadge).not.toBeNull()
      expect(advBadge.getAttribute('count')).toBe('3')
      expect(advBtn.textContent?.trim()).toBe('高级筛选')
      advBtn.click()
      expect(opened).toBe(1)

      // 展示「由 Agent 应用」标识与格式/排除标签芯片
      expect(host.textContent).toContain('由 Agent 应用')
      expect(host.textContent).toContain('.pdf')
      expect(host.textContent).toContain('draft')
    } finally {
      app.unmount()
      host.remove()
    }
  })
})
