import '@/assets/global.css'
import 'virtual:mdm-theme.css'

import { setViewport } from '@greypan/doc-demo-kit/testing/viewport'
import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import ExampleDoc from '@/components/example-doc/index.vue'
import { ensureExampleDoc, loadDemoLocale } from '@/i18n/locale'

/*
 * 代码卡的两条布局回归，读回的都是真实渲染结果。与 react demo 的同名 spec 判据一致。
 *
 * 一、示例类名进得了样式表。可运行示例的源码落在生成目录，而根 `.ignore` 为静音检索把那个目录整个
 * 排除，Tailwind 的自动源检测同样遵守它：只在示例源码里出现的工具类不会生成 CSS，示例布局静默散架
 * （进度条贴在一起、限宽失效），而任何按源码字符串做的断言都看不出来。这里渲染真实的 progress 示例，
 * 读它根节点上「行间距 20px、限宽已生效」的计算值。本文件**不能出现那些类名的字面量**——写进来
 * Tailwind 就会连这个 spec 一起扫，断言在没有登记生成目录时也恒绿。
 *
 * 二、展开态不横向溢出。折叠卡收进 web-ui-collapse 后，它内部的网格轨道按内容的 min-content 撑宽，
 * 而卡片外框按设计不裁剪：长行代码会把整张卡顶出页面。收起态靠 peek 裁剪看不见，只有展开后才暴露。
 * 这里渲染 autocomplete（全仓行最长的示例之一），展开第一张卡，断言代码块的盒子不越过卡片，同时长行
 * 仍保留自身宽度（靠滚动看，不靠换行）。
 */

const VIEWPORT_HEIGHT = 750

let wrapper: VueWrapper | null = null

afterEach(async () => {
  wrapper?.unmount()
  wrapper = null
  window.scrollTo(0, 0)
  await setViewport(1280, VIEWPORT_HEIGHT)
})

async function mountExampleDoc(component: string) {
  await loadDemoLocale('en', false)
  // 示例文档按组件异步装载；先等到本次所需文档落定，避免用固定超时赌并行测试下的加载耗时。
  await ensureExampleDoc(component)
  wrapper = mount(ExampleDoc, { props: { component }, attachTo: document.body })
  await vi.waitFor(() => {
    const preview = document.querySelector(`[data-example-doc="${component}"] [data-codeblock-preview]`)
    if (!preview) throw new Error('example doc not mounted')
  })
}

function previewRoot(component: string): HTMLElement {
  const root = document.querySelector<HTMLElement>(`[data-example-doc="${component}"] [data-codeblock-preview] > *`)
  if (!root) throw new Error('preview root not found')
  return root
}

/**
 * 折叠区是否已落稳态。溢出只在落稳之后出现：过渡期间内层是 `overflow: hidden`，本身就是滚动容器、
 * min-content 贡献为 0；落稳后组件放开裁剪（`data-wui-settled`），内层网格轨道才按内容撑宽。
 */
function collapseSettled(card: HTMLElement): boolean {
  const track = card.querySelector('web-ui-collapse')?.shadowRoot?.querySelector('.wui-collapse-track')
  return track?.hasAttribute('data-wui-settled') ?? false
}

