import '@/assets/global.css'
import 'virtual:mdm-theme.css'

import { setViewport } from '@greypan/doc-demo-kit/testing/viewport'
import { cleanup, render, waitFor } from '@testing-library/react'
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import ExampleDoc from '@/components/example-doc'
import { ensureExampleDocs, loadShellLocale, LocaleProvider } from '@/i18n/locale'

/*
 * 代码卡的两条布局回归，读回的都是真实渲染结果。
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

async function mountExampleDoc(component: string) {
  await loadShellLocale('zh-CN')
  // 与 Vue 同名 spec 一致：先等文档与可执行 codeblock 装载落定再 render。render 后再用默认 1s
  // waitFor 赌动态装载，会在 CI 并发或加压下假红（grid-columns spec 记录过同一成因）。
  await ensureExampleDocs([component])
  render(
    <LocaleProvider>
      <ExampleDoc component={component} />
    </LocaleProvider>
  )
  // 预览区出现即表示文档与可运行示例都已落定。
  await waitFor(() => {
    if (!document.querySelector(`[data-example-doc="${component}"] [data-codeblock-preview]`)) {
      throw new Error('example doc not mounted')
    }
  })
  await act(async () => {
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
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
  afterEach(async () => {
    cleanup()
    window.scrollTo(0, 0)
    await setViewport(1280, VIEWPORT_HEIGHT)
  })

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
    await act(async () => {
      toggle.click()
    })

    // 溢出只在两件事之后出现：OverlayScrollbars 接管（接管前宿主自己是滚动容器，min-content 贡献为 0），
    // 以及折叠区落稳态。两件都按结果等，等到再量代码块盒子是否越过卡片。
    await waitFor(() => {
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
    await waitFor(() => {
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
})
