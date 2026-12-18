import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vite-plus/test'
import { createMemoryHistory, createRouter } from 'vue-router'
import { routes } from 'vue-router/auto-routes'

import { installRouteGuards } from '../guards'
import { routeProgress } from '../progress'

describe('file-based 路由非叶子目录契约与重定向', () => {
  it('src/pages 下除 [...all] 外的每个路由目录都提供 index.vue，避免访问非叶子路径落入 404', () => {
    const pagesDir = path.resolve(import.meta.dirname, '../../pages')
    const missing: string[] = []

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        if (entry.name.startsWith('[...') || entry.name.startsWith('-') || entry.name === '__tests__') continue
        const full = path.join(dir, entry.name)
        if (!fs.existsSync(path.join(full, 'index.vue'))) {
          missing.push(path.relative(pagesDir, full))
        }
        walk(full)
      }
    }

    expect(fs.existsSync(path.join(pagesDir, 'index.vue')), '缺少根路由 pages/index.vue').toBe(true)
    walk(pagesDir)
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
      history: createMemoryHistory(),
      routes
    })
    installRouteGuards(router, routeProgress)

    await router.push(from)
    await router.isReady()
    expect(router.currentRoute.value.fullPath).toBe(expected)
  })

  it.each(['/components', '/components/'])('访问 %s 直接渲染组件总览页而不重定向', async from => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes
    })
    installRouteGuards(router, routeProgress)

    await router.push(from)
    await router.isReady()
    expect(router.currentRoute.value.fullPath).toBe(from)
    expect(router.currentRoute.value.meta.title).toBe('Components')
  })
})
