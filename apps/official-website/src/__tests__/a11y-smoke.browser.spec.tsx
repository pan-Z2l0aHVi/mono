import '@/assets/global.css'

import { assertNoA11yViolations, flushWebComponents } from '@greypan/monorepo-kit/a11y'
import type { WebUiButton, WebUiCollapse, WebUiTheme } from '@greypan/web-ui'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { cleanup, render, waitFor } from '@testing-library/react'
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'

import { loadSiteLocale, LocaleProvider } from '@/i18n/locale'
import { routeTree } from '@/routeTree.gen.ts'
import { ThemeProvider } from '@/utils/theme'

const PAGE_A11Y_OPTIONS = { profile: 'page', runOptions: { iframes: false } } as const

async function mountRoute(initialEntry: string, locale: 'zh-CN' | 'en' = 'zh-CN') {
  await loadSiteLocale(locale)
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialEntry] })
  })
  await router.load()

  const result = render(
    <LocaleProvider initialLocale={locale}>
      <ThemeProvider>
        <RouterProvider router={router} />
      </ThemeProvider>
    </LocaleProvider>
  )

  await act(async () => {
    await router.load()
  })
  await waitFor(() => expect(result.container.querySelector('h1')).not.toBeNull())

  // 隔离宿主页面测试与兄弟应用 interweave-demo/dist 的构建状态，避免已构建 demo 启动时抢占宿主焦点
  const demoIframe = result.container.querySelector<HTMLIFrameElement>('#demo iframe')
  if (demoIframe) demoIframe.src = 'about:blank'

  const theme = result.container.querySelector<WebUiTheme>('web-ui-theme')
  if (theme) theme.motion = 'reduced'
  await flushWebComponents(document.body)

  return result
}

afterEach(async () => {
  cleanup()
  localStorage.clear()
  document.body.replaceChildren()
  await page.viewport(1280, 900)
})

describe('official-website 无障碍、键盘焦点与视口冒烟（浏览器）', () => {
  it('web-ui-theme[motion="reduced"] 在非 OS reduced-motion 下激活 Tailwind motion-reduce 变体', async () => {
    const theme = document.createElement('web-ui-theme') as WebUiTheme
    theme.motion = 'full'
    const probe = document.createElement('div')
    probe.className = 'transition-transform duration-150 motion-reduce:transition-none'
    theme.append(probe)
    document.body.append(theme)
    await theme.updateComplete

    expect(getComputedStyle(probe).transitionProperty).toContain('transform')

    theme.motion = 'reduced'
    await theme.updateComplete
    expect(getComputedStyle(probe).transitionProperty).toBe('none')
  })

  it('/interweave/ 落地页在默认与切换主题后通过页面级 axe-core 扫描，且桌面与移动视口无横向溢出', async () => {
    await page.viewport(1280, 900)
    const { container } = await mountRoute('/interweave/')

    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    await assertNoA11yViolations(document.body, PAGE_A11Y_OPTIONS)

    const themeBtn = container.querySelector<WebUiButton>('web-ui-button[icon]:not([variant="ghost"])')
    expect(themeBtn).not.toBeNull()
    await userEvent.click(themeBtn!)
    await flushWebComponents(document.body)

    await assertNoA11yViolations(document.body, PAGE_A11Y_OPTIONS)

    await page.viewport(390, 844)
    await flushWebComponents(document.body)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  })

  it('404 页面通过页面级 axe-core 扫描', async () => {
    await page.viewport(1280, 900)
    const { container } = await mountRoute('/unknown-product')
    expect(container.textContent).toContain('404')

    await assertNoA11yViolations(document.body, PAGE_A11Y_OPTIONS)
  })

  it('Header 焦点顺序无双 Tab 停点，主题切换、FAQ 折叠与 LiveDemo 调尺寸条支持键盘操作', async () => {
    await page.viewport(1280, 900)
    const { container } = await mountRoute('/interweave/')

    // 1. 验证 Header 中链接包裹的 web-ui-button[tabindex="-1"] 不产生双 Tab 停点
    const githubLink = container.querySelector<HTMLAnchorElement>('a[aria-label="GitHub"]')!
    const themeBtn = container.querySelector<WebUiButton>('web-ui-button[icon]:not([variant="ghost"])')!
    const langSelect = container.querySelector<HTMLElement>('web-ui-select[icon]')!
    const themeHost = container.querySelector<WebUiTheme>('web-ui-theme')!
    expect(githubLink).not.toBeNull()
    expect(themeBtn).not.toBeNull()
    expect(langSelect).not.toBeNull()

    githubLink.focus()
    expect(document.activeElement).toBe(githubLink)

    await userEvent.tab()
    expect(document.activeElement).toBe(themeBtn)

    // 2. 键盘激活主题切换按钮
    const initialAppearance = themeHost.getAttribute('resolved-appearance')
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => themeHost.getAttribute('resolved-appearance')).not.toBe(initialAppearance)

    // 继续 Tab 应直接进入语言选择器
    await userEvent.tab()
    expect(document.activeElement).toBe(langSelect)

    // 3. FAQ 单开手风琴键盘切换
    const collapses = Array.from(container.querySelectorAll<WebUiCollapse>('#faq web-ui-collapse'))
    expect(collapses.length).toBeGreaterThanOrEqual(2)
    expect(collapses[0]!.open).toBe(true)
    expect(collapses[1]!.open).toBe(false)

    const secondTrigger = collapses[1]!.querySelector<WebUiButton>('web-ui-button')
    if (!secondTrigger) throw new Error('expected second FAQ collapse button')
    secondTrigger.shadowRoot?.querySelector('button')?.focus()
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => collapses[1]!.open).toBe(true)
    expect(collapses[0]!.open).toBe(false)

    await userEvent.keyboard('{Enter}')
    await expect.poll(() => collapses[1]!.open).toBe(false)

    // 3b. FAQ 独立复制链接按钮支持键盘触发、具名无障碍属性且不误触折叠
    const copyBtn = container.querySelector<WebUiButton>('#faq-2 web-ui-button[data-faq-copy-index="2"]')!
    expect(copyBtn).not.toBeNull()
    expect(copyBtn.closest('web-ui-collapse')).toBeNull()
    const innerCopyBtn = copyBtn.shadowRoot?.querySelector('button')
    expect(innerCopyBtn?.getAttribute('aria-label')).toBe('复制第 2 题链接')
    innerCopyBtn?.focus()
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => container.querySelector('#faq [role="status"]')?.textContent ?? '').not.toBe('')
    expect(collapses[1]!.open).toBe(false)

    // 4. LiveDemo 调尺寸条键盘操作（左边缘条按 ArrowRight 向内收缩 + Home 恢复默认）
    const widthSeparator = container.querySelector<HTMLElement>(
      '#demo [role="separator"][aria-orientation="vertical"]'
    )!
    expect(widthSeparator).not.toBeNull()
    widthSeparator.focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect.poll(() => container.textContent).toContain('恢复默认')

    await userEvent.keyboard('{Home}')
    await expect.poll(() => container.textContent).not.toContain('恢复默认')
  })
})
