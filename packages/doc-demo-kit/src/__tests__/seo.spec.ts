// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { createInitialStaticDescriptionGuard, resolveWebUiRouteSeoDescription, syncDocumentSeoMeta } from '../seo'

describe('syncDocumentSeoMeta', () => {
  afterEach(() => {
    document.head.innerHTML = ''
  })

  it('creates missing description, og, and twitter meta tags', () => {
    const result = syncDocumentSeoMeta({
      title: 'Button · Web UI (React)',
      description: 'Interactive Button component docs.'
    })

    expect(result).toEqual({
      title: 'Button · Web UI (React)',
      description: 'Interactive Button component docs.',
      preservedExistingDescription: false
    })
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(
      'Interactive Button component docs.'
    )
    expect(document.head.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(
      'Button · Web UI (React)'
    )
    expect(document.head.querySelector('meta[property="og:description"]')?.getAttribute('content')).toBe(
      'Interactive Button component docs.'
    )
    expect(document.head.querySelector('meta[name="twitter:title"]')?.getAttribute('content')).toBe(
      'Button · Web UI (React)'
    )
    expect(document.head.querySelector('meta[name="twitter:description"]')?.getAttribute('content')).toBe(
      'Interactive Button component docs.'
    )
  })

  it('updates existing static tags in place and deduplicates repeated tags', () => {
    document.head.innerHTML = [
      '<meta name="description" content="旧静态描述" />',
      '<meta name="description" content="重复旧描述" />',
      '<meta property="og:title" content="旧标题" />',
      '<meta property="og:description" content="旧 OG 描述" />',
      '<meta name="twitter:title" content="旧 Twitter 标题" />',
      '<meta name="twitter:description" content="旧 Twitter 描述" />'
    ].join('')

    syncDocumentSeoMeta({
      title: 'Home · Web UI (Vue)',
      description: 'English home description.'
    })
    syncDocumentSeoMeta({
      title: '首页 · Web UI (Vue)',
      description: '中文首页描述。'
    })

    expect(document.head.querySelectorAll('meta[name="description"]')).toHaveLength(1)
    expect(document.head.querySelectorAll('meta[property="og:title"]')).toHaveLength(1)
    expect(document.head.querySelectorAll('meta[property="og:description"]')).toHaveLength(1)
    expect(document.head.querySelectorAll('meta[name="twitter:title"]')).toHaveLength(1)
    expect(document.head.querySelectorAll('meta[name="twitter:description"]')).toHaveLength(1)
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe('中文首页描述。')
    expect(document.head.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(
      '首页 · Web UI (Vue)'
    )
    expect(document.head.querySelector('meta[property="og:description"]')?.getAttribute('content')).toBe(
      '中文首页描述。'
    )
  })

  it('preserves existing static description on initial zh-CN landing and mirrors it to og/twitter', () => {
    document.head.innerHTML = '<meta name="description" content="构建期精准路由级中文描述" />'

    const result = syncDocumentSeoMeta({
      title: 'Button · Web UI (React)',
      description: '运行时兜底描述',
      preserveExistingDescription: true
    })

    expect(result.preservedExistingDescription).toBe(true)
    expect(result.description).toBe('构建期精准路由级中文描述')
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(
      '构建期精准路由级中文描述'
    )
    expect(document.head.querySelector('meta[property="og:description"]')?.getAttribute('content')).toBe(
      '构建期精准路由级中文描述'
    )
    expect(document.head.querySelector('meta[name="twitter:description"]')?.getAttribute('content')).toBe(
      '构建期精准路由级中文描述'
    )
  })
})

describe('createInitialStaticDescriptionGuard', () => {
  it('preserves only on initial default-locale route and disables after locale or route change', () => {
    const guard = createInitialStaticDescriptionGuard('zh-CN')
    expect(guard.shouldPreserve('zh-CN', '/components/button/')).toBe(true)
    expect(guard.shouldPreserve('zh-CN', '/components/button')).toBe(true)
    expect(guard.shouldPreserve('en', '/components/button')).toBe(false)
    expect(guard.shouldPreserve('zh-CN', '/components/button')).toBe(false)

    const navGuard = createInitialStaticDescriptionGuard('zh-CN')
    expect(navGuard.shouldPreserve('zh-CN', '/home')).toBe(true)
    expect(navGuard.shouldPreserve('zh-CN', '/components/button')).toBe(false)
    expect(navGuard.shouldPreserve('zh-CN', '/home')).toBe(false)
  })

  it('permanently locks out when landing on an unknown route even if route state later resolves on the same path', () => {
    const unknownGuard = createInitialStaticDescriptionGuard('zh-CN')
    expect(unknownGuard.shouldPreserve('zh-CN', '/does-not-exist', false)).toBe(false)
    expect(unknownGuard.shouldPreserve('zh-CN', '/does-not-exist', true)).toBe(false)
    expect(unknownGuard.shouldPreserve('zh-CN', '/home', true)).toBe(false)
  })
})

describe('resolveWebUiRouteSeoDescription', () => {
  it('returns localized route-specific descriptions for shell, component, and subdoc routes', () => {
    const enHome = resolveWebUiRouteSeoDescription({ framework: 'React 19', locale: 'en', pathname: '/home' })
    const zhHome = resolveWebUiRouteSeoDescription({ framework: 'React 19', locale: 'zh-CN', pathname: '/home' })
    expect(enHome).toBe('Web UI component library demo built with React 19 — every component at a glance.')
    expect(enHome).not.toMatch(/[\u4e00-\u9fff]/)
    expect(zhHome).toContain('React 19')
    expect(zhHome).toMatch(/[\u4e00-\u9fff]/)
    expect(zhHome).toBe('基于 React 19 开发的 Web UI 组件库演示文档，组件一览无余。')

    const enButton = resolveWebUiRouteSeoDescription({
      framework: 'Vue 3',
      locale: 'en',
      pathname: '/components/button',
      componentSlug: 'button'
    })
    expect(enButton).toContain('Button')
    expect(enButton).toContain('Vue 3')
    expect(enButton).not.toMatch(/[\u4e00-\u9fff]/)

    const enSubdoc = resolveWebUiRouteSeoDescription({
      framework: 'React 19',
      locale: 'en',
      pathname: '/components/button/button-group',
      componentSlug: 'button',
      subdocSlug: 'button-group'
    })
    expect(enSubdoc).toContain('ButtonGroup')
    expect(enSubdoc).not.toMatch(/[\u4e00-\u9fff]/)
  })
})