describe('代码卡布局（浏览器）', () => {
  it('progress 示例只写在生成源码里的间距与限宽类名在样式表里生效', async () => {
    await setViewport(1280, VIEWPORT_HEIGHT)
    await mountExampleDoc('progress')

    const root = previewRoot('progress')
    const style = getComputedStyle(root)
    const spacingToken = getComputedStyle(document.documentElement).getPropertyValue('--spacing').trim()
    const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize)
    const spacingUnitPx = spacingToken.endsWith('rem')
      ? parseFloat(spacingToken) * rootFontSize
      : parseFloat(spacingToken)
    expect(spacingUnitPx).toBeGreaterThan(0)
    // 5 档间距：按根 `--spacing` 令牌计算相对值，不硬编码像素；限宽类生效时 max-width 不再是 `none`。
    expect(parseFloat(style.rowGap)).toBeCloseTo(5 * spacingUnitPx, 1)
    expect(style.maxWidth).not.toBe('none')
    expect(parseFloat(style.maxWidth)).toBeGreaterThan(0)
  })

  it('折叠卡展开后代码块不越过卡片，长行仍保留自身宽度', async () => {
    await setViewport(440, VIEWPORT_HEIGHT)
    await mountExampleDoc('autocomplete')

    const card = document.querySelector<HTMLElement>('[data-example-doc="autocomplete"] article[data-codeblock]')
    const toggle = card?.querySelector<HTMLElement>('[data-toggle-code]')
    if (!card || !toggle) throw new Error('collapsible codeblock not found')
    toggle.click()

    // 溢出只在两件事之后出现：OverlayScrollbars 接管（接管前宿主自己是滚动容器，min-content 贡献为 0），
    // 以及折叠区落稳态。两件都按结果等，等到再量代码块盒子是否越过卡片。
    await vi.waitFor(() => {
      if (!collapseSettled(card)) throw new Error('collapse not settled')
      if (!card.querySelector('[data-overlayscrollbars-viewport]')) throw new Error('scrollbars not initialized')
      const pre = card.querySelector('pre')
      if (!pre) throw new Error('code not rendered')
      expect(pre.getBoundingClientRect().right).toBeLessThanOrEqual(card.getBoundingClientRect().right + 1)
    })

    const pre = card.querySelector('pre')!
    // 修复前 pre 自己被撑到 616px（越过卡片）；修复后盒子收在卡片内，但内容宽度不变、靠横向滚动看。
    // 不顺手断言页面级滚动宽度：这里裸挂载示例文档、没有页面壳，其余正文（表格等）的溢出不属于本判据。
    expect(pre.scrollWidth).toBeGreaterThan(pre.clientWidth)
    const surface = card.querySelector<HTMLElement>('[data-codeblock-surface]')
    expect(surface?.classList.contains('wui-glass')).toBe(true)
    const surfaceStyle = getComputedStyle(surface!)
    expect(surfaceStyle.borderTopWidth).toBe('0px')
    expect(surfaceStyle.backdropFilter).toBe('none')
    const toolbar = card.querySelector<HTMLElement>('[data-codeblock-toolbar]')
    expect(toolbar).not.toBeNull()
    const toolbarStyle = getComputedStyle(toolbar!)
    // 展开后保持纯透明吸顶容器（无背景与模糊蒙层），避免遮挡下方代码行。
    expect(toolbarStyle.position).toBe('sticky')
    expect(toolbarStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)')
    expect(toolbarStyle.backdropFilter).toBe('none')
    expect(toolbarStyle.pointerEvents).toBe('none')
    const buttonGroup = toolbar!.querySelector<HTMLElement>('web-ui-button-group')
    expect(buttonGroup).not.toBeNull()
    expect(getComputedStyle(buttonGroup!).pointerEvents).toBe('auto')

    // 真实滚动至工具条进入 sticky 吸顶状态（工具条顶边落于卡片顶边之下），仍为透明容器且无蒙层。
    const targetScrollY = Math.max(0, window.scrollY + surface!.getBoundingClientRect().top + 120)
    window.scrollTo(0, targetScrollY)
    await vi.waitFor(() => {
      expect(toolbar!.getBoundingClientRect().top).toBeGreaterThan(surface!.getBoundingClientRect().top)
    })
    const stuckToolbarStyle = getComputedStyle(toolbar!)
    expect(stuckToolbarStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)')
    expect(stuckToolbarStyle.backdropFilter).toBe('none')
    expect(stuckToolbarStyle.pointerEvents).toBe('none')
    expect(getComputedStyle(buttonGroup!).pointerEvents).toBe('auto')
    const toggleRect = toggle.getBoundingClientRect()
    const hitTarget = document.elementFromPoint(
      toggleRect.left + toggleRect.width / 2,
      toggleRect.top + toggleRect.height / 2
    )
    expect(hitTarget && toggle.contains(hitTarget)).toBe(true)
    const tooltips = Array.from(card.querySelectorAll('web-ui-tooltip'))
    expect(tooltips.length).toBeGreaterThan(0)
    expect(tooltips.every(el => el.hasAttribute('portal'))).toBe(true)
  })

  it('代码卡稳态与展开/收起过渡全程保持无外层 backdrop-filter 与一致玻璃描边环，不发生材质切换闪烁', async () => {
    await setViewport(1280, VIEWPORT_HEIGHT)
    await mountExampleDoc('autocomplete')

    const card = document.querySelector<HTMLElement>('[data-example-doc="autocomplete"] article[data-codeblock]')
    const surface = card?.querySelector<HTMLElement>('[data-codeblock-surface]')
    const collapse = card?.querySelector<HTMLElement>('web-ui-collapse')
    const toggle = card?.querySelector<HTMLElement>('[data-toggle-code]')
    if (!card || !surface || !collapse || !toggle) throw new Error('collapsible codeblock not found')

    const expectConsistentSurface = (transitioning: boolean) => {
      const surfaceStyle = getComputedStyle(surface)
      const ringStyle = getComputedStyle(surface, '::before')
      expect(collapse.hasAttribute('data-wui-transitioning')).toBe(transitioning)
      expect(surfaceStyle.backdropFilter).toBe('none')
      expect(ringStyle.maskImage).not.toBe('none')
      expect(Number(ringStyle.zIndex)).toBeGreaterThan(0)
    }

    // 用 MutationObserver 在微任务里捕捉真实过渡窗口，避免 CI 高负载下 vi.waitFor 轮询错过短暂的过渡属性。
    const runTransitionAndAssertSurface = async (trigger: () => void, waitSettled: () => Promise<void>) => {
      const transitioningSamples: { backdropFilter: string; maskImage: string; zIndex: number }[] = []
      const observer = new MutationObserver(() => {
        if (!collapse.hasAttribute('data-wui-transitioning')) return
        const surfaceStyle = getComputedStyle(surface)
        const ringStyle = getComputedStyle(surface, '::before')
        transitioningSamples.push({
          backdropFilter: surfaceStyle.backdropFilter,
          maskImage: ringStyle.maskImage,
          zIndex: Number(ringStyle.zIndex)
        })
      })
      observer.observe(collapse, { attributes: true, attributeFilter: ['data-wui-transitioning'] })
      try {
        trigger()
        await waitSettled()
      } finally {
        observer.disconnect()
      }
      expect(transitioningSamples.length).toBeGreaterThan(0)
      for (const sample of transitioningSamples) {
        expect(sample.backdropFilter).toBe('none')
        expect(sample.maskImage).not.toBe('none')
        expect(sample.zIndex).toBeGreaterThan(0)
      }
    }

    // 收起稳态
    expectConsistentSurface(false)

    // 展开过渡与落稳态
    await runTransitionAndAssertSurface(
      () => toggle.click(),
      () =>
        vi.waitFor(() => {
          if (!collapseSettled(card)) throw new Error('collapse did not settle open')
        })
    )
    expectConsistentSurface(false)

    // 收起过渡与落关闭稳态
    await runTransitionAndAssertSurface(
      () => toggle.click(),
      () =>
        vi.waitFor(() => {
          const track = collapse.shadowRoot?.querySelector<HTMLElement>('.wui-collapse-track')
          if (track?.dataset.wuiPresence) throw new Error('collapse did not settle closed')
        })
    )
    expectConsistentSurface(false)
  })
})
