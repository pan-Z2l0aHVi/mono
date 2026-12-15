import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiAutocomplete, WebUiButton, WebUiInput, WebUiSelect } from '@greypan/web-ui'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref } from 'vue'

import { query } from '@/__tests__/test-utils'

import type { SortOption } from '../../../stores/library'
import Toolbar from '../Toolbar.vue'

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
  const blankArea = document.createElement('div')
  blankArea.style.width = '200px'
  blankArea.style.height = '100px'
  theme.append(host, outsideButton, stopPropButton, blankArea)
  document.body.append(theme)
  hosts.push(theme)

  const filterTag = ref('')
  const filterOpen = ref(initialFilterOpen)
  const app = createApp({
    setup() {
      return () =>
        h(Toolbar, {
          searchQuery: '',
          filterSource: 'all',
          filterKind: 'all',
          filterAvailability: 'all',
          filterTag: filterTag.value,
          sort: 'name' satisfies SortOption,
          sortDirection: 'asc',
          allTagNames: ['设计', '开发', '文档'],
          hasActiveFilter: filterTag.value !== '',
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
          'onUpdate:filterTag': (value: string) => {
            filterTag.value = value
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
    const autocomplete = query<WebUiAutocomplete>(host, 'web-ui-autocomplete')
    const input = query<WebUiInput>(autocomplete, 'web-ui-input')
    const firstSelect = query<WebUiSelect>(host, 'web-ui-select')
    await autocomplete.updateComplete
    await input.updateComplete
    await firstSelect.updateComplete
    const nativeInput = query<HTMLInputElement>(input.shadowRoot, 'input')
    return { autocomplete, input, nativeInput, firstSelect }
  }

  return { host, filterTag, outsideButton, stopPropButton, blankArea, queryControls }
}

describe('Toolbar 标签筛选 autocomplete blur 收起（真实浏览器）', () => {
  it('第一次展开 popover 后按 Tab 失焦应立即收起', async () => {
    const { queryControls } = await mountToolbar(true)
    const { autocomplete, nativeInput } = await queryControls()

    await userEvent.click(nativeInput)
    await settleFrames()
    expect(autocomplete.open).toBe(true)

    await userEvent.tab()
    await settleFrames()
    expect(autocomplete.open, 'Tab 失焦后 popover 应收起').toBe(false)
  })

  it('第一次展开 popover 后程序化 blur() 应立即收起', async () => {
    const { queryControls } = await mountToolbar(true)
    const { autocomplete, nativeInput } = await queryControls()

    await userEvent.click(nativeInput)
    await settleFrames()
    expect(autocomplete.open).toBe(true)

    nativeInput.blur()
    await settleFrames()
    expect(autocomplete.open, 'blur() 后 popover 应收起').toBe(false)
  })

  it('第一次展开 popover 后点击阻止 click 冒泡的外部控件（如资源行按钮）应立即收起', async () => {
    const { stopPropButton, queryControls } = await mountToolbar(true)
    const { autocomplete, nativeInput } = await queryControls()

    await userEvent.click(nativeInput)
    await settleFrames()
    expect(autocomplete.open).toBe(true)

    await userEvent.click(stopPropButton)
    await settleFrames()
    expect(autocomplete.open, '点击 stopPropagation 控件失焦后 popover 应收起').toBe(false)
  })

  it('点击候选项可正常回填标签并收起，点击外部空白区或同级 select 也可正常收起', async () => {
    const { host, filterTag, blankArea, queryControls } = await mountToolbar(false)
    const filterBtn = query<WebUiButton>(host, 'web-ui-button[aria-label="筛选和排序"]')
    await userEvent.click(filterBtn)
    await nextTick()
    await settleFrames(8)

    const { autocomplete, nativeInput, firstSelect } = await queryControls()
    await userEvent.click(nativeInput)
    await settleFrames()
    expect(autocomplete.open).toBe(true)

    await userEvent.click(page.getByText('设计').first())
    await nextTick()
    await settleFrames()
    expect(filterTag.value).toBe('设计')
    expect(autocomplete.open, '选择候选后 popover 应收起').toBe(false)

    await userEvent.click(nativeInput)
    await settleFrames()
    expect(autocomplete.open).toBe(true)

    await userEvent.click(blankArea)
    await settleFrames()
    expect(autocomplete.open, '点击空白区后 popover 应收起').toBe(false)

    await userEvent.click(nativeInput)
    await settleFrames()
    expect(autocomplete.open).toBe(true)

    await userEvent.click(firstSelect)
    await settleFrames()
    expect(autocomplete.open, '点击同级 select 后 popover 应收起').toBe(false)
  })
})
