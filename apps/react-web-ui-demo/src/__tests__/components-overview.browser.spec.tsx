import '@/assets/global.css'

import { setViewport } from '@greypan/doc-demo-kit/testing/viewport'
import { COMPONENTS_OVERVIEW_ITEMS } from '@greypan/doc-demo-kit/web-ui-catalog'
import type { WebUiCheckbox, WebUiDialog, WebUiRadio, WebUiTheme } from '@greypan/web-ui'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { cleanup, render, waitFor } from '@testing-library/react'
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import { query } from '@/__tests__/test-utils'
import { loadShellLocale, LocaleProvider } from '@/i18n/locale'
import { routeTree } from '@/routeTree.gen'
import { resetUiStore, useUiStore } from '@/stores/ui'

async function mountOverview() {
  localStorage.setItem('locale', 'zh-CN')
  await loadShellLocale('zh-CN')
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ['/components'] })
  })
  await router.load()
  render(
    <LocaleProvider>
      <RouterProvider router={router} />
    </LocaleProvider>
  )
  await waitFor(() => {
    expect(document.querySelector('[data-testid="components-overview"]')).not.toBeNull()
  })
}

function assertNoControlShadowOverflow(container: HTMLElement) {
  const controls = container.querySelectorAll('web-ui-input, web-ui-textarea, web-ui-select, web-ui-autocomplete')
  for (const el of controls) {
    const hostRect = el.getBoundingClientRect()
    const shadow = el.shadowRoot
    if (!shadow) continue
    let maxRight = hostRect.right
    for (const node of shadow.querySelectorAll('*')) {
      const r = node.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        maxRight = Math.max(maxRight, r.right)
      }
    }
    expect(maxRight - hostRect.right).toBeLessThanOrEqual(1)
  }
}

describe('React /components 组件总览浏览器冒烟', () => {
  afterEach(async () => {
    cleanup()
    localStorage.clear()
    await setViewport(1280, 900)
    resetUiStore()
  })

  it('桌面与移动视口下无横向溢出、表单控件无内部溢出、单多选初态正确且核心交互触发器可用', async () => {
    await setViewport(1280, 900)
    await mountOverview()

    const container = query<HTMLElement>(document, '[data-testid="components-overview"]')
    expect(container.querySelectorAll('[data-overview-component]').length).toBe(COMPONENTS_OVERVIEW_ITEMS.length)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    assertNoControlShadowOverflow(container)

    await expect.poll(() => query<WebUiRadio>(container, 'web-ui-radio').checked).toBe(true)
    await expect.poll(() => query<WebUiCheckbox>(container, 'web-ui-checkbox').checked).toBe(true)

    act(() => {
      useUiStore.getState().setAppearance('dark')
    })
    await expect.poll(() => query<WebUiTheme>(document, 'web-ui-theme').appearance).toBe('dark')

    // 在无浮层锁滚动的状态下先校验移动端零横向溢出与控件无内部溢出
    await setViewport(390, 844)
    expect(window.innerWidth).toBe(390)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    assertNoControlShadowOverflow(container)

    await setViewport(1280, 900)
    const dialog = query<WebUiDialog>(container, 'web-ui-dialog')
    const dialogTrigger = query<HTMLElement>(container, '[data-testid="overview-dialog-trigger"]')
    await userEvent.click(dialogTrigger)
    await expect.poll(() => dialog.open).toBe(true)
  })
})
