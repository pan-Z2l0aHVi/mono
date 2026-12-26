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
  const gettingStartedRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/getting-started',
    component: () => <div data-testid="getting-started-target" />
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([homeRoute, componentsRoute, gettingStartedRoute]),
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

  it('切换语种后分组、能力项、Agent Skill 入口与卡片描述一起更新，且按钮分别跳转至 /getting-started 与 /components', async () => {
    localStorage.setItem('locale', 'zh-CN')
    await loadShellLocale('zh-CN')
    const router = renderHome()

    expect(await screen.findByText('变体、尺寸、图标、加载状态')).toBeTruthy()
    expect(screen.getByText('跨框架一致')).toBeTruthy()
    expect(screen.getByText('核心基础')).toBeTruthy()
    expect(screen.getByText('浏览组件')).toBeTruthy()
    expect(screen.getByTestId('home-agent-skill')).toBeTruthy()
    expect(screen.getByText('查看使用指南')).toBeTruthy()
    expect(
      screen.getByText('为 AI 编程助手提供 @greypan/web-ui 技术契约、Elevated Grouped 审美基线与浮层配方。')
    ).toBeTruthy()

    const grid = screen.getByTestId('home-quick-links-grid')
    expect(new Set([...grid.querySelectorAll('a')].map(a => a.getAttribute('href'))).size).toBe(16)

    await act(async () => {
      await loadShellLocale('en')
    })

    await waitFor(() => {
      expect(screen.getByText('Variants, sizes, icons, loading states')).toBeTruthy()
      expect(screen.getByText('Cross-framework')).toBeTruthy()
      expect(screen.getByText('View guide')).toBeTruthy()
      expect(
        screen.getByText(
          'Technical contracts, Elevated Grouped aesthetic baseline, and overlay recipes for AI coding agents using @greypan/web-ui.'
        )
      ).toBeTruthy()
      expect(screen.getByText('View all components')).toBeTruthy()
    })

    const guideBtn = screen.getByText('View guide')
    await act(async () => {
      guideBtn.click()
    })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/getting-started')
    })

    await act(async () => {
      await router.navigate({ to: '/' })
    })
    await waitFor(() => {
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
