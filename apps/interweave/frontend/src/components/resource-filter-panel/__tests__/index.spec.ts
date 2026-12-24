import '@greypan/web-ui'

import type { WebUiMultiSelect } from '@greypan/web-ui'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import type { AvailabilityFilter, ResourceKind, SortDirection, SortOption, SourceType } from '@/stores/library'

import { ResourceKind as StorageResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import ResourceFilterPanel from '../index.vue'

const hosts: HTMLElement[] = []

afterEach(() => {
  for (const host of hosts.splice(0)) host.remove()
})

interface PanelOverrides {
  panelId?: string
  scope?: 'library' | 'gallery'
  filterOpen?: boolean
  selectionMode?: boolean
  searchQuery?: string
  filterSource?: SourceType | 'all'
  showKindFilter?: boolean
  filterKinds?: ResourceKind[]
  showAvailabilityFilter?: boolean
  filterAvailability?: AvailabilityFilter
  includeTags?: string[]
  excludeTags?: string[]
  untaggedOnly?: boolean
  selectedFormats?: string[]
  filterOrigin?: 'user' | 'mcp'
  sort?: SortOption
  sortDirection?: SortDirection
  hasActiveFilter?: boolean
  onUpdateKinds?: (kinds: ResourceKind[]) => void
  onOpenAdvancedFilter?: () => void
  onReset?: () => void
}

async function mountPanel(overrides: PanelOverrides = {}) {
  const host = document.createElement('div')
  document.body.append(host)
  hosts.push(host)

  const app = createApp({
    render: () =>
      h(ResourceFilterPanel, {
        panelId: overrides.panelId ?? 'library-filter-panel',
        scope: overrides.scope ?? 'library',
        filterOpen: overrides.filterOpen ?? true,
        selectionMode: overrides.selectionMode ?? false,
        searchQuery: overrides.searchQuery ?? '',
        filterSource: overrides.filterSource ?? 'all',
        showKindFilter: overrides.showKindFilter ?? true,
        filterKinds: overrides.filterKinds ?? [],
        showAvailabilityFilter: overrides.showAvailabilityFilter ?? true,
        filterAvailability: overrides.filterAvailability ?? 'all',
        includeTags: overrides.includeTags ?? [],
        excludeTags: overrides.excludeTags ?? [],
        untaggedOnly: overrides.untaggedOnly ?? false,
        selectedFormats: overrides.selectedFormats ?? [],
        filterOrigin: overrides.filterOrigin ?? 'user',
        sort: overrides.sort ?? 'createdAt',
        sortDirection: overrides.sortDirection ?? 'desc',
        hasActiveFilter: overrides.hasActiveFilter ?? false,
        'onUpdate:filterKinds': overrides.onUpdateKinds,
        onOpenAdvancedFilter: overrides.onOpenAdvancedFilter,
        onReset: overrides.onReset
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

describe('ResourceFilterPanel', () => {
  it('资源库模式展示多选资源类型 web-ui-multi-select、状态筛选与 5 项排序，且无外显标签 combobox', async () => {
    const emittedKinds: ResourceKind[][] = []
    const mounted = await mountPanel({
      scope: 'library',
      showKindFilter: true,
      showAvailabilityFilter: true,
      filterKinds: [StorageResourceKind.ResourceKindImage, StorageResourceKind.ResourceKindDocument],
      hasActiveFilter: true,
      onUpdateKinds: kinds => emittedKinds.push(kinds)
    })

    try {
      const panel = mounted.host.querySelector('#library-filter-panel')!
      expect(panel).not.toBeNull()
      expect(panel.hasAttribute('data-window-drag')).toBe(false)
      expect(panel.querySelector('[data-window-drag]')).toBeNull()

      // 无外显标签筛选 combobox
      expect(panel.querySelector('web-ui-combobox')).toBeNull()

      // 资源类型多选控件与 9 项选项
      const multiSelect = panel.querySelector<WebUiMultiSelect>('web-ui-multi-select[aria-label="资源类型"]')
      expect(multiSelect).not.toBeNull()
      expect(multiSelect!.querySelectorAll('web-ui-option')).toHaveLength(9)
      expect(multiSelect!.value).toEqual(['image', 'document'])

      // 触发多选变更事件
      multiSelect!.value = ['video', 'audio']
      multiSelect!.dispatchEvent(new Event('change', { bubbles: true }))
      await nextTick()
      expect(emittedKinds).toEqual([['video', 'audio']])

      // 顶部三个筛选下拉顺序：全部类型 -> 全部状态 -> 全部来源
      const filterControls = [
        ...panel.querySelectorAll('web-ui-multi-select[aria-label], web-ui-select[aria-label]')
      ].map(el => el.getAttribute('aria-label'))
      expect(filterControls.slice(0, 3)).toEqual(['资源类型', '按状态筛选', '按来源筛选'])

      // 排序统一 5 项（含标签排序）
      const sortSelect = panel.querySelector('web-ui-select[aria-label="排序"]')!
      const sortValues = [...sortSelect.querySelectorAll('web-ui-option')].map(el => el.getAttribute('value'))
      expect(sortValues).toEqual(['createdAt', 'updatedAt', 'name', 'tagName', 'sizeBytes'])

      // 已激活筛选 Chips 逐项展示所选类型并支持单项移除
      const chipsRow = mounted.host.querySelector('[data-library-active-filters]')!
      expect(chipsRow).not.toBeNull()
      expect(chipsRow.textContent).toContain('图像')
      expect(chipsRow.textContent).toContain('文档')
      const removeImageBtn = chipsRow.querySelector<HTMLElement>('[aria-label="移除类型 图像 筛选"]')
      expect(removeImageBtn).not.toBeNull()
      removeImageBtn!.click()
      await nextTick()
      expect(emittedKinds[emittedKinds.length - 1]).toEqual(['document'])
    } finally {
      mounted.unmount()
    }
  })

  it('画廊模式不渲染资源类型多选与状态筛选，保留 5 项排序与 gallery 属性钩子', async () => {
    const mounted = await mountPanel({
      panelId: 'gallery-filter-panel',
      scope: 'gallery',
      showKindFilter: false,
      showAvailabilityFilter: false,
      filterKinds: [StorageResourceKind.ResourceKindImage],
      filterAvailability: 'unavailable',
      includeTags: ['trip'],
      hasActiveFilter: true
    })

    try {
      const panel = mounted.host.querySelector('#gallery-filter-panel')!
      expect(panel).not.toBeNull()
      expect(panel.querySelector('web-ui-multi-select')).toBeNull()
      expect(panel.querySelector('web-ui-select[aria-label="按状态筛选"]')).toBeNull()
      expect(panel.querySelector('[data-gallery-advanced-filter-trigger]')).not.toBeNull()
      expect(panel.querySelector('[data-library-advanced-filter-trigger]')).toBeNull()

      // 排序统一 5 项（含标签排序）
      const sortSelect = panel.querySelector('web-ui-select[aria-label="排序"]')!
      const sortValues = [...sortSelect.querySelectorAll('web-ui-option')].map(el => el.getAttribute('value'))
      expect(sortValues).toEqual(['createdAt', 'updatedAt', 'name', 'tagName', 'sizeBytes'])

      // 画廊 Chips 行不渲染类型与状态 Chip
      const chipsRow = mounted.host.querySelector('[data-gallery-active-filters]')!
      expect(chipsRow).not.toBeNull()
      expect(chipsRow.textContent).toContain('trip')
      expect(chipsRow.textContent).not.toContain('图像')
      expect(chipsRow.textContent).not.toContain('已失效')
    } finally {
      mounted.unmount()
    }
  })

  it('正确展示高级筛选计数并在点击高级筛选与重置按钮时派发事件', async () => {
    const onOpenAdvancedFilter = vi.fn<() => void>()
    const onReset = vi.fn<() => void>()
    const mounted = await mountPanel({
      scope: 'library',
      includeTags: ['design'],
      excludeTags: ['old'],
      selectedFormats: ['pdf'],
      hasActiveFilter: true,
      onOpenAdvancedFilter,
      onReset
    })
    try {
      const advBtn = mounted.host.querySelector<HTMLElement>('[data-library-advanced-filter-trigger]')!
      expect(advBtn.textContent).toContain('(3)')
      advBtn.click()
      expect(onOpenAdvancedFilter).toHaveBeenCalledTimes(1)

      const resetBtn = Array.from(mounted.host.querySelectorAll<HTMLElement>('web-ui-button')).find(btn =>
        btn.textContent?.includes('重置筛选')
      )!
      expect(resetBtn).toBeTruthy()
      resetBtn.click()
      expect(onReset).toHaveBeenCalledTimes(1)
    } finally {
      mounted.unmount()
    }
  })

  it('untaggedOnly 激活时展示「无标签」Chip 与对应移除无障碍文案', async () => {
    const mounted = await mountPanel({
      scope: 'library',
      untaggedOnly: true,
      hasActiveFilter: true
    })
    try {
      const chipsRow = mounted.host.querySelector('[data-library-active-filters]')!
      expect(chipsRow.textContent).toContain('无标签')
      expect(chipsRow.textContent).not.toContain('仅未打标')
      expect(chipsRow.querySelector('[aria-label="移除无标签筛选"]')).not.toBeNull()
    } finally {
      mounted.unmount()
    }
  })
})
