import '@/assets/global.css'
import '@greypan/web-ui'

import { toast } from '@greypan/web-ui/components/toast'
import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { createPinia, disposePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { cdp } from 'vite-plus/test/browser-playwright/context'
import { createApp, defineComponent, h, nextTick, onScopeDispose } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import { findByAriaDialogLabel, query } from '@/__tests__/test-utils'
import { __resetUndoToastManagerForTest } from '@/composables/use-undo-toast'
import type { LibraryRuntime } from '@/services/library'
import { useUiStore } from '@/stores/ui'

import type { ResourceDTO } from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service'
import type {
  ResourceKind,
  SourceType,
  TagColor
} from '../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import GalleryPage from '../gallery/index.vue'

const PNG_1X1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

function makeResources(): ResourceDTO[] {
  return [
    fromPartial<ResourceDTO>({
      id: 'res-img',
      title: '山间晨雾',
      note: '风景照片',
      created_at: 1700000100,
      updated_at: 1700000100,
      kind: 'image' as ResourceKind,
      tags: [{ id: 'tag-photo', name: '摄影', color: 'blue' as TagColor }],
      sources: [
        {
          id: 'src-img',
          type: 'file' as SourceType,
          location: '/tmp/mist.png',
          available: true,
          is_preferred: true,
          order_index: 0,
          thumbnail_url: PNG_1X1,
          media_url: PNG_1X1,
          width: 1200,
          height: 800
        }
      ]
    }),
    fromPartial<ResourceDTO>({
      id: 'res-vid',
      title: '溪流延时',
      note: '',
      created_at: 1700000200,
      updated_at: 1700000200,
      kind: 'video' as ResourceKind,
      tags: [{ id: 'tag-video', name: '延时', color: 'emerald' as TagColor }],
      sources: [
        {
          id: 'src-vid',
          type: 'file' as SourceType,
          location: '/tmp/stream.mp4',
          available: true,
          is_preferred: true,
          order_index: 0,
          thumbnail_url: PNG_1X1,
          media_url: '',
          width: 1920,
          height: 1080,
          duration_ms: 12500
        }
      ]
    }),
    fromPartial<ResourceDTO>({
      id: 'res-aud',
      title: '雨夜白噪音',
      note: '',
      created_at: 1700000300,
      updated_at: 1700000300,
      kind: 'audio' as ResourceKind,
      tags: [],
      sources: [
        {
          id: 'src-aud',
          type: 'url' as SourceType,
          location: 'https://example.com/rain.mp3',
          available: true,
          is_preferred: true,
          order_index: 0,
          media_url: 'https://example.com/rain.mp3',
          duration_ms: 95000
        }
      ]
    }),
    fromPartial<ResourceDTO>({
      id: 'res-img-no-meta',
      title: '无宽高图片应不渲染',
      note: '',
      created_at: 1700000400,
      updated_at: 1700000400,
      kind: 'image' as ResourceKind,
      tags: [],
      sources: [
        {
          id: 'src-img-no-meta',
          type: 'file' as SourceType,
          location: '/tmp/nometa.png',
          available: true,
          is_preferred: true,
          order_index: 0,
          thumbnail_url: PNG_1X1,
          media_url: PNG_1X1,
          width: 0,
          height: 0
        }
      ]
    })
  ]
}

function makeRuntime(initialResources: ResourceDTO[]): LibraryRuntime {
  const resources = [...initialResources]
  return fromPartial<LibraryRuntime>({
    isAvailable: true,
    resources: {
      list: vi.fn<() => Promise<ResourceDTO[]>>(async () => [...resources]),
      remove: vi.fn<LibraryRuntime['resources']['remove']>(async () => {})
    },
    system: {
      defaultOpenWith: vi.fn<() => Promise<string>>(async () => '系统默认'),
      defaultOpenWithIcon: vi.fn<() => Promise<null>>(async () => null),
      fileManagerIcon: vi.fn<() => Promise<null>>(async () => null)
    },
    events: {
      onLibraryChanged: vi.fn<() => () => void>(() => () => {}),
      onSourceAvailability: vi.fn<() => () => void>(() => () => {}),
      onSyncBatchApplied: vi.fn<() => () => void>(() => () => {}),
      onPreviewRevoked: vi.fn<() => () => void>(() => () => {})
    }
  })
}

async function waitFor(predicate: () => boolean, description: string, timeoutMs = 4000, describeState?: () => string) {
  const start = performance.now()
  while (performance.now() - start < timeoutMs) {
    if (predicate()) return
    await new Promise(resolve => setTimeout(resolve, 40))
  }
  const elapsedMs = Math.round(performance.now() - start)
  const detail = describeState ? `（最后读数：${describeState()}）` : ''
  throw new Error(`等待超时（${elapsedMs}ms）：${description}${detail}`)
}

const cleanups: Array<() => void> = []
afterEach(() => {
  __resetUndoToastManagerForTest()
  toast.clear()
  window.localStorage.clear()
  for (const fn of cleanups.splice(0)) fn()
})

async function mountGallery(runtime: LibraryRuntime, viewport: [number, number] = [1280, 800]) {
  await page.viewport(viewport[0], viewport[1])
  const host = document.createElement('div')
  host.id = 'app'
  document.body.append(host)

  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', redirect: '/gallery' },
      { path: '/library', component: defineComponent({ render: () => h('div', '资源库页面') }) },
      { path: '/gallery', component: defineComponent({ render: () => h(GalleryPage, { runtime }) }) }
    ]
  })
  await router.push('/gallery')
  await router.isReady()

  const GalleryTestRoot = defineComponent(function GalleryTestRoot() {
    onScopeDispose(useUiStore().bindViewport())
    return () => h('web-ui-theme', { appearance: 'light' }, [h('web-ui-layout', { headerGlow: true }, [h(RouterView)])])
  })
  const app = createApp(GalleryTestRoot)
  const pinia = createPinia()
  app.use(pinia)
  app.use(router)
  app.mount(host)
  cleanups.push(() => {
    app.unmount()
    disposePinia(pinia)
    host.remove()
  })

  await nextTick()
  await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
  return { host, router }
}

