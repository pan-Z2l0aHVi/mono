import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { loadShellLocale } from '@/i18n/locale'
import Home from '@/pages/home/-components/home'

function renderHome() {
  const rootRoute = createRootRoute()
  const homeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: Home
  })
  const componentsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/components',
    component: () => <div data-testid="components-target" />
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([homeRoute, componentsRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] })
  })
  render(<RouterProvider router={router} />)
  return router
}

describe('首页壳文案跟随语种', () => {
  afterEach(() => {
    cleanup()
    localStorage.removeItem('locale')
  })

  it('切换语种后分组、能力项与卡片描述一起更新，且底部按钮跳转至 /components', async () => {
    localStorage.setItem('locale', 'zh-CN')
    await loadShellLocale('zh-CN')
    const router = renderHome()

    expect(await screen.findByText('变体、尺寸、图标、加载状态')).toBeTruthy()
    expect(screen.getByText('跨框架一致')).toBeTruthy()
    expect(screen.getByText('核心基础')).toBeTruthy()
    expect(screen.getByText('浏览组件')).toBeTruthy()

    const grid = screen.getByTestId('home-quick-links-grid')
    expect(new Set([...grid.querySelectorAll('a')].map(a => a.getAttribute('href'))).size).toBe(16)

    await act(async () => {
      await loadShellLocale('en')
    })

    await waitFor(() => {
      expect(screen.getByText('Variants, sizes, icons, loading states')).toBeTruthy()
      expect(screen.getByText('Cross-framework')).toBeTruthy()
      expect(screen.getByText('View all components')).toBeTruthy()
    })

    const allBtn = screen.getByText('View all components')
    await act(async () => {
      allBtn.click()
    })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/components')
    })
  })
})
