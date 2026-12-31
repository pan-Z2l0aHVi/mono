import '@greypan/web-ui'

import type { WebUiMultiSelect } from '@greypan/web-ui'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import type {
  AiFilterState,
  AvailabilityFilter,
  IngestionOrigin,
  ResourceKind,
  SortDirection,
  SortOption,
  SourceType
} from '@/stores/library'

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
  filterIngestionOrigins?: IngestionOrigin[]
  aiFilter?: AiFilterState | null
  useAiOrder?: boolean
  visibleCount?: number
  filterOrigin?: 'user' | 'mcp'
  sort?: SortOption
  sortDirection?: SortDirection
  hasActiveFilter?: boolean
  onUpdateKinds?: (kinds: ResourceKind[]) => void
  onUpdateIngestionOrigins?: (origins: IngestionOrigin[]) => void
  onUpdateSort?: (sort: SortOption) => void
  onUpdateSortDirection?: (dir: SortDirection) => void
  onClearAiFilter?: () => void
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
        filterIngestionOrigins: overrides.filterIngestionOrigins ?? [],
        aiFilter: overrides.aiFilter ?? null,
        useAiOrder: overrides.useAiOrder ?? false,
        visibleCount: overrides.visibleCount,
        filterOrigin: overrides.filterOrigin ?? 'user',
        sort: overrides.sort ?? 'createdAt',
        sortDirection: overrides.sortDirection ?? 'desc',
        hasActiveFilter: overrides.hasActiveFilter ?? false,
        'onUpdate:filterKinds': overrides.onUpdateKinds,
        'onUpdate:filterIngestionOrigins': overrides.onUpdateIngestionOrigins,
        'onUpdate:sort': overrides.onUpdateSort,
        'onUpdate:sortDirection': overrides.onUpdateSortDirection,
        onClearAiFilter: overrides.onClearAiFilter,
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

      // 仅激活筛选栏已外显的类型筛选时，不重复渲染 Chips 行
      expect(mounted.host.querySelector('[data-library-active-filters]')).toBeNull()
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

  it('入库方式多选以可关闭 Chips 展示，关闭单个 Chip 只移除该项', async () => {
    const emitted: IngestionOrigin[][] = []
    const mounted = await mountPanel({
      filterIngestionOrigins: ['manual', 'rss'],
      hasActiveFilter: true,
      onUpdateIngestionOrigins: origins => emitted.push(origins)
    })

    try {
      const chips = [...mounted.host.querySelectorAll<HTMLElement>('[data-tag-pill="chip"]')].filter(el =>
        el.textContent?.includes('入库方式')
      )
      expect(chips).toHaveLength(2)
      expect(chips.map(el => el.textContent)).toEqual(
        expect.arrayContaining([expect.stringContaining('手动导入'), expect.stringContaining('RSS 订阅')])
      )

      const closeManual = chips
        .find(el => el.textContent?.includes('手动导入'))!
        .querySelector<HTMLElement>('web-ui-button[aria-label="移除手动导入入库方式筛选"]')
      expect(closeManual).not.toBeNull()
      closeManual!.click()
      await nextTick()
      expect(emitted).toEqual([['rss']])
    } finally {
      mounted.unmount()
    }
  })

  it('关键词 Chip 仅展示搜索词，不渲染「关键词」前缀', async () => {
    const mounted = await mountPanel({
      searchQuery: 'button',
      hasActiveFilter: true
    })

    try {
      const chips = [...mounted.host.querySelectorAll<HTMLElement>('[data-tag-pill="chip"]')]
      const keywordChip = chips.find(el => el.getAttribute('title') === '关键词: button')
      expect(keywordChip).toBeTruthy()
      expect(keywordChip?.textContent?.trim()).toBe('button')
      expect(keywordChip?.textContent).not.toContain('关键词')
    } finally {
      mounted.unmount()
    }
  })

  it('来源、类型与状态不在 Chips 行重复展示，高级筛选位于排序之前，Chips 与重置筛选均归属筛选/排序栏', async () => {
    const onOpenAdvancedFilter = vi.fn<() => void>()
    const onReset = vi.fn<() => void>()
    const mounted = await mountPanel({
      scope: 'library',
      filterSource: 'file',
      filterKinds: [StorageResourceKind.ResourceKindImage, StorageResourceKind.ResourceKindVideo],
      filterAvailability: 'available',
      includeTags: ['design'],
      excludeTags: ['old'],
      selectedFormats: ['pdf'],
      hasActiveFilter: true,
      onOpenAdvancedFilter,
      onReset
    })
    try {
      const panel = mounted.host.querySelector('#library-filter-panel')!
      const advBtn = panel.querySelector<HTMLElement>('[data-library-advanced-filter-trigger]')!
      const advBadge = advBtn.closest('web-ui-badge')!
      expect(advBadge).not.toBeNull()
      expect(advBadge.getAttribute('count')).toBe('3')
      expect(advBtn.getAttribute('aria-label')).toBe('高级筛选，已应用 3 项')
      expect(advBtn.textContent?.trim()).toBe('高级筛选')

      // 高级筛选位于来源筛选之后、排序之前
      const sourceSelect = panel.querySelector('web-ui-select[aria-label="按来源筛选"]')!
      const sortSelect = panel.querySelector('web-ui-select[aria-label="排序"]')!
      expect(sourceSelect.compareDocumentPosition(advBadge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(advBadge.compareDocumentPosition(sortSelect) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

      advBtn.click()
      expect(onOpenAdvancedFilter).toHaveBeenCalledTimes(1)

      // 重置筛选按钮与普通筛选 Chips 行均位于筛选/排序栏内
      const resetBtn = Array.from(panel.querySelectorAll<HTMLElement>('web-ui-button')).find(btn =>
        btn.textContent?.includes('重置筛选')
      )!
      expect(resetBtn).toBeTruthy()
      const chipsRow = panel.querySelector('[data-library-active-filters]')!
      expect(chipsRow).not.toBeNull()
      expect(chipsRow.textContent).not.toContain('重置筛选')
      expect(chipsRow.textContent).toContain('design')
      expect(chipsRow.textContent).toContain('old')
      expect(chipsRow.textContent).toContain('.pdf')
      const formatChip = [...chipsRow.querySelectorAll<HTMLElement>('[data-tag-pill="chip"]')].find(el =>
        el.textContent?.includes('.pdf')
      )
      expect(formatChip?.textContent).toContain('格式')
      expect(chipsRow.textContent).not.toContain('正常')
      expect(chipsRow.textContent).not.toContain('本地文件')
      expect(chipsRow.textContent).not.toContain('图像')
      expect(chipsRow.textContent).not.toContain('视频')
      resetBtn.click()
      expect(onReset).toHaveBeenCalledTimes(1)
    } finally {
      mounted.unmount()
    }
  })

  it('选择态时筛选芯片与关闭按钮均为禁用状态', async () => {
    const mounted = await mountPanel({
      scope: 'gallery',
      panelId: 'gallery-filter-panel',
      showKindFilter: false,
      showAvailabilityFilter: false,
      selectionMode: true,
      filterSource: 'file',
      includeTags: ['山川自然'],
      selectedFormats: ['jpg'],
      hasActiveFilter: true
    })
    try {
      const chipsRow = mounted.host.querySelector('[data-gallery-active-filters]')!
      const pills = Array.from(chipsRow.querySelectorAll<HTMLElement>('[data-tag-pill]'))
      expect(pills.length).toBeGreaterThanOrEqual(2)
      for (const pill of pills) {
        expect(pill.getAttribute('aria-disabled')).toBe('true')
        const closeBtn = pill.querySelector<HTMLElement>('web-ui-button')
        expect(closeBtn?.hasAttribute('disabled')).toBe(true)
      }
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

  it('AI 筛选激活时在折叠态依然展示可关闭 AI 筛选芯片、隐藏冗余由 Agent 应用胶囊，且 useAiOrder 下排序控件无选中态并支持点选任意项切回', async () => {
    const onClearAiFilter = vi.fn<() => void>()
    const onUpdateSort = vi.fn<(sort: SortOption) => void>()
    const onUpdateSortDirection = vi.fn<(dir: SortDirection) => void>()

    const mounted = await mountPanel({
      scope: 'gallery',
      panelId: 'gallery-filter-panel',
      filterOpen: false,
      showKindFilter: false,
      showAvailabilityFilter: false,
      aiFilter: {
        resourceIds: ['r1', 'r2'],
        label: '这个人的所有图片',
        description: '按相关度排序'
      },
      useAiOrder: true,
      visibleCount: 0,
      filterOrigin: 'mcp',
      sort: 'createdAt',
      sortDirection: 'desc',
      hasActiveFilter: true,
      onClearAiFilter,
      onUpdateSort,
      onUpdateSortDirection
    })

    try {
      // 即使筛选面板折叠，AI 筛选芯片行仍直接可见
      const chipsRow = mounted.host.querySelector('[data-gallery-active-filters]')!
      expect(chipsRow).not.toBeNull()
      const aiChip = chipsRow.querySelector<HTMLElement>('[data-ai-filter-chip]')!
      expect(aiChip).not.toBeNull()
      expect(aiChip.querySelector('[data-ai-filter-icon]')).not.toBeNull()
      expect(aiChip.hasAttribute('data-ai-filter-pill')).toBe(true)
      const aiBadge = aiChip.querySelector<HTMLElement>('[data-ai-filter-badge]')!
      const aiCondition = aiChip.querySelector<HTMLElement>('[data-ai-filter-condition]')!
      const aiCount = aiChip.querySelector<HTMLElement>('[data-ai-filter-count]')!
      expect(aiBadge.textContent?.trim()).toBe('AI 筛选')
      expect(aiBadge.dataset.aiFilterBadge).toBe('')
      expect(aiCondition).not.toBe(aiBadge)
      expect(aiCondition.textContent?.trim()).toBe('这个人的所有图片')
      expect(aiCount.textContent?.trim()).toBe('0')
      expect(aiChip.textContent).toContain('AI 筛选')
      expect(aiChip.textContent).toContain('这个人的所有图片')
      expect(aiChip.textContent).toContain('0')
      expect(aiChip.getAttribute('title')).toContain('按相关度排序')

      // 不再重复显示旧的「由 Agent 应用」不可关闭胶囊
      expect(chipsRow.querySelector('[data-mcp-filter-origin-chip]')).toBeNull()

      // 点击关闭按钮仅触发 clearAiFilter
      const closeBtn = aiChip.querySelector<HTMLElement>('[aria-label="移除 AI 筛选"]')!
      expect(closeBtn).not.toBeNull()
      closeBtn.click()
      await nextTick()
      expect(onClearAiFilter).toHaveBeenCalledTimes(1)

      // 排序下拉仍仅包含 5 项确定性选项（无 AI 排序），且 useAiOrder=true 时 value 为空以支持点回原默认项
      const sortSelect = mounted.host.querySelector<HTMLElement & { value: string }>(
        'web-ui-select[aria-label="排序"]'
      )!
      expect([...sortSelect.querySelectorAll('web-ui-option')].map(el => el.getAttribute('value'))).toEqual([
        'createdAt',
        'updatedAt',
        'name',
        'tagName',
        'sizeBytes'
      ])
      expect(sortSelect.getAttribute('value')).toBe('')
      sortSelect.value = 'createdAt'
      sortSelect.dispatchEvent(new Event('change', { bubbles: true }))
      await nextTick()
      expect(onUpdateSort).toHaveBeenCalledWith('createdAt')

      const dirSelect = mounted.host.querySelector<HTMLElement & { value: string }>(
        'web-ui-select[aria-label="排序方向"]'
      )!
      expect(dirSelect.getAttribute('value')).toBe('')
      dirSelect.value = 'desc'
      dirSelect.dispatchEvent(new Event('change', { bubbles: true }))
      await nextTick()
      expect(onUpdateSortDirection).toHaveBeenCalledWith('desc')
    } finally {
      mounted.unmount()
    }
  })

  it('AI 筛选无自定义 label 时仅显示 AI 徽标，不渲染重复条件与分隔线', async () => {
    const mounted = await mountPanel({
      scope: 'gallery',
      panelId: 'gallery-filter-panel',
      filterOpen: false,
      showKindFilter: false,
      showAvailabilityFilter: false,
      aiFilter: { resourceIds: ['r1'], label: '', description: '' },
      visibleCount: 1,
      hasActiveFilter: true
    })

    try {
      const aiChip = mounted.host.querySelector<HTMLElement>('[data-ai-filter-chip]')!
      expect(aiChip.querySelector('[data-ai-filter-badge]')?.textContent?.trim()).toBe('AI 筛选')
      expect(aiChip.querySelector('[data-ai-filter-condition]')).toBeNull()
      expect(aiChip.querySelector('[data-ai-filter-count]')?.textContent?.trim()).toBe('1')
      expect(aiChip.textContent?.trim()).toContain('AI 筛选')
      expect(aiChip.querySelector('[aria-label="移除 AI 筛选"]')).not.toBeNull()
    } finally {
      mounted.unmount()
    }
  })

  it('选择态下 AI 筛选关闭按钮禁用，宿主与内层点击均不触发清空', async () => {
    const onClearAiFilter = vi.fn<() => void>()
    const mounted = await mountPanel({
      scope: 'gallery',
      panelId: 'gallery-filter-panel',
      filterOpen: false,
      showKindFilter: false,
      showAvailabilityFilter: false,
      selectionMode: true,
      aiFilter: { resourceIds: ['r1', 'r2'], label: '这个人的所有图片', description: '' },
      visibleCount: 2,
      hasActiveFilter: true,
      onClearAiFilter
    })

    try {
      const aiChip = mounted.host.querySelector<HTMLElement>('[data-ai-filter-chip]')!
      expect(aiChip.getAttribute('aria-disabled')).toBe('true')
      const closeBtn = aiChip.querySelector<HTMLElement & { updateComplete?: Promise<unknown> }>(
        '[aria-label="移除 AI 筛选"]'
      )!
      await closeBtn.updateComplete
      expect(closeBtn.hasAttribute('disabled')).toBe(true)
      closeBtn.click()
      await nextTick()
      expect(onClearAiFilter).not.toHaveBeenCalled()

      const innerButton = closeBtn.shadowRoot?.querySelector<HTMLButtonElement>('button')
      expect(innerButton?.disabled).toBe(true)
      innerButton?.click()
      await nextTick()
      expect(onClearAiFilter).not.toHaveBeenCalled()
    } finally {
      mounted.unmount()
    }
  })
})