describe('GalleryPage 浏览器冒烟测试', () => {
  it('桌面端渲染瀑布流卡片（过滤无元数据项）、支持居中分段控制器与常驻筛选栏、无水平溢出', async () => {
    const runtime = makeRuntime(makeResources())
    const { host } = await mountGallery(runtime, [1280, 800])

    await waitFor(() => host.querySelectorAll('article').length === 3, '渲染 3 张有效媒体卡片（过滤无宽高项）')
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)

    // header slot 直接暴露，顶部工具栏含筛选折叠按钮、资源库同款排序 icon select 与卡片宽度选择器
    expect(host.querySelector('header[slot="header"]')).toBeTruthy()
    const filterToggleBtn = host.querySelector<HTMLElement>('web-ui-button[aria-controls="gallery-filter-panel"]')
    expect(filterToggleBtn).toBeTruthy()
    expect(filterToggleBtn?.getAttribute('aria-expanded')).toBe('false')
    filterToggleBtn!.click()
    await waitFor(() => filterToggleBtn?.getAttribute('aria-expanded') === 'true', '点击筛选按钮展开画廊筛选面板')
    expect(host.querySelector('#gallery-filter-panel')).toBeTruthy()
    expect(host.querySelector('web-ui-select[aria-label="卡片宽度"]')).toBeTruthy()
    expect(host.querySelector('web-ui-select[icon][aria-label="排序"]')).toBeTruthy()
    expect(host.querySelector('web-ui-select[icon][aria-label="排序方向"]')).toBeTruthy()
    expect(host.querySelector('web-ui-option[value="tagName"]')).toBeTruthy()

    // 移除「格式」「标签」按钮，新增带前缀图标的「高级筛选」按钮并可打开抽屉
    const filterPanel = host.querySelector<HTMLElement>('#gallery-filter-panel')!
    const filterButtons = Array.from(filterPanel.querySelectorAll<HTMLElement>('web-ui-button'))
    expect(filterButtons.some(btn => btn.textContent?.includes('标签'))).toBe(false)
    expect(filterButtons.some(btn => btn.textContent?.includes('格式'))).toBe(false)
    const advancedFilterBtn = filterPanel.querySelector<HTMLElement>('[data-gallery-advanced-filter-trigger]')
    expect(advancedFilterBtn).toBeTruthy()
    expect(advancedFilterBtn?.textContent).toContain('高级筛选')
    expect(advancedFilterBtn?.querySelector('web-ui-icon[slot="prefix"]')).toBeTruthy()
    advancedFilterBtn!.click()
    await waitFor(
      () => Boolean(host.querySelector('web-ui-drawer[data-gallery-advanced-filter-drawer][open]')),
      '点击高级筛选打开占位抽屉'
    )
    const advDrawer = host.querySelector<HTMLElement>('web-ui-drawer[data-gallery-advanced-filter-drawer]')!
    expect(advDrawer.textContent).toContain('高级筛选')
    expect(advDrawer.textContent).toContain('摄影')
    expect(advDrawer.textContent).toContain('.png')
    // 标签搜索框使用 secondary 变体，且外边缘对齐卡片内容边（相对标题行底部与左右各 16px）
    const tagFilterCard = query<HTMLElement>(advDrawer, '[data-gallery-tag-filter-card]')
    const tagToggle = query<HTMLButtonElement>(tagFilterCard, '[data-tag-filter-toggle]')
    const tagSearchInput = query<HTMLElement>(advDrawer, 'web-ui-input[aria-label="搜索标签"]')
    const tagCollapse = query<HTMLElement>(tagFilterCard, '[data-tag-filter-collapse]')
    const untaggedSwitch = query<HTMLElement>(advDrawer, 'web-ui-switch[aria-label="仅筛选无标签"]')
    expect(advDrawer.querySelector('web-ui-combobox')).toBeNull()
    expect(tagSearchInput.getAttribute('variant')).toBe('secondary')
    await waitFor(
      () => Boolean(tagCollapse.shadowRoot?.querySelector('.wui-collapse-track[data-wui-settled]')),
      '等待标签筛选折叠区展开进入稳态'
    )
    const cardRect = tagFilterCard.getBoundingClientRect()
    const toggleRect = tagToggle.getBoundingClientRect()
    const searchRect = tagSearchInput.getBoundingClientRect()
    const topGap = searchRect.top - toggleRect.bottom
    const leftGap = searchRect.left - cardRect.left
    const rightGap = cardRect.right - searchRect.right
    expect(Math.abs(topGap - 16)).toBeLessThanOrEqual(1)
    expect(Math.abs(leftGap - 16)).toBeLessThanOrEqual(1)
    expect(Math.abs(rightGap - 16)).toBeLessThanOrEqual(1)
    expect(Math.abs(topGap - leftGap)).toBeLessThanOrEqual(1)
    expect(Math.abs(leftGap - rightGap)).toBeLessThanOrEqual(1)

    // 点击标题行可折叠整个「标签筛选」卡片：搜索框与「仅筛选无标签」开关一并退出布局
    tagToggle.click()
    await waitFor(
      () =>
        tagCollapse.getAttribute('data-wui-transitioning') === null &&
        tagSearchInput.getClientRects().length === 0 &&
        untaggedSwitch.getClientRects().length === 0,
      '收起标签筛选卡片后搜索框与仅筛选无标签开关应一并退出布局'
    )
    expect(tagToggle.getAttribute('aria-expanded')).toBe('false')
    tagToggle.click()
    await waitFor(
      () =>
        tagCollapse.getAttribute('data-wui-transitioning') === null &&
        tagSearchInput.getClientRects().length > 0 &&
        untaggedSwitch.getClientRects().length > 0 &&
        tagToggle.getAttribute('aria-expanded') === 'true',
      '再次点击标题行后标签筛选卡片与仅筛选无标签开关应恢复展开'
    )
    // 入库方式与格式的 checkbox group 在卡片内垂直居中，不因 inline-flex 基线产生底部留白
    for (const cardSelector of ['[data-ingestion-origin-filter-card]', '[data-format-filter-card]']) {
      const card = query<HTMLElement>(advDrawer, cardSelector)
      const group = query<HTMLElement>(card, 'web-ui-checkbox-group')
      const cardRect = card.getBoundingClientRect()
      const groupRect = group.getBoundingClientRect()
      const groupTopGap = groupRect.top - cardRect.top
      const groupBottomGap = cardRect.bottom - groupRect.bottom
      expect(getComputedStyle(group).display).toBe('flex')
      expect(getComputedStyle(group).columnGap).toBe('16px')
      expect(Math.abs(groupTopGap - groupBottomGap)).toBeLessThanOrEqual(1)
    }
    // 在抽屉内勾选标签与格式可实际过滤相册：标签按钮 ghost -> secondary，无背景过渡且字重无抖动，清空后恢复
    const photoTagBtn = query<HTMLElement>(advDrawer, '[data-tag-option="摄影"]')
    const photoTagInner = photoTagBtn.shadowRoot!.querySelector('button')!
    expect(photoTagBtn.getAttribute('variant')).toBe('ghost')
    const widthBeforeSelect = photoTagBtn.offsetWidth
    expect(getComputedStyle(photoTagInner).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    photoTagBtn.click()
    await waitFor(() => host.querySelectorAll('article').length === 1, '高级筛选按 #摄影 过滤出 1 张卡片')
    // 末尾重置卡片之后不再叠加额外的 pb-5 内边距
    const filterDrawer = advDrawer.querySelector<HTMLElement>('.filter-drawer')!
    const resetCard = Array.from(advDrawer.querySelectorAll<HTMLElement>('button')).find(btn =>
      btn.textContent?.includes('重置筛选')
    )!.parentElement!
    const filterDrawerRect = filterDrawer.getBoundingClientRect()
    const resetCardRect = resetCard.getBoundingClientRect()
    expect(Math.abs(filterDrawerRect.bottom - resetCardRect.bottom)).toBeLessThanOrEqual(1)
    expect(getComputedStyle(filterDrawer.firstElementChild!).paddingBottom).toBe('0px')
    const drawerTextCS = getComputedStyle(advDrawer.querySelector<HTMLElement>('.filter-drawer')!)
    await waitFor(
      () =>
        photoTagBtn.getAttribute('variant') === 'secondary' &&
        getComputedStyle(photoTagInner).color === drawerTextCS.color &&
        getComputedStyle(photoTagInner).backgroundColor !== 'rgba(0, 0, 0, 0)',
      '已选标签直接切换至 secondary 底色与主文字色'
    )
    expect(photoTagInner.getAnimations().some(animation => animation instanceof CSSTransition)).toBe(false)
    expect(photoTagBtn.offsetWidth).toBe(widthBeforeSelect)
    expect(advancedFilterBtn?.closest('web-ui-badge')?.getAttribute('count')).toBe('1')
    expect(advancedFilterBtn?.textContent?.trim()).toBe('高级筛选')
    expect(
      filterToggleBtn?.querySelector('web-ui-icon')?.classList.contains('[--wui-icon-color:var(--wui-color-accent)]')
    ).toBe(false)
    expect(filterToggleBtn?.closest('web-ui-badge')?.hasAttribute('dot')).toBe(false)
    const clearInDrawerBtn = Array.from(advDrawer.querySelectorAll<HTMLButtonElement>('button')).find(b =>
      b.textContent?.includes('重置筛选')
    )!
    clearInDrawerBtn.click()
    await waitFor(() => host.querySelectorAll('article').length === 3, '清空高级筛选后恢复 3 张卡片')
    expect(
      filterToggleBtn?.querySelector('web-ui-icon')?.classList.contains('[--wui-icon-color:var(--wui-color-accent)]')
    ).toBe(false)
    expect(filterToggleBtn?.closest('web-ui-badge')?.hasAttribute('dot')).toBe(false)
    advDrawer.dispatchEvent(new CustomEvent('open-change', { detail: { open: false } }))
    await waitFor(
      () => !host.querySelector('web-ui-drawer[data-gallery-advanced-filter-drawer][open]'),
      '关闭高级筛选占位抽屉'
    )
    filterToggleBtn!.click()
    await waitFor(() => filterToggleBtn?.getAttribute('aria-expanded') === 'false', '再次点击筛选按钮收起画廊筛选面板')

    // 图像卡片封面移除 hover scale 效果
    const imageCardImg = host.querySelector<HTMLImageElement>(
      'article[data-gallery-card]:has([data-gallery-card-trigger][aria-label="山间晨雾"]) img'
    )!
    expect(imageCardImg.className).not.toContain('scale-')

    // segmented 使用凹陷 inset 变体、无前缀图标且不再展示 3 / 3 计数
    const segmented = host.querySelector('web-ui-segmented[aria-label="媒体类型筛选"]')
    expect(segmented?.getAttribute('variant')).toBe('inset')
    expect(segmented?.querySelector('web-ui-icon')).toBeNull()
    expect(host.querySelector('header[slot="header"]')?.textContent).not.toContain('3 / 3')

    // 图像分辨率徽章、视频/音频时长徽章均以轻量纯 HTML span 呈现，不额外挂载 web-ui-theme
    expect(host.textContent).toContain('1200 × 800')
    expect(host.textContent).toContain('00:12')
    expect(host.textContent).toContain('01:35')
    const mediaBadges = host.querySelectorAll('article [data-gallery-media-badge]')
    expect(mediaBadges.length).toBeGreaterThanOrEqual(3)
    expect(host.querySelectorAll('article web-ui-theme').length).toBe(0)
    const audioPlayBtn = host.querySelector('web-ui-button[icon][variant="glass"][aria-label*="播放 雨夜白噪音"]')
    expect(audioPlayBtn).toBeTruthy()

    // 切换「图像」分段选项，仅保留 1 张图像卡片，且不生成类型筛选 chip
    const imageTrigger = Array.from(host.querySelectorAll<HTMLElement>('web-ui-segmented-trigger')).find(el =>
      el.textContent?.includes('图像')
    )
    expect(imageTrigger).toBeTruthy()
    await userEvent.click(imageTrigger!)
    await waitFor(() => host.querySelectorAll('article').length === 1, '筛选出 1 张图像卡片')
    expect(host.textContent).not.toContain('重置筛选')

    // 切回「全部」
    const allTrigger = Array.from(host.querySelectorAll<HTMLElement>('web-ui-segmented-trigger')).find(el =>
      el.textContent?.includes('全部')
    )
    await userEvent.click(allTrigger!)
    await waitFor(() => host.querySelectorAll('article').length === 3, '恢复全部 3 张媒体卡片')

    // 点击第一张卡片打开 PreviewDrawer，再点高级筛选互斥关闭预览抽屉
    const firstCard = host.querySelector('article')!
    firstCard.click()
    const isPreviewDrawerOpen = () => {
      const preview = findByAriaDialogLabel<HTMLElement & { open?: boolean }>(host, 'web-ui-drawer', '资源预览')
      return Boolean(preview && (preview.open ?? preview.hasAttribute('open')))
    }
    await waitFor(isPreviewDrawerOpen, '打开预览抽屉')
    advancedFilterBtn!.click()
    await waitFor(
      () =>
        Boolean(host.querySelector('web-ui-drawer[data-gallery-advanced-filter-drawer][open]')) &&
        !isPreviewDrawerOpen(),
      '打开高级筛选抽屉时互斥关闭预览抽屉'
    )
  })

  it('移动端视口 segmented 独占一行无重叠、长文件名正常换行且无水平溢出，支持选择态批量删除与 toast 撤销', async () => {
    const resources = makeResources()
    resources[0].title = 'maintaining_a_consistent_skin_tone_728899001_upscale_3x_standard_4x'
    const runtime = makeRuntime(resources)
    const { host } = await mountGallery(runtime, [400, 800])

    await waitFor(() => host.querySelectorAll('article').length === 3, '移动端渲染 3 张卡片')
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)

    // 移动端 segmented 位于右上角工具按钮之下，垂直方向不重叠
    const segmented = host.querySelector<HTMLElement>('web-ui-segmented[aria-label="媒体类型筛选"]')
    const selectControl = Array.from(host.querySelectorAll<HTMLElement>('web-ui-button')).find(btn =>
      btn.textContent?.includes('选择')
    )
    expect(segmented).toBeTruthy()
    expect(selectControl).toBeTruthy()
    expect(segmented!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      selectControl!.getBoundingClientRect().bottom - 1
    )

    // 长无空格标题不超出所属卡片宽度
    const longTitleEl = Array.from(host.querySelectorAll<HTMLElement>('article p')).find(el =>
      el.textContent?.includes('maintaining_a_consistent_skin_tone')
    )
    expect(longTitleEl).toBeTruthy()
    const cardEl = longTitleEl!.closest('article')
    expect(cardEl).toBeTruthy()
    const cardRect = cardEl!.getBoundingClientRect()
    expect(longTitleEl!.scrollWidth).toBeLessThanOrEqual(Math.ceil(cardRect.width) + 1)

    // 进入选择态
    const selectBtn =
      host.querySelector<HTMLElement>('[aria-label="选择"]') ??
      Array.from(host.querySelectorAll<HTMLElement>('button, web-ui-button')).find(btn =>
        btn.textContent?.includes('选择')
      )
    expect(selectBtn).toBeTruthy()
    selectBtn!.click()
    await nextTick()

    // 选择态不显示「已选 N 项」，卡片展示全圆角 web-ui-checkbox，且全选/取消全选可正常来回切换
    expect(host.querySelector('header[slot="header"]')?.textContent).not.toContain('已选')
    await waitFor(() => host.querySelectorAll('article web-ui-checkbox').length === 3, '渲染 3 个选择态 checkbox')

    // 音乐卡片左侧 1:1 封面层占 z-[1]，选择态左上角勾选框必须位于其上方而非被遮挡
    const audioCard = host.querySelector<HTMLElement>('article[data-resource-id="res-aud"]')
    expect(audioCard).toBeTruthy()
    const audioCheckbox = audioCard!.querySelector<HTMLElement>('web-ui-checkbox')
    const audioCover = audioCard!.querySelector<HTMLElement>('[data-gallery-audio-cover]')
    expect(audioCheckbox).toBeTruthy()
    expect(audioCover).toBeTruthy()
    const checkboxZ = Number.parseInt(getComputedStyle(audioCheckbox!).zIndex, 10)
    const coverZ = Number.parseInt(getComputedStyle(audioCover!).zIndex, 10)
    expect(checkboxZ).toBeGreaterThan(coverZ)
    const cardCoverRect = query<HTMLElement>(audioCard!, '[data-gallery-card-cover]').getBoundingClientRect()
    const checkboxRect = audioCheckbox!.getBoundingClientRect()
    const topInset = checkboxRect.top - cardCoverRect.top
    const leftInset = checkboxRect.left - cardCoverRect.left
    expect(topInset).toBeGreaterThan(0)
    expect(leftInset).toBeGreaterThan(0)
    expect(Math.abs(topInset - leftInset)).toBeLessThanOrEqual(1)

    const selectAllBtn = Array.from(host.querySelectorAll<HTMLElement>('web-ui-button')).find(btn =>
      btn.textContent?.includes('全选')
    )
    expect(selectAllBtn).toBeTruthy()
    selectAllBtn!.click()
    await waitFor(() => selectAllBtn!.textContent?.includes('取消全选') ?? false, '点击全选后切换为取消全选')

    selectAllBtn!.click()
    await waitFor(
      () => (selectAllBtn!.textContent?.includes('全选') && !selectAllBtn!.textContent?.includes('取消全选')) ?? false,
      '点击取消全选后恢复为全选'
    )

    // 勾选第一张卡片并点击批量删除按钮：不弹确认框，立即隐藏并弹出撤销 toast，点击撤销可恢复
    const firstCard = host.querySelector('article')!
    firstCard.click()
    const deleteBtn = host.querySelector<HTMLElement>('web-ui-button[aria-label="删除"]')
    expect(deleteBtn).toBeTruthy()
    await waitFor(() => !deleteBtn!.hasAttribute('disabled'), '勾选后删除按钮可用')
    deleteBtn!.click()
    await waitFor(() => host.querySelectorAll('article').length === 2, '批量删除后卡片立即隐藏')
    expect(host.querySelector('web-ui-dialog[open]')).toBeNull()
    const findUndoToast = () =>
      Array.from(document.querySelectorAll('web-ui-theme'))
        .map(t => t.shadowRoot?.querySelector<HTMLElement>('web-ui-toast'))
        .find(Boolean) ??
      document.querySelector('[data-wui-overlay-root]')?.shadowRoot?.querySelector<HTMLElement>('web-ui-toast') ??
      document.querySelector<HTMLElement>('web-ui-toast')
    await waitFor(() => Boolean(findUndoToast()), '弹出撤销 toast')
    const toastEl = findUndoToast()!
    const undoBtn = toastEl.shadowRoot?.querySelector<HTMLElement>('web-ui-button.toast-action-btn')
    expect(undoBtn).toBeTruthy()
    expect(undoBtn!.textContent?.trim()).toBe('撤销')
    undoBtn!.click()
    await waitFor(() => host.querySelectorAll('article').length === 3, '点击撤销后恢复 3 张卡片')
    expect(runtime.resources.remove).not.toHaveBeenCalled()
  })

  it('大图模式走高档位动态压缩图、右上角胶囊距顶/右均为 8px、多选右键仅启用批量删除', async () => {
    window.localStorage.setItem('interweave.gallery.cardSize', 'large')
    const cdpClient = fromAny<
      {
        send(method: string, params?: Record<string, unknown>): Promise<unknown>
        on(event: string, handler: (payload: { requestId: string; request: { url: string } }) => void): void
        off(event: string, handler: (payload: { requestId: string; request: { url: string } }) => void): void
      },
      unknown
    >(cdp())
    const onRequestPaused = ({ requestId, request }: { requestId: string; request: { url: string } }) => {
      if (request.url.includes('/resource-thumbnail/src-img')) {
        void cdpClient.send('Fetch.fulfillRequest', {
          requestId,
          responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: 'image/png' }],
          body: PNG_1X1.slice('data:image/png;base64,'.length)
        })
        return
      }
      void cdpClient.send('Fetch.continueRequest', { requestId })
    }
    cdpClient.on('Fetch.requestPaused', onRequestPaused)
    await cdpClient.send('Fetch.enable', {
      patterns: [{ urlPattern: '*/resource-thumbnail/src-img*' }]
    })
    cleanups.push(() => {
      cdpClient.off('Fetch.requestPaused', onRequestPaused)
      void cdpClient.send('Fetch.disable')
    })

    const resources = makeResources()
    // 使用后端缩略图路由以验证大图模式请求高档位压缩图（非直接拉原图）
    resources[0].sources[0].thumbnail_url = '/resource-thumbnail/src-img'
    resources[0].sources[0].media_url = `${PNG_1X1}#orig`
    const runtime = makeRuntime(resources)
    const { host } = await mountGallery(runtime, [1280, 800])

    await waitFor(() => host.querySelectorAll('article').length === 3, '大图模式渲染 3 张卡片')

    // 图像卡片走高档位动态压缩图（large 卡片宽 >= 340px，请求 >= 640 档位），不直接拉原图
    const imgCard = host.querySelector<HTMLElement>(
      'article[data-gallery-card]:has([data-gallery-card-trigger][aria-label="山间晨雾"])'
    )
    const imgSrc = imgCard?.querySelector('img')?.getAttribute('src') ?? ''
    expect(imgSrc).toMatch(/^\/resource-thumbnail\/src-img\?size=(640|960|1280)$/)

    // 右上角视频时长胶囊距离封面顶边与右边均为 8px
    const vidCard = host.querySelector<HTMLElement>(
      'article[data-gallery-card]:has([data-gallery-card-trigger][aria-label="溪流延时"])'
    )!
    const coverEl = vidCard.firstElementChild as HTMLElement
    const badgeBtn = vidCard.querySelector<HTMLElement>('[data-gallery-media-badge]')!
    const coverRect = coverEl.getBoundingClientRect()
    const badgeRect = badgeBtn.getBoundingClientRect()
    expect(Math.abs(badgeRect.top - coverRect.top - 8)).toBeLessThanOrEqual(1.5)
    expect(Math.abs(coverRect.right - badgeRect.right - 8)).toBeLessThanOrEqual(1.5)

    // 全局仅挂载 1 个共享 web-ui-context-menu
    expect(host.querySelectorAll('web-ui-context-menu').length).toBe(1)

    // 进入选择态：未勾选卡片禁用右键菜单，勾选 1 张卡片后右键仅「批量删除」可用、其余项禁用
    const selectBtn = Array.from(host.querySelectorAll<HTMLElement>('web-ui-button')).find(btn =>
      btn.textContent?.includes('选择')
    )!
    selectBtn.click()
    await nextTick()

    // 未勾选状态右键卡片不弹出菜单
    imgCard!.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 })
    )
    await nextTick()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    expect(document.querySelector('web-ui-context-menu[open]')).toBeNull()

    // 勾选 imgCard（单选 1 项）后右键应弹出且仅「批量删除」可用
    imgCard!.click()
    await nextTick()

    imgCard!.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 })
    )
    await waitFor(
      () =>
        Array.from(document.querySelectorAll('web-ui-dropdown-item')).some(el => el.textContent?.includes('批量删除')),
      '右键菜单展示批量删除'
    )
    const batchDeleteItem = Array.from(document.querySelectorAll<HTMLElement>('web-ui-dropdown-item')).find(el =>
      el.textContent?.includes('批量删除')
    )!
    const container = batchDeleteItem.parentElement!
    const topItems = Array.from(container.querySelectorAll<HTMLElement>(':scope > web-ui-dropdown-item'))
    expect(topItems.some(el => el.textContent?.includes('详情'))).toBe(false)
    expect(topItems.some(el => el.textContent?.includes('重命名'))).toBe(false)

    const batchTagsItem = topItems.find(el => el.dataset.testid === 'ctx-batch-tags')
    expect(batchTagsItem).toBeDefined()
    expect(batchTagsItem!.hasAttribute('submenu')).toBe(true)
    const batchAddTagsItem = batchTagsItem!.querySelector<HTMLElement>('[data-testid="ctx-batch-add-tags"]')
    const batchRemoveTagsItem = batchTagsItem!.querySelector<HTMLElement>('[data-testid="ctx-batch-remove-tags"]')
    expect(batchAddTagsItem).not.toBeNull()
    expect(batchRemoveTagsItem).not.toBeNull()
    expect(batchAddTagsItem!.textContent?.trim()).toBe('批量添加')
    expect(batchRemoveTagsItem!.textContent?.trim()).toBe('批量移除')
    expect(batchAddTagsItem!.hasAttribute('disabled')).toBe(false)
    expect(batchRemoveTagsItem!.hasAttribute('disabled')).toBe(false)
    expect(batchDeleteItem.hasAttribute('disabled')).toBe(false)
  })

  it('600 项混合媒体瀑布流虚拟滚动生效，DOM 节点受控且滚动无溢出', async () => {
    const many: ResourceDTO[] = Array.from({ length: 600 }, (_, i) => {
      const kind = (i % 3 === 0 ? 'image' : i % 3 === 1 ? 'video' : 'audio') as ResourceKind
      return fromPartial<ResourceDTO>({
        id: `res-bulk-${i}`,
        title: `媒体项目 ${i}`,
        note: '',
        created_at: 1700000000 + i,
        updated_at: 1700000000 + i,
        kind,
        tags: [],
        sources: [
          {
            id: `src-bulk-${i}`,
            type: 'file' as SourceType,
            location: `/tmp/bulk-${i}.${kind === 'image' ? 'png' : kind === 'video' ? 'mp4' : 'mp3'}`,
            available: true,
            is_preferred: true,
            order_index: 0,
            thumbnail_url: kind === 'audio' ? '' : PNG_1X1,
            media_url: kind === 'image' ? PNG_1X1 : '',
            width: kind === 'audio' ? 0 : 800,
            height: kind === 'audio' ? 0 : 600 + (i % 5) * 120,
            duration_ms: kind === 'image' ? 0 : 15000 + i * 100
          }
        ]
      })
    })
    const runtime = makeRuntime(many)
    const t0 = performance.now()
    const { host } = await mountGallery(runtime, [1280, 800])
    await waitFor(() => host.querySelectorAll('article').length > 0, '首屏渲染虚拟化卡片')
    const initialRenderMs = performance.now() - t0
    const initialMounted = host.querySelectorAll('article').length

    // 600 条数据仅挂载视口 + buffer 内的少量卡片，绝不一次全量渲染
    expect(initialMounted).toBeGreaterThan(0)
    expect(initialMounted).toBeLessThan(80)
    expect(initialRenderMs).toBeLessThan(3000)

    // 滚动到页面中段，验证虚拟窗口推进且挂载节点数持续受控
    const initialFirstId = host.querySelector('article[data-gallery-card]')?.getAttribute('data-resource-id')
    const tScroll = performance.now()
    window.scrollTo(0, 6000)
    await waitFor(
      () => {
        const cards = host.querySelectorAll('article[data-gallery-card]')
        const firstId = cards[0]?.getAttribute('data-resource-id')
        return window.scrollY >= 5000 && cards.length > 0 && firstId !== initialFirstId
      },
      '滚动至页面中段后虚拟窗口推进',
      4000,
      () => `scrollY=${Math.round(window.scrollY)}, count=${host.querySelectorAll('article[data-gallery-card]').length}`
    )
    const scrollMs = performance.now() - tScroll
    const afterScrollMounted = host.querySelectorAll('article').length
    expect(afterScrollMounted).toBeGreaterThan(0)
    expect(afterScrollMounted).toBeLessThan(80)
    console.info(
      `[gallery-perf] total=600 initialMounted=${initialMounted} initialMs=${Math.round(initialRenderMs)} afterScrollMounted=${afterScrollMounted} scrollMs=${Math.round(scrollMs)}`
    )
    window.scrollTo(0, 0)
  })

  it('右键菜单在滚动冷却/空白区不会弹出仅含分割线的空菜单，且连续两次右键不触发原生菜单', async () => {
    const runtime = makeRuntime(makeResources())
    const { host } = await mountGallery(runtime, [1280, 800])
    await waitFor(() => host.querySelectorAll('article[data-gallery-card]').length === 3, '渲染 3 张卡片')

    const ctxMenu = query<HTMLElement & { isOpen?: boolean }>(host, 'web-ui-context-menu')
    const card = host.querySelector<HTMLElement>('article[data-gallery-card]')!

    // Bug #1 复现：滚动冷却期或空白区触发 contextmenu 时，不应弹出只有分割线的空菜单
    window.dispatchEvent(new Event('scroll'))
    await nextTick()
    const gapEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 })
    ctxMenu.dispatchEvent(gapEvent)
    await nextTick()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    expect(gapEvent.defaultPrevented).toBe(true)
    expect(ctxMenu.isOpen).toBe(false)
    expect(document.querySelector('[data-wui-menu-scrim]')).toBeNull()

    const findScrim = () =>
      document.querySelector<HTMLElement>('[data-wui-menu-scrim]') ??
      Array.from(document.querySelectorAll('web-ui-theme'))
        .map(t => t.shadowRoot?.querySelector<HTMLElement>('[data-wui-menu-scrim]'))
        .find(Boolean) ??
      null

    // 等待滚动冷却结束后正常右键卡片打开菜单
    await waitFor(() => {
      if (findScrim()) return true
      card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }))
      return Boolean(findScrim())
    }, '滚动冷却结束后首次右键打开自定义菜单遮罩')

    // Bug #2 复现：菜单已打开时再次在卡片位置（命中遮罩）右键，必须 preventDefault 禁用原生菜单
    const scrim = findScrim()!
    const secondEvent = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: 200,
      clientY: 200
    })
    scrim.dispatchEvent(secondEvent)
    expect(secondEvent.defaultPrevented).toBe(true)
  })

  it('桌面端主 header 空白区命中窗口拖动底（--wails-draggable: drag），控件本身不拖动窗口', async () => {
    const runtime = makeRuntime(makeResources())
    const { host } = await mountGallery(runtime, [1280, 800])
    await waitFor(() => host.querySelectorAll('article').length === 3, '渲染 3 张卡片')

    const header = host.querySelector<HTMLElement>('header[slot="header"]')!
    const navGroup = header.querySelector<HTMLElement>('[aria-label="页面导航"]')!
    const segmented = header.querySelector<HTMLElement>('web-ui-segmented[aria-label="媒体类型筛选"]')!
    const selectBtn = Array.from(header.querySelectorAll<HTMLElement>('web-ui-button')).find(btn =>
      btn.textContent?.includes('选择')
    )!

    const navRect = navGroup.getBoundingClientRect()
    const segRect = segmented.getBoundingClientRect()
    const selectRect = selectBtn.getBoundingClientRect()

    // 左侧导航与中间分段控制器之间的空白区域
    const leftGapX = Math.round((navRect.right + segRect.left) / 2)
    const leftGapY = Math.round((navRect.top + navRect.bottom) / 2)
    const leftHit = document.elementFromPoint(leftGapX, leftGapY)
    expect(leftHit?.hasAttribute('data-window-drag')).toBe(true)
    expect(getComputedStyle(leftHit!).getPropertyValue('--wails-draggable').trim()).toBe('drag')

    // 中间分段控制器与右侧工具按钮之间的空白区域
    const rightGapX = Math.round((segRect.right + selectRect.left) / 2)
    const rightGapY = Math.round((selectRect.top + selectRect.bottom) / 2)
    const rightHit = document.elementFromPoint(rightGapX, rightGapY)
    expect(rightHit?.hasAttribute('data-window-drag')).toBe(true)
    expect(getComputedStyle(rightHit!).getPropertyValue('--wails-draggable').trim()).toBe('drag')

    // 展开筛选面板后，可折叠筛选区不挂 data-window-drag，控件保持可交互
    const filterToggleBtn = header.querySelector<HTMLElement>('web-ui-button[aria-controls="gallery-filter-panel"]')!
    filterToggleBtn.click()
    await waitFor(() => filterToggleBtn.getAttribute('aria-expanded') === 'true', '展开画廊筛选面板验证可交互区')
    const filterPanel = header.querySelector<HTMLElement>('#gallery-filter-panel')!
    const advBtn = filterPanel.querySelector<HTMLElement>('[data-gallery-advanced-filter-trigger]')!
    expect(filterPanel.hasAttribute('data-window-drag')).toBe(false)

    // 控件自身保持可交互且不是拖动区
    expect(getComputedStyle(navGroup).getPropertyValue('--wails-draggable').trim()).toBe('')
    expect(getComputedStyle(segmented).getPropertyValue('--wails-draggable').trim()).toBe('')
    expect(getComputedStyle(selectBtn).getPropertyValue('--wails-draggable').trim()).toBe('')
    expect(getComputedStyle(advBtn).getPropertyValue('--wails-draggable').trim()).toBe('')
  })

  it('空库状态引导跳转至 /library', async () => {
    const runtime = makeRuntime([])
    const { host, router } = await mountGallery(runtime, [1280, 800])

    await waitFor(
      () => host.querySelector('web-ui-empty')?.getAttribute('title') === '画廊还是空的',
      '渲染空库引导文案'
    )
    const goLibBtn = Array.from(host.querySelectorAll<HTMLElement>('button, web-ui-button')).find(btn =>
      btn.textContent?.includes('前往资源库添加')
    )
    expect(goLibBtn).toBeTruthy()
    goLibBtn!.click()
    await waitFor(() => router.currentRoute.value.path === '/library', '跳转到 /library')
  })

  it('刷新保持持久化卡片宽度不跳变、卡片无 focus ring、角标紧凑等宽居中、无卡片宽度 tooltip 且 header-glow 模糊半径为 8px', async () => {
    window.localStorage.setItem('interweave.gallery.cardSize', 'large')
    const runtime = makeRuntime(makeResources())
    const { host } = await mountGallery(runtime, [1080, 800])

    await waitFor(() => host.querySelectorAll('article').length === 3, '渲染 3 张卡片')
    const firstCard = host.querySelector('article')!
    const initialWidth = Math.round(firstCard.getBoundingClientRect().width)
    // 连续观测 15 帧（~250ms），确认异步测量/字体回填期间卡片宽度全程无跳变
    for (let frame = 0; frame < 15; frame++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      expect(Math.round(firstCard.getBoundingClientRect().width)).toBe(initialWidth)
    }

    // 去掉「卡片宽度」tooltip
    expect(host.querySelector('web-ui-tooltip[content="卡片宽度"]')).toBeNull()

    // 所有卡片在聚焦态下无外置 focus ring、无内环色环，文字维持原色且通过多行行内 4px 背景下划线指示
    await userEvent.keyboard('{Tab}')
    for (const card of host.querySelectorAll<HTMLElement>('article[data-gallery-card]')) {
      const cover = card.querySelector<HTMLElement>('[data-gallery-card-cover]')!
      const titleEl = card.querySelector<HTMLElement>('p')!
      const underlineEl = card.querySelector<HTMLElement>('[data-gallery-focus-underline]')!
      const weightBefore = getComputedStyle(titleEl).fontWeight
      const colorBefore = getComputedStyle(titleEl).color
      const trigger = card.querySelector<HTMLButtonElement>('[data-gallery-card-trigger]')!
      trigger.focus()
      expect(getComputedStyle(trigger).outlineStyle).toBe('none')
      expect(card.querySelector('[data-gallery-focus-bevel]')).toBeNull()
      const underlineCS = getComputedStyle(underlineEl)
      expect(underlineCS.display).toBe('inline')
      expect(underlineCS.backgroundPosition).toMatch(/^0(px|%) 100%$/)
      expect(underlineCS.transitionProperty).toBe('background-size')
      // 不缩放位移、不改字重、不改文字颜色，避免 UI 跳变
      expect(getComputedStyle(cover).transform).toBe('none')
      expect(getComputedStyle(titleEl).fontWeight).toBe(weightBefore)
      expect(getComputedStyle(titleEl).color).toBe(colorBefore)
    }

    // 右上角轻量徽章为紧凑无衬线等宽数字（tabular-nums），字号严格小于卡片标题且垂直居中
    const badge = host.querySelector<HTMLElement>('article [data-gallery-media-badge]')!
    const cardTitle = host.querySelector<HTMLElement>('article[data-gallery-card] p')!
    const badgeCS = getComputedStyle(badge)
    const badgeFontPx = Number.parseFloat(badgeCS.fontSize)
    const titleFontPx = Number.parseFloat(getComputedStyle(cardTitle).fontSize)
    expect(badgeFontPx).toBeGreaterThanOrEqual(10)
    expect(badgeFontPx).toBeLessThan(titleFontPx)
    expect(badgeCS.fontVariantNumeric).toContain('tabular-nums')
    expect(badgeCS.display).toBe('flex')
    expect(badgeCS.alignItems).toBe('center')

    // web-ui-layout header-glow 复用单层 .wui-glow.wui-glow-bottom（8px 模糊 + 零额外 DOM 合成层）
    const layout = host.querySelector('web-ui-layout')!
    const layoutHeader = query<HTMLElement>(layout.shadowRoot, 'header.wui-glow')
    expect(layoutHeader.classList.contains('wui-glow-bottom')).toBe(true)
    expect(getComputedStyle(layoutHeader, '::after').backdropFilter).toContain('blur(8px)')
    expect(layoutHeader.querySelectorAll('.header-glow-layer').length).toBe(0)
    // 保持紧凑顶部留白，且初始未滚动时 header-glow 保持透明不发白遮挡首行卡片；滚动后渐显、回顶归零
    const headerBottom = layoutHeader.getBoundingClientRect().bottom
    const glowOverhang =
      Number.parseFloat(getComputedStyle(layoutHeader).getPropertyValue('--wui-internal-glow-overhang')) || 44
    expect(firstCard.getBoundingClientRect().top - headerBottom).toBeLessThan(glowOverhang)
    expect(Number.parseFloat(getComputedStyle(layoutHeader, '::before').opacity)).toBe(0)

    const tallSpacer = document.createElement('div')
    tallSpacer.style.height = '1200px'
    const mainEl = query<HTMLElement>(host, '[data-gallery-content]')
    mainEl.append(tallSpacer)
    try {
      window.scrollTo(0, 40)
      await waitFor(
        () => Number.parseFloat(getComputedStyle(layoutHeader, '::before').opacity) === 1,
        '滚动后 header-glow 渐显至 1'
      )
      window.scrollTo(0, 0)
      await waitFor(
        () => Number.parseFloat(getComputedStyle(layoutHeader, '::before').opacity) === 0,
        '回顶后 header-glow 恢复透明'
      )
    } finally {
      tallSpacer.remove()
      window.scrollTo(0, 0)
    }

    // 音频卡片播放时右上角常驻展示「当前进度 / 总时长」
    let mockAudioPlayed = false
    class MockAudio {
      src = ''
      duration = 95
      currentTime = 12
      paused = true
      onplay: (() => void) | null = null
      onpause: (() => void) | null = null
      onended: (() => void) | null = null
      ontimeupdate: (() => void) | null = null
      onloadedmetadata: (() => void) | null = null
      onerror: (() => void) | null = null
      play() {
        mockAudioPlayed = true
        this.paused = false
        this.onplay?.()
        this.ontimeupdate?.()
        return Promise.resolve()
      }
      pause() {
        this.paused = true
        this.onpause?.()
      }
      removeAttribute() {}
      load() {}
    }
    const origAudio = window.Audio
    vi.stubGlobal('Audio', fromAny<typeof Audio, unknown>(MockAudio))
    try {
      const audioCard = Array.from(host.querySelectorAll<HTMLElement>('article')).find(a =>
        a.textContent?.includes('雨夜白噪音')
      )!
      expect(audioCard.querySelectorAll('[data-audio-play-ripple]').length).toBe(0)
      const playBtn = audioCard.querySelector<HTMLElement>('web-ui-button[aria-label^="播放"]')!
      playBtn.click()
      await waitFor(
        () => audioCard.querySelector<HTMLElement>('[data-audio-time-badge]')?.textContent?.includes('/') ?? false,
        '音频播放时右上角展示当前进度 / 总时长'
      )
      expect(mockAudioPlayed).toBe(true)
      const audioBadgeWrap = audioCard.querySelector<HTMLElement>('[data-audio-time-badge]')!
      expect(getComputedStyle(audioBadgeWrap).opacity).toBe('1')
      expect(audioBadgeWrap.textContent?.trim()).toBe('00:12 / 01:35')

      // 音频进度条未 hover 时遮罩透明、圆形端点 scale-0；hover 后遮罩显现（高度减半为 40px）、间距与视频一致（px-5 pb-2.5）
      const audioBar = audioCard.querySelector<HTMLElement>('[data-audio-progress-bar]')!
      const audioScrim = audioCard.querySelector<HTMLElement>('[data-audio-progress-scrim]')!
      const audioThumb = audioCard.querySelector<HTMLElement>('[data-audio-progress-thumb]')!
      expect(audioScrim.classList.contains('opacity-0')).toBe(true)
      const audioCoverEl = query<HTMLElement>(audioCard, '[data-gallery-card-cover]')
      expect(audioScrim.getBoundingClientRect().height).toBeGreaterThan(0)
      expect(audioScrim.getBoundingClientRect().height).toBeLessThan(audioCoverEl.getBoundingClientRect().height)
      const audioBarCS = getComputedStyle(audioBar)
      const padLeft = Number.parseFloat(audioBarCS.paddingLeft)
      const padRight = Number.parseFloat(audioBarCS.paddingRight)
      const padBottom = Number.parseFloat(audioBarCS.paddingBottom)
      expect(padLeft).toBeGreaterThan(0)
      expect(padLeft).toBe(padRight)
      expect(padBottom).toBeCloseTo(padLeft / 2, 1)
      const audioCoverRect = audioCard.querySelector<HTMLElement>('[data-gallery-card-cover]')!.getBoundingClientRect()
      expect(Math.abs(audioCoverRect.width / audioCoverRect.height - 2)).toBeLessThan(0.08)
      expect(audioThumb.classList.contains('wui-glass')).toBe(true)
      expect(audioThumb.classList.contains('scale-0')).toBe(true)
      audioBar.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }))
      await nextTick()
      expect(audioScrim.classList.contains('opacity-100')).toBe(true)
      expect(audioThumb.classList.contains('scale-100')).toBe(true)
      // Bug #1 复现：.wui-glass 不应覆盖 absolute 定位导致圆点被挤出/宽度塌缩
      const thumbCS = getComputedStyle(audioThumb)
      expect(thumbCS.position).toBe('absolute')
      expect(thumbCS.backdropFilter).toContain('blur(')
      expect(audioThumb.offsetWidth).toBe(16)
      await waitFor(() => audioThumb.getBoundingClientRect().width >= 14, '毛玻璃圆点展开至可见尺寸')

      // 音频进度条圆点支持跟手拖拽并提交跳转
      const audioTrack = audioBar.firstElementChild as HTMLElement
      const trackRect = audioTrack.getBoundingClientRect()
      audioBar.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          pointerId: 7,
          clientX: trackRect.left + trackRect.width * 0.3
        })
      )
      await nextTick()
      expect(Number.parseFloat(audioThumb.style.left)).toBeCloseTo(30, 0)
      audioBar.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 7,
          clientX: trackRect.left + trackRect.width * 0.75
        })
      )
      await nextTick()
      expect(Number.parseFloat(audioThumb.style.left)).toBeCloseTo(75, 0)
      // 拖拽期间进度条圆点跟手移动，右上角时间胶囊保持真实播放时间不静态覆盖
      expect(audioBadgeWrap.textContent?.trim()).toBe('00:12 / 01:35')
      audioBar.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId: 7,
          clientX: trackRect.left + trackRect.width * 0.75
        })
      )
      await nextTick()
      expect(audioBadgeWrap.textContent?.trim()).toBe('01:11 / 01:35')

      audioBar.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }))
      await nextTick()
      expect(audioScrim.classList.contains('opacity-0')).toBe(true)
      expect(audioThumb.classList.contains('scale-0')).toBe(true)

      // 音频进度条具备标准 slider 语义，并支持键盘方向键与 Home/End 微调
      expect(audioBar.getAttribute('role')).toBe('slider')
      expect(audioBar.getAttribute('tabindex')).toBe('0')
      expect(audioBar.getAttribute('aria-valuemin')).toBe('0')
      expect(audioBar.getAttribute('aria-valuemax')).toBe('100')
      audioBar.focus()
      await nextTick()
      expect(audioScrim.classList.contains('opacity-100')).toBe(true)
      const beforeKey = Number(audioBar.getAttribute('aria-valuenow'))
      audioBar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
      await nextTick()
      expect(Number(audioBar.getAttribute('aria-valuenow'))).toBeGreaterThan(beforeKey)
      audioBar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }))
      await nextTick()
      expect(Number(audioBar.getAttribute('aria-valuenow'))).toBe(0)
      audioBar.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }))
      await nextTick()
      expect(Number(audioBar.getAttribute('aria-valuenow'))).toBe(100)
      audioBar.blur()
      await nextTick()

      // 音频播放中展示多层波纹涟漪，暂停后立即移除
      const ripples = audioCard.querySelectorAll<HTMLElement>('[data-audio-play-ripple]')
      expect(ripples.length).toBe(4)
      expect(getComputedStyle(ripples[0]).animationName).toContain('gallery-audio-ripple')
      const pauseBtn = audioCard.querySelector<HTMLElement>('web-ui-button[aria-label^="暂停"]')!
      pauseBtn.click()
      await nextTick()
      expect(audioCard.querySelectorAll('[data-audio-play-ripple]').length).toBe(0)
    } finally {
      vi.stubGlobal('Audio', origAudio)
    }
  })

  it('选择模式下按住拖动可快速扫选多张相册卡片，且不会在抬手 click 时回翻首卡', async () => {
    const { host } = await mountGallery(makeRuntime(makeResources()))
    await waitFor(() => host.querySelectorAll('[data-gallery-card]').length === 3, '三张相册卡片已渲染')

    // 进入选择模式
    const selectBtn = Array.from(host.querySelectorAll<HTMLElement>('button, web-ui-button')).find(btn =>
      btn.textContent?.includes('选择')
    )!
    selectBtn.click()
    await nextTick()

    const card1 = host.querySelector<HTMLElement>('[data-gallery-card][data-resource-id="res-img"]')!
    const card2 = host.querySelector<HTMLElement>('[data-gallery-card][data-resource-id="res-vid"]')!
    const card3 = host.querySelector<HTMLElement>('[data-gallery-card][data-resource-id="res-aud"]')!
    const rect1 = card1.getBoundingClientRect()
    const rect2 = card2.getBoundingClientRect()
    const rect3 = card3.getBoundingClientRect()

    // 从 card1 按下并依次划过 card2、card3
    card1.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        isPrimary: true,
        pointerType: 'mouse',
        clientX: rect1.left + rect1.width / 2,
        clientY: rect1.top + rect1.height / 2
      })
    )
    window.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        isPrimary: true,
        pointerType: 'mouse',
        clientX: rect2.left + rect2.width / 2,
        clientY: rect2.top + rect2.height / 2
      })
    )
    window.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        isPrimary: true,
        pointerType: 'mouse',
        clientX: rect3.left + rect3.width / 2,
        clientY: rect3.top + rect3.height / 2
      })
    )
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, isPrimary: true, pointerType: 'mouse' }))
    // 模拟浏览器抬手补发 click，不应将首卡翻回未选
    card1.click()
    await nextTick()

    expect(card1.querySelector('[data-gallery-card-trigger]')!.getAttribute('aria-pressed')).toBe('true')
    expect(card2.querySelector('[data-gallery-card-trigger]')!.getAttribute('aria-pressed')).toBe('true')
    expect(card3.querySelector('[data-gallery-card-trigger]')!.getAttribute('aria-pressed')).toBe('true')

    // 从已选中的 card1 再次按下划过 card2，锁定为取消勾选方向
    card1.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        isPrimary: true,
        pointerType: 'mouse',
        clientX: rect1.left + rect1.width / 2,
        clientY: rect1.top + rect1.height / 2
      })
    )
    window.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        isPrimary: true,
        pointerType: 'mouse',
        clientX: rect2.left + rect2.width / 2,
        clientY: rect2.top + rect2.height / 2
      })
    )
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, isPrimary: true, pointerType: 'mouse' }))
    card1.click()
    await nextTick()

    expect(card1.querySelector('[data-gallery-card-trigger]')!.getAttribute('aria-pressed')).toBe('false')
    expect(card2.querySelector('[data-gallery-card-trigger]')!.getAttribute('aria-pressed')).toBe('false')
    expect(card3.querySelector('[data-gallery-card-trigger]')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('窄桌面主区下小卡片严格遵守 200px 最小宽度，且 header 按自身宽度将 segmented 折行独占一行无重叠', async () => {
    window.localStorage.setItem('interweave.gallery.cardSize', 'small')
    const runtime = makeRuntime(makeResources())
    // 窗口 700px（大于移动端断点 640px，侧边栏 240px 展开），主区宽约 460px、瀑布流容器约 396px
    const { host } = await mountGallery(runtime, [700, 800])

    await waitFor(
      () => {
        const cards = Array.from(host.querySelectorAll<HTMLElement>('article'))
        return cards.length === 3 && cards.every(card => Math.round(card.getBoundingClientRect().width) >= 200)
      },
      '窄桌面主区渲染 3 张卡片且宽度收敛至 >= 200px',
      4000,
      () =>
        Array.from(host.querySelectorAll<HTMLElement>('article'))
          .map(card => Math.round(card.getBoundingClientRect().width))
          .join(',')
    )

    // 卡片宽度不得跌破 small 最小宽度 200px（396px 应退化为 1 列，而非强行 2 列压到 190px）
    const cards = Array.from(host.querySelectorAll<HTMLElement>('article'))
    for (const card of cards) {
      expect(Math.round(card.getBoundingClientRect().width)).toBeGreaterThanOrEqual(200)
    }

    // header 按自身宽度将 segmented 放到独立居中行，与导航按钮和右侧工具簇零重叠
    const header = host.querySelector<HTMLElement>('header[slot="header"]')!
    const seg = header.querySelector<HTMLElement>('web-ui-segmented')!
    const segRect = seg.getBoundingClientRect()
    const others = Array.from(header.querySelectorAll<HTMLElement>('web-ui-button, web-ui-select'))
      .filter(el => !seg.contains(el))
      .map(el => el.getBoundingClientRect())
      .filter(r => r.width > 0 && r.height > 0)

    for (const r of others) {
      const overlaps =
        segRect.left < r.right - 1 &&
        segRect.right > r.left + 1 &&
        segRect.top < r.bottom - 1 &&
        segRect.bottom > r.top + 1
      expect(overlaps).toBe(false)
    }
  })

  it('切换 web-ui-theme motion="reduced" 时相册页保持正常渲染，不会隐藏整个主题根节点', async () => {
    const runtime = makeRuntime(makeResources())
    const { host } = await mountGallery(runtime, [1280, 800])

    await waitFor(() => host.querySelectorAll('article').length === 3, '渲染 3 张卡片')
    const theme = host.querySelector<HTMLElement>('web-ui-theme')!
    theme.setAttribute('motion', 'reduced')
    await nextTick()
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))

    const themeCS = getComputedStyle(theme)
    expect(themeCS.display).not.toBe('none')
    expect(Number(themeCS.opacity)).toBe(1)

    const firstCard = host.querySelector<HTMLElement>('article')!
    expect(firstCard.getBoundingClientRect().height).toBeGreaterThan(0)
  })

  it('相册卡片 hover/focus 展开多行跟随下划线并在失焦/移出时从反方向缩短离开，搜索框输入时不抢夺焦点', async () => {
    const resources = makeResources()
    resources[0]!.title = '山间晨雾与云海光影交错的超长多行测试标题用来验证下划线跟随换行不会截断且逐行展开收起'
    const runtime = makeRuntime(resources)
    const { host } = await mountGallery(runtime, [1280, 800])

    await waitFor(() => host.querySelectorAll('article[data-gallery-card]').length === 3, '渲染 3 张卡片')
    const cards = Array.from(host.querySelectorAll<HTMLElement>('article[data-gallery-card]'))
    const card1 = cards.find(c => c.getAttribute('data-resource-id') === resources[0]!.id) ?? cards[0]!
    const card2 = cards.find(c => c !== card1)!
    const underline1 = card1.querySelector<HTMLElement>('[data-gallery-focus-underline]')!
    const underline2 = card2.querySelector<HTMLElement>('[data-gallery-focus-underline]')!
    const title1 = card1.querySelector<HTMLElement>('p')!
    const colorBefore = getComputedStyle(title1).color

    // 长标题以 inline 形态换行，生成多个行内盒片段以支持多行下划线
    expect(getComputedStyle(underline1).display).toBe('inline')
    expect(underline1.getClientRects().length).toBeGreaterThanOrEqual(2)

    // 初始未聚焦/未悬停时：锚定右下角（供退出时反向缩短）且宽度为 0%
    expect(getComputedStyle(underline1).backgroundPosition).toBe('100% 100%')
    const initialBgSize = getComputedStyle(underline1).backgroundSize
    expect(initialBgSize).toMatch(/^0% \d+(?:\.\d+)?px$/)
    const underlineThickness = initialBgSize.split(' ')[1]!
    expect(getComputedStyle(underline1).transitionProperty).toBe('background-size')

    // 悬停第一张卡片自动聚焦：锚点切至左下角，从左到右展开至 100% 4px，同时保持文字原色
    await userEvent.hover(card1)
    await waitFor(
      () => document.activeElement === card1.querySelector('[data-gallery-card-trigger]'),
      'hover 第一张卡片后自动聚焦'
    )
    expect(getComputedStyle(underline1).backgroundPosition).toMatch(/^0(px|%) 100%$/)
    await waitFor(
      () => getComputedStyle(underline1).backgroundSize === `100% ${underlineThickness}`,
      `聚焦后多行下划线展开至 100% ${underlineThickness}`
    )
    expect(getComputedStyle(title1).color).toBe(colorBefore)

    // 悬停第二张卡片切换焦点：第一张卡片锚点切回右下角从反方向缩短离开，第二张卡片从左向右展开
    await userEvent.hover(card2)
    await waitFor(
      () => document.activeElement === card2.querySelector('[data-gallery-card-trigger]'),
      'hover 第二张卡片后切换焦点'
    )
    expect(getComputedStyle(underline2).backgroundPosition).toMatch(/^0(px|%) 100%$/)
    await waitFor(
      () => getComputedStyle(underline2).backgroundSize === '100% 4px',
      '第二张卡片聚焦后下划线展开至 100% 4px'
    )
    expect(getComputedStyle(underline1).backgroundPosition).toBe('100% 100%')
    await waitFor(
      () => getComputedStyle(underline1).backgroundSize === '0% 4px',
      '第一张卡片失焦后下划线从反方向缩短至 0% 4px'
    )

    // 焦点位于搜索输入框时，hover 卡片不抢夺输入焦点
    const searchBtn = host.querySelector<HTMLElement>('header[slot="header"] web-ui-button[aria-label="搜索"]')
    expect(searchBtn).toBeTruthy()
    await userEvent.click(searchBtn!)
    await waitFor(() => Boolean(host.querySelector('header[slot="header"] web-ui-input')), '搜索框展开')
    const searchInput = host.querySelector<HTMLElement>('header[slot="header"] web-ui-input')!
    const innerInput = searchInput.shadowRoot?.querySelector<HTMLInputElement>('input')
    expect(innerInput).toBeTruthy()
    innerInput!.focus()
    await waitFor(() => document.activeElement === searchInput, '搜索框持有焦点')

    await userEvent.hover(card1)
    await nextTick()
    expect(document.activeElement).toBe(searchInput)
    expect(getComputedStyle(underline1).backgroundPosition).toMatch(/^0(px|%) 100%$/)
    await waitFor(() => getComputedStyle(underline1).backgroundSize === '100% 4px', '搜索框聚焦时纯 hover 仍展开下划线')
    await userEvent.unhover(card1)
    expect(getComputedStyle(underline1).backgroundPosition).toBe('100% 100%')
    await waitFor(
      () => getComputedStyle(underline1).backgroundSize === '0% 4px',
      '纯 mouseout 时下划线从反方向缩短离开'
    )

    // 快速 hover -> 立即 unhover 打断（< 300ms）后仍能稳定回落至 100% 100% / 0% 4px，不卡在中间态
    await userEvent.hover(card1)
    await userEvent.unhover(card1)
    expect(getComputedStyle(underline1).backgroundPosition).toBe('100% 100%')
    await waitFor(
      () => getComputedStyle(underline1).backgroundSize === '0% 4px',
      '快速打断 hover/unhover 后下划线完整收回至 0% 4px'
    )
  })
})
