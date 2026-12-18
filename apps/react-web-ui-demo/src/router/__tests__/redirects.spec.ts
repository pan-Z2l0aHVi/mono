import fs from 'node:fs'
import path from 'node:path'

import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { LocaleProvider } from '@/i18n/locale'
import { routeTree } from '@/routeTree.gen.ts'

describe('file-based 路由非叶子目录契约与重定向', () => {
  it('src/pages 下每个路由目录都提供 index.tsx，避免访问非叶子路径落入 404', () => {
    const routesDir = path.resolve(import.meta.dirname, '../../pages')
    const missing: string[] = []

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        if (entry.name.startsWith('-') || entry.name === '__tests__') continue
        const full = path.join(dir, entry.name)
        if (!fs.existsSync(path.join(full, 'index.tsx'))) {
          missing.push(path.relative(routesDir, full))
        }
        walk(full)
      }
    }

    expect(fs.existsSync(path.join(routesDir, 'index.tsx')), '缺少根路由 pages/index.tsx').toBe(true)
    walk(routesDir)
    expect(missing).toEqual([])
  })

  it.each([
    ['/', '/home'],
    ['/components/button-group', '/components/button/button-group'],
    ['/components/checkbox-group', '/components/checkbox/checkbox-group'],
    ['/components/radio-group', '/components/radio/radio-group'],
    ['/components/segmented-trigger', '/components/segmented/segmented-trigger'],
    ['/components/option', '/components/select/option'],
    ['/components/dropdown-item', '/components/dropdown/dropdown-item'],
    ['/components/dropdown-divider', '/components/dropdown/dropdown-divider'],
    ['/components/dropdown-header', '/components/dropdown/dropdown-header']
  ])('访问非叶子或旧子组件路径 %s 自动重定向到 %s', async (from, expected) => {
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: [from] })
    })

    await router.load()
    expect(router.state.location.pathname).toBe(expected)
  })

  afterEach(() => {
    cleanup()
  })

  it('合法嵌套子路由可正常匹配，非法父子组合命中 notFound', async () => {
    const validRouter = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ['/components/autocomplete/option'] })
    })
    await validRouter.load()
    const subMatch = validRouter.state.matches.find(m => m.routeId === '/components/$component/$subdoc/')
    expect(subMatch?.context).toMatchObject({ subdoc: { slug: 'option', parentSlug: 'autocomplete' } })

    const invalidRouter = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ['/components/button/option'] })
    })
    await invalidRouter.load()
    const invalidSubMatch = invalidRouter.state.matches.find(m => m.routeId === '/components/$component/$subdoc/')
    expect(invalidSubMatch?.context).not.toHaveProperty('subdoc')
    render(createElement(LocaleProvider, null, createElement(RouterProvider, { router: invalidRouter })))
    expect(await screen.findByText('404')).toBeTruthy()
  })

  it.each(['/components', '/components/'])('访问 %s 直接渲染组件总览页而不重定向', async from => {
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: [from] })
    })
    await router.load()
    expect(router.state.location.pathname).toBe(from)
    expect(router.state.matches.some(m => m.routeId === '/components/')).toBe(true)
  })
})
