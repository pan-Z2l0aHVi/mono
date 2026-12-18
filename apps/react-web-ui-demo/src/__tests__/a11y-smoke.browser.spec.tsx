import '@/assets/global.css'

import { assertNoA11yViolations, flushWebComponents } from '@greypan/monorepo-kit/a11y'
import type { WebUiTheme } from '@greypan/web-ui'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { cleanup, render, waitFor } from '@testing-library/react'
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { Root } from '@/app/components/root'
import { loadShellLocale, LocaleProvider } from '@/i18n/locale'
import { resetUiStore } from '@/stores/ui'

afterEach(() => {
  cleanup()
  resetUiStore()
  localStorage.clear()
  document.body.replaceChildren()
})

describe('react-web-ui-demo 无障碍与动效变体冒烟（浏览器）', () => {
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

  it('应用外壳页面级 axe-core 扫描零违规', async () => {
    await loadShellLocale('en')
    const rootRoute = createRootRoute({ component: Root })
    const homeRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => (
        <section>
          <h1>Web UI React Demo</h1>
          <p>Overview content</p>
        </section>
      )
    })
    const router = createRouter({
      routeTree: rootRoute.addChildren([homeRoute]),
      history: createMemoryHistory({ initialEntries: ['/'] })
    })

    const { container } = render(
      <LocaleProvider>
        <RouterProvider router={router} />
      </LocaleProvider>
    )
    await act(async () => {
      await router.load()
    })
    await waitFor(() => expect(container.querySelector('h1')).not.toBeNull())
    const theme = container.querySelector<WebUiTheme>('web-ui-theme')
    if (theme) theme.motion = 'reduced'
    await flushWebComponents(container)

    await assertNoA11yViolations(container, { profile: 'page' })
  })
})
