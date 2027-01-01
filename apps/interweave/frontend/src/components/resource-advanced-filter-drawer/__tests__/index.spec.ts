import '@greypan/web-ui'

import type { WebUiCheckbox, WebUiCheckboxGroup, WebUiInput } from '@greypan/web-ui'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createApp, h, nextTick, reactive } from 'vue'

import { TagColor } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import ResourceAdvancedFilterDrawer from '../index.vue'

const hosts: HTMLElement[] = []

afterEach(() => {
  for (const host of hosts.splice(0)) host.remove()
})

function visibleTagNames(host: HTMLElement): string[] {
  return [...host.querySelectorAll<HTMLElement>('[data-tag-option]')].map(el => el.textContent?.trim() ?? '')
}

async function clickCheckbox(host: HTMLElement, selector: string) {
  const checkbox = host.querySelector<WebUiCheckbox>(selector)!
  await checkbox.updateComplete
  checkbox.shadowRoot!.querySelector<HTMLElement>('[role="checkbox"]')!.click()
  await nextTick()
}

async function waitFor(predicate: () => boolean, label: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return
    await new Promise<void>(resolve => setTimeout(resolve, 10))
  }
  throw new Error(`等待超时：${label}`)
}

async function mountDrawer(scope: 'library' | 'gallery', overrides: Record<string, unknown> = {}) {
  const host = document.createElement('div')
  document.body.append(host)
  hosts.push(host)

  const state = reactive({
    scope,
    open: true,
    mobile: false,
    includeTags: ['design'] as string[],
    excludeTags: [] as string[],
    tagMatchMode: 'and' as 'and' | 'or',
    untaggedOnly: false,
    selectedFormats: ['png'] as string[],
    allTagNames: ['design', 'travel', 'archive'] as string[],
    tagColors: { design: TagColor.TagColorBlue } as Record<string, TagColor>,
    availableFormats: ['png', 'mp4'] as string[],
    hasActiveFilter: true
  })
  Object.assign(state, overrides)

  const app = createApp({
    render: () => h(ResourceAdvancedFilterDrawer, { ...state })
  })
  app.mount(host)
  await nextTick()

  async function update(patch: Record<string, unknown>) {
    Object.assign(state, patch)
    await nextTick()
  }

  return {
    host,
    update,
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

        // 抽屉已统一移除来源区块、旧 combobox 与右键隐藏操作
        expect(mounted.host.querySelector('web-ui-segmented[aria-label="来源筛选"]')).toBeNull()
        expect(mounted.host.textContent).not.toContain('资源来源')
        expect(mounted.host.querySelector('web-ui-combobox')).toBeNull()
        expect(mounted.host.querySelector('web-ui-input[aria-label="搜索标签"]')).not.toBeNull()
        expect(mounted.host.textContent).not.toContain('右键点击标签可快速切换排除')

        // 匹配方式仅使用中文文案，不带 AND / OR 后缀
        const matchSegmented = mounted.host.querySelector('web-ui-segmented[aria-label="标签匹配模式"]')!
        expect(matchSegmented.textContent).toContain('交集')
        expect(matchSegmented.textContent).toContain('并集')
        expect(matchSegmented.textContent).not.toContain('AND')
        expect(matchSegmented.textContent).not.toContain('OR')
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
    '%s 作用域在 untaggedOnly=true 时仅折叠内层标签选择区，外层卡片保持展开并保留「仅筛选无标签」开关行',
    async scope => {
      const mounted = await mountDrawer(scope, {
        untaggedOnly: true,
        includeTags: [],
        excludeTags: []
      })
      try {
        const outerCollapse = mounted.host.querySelector<HTMLElement & { open?: boolean }>(
          '[data-tag-filter-collapse]'
        )!
        const innerCollapse = mounted.host.querySelector<HTMLElement & { open?: boolean }>(
          '[data-tag-selection-collapse]'
        )!
        expect(outerCollapse).not.toBeNull()
        expect(innerCollapse).not.toBeNull()
        expect(outerCollapse.open).toBe(true)
        expect(innerCollapse.open).toBe(false)
        expect(innerCollapse.hasAttribute('open')).toBe(false)

        const untaggedSwitch = mounted.host.querySelector<HTMLElement>('web-ui-switch[aria-label="仅筛选无标签"]')
        expect(untaggedSwitch).not.toBeNull()
        expect(outerCollapse.contains(untaggedSwitch)).toBe(true)
        expect(innerCollapse.contains(untaggedSwitch)).toBe(false)
        expect(mounted.host.textContent).toContain('仅筛选无标签')
        expect(mounted.host.textContent).not.toContain('只看无标签')
      } finally {
        mounted.unmount()
      }
    }
  )

  it.each(['library', 'gallery'] as const)(
    '%s 作用域「标签筛选」卡片可通过标题行折叠与展开，并一并折叠「仅筛选无标签」开关行',
    async scope => {
      const mounted = await mountDrawer(scope)
      try {
        const collapse = mounted.host.querySelector<
          HTMLElement & { open?: boolean; disabled?: boolean; updateComplete?: Promise<unknown> }
        >('[data-tag-filter-collapse]')!
        const toggle = mounted.host.querySelector<HTMLButtonElement>('[data-tag-filter-toggle]')!
        expect(collapse).not.toBeNull()
        expect(toggle).not.toBeNull()
        expect(toggle.textContent).toContain('标签筛选')
        expect(toggle.textContent).toContain('包含 1')
        await waitFor(() => toggle.getAttribute('aria-expanded') === 'true', '标签筛选卡片初始应展开')
        expect(collapse.open).toBe(true)

        toggle.click()
        await waitFor(
          () => collapse.open === false && toggle.getAttribute('aria-expanded') === 'false',
          '点击标题行后标签筛选卡片应收起并同步 aria-expanded'
        )
        await waitFor(
          () => Boolean(collapse.shadowRoot?.querySelector('.wui-collapse-content')?.hasAttribute('hidden')),
          '收起后内容容器（含仅筛选无标签行）应进入 hidden 稳态'
        )
        const untaggedSwitch = mounted.host.querySelector('web-ui-switch[aria-label="仅筛选无标签"]')
        expect(untaggedSwitch).not.toBeNull()
        expect(collapse.contains(untaggedSwitch)).toBe(true)
        expect(toggle.textContent).toContain('包含 1')

        toggle.click()
        await waitFor(
          () => collapse.open === true && toggle.getAttribute('aria-expanded') === 'true',
          '再次点击后标签筛选卡片应展开'
        )
        await waitFor(
          () => !collapse.shadowRoot?.querySelector('.wui-collapse-content')?.hasAttribute('hidden'),
          '展开后内容容器应可见'
        )
        expect(mounted.host.querySelectorAll('web-ui-segmented')).toHaveLength(2)
      } finally {
        mounted.unmount()
      }
    }
  )

  it.each(['library', 'gallery'] as const)(
    '%s 作用域在 untaggedOnly 时外层卡片仍可自由折叠，取消后内层标签选择区自动展开',
    async scope => {
      const mounted = await mountDrawer(scope, {
        untaggedOnly: true,
        includeTags: [],
        excludeTags: []
      })
      try {
        const outerCollapse = mounted.host.querySelector<
          HTMLElement & { open?: boolean; disabled?: boolean; updateComplete?: Promise<unknown> }
        >('[data-tag-filter-collapse]')!
        const innerCollapse = mounted.host.querySelector<HTMLElement & { open?: boolean }>(
          '[data-tag-selection-collapse]'
        )!
        const toggle = mounted.host.querySelector<HTMLButtonElement>('[data-tag-filter-toggle]')!
        await waitFor(
          () =>
            outerCollapse.open === true &&
            outerCollapse.disabled === false &&
            !toggle.disabled &&
            innerCollapse.open === false &&
            toggle.getAttribute('aria-expanded') === 'true',
          'untaggedOnly 时外层卡片应保持可折叠且内层标签选择区收起'
        )
        expect(toggle.textContent).toContain('仅筛选无标签')

        toggle.click()
        await waitFor(
          () => outerCollapse.open === false && toggle.getAttribute('aria-expanded') === 'false',
          'untaggedOnly 时外层卡片应可手动收起'
        )
        toggle.click()
        await waitFor(
          () => outerCollapse.open === true && toggle.getAttribute('aria-expanded') === 'true',
          'untaggedOnly 时外层卡片应可手动重新展开'
        )

        await mounted.update({ untaggedOnly: false })
        await waitFor(
          () => outerCollapse.open === true && innerCollapse.open === true,
          '取消仅筛选无标签后内层标签选择区应自动展开'
        )
      } finally {
        mounted.unmount()
      }
    }
  )

  it('抽屉关闭再打开时重置手动折叠状态与标签搜索/点选动作', async () => {
    const mounted = await mountDrawer('library')
    try {
      const collapse = mounted.host.querySelector<
        HTMLElement & { open?: boolean; disabled?: boolean; updateComplete?: Promise<unknown> }
      >('web-ui-collapse')!
      const toggle = mounted.host.querySelector<HTMLButtonElement>('[data-tag-filter-toggle]')!
      toggle.click()
      await waitFor(
        () => collapse.open === false && toggle.getAttribute('aria-expanded') === 'false',
        '标签面板应手动收起'
      )

      const searchInput = mounted.host.querySelector<WebUiInput>('web-ui-input[aria-label="搜索标签"]')!
      searchInput.value = 'travel'
      searchInput.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
      await nextTick()
      const actionSegmented = mounted.host.querySelector<HTMLElement & { value?: string }>(
        'web-ui-segmented[aria-label="标签点选"]'
      )!
      actionSegmented.value = 'exclude'
      actionSegmented.dispatchEvent(new CustomEvent('change', { bubbles: true }))
      await nextTick()

      await mounted.update({ open: false })
      await waitFor(
        () => searchInput.value === '' && actionSegmented.value === 'include',
        '关闭抽屉应复位标签搜索与点选动作'
      )
      expect(searchInput.value).toBe('')
      expect(actionSegmented.value).toBe('include')
      await mounted.update({ open: true })
      await waitFor(
        () => collapse.open === true && toggle.getAttribute('aria-expanded') === 'true',
        '重新打开抽屉应复位为展开'
      )
      expect(collapse.open).toBe(true)
      expect(toggle.getAttribute('aria-expanded')).toBe('true')
    } finally {
      mounted.unmount()
    }
  })

  it.each(['library', 'gallery'] as const)(
    '%s 作用域标签搜索仅过滤标签云，点选操作位于标签云上方并按当前模式触发 toggle 事件',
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
        const searchInput = mounted.host.querySelector<WebUiInput>('web-ui-input[aria-label="搜索标签"]')!
        expect(searchInput).not.toBeNull()
        expect(searchInput.getAttribute('variant')).toBe('secondary')
        expect(searchInput.getAttribute('placeholder')).toBe('搜索标签…')

        // 输入关键词只过滤标签云，不直接改动已选标签
        searchInput.value = 'travel'
        searchInput.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
        await nextTick()
        expect(visibleTagNames(mounted.host)).toEqual(['travel'])
        expect(included).toEqual([])
        expect(excluded).toEqual([])

        // 点选操作在标签云之前，先决定点击语义再点选标签
        const actionModeSeg = mounted.host.querySelector<HTMLElement & { value?: string }>(
          'web-ui-segmented[aria-label="标签点选"]'
        )!
        const firstTag = mounted.host.querySelector<HTMLElement>('[data-tag-option]')!
        expect(actionModeSeg).not.toBeNull()
        expect(actionModeSeg.compareDocumentPosition(firstTag) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

        // 包含模式下点击 travel 触发 toggleIncludeTag
        firstTag.click()
        await nextTick()
        expect(included).toEqual(['travel'])
        expect(excluded).toEqual([])

        // 无匹配结果时使用 web-ui-empty 空态
        searchInput.value = 'not-found'
        searchInput.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
        await nextTick()
        expect(visibleTagNames(mounted.host)).toEqual([])
        const empty = mounted.host.querySelector('web-ui-empty')!
        expect(empty.getAttribute('title')).toBe('没有匹配的标签')
        expect(empty.querySelector('web-ui-icon[slot="icon"]')).not.toBeNull()

        // 清空搜索后恢复完整标签云
        searchInput.value = ''
        searchInput.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
        await nextTick()
        expect(visibleTagNames(mounted.host)).toEqual(['design', 'travel', 'archive'])

        // 切换到排除模式后点击标签触发 toggleExcludeTag
        actionModeSeg.value = 'exclude'
        actionModeSeg.dispatchEvent(new CustomEvent('change', { bubbles: true }))
        await nextTick()
        mounted.host.querySelector<HTMLElement>('[data-tag-option="travel"]')!.click()
        await nextTick()
        expect(excluded).toEqual(['travel'])
      } finally {
        mounted.unmount()
      }
    }
  )

  it('无可用标签时使用 web-ui-empty 展示「暂无可用标签」', async () => {
    const mounted = await mountDrawer('library', {
      allTagNames: [],
      includeTags: [],
      excludeTags: []
    })
    try {
      expect(visibleTagNames(mounted.host)).toEqual([])
      const empty = mounted.host.querySelector('web-ui-empty')!
      expect(empty.getAttribute('title')).toBe('暂无可用标签')
      expect(empty.querySelector('web-ui-icon[slot="icon"]')).not.toBeNull()
    } finally {
      mounted.unmount()
    }
  })

  it('抽屉内容末尾不额外叠加底部内边距', async () => {
    const mounted = await mountDrawer('library')
    try {
      expect(mounted.host.querySelector('.filter-drawer > div.pb-5')).toBeNull()
    } finally {
      mounted.unmount()
    }
  })

  it('入库方式移除「全部」选项，支持三选项多选并触发并集更新', async () => {
    const emitted: string[][] = []
    const mounted = await mountDrawer('library', {
      filterIngestionOrigins: ['manual', 'sync_folder', 'rss'],
      'onUpdate:filterIngestionOrigins': (origins: string[]) => emitted.push(origins)
    })
    try {
      const card = mounted.host.querySelector<HTMLElement>('[data-ingestion-origin-filter-card]')!
      const group = card.querySelector<WebUiCheckboxGroup>('web-ui-checkbox-group[aria-label="入库方式筛选"]')!
      expect(group).not.toBeNull()
      expect(group.direction).toBe('horizontal')
      const options = [...group.querySelectorAll<WebUiCheckbox>('[data-ingestion-origin-option]')]
      expect(options.map(el => el.value)).toEqual(['manual', 'sync_folder', 'rss'])
      expect(card.textContent).not.toContain('全部')
      expect(card.querySelector('web-ui-button')).toBeNull()
      // section header must not duplicate selected origin labels as a summary
      const originHeader = [...mounted.host.querySelectorAll('p')].find(el => el.textContent?.includes('入库方式'))
      expect(originHeader?.textContent?.trim()).toBe('入库方式')
      expect(mounted.host.textContent).not.toContain('手动导入 · 自动同步 · RSS 订阅')
      await Promise.all(options.map(option => option.updateComplete))
      expect(options.map(option => option.checked)).toEqual([true, true, true])
      expect(options[0]!.textContent?.trim()).toBe('手动导入')

      await clickCheckbox(mounted.host, '[data-ingestion-origin-option="sync_folder"]')
      expect(emitted).toEqual([['manual', 'rss']])
    } finally {
      mounted.unmount()
    }

    const removing: string[][] = []
    const selected = await mountDrawer('library', {
      filterIngestionOrigins: ['rss'],
      'onUpdate:filterIngestionOrigins': (origins: string[]) => removing.push(origins)
    })
    try {
      const manual = selected.host.querySelector<WebUiCheckbox>('[data-ingestion-origin-option="manual"]')!
      const rss = selected.host.querySelector<WebUiCheckbox>('[data-ingestion-origin-option="rss"]')!
      await Promise.all([manual.updateComplete, rss.updateComplete])
      expect(manual.checked).toBe(false)
      expect(rss.checked).toBe(true)
      await clickCheckbox(selected.host, '[data-ingestion-origin-option="rss"]')
      expect(removing).toEqual([[]])
    } finally {
      selected.unmount()
    }
  })

  it.each(['library', 'gallery'] as const)(
    '%s 作用域标签按钮呈现包含/排除/未选中三态，使用 ghost/secondary 且无 accent 色',
    async scope => {
      const mounted = await mountDrawer(scope, {
        includeTags: ['design'],
        excludeTags: ['archive']
      })

      try {
        const includeBtn = mounted.host.querySelector<HTMLElement>('[data-tag-option="design"]')!
        const excludeBtn = mounted.host.querySelector<HTMLElement>('[data-tag-option="archive"]')!
        const idleBtn = mounted.host.querySelector<HTMLElement>('[data-tag-option="travel"]')!

        expect(includeBtn).not.toBeNull()
        expect(excludeBtn).not.toBeNull()
        expect(idleBtn).not.toBeNull()
        expect(includeBtn.tagName).toBe('WEB-UI-BUTTON')

        expect(includeBtn.getAttribute('aria-pressed')).toBe('true')
        expect(excludeBtn.getAttribute('aria-pressed')).toBe('mixed')
        expect(idleBtn.getAttribute('aria-pressed')).toBe('false')
        await Promise.all(
          [includeBtn, excludeBtn, idleBtn].map(
            btn => (btn as unknown as { updateComplete: Promise<unknown> }).updateComplete
          )
        )
        for (const [btn, pressed] of [
          [includeBtn, 'true'],
          [excludeBtn, 'mixed'],
          [idleBtn, 'false']
        ] as const) {
          expect(btn.shadowRoot?.querySelector('button')?.getAttribute('aria-pressed')).toBe(pressed)
        }
        expect(includeBtn.getAttribute('aria-label')).toBe('标签 design（已包含）')
        expect(excludeBtn.getAttribute('aria-label')).toBe('标签 archive（已排除）')
        expect(idleBtn.getAttribute('aria-label')).toBe('标签 travel（未选中）')

        expect(includeBtn.getAttribute('variant')).toBe('secondary')
        expect(excludeBtn.getAttribute('variant')).toBe('secondary')
        expect(idleBtn.getAttribute('variant')).toBe('ghost')

        // 排除态使用 danger 语义色与删除线，包含态与未选中态不使用 danger 或 accent 色
        expect(excludeBtn.className).toContain('--wui-color-danger')
        expect(excludeBtn.textContent).toContain('archive')
        expect(excludeBtn.querySelector('.line-through')).not.toBeNull()
        expect(includeBtn.className).not.toContain('--wui-color-danger')
        expect(idleBtn.className).not.toContain('--wui-color-danger')
        for (const btn of [includeBtn, excludeBtn, idleBtn]) {
          expect(btn.className).not.toContain('--wui-color-accent')
        }
      } finally {
        mounted.unmount()
      }
    }
  )

  it('入库方式卡片位于格式卡片之前，格式选项使用多选 checkbox group 且不带「已选 N」', async () => {
    const formats: string[] = []
    const mounted = await mountDrawer('library', {
      selectedFormats: ['png'],
      onToggleFormat: (fmt: string) => formats.push(fmt)
    })

    try {
      const originCard = mounted.host.querySelector<HTMLElement>('[data-ingestion-origin-filter-card]')!
      const formatCard = mounted.host.querySelector<HTMLElement>('[data-format-filter-card]')!
      expect(originCard).not.toBeNull()
      expect(formatCard).not.toBeNull()
      expect(originCard.compareDocumentPosition(formatCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

      const formatHeader = [...mounted.host.querySelectorAll('p')].find(el => el.textContent?.includes('格式'))
      expect(formatHeader?.textContent?.trim()).toBe('格式')
      expect(formatHeader?.textContent).not.toContain('已选')

      const group = formatCard.querySelector<WebUiCheckboxGroup>('web-ui-checkbox-group[aria-label="格式筛选"]')!
      expect(group).not.toBeNull()
      expect(group.direction).toBe('horizontal')
      expect(formatCard.querySelector('web-ui-button')).toBeNull()

      const png = mounted.host.querySelector<WebUiCheckbox>('[data-format-option="png"]')!
      const mp4 = mounted.host.querySelector<WebUiCheckbox>('[data-format-option="mp4"]')!
      await Promise.all([png.updateComplete, mp4.updateComplete])
      expect(png.value).toBe('png')
      expect(png.checked).toBe(true)
      expect(mp4.checked).toBe(false)

      await clickCheckbox(mounted.host, '[data-format-option="mp4"]')
      expect(formats).toEqual(['mp4'])
    } finally {
      mounted.unmount()
    }
  })

  it('触发标签包含、格式切换与重置筛选事件，不再响应右键隐藏排除', async () => {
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

      const mp4Btn = mounted.host.querySelector<HTMLElement>('[data-format-option="mp4"]')
      expect(mp4Btn).not.toBeNull()
      await clickCheckbox(mounted.host, '[data-format-option="mp4"]')

      const resetBtn = [...mounted.host.querySelectorAll<HTMLElement>('button')].find(el =>
        el.textContent?.includes('重置筛选')
      )
      expect(resetBtn).toBeDefined()
      resetBtn!.click()

      expect(included).toEqual(['travel'])
      expect(excluded).toEqual([])
      expect(formats).toEqual(['mp4'])
      expect(resetCount).toBe(1)
    } finally {
      mounted.unmount()
    }
  })
})
