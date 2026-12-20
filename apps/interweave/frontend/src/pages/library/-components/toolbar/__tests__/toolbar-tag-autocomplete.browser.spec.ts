import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiButton, WebUiCombobox, WebUiSelect } from '@greypan/web-ui'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref } from 'vue'

import { query } from '@/__tests__/test-utils'
import type { SortOption } from '@/stores/library'

import Toolbar from '../index.vue'

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

async function settleFrames(count = 4) {
  for (let i = 0; i < count; i += 1) {
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  }
}

async function mountToolbar(initialFilterOpen = true) {
  const host = document.createElement('div')
  const theme = document.createElement('web-ui-theme')
  theme.setAttribute('appearance', 'light')
  const outsideButton = document.createElement('button')
  outsideButton.type = 'button'
  outsideButton.textContent = 'outside'
  const stopPropButton = document.createElement('button')
  stopPropButton.type = 'button'
  stopPropButton.textContent = 'stop-prop'
  stopPropButton.addEventListener('click', event => event.stopPropagation())
  const outsideRow = document.createElement('div')
  outsideRow.style.marginTop = '240px'
  const blankArea = document.createElement('div')
  blankArea.style.width = '200px'
  blankArea.style.height = '100px'
  outsideRow.append(outsideButton, stopPropButton, blankArea)
  theme.append(host, outsideRow)
  document.body.append(theme)
  hosts.push(theme)

  const filterTags = ref<string[]>([])
  const filterOpen = ref(initialFilterOpen)
  const app = createApp({
    setup() {
      return () =>
        h(Toolbar, {
          searchQuery: '',
          filterSource: 'all',
          filterKind: 'all',
          filterAvailability: 'all',
          filterTags: filterTags.value,
          sort: 'name' satisfies SortOption,
          sortDirection: 'asc',
          allTagNames: ['设计', '开发', '文档'],
          hasActiveFilter: filterTags.value.length > 0,
          filterOpen: filterOpen.value,
          searchOpen: false,
          selectionMode: false,
          selectedCount: 0,
          visibleCount: 3,
          allVisibleSelected: false,
          mobile: false,
          canGoBack: false,
          canGoForward: false,
          canRestore: false,
          'onUpdate:filterTags': (value: string[]) => {
            filterTags.value = value
          },
          'onUpdate:filterOpen': (value: boolean) => {
            filterOpen.value = value
          }
        })
    }
  })
  apps.push(app)
  app.mount(host)
  await nextTick()

  async function queryControls() {
    const combobox = query<WebUiCombobox>(host, 'web-ui-combobox')
    const firstSelect = query<WebUiSelect>(host, 'web-ui-select')
    await combobox.updateComplete
    await firstSelect.updateComplete
    const nativeInput = query<HTMLInputElement>(combobox.shadowRoot, 'input')
    return { combobox, nativeInput, firstSelect }
  }

  return { host, filterTags, outsideButton, stopPropButton, blankArea, queryControls }
}

describe('Toolbar 标签筛选 combobox 多选与收起（真实浏览器）', () => {
  it('展开 popover 后按 Tab 失焦应立即收起', async () => {
    const { queryControls } = await mountToolbar(true)
    const { combobox, nativeInput } = await queryControls()

    await userEvent.click(nativeInput)
    await settleFrames()
    expect(combobox.open).toBe(true)

    await userEvent.tab()
    await settleFrames()
    expect(combobox.open, 'Tab 失焦后 popover 应收起').toBe(false)
  })

  it('展开 popover 后点击阻止 click 冒泡的外部控件应立即收起', async () => {
    const { stopPropButton, queryControls } = await mountToolbar(true)
    const { combobox, nativeInput } = await queryControls()

    await userEvent.click(nativeInput)
    await settleFrames()
    expect(combobox.open).toBe(true)

    await userEvent.click(stopPropButton)
    await settleFrames()
    expect(combobox.open, '点击 stopPropagation 控件失焦后 popover 应收起').toBe(false)
  })

  it('支持多选标签，并在点击外部空白区或同级 select 时正常收起', async () => {
    const { host, filterTags, blankArea, queryControls } = await mountToolbar(false)
    const filterBtn = query<WebUiButton>(host, 'web-ui-button[aria-label="筛选和排序"]')
    await userEvent.click(filterBtn)
    await nextTick()
    await settleFrames(8)

    const { combobox, nativeInput, firstSelect } = await queryControls()
    await userEvent.click(nativeInput)
    await settleFrames()
    expect(combobox.open).toBe(true)

    await userEvent.click(page.getByText('设计').first())
    await nextTick()
    await settleFrames()
    await userEvent.click(page.getByText('开发').first())
    await nextTick()
    await settleFrames()
    expect(filterTags.value).toEqual(['设计', '开发'])

    await userEvent.click(blankArea)
    await settleFrames()
    expect(combobox.open, '点击空白区后 popover 应收起').toBe(false)

    await userEvent.click(nativeInput)
    await settleFrames()
    expect(combobox.open).toBe(true)

    await userEvent.click(firstSelect)
    await settleFrames()
    expect(combobox.open, '点击同级 select 后 popover 应收起').toBe(false)
  })
})
