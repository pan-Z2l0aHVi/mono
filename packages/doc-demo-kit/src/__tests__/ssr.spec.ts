import { fromAny } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vite-plus/test'

import { createCopyFeedback } from '../codeblock'
import {
  createBrowserLocaleDependencies,
  createSearchController,
  createTableScrollBinder,
  observeStickyToolbar,
  openGithubRepo,
  tiltEnabled
} from '../index'

describe('doc-demo-kit SSR / 纯 Node 环境安全', () => {
  it('在无 DOM 的 Node 环境中运行', () => {
    expect(typeof window).toBe('undefined')
    expect(typeof document).toBe('undefined')
  })

  it('tiltEnabled 在无 window 环境下返回 false', () => {
    expect(tiltEnabled()).toBe(false)
    expect(tiltEnabled(true)).toBe(false)
  })

  it('createTableScrollBinder 返回的绑定器在无 HTMLElement 下不抛错', () => {
    const bind = createTableScrollBinder({})

    expect(() => bind(null)).not.toThrow()
    expect(() => bind({})).not.toThrow()
  })

  it('createBrowserLocaleDependencies 四个回调在纯 Node 下安全退化', () => {
    const deps = createBrowserLocaleDependencies({ storageKey: 'ssr-test-locale' })

    expect(deps.readPreference()).toBeNull()
    expect(() => deps.writePreference('en')).not.toThrow()
    expect(deps.languages()).toEqual([])
    expect(() => deps.setDocumentLanguage('en')).not.toThrow()
  })

  it('openGithubRepo 在无 window 环境下提前返回不抛错', () => {
    expect(() => openGithubRepo()).not.toThrow()
  })

  it('observeStickyToolbar 在无 window 环境下返回可安全调用的空清理函数', () => {
    const stop = observeStickyToolbar(fromAny<HTMLElement, unknown>({}), fromAny<HTMLElement, unknown>({}), () => {})

    expect(typeof stop).toBe('function')
    expect(() => stop()).not.toThrow()
  })

  it('createSearchController 在无 DOM / RAF 环境下生命周期调用不抛错', () => {
    const states: boolean[] = []
    const controller = createSearchController({
      items: [{ path: '/components/button', zh: '按钮', en: 'Button', keywords: 'btn' }],
      onOpenChange: open => states.push(open)
    })

    expect(() => controller.openSearch()).not.toThrow()
    expect(() => controller.syncOpen(true)).not.toThrow()
    expect(() => controller.setQuery('btn')).not.toThrow()
    expect(controller.getSnapshot().matches).toHaveLength(1)
    expect(() => controller.syncOpen(false)).not.toThrow()
    expect(() => controller.dispose()).not.toThrow()
    expect(states).toContain(true)
  })

  it('createCopyFeedback 在无 DOM / 剪贴板环境下安全降级为 failed 且不抛错', async () => {
    const feedback = createCopyFeedback({ readText: () => 'const x = 1', idleDelay: 1000 })
    await expect(feedback.copy()).resolves.toBeUndefined()
    expect(feedback.getSnapshot().status).toBe('failed')
    feedback.dispose()
  })
})
