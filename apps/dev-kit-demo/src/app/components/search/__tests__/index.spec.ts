import type { WebUiInput } from '@greypan/web-ui'
// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter, type RouteRecordRaw } from 'vue-router'
import { routes } from 'vue-router/auto-routes'

import Search from '../index.vue'

async function mountOpenSearch(extraRoutes: RouteRecordRaw[] = []) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [...routes, ...extraRoutes]
  })
  await router.push('/home')
  await router.isReady()

  const controls = document.createElement('div')
  document.body.append(controls)
  const wrapper = mount(Search, {
    attachTo: controls,
    props: { open: true, controls },
    global: { plugins: [router] }
  })
  return { wrapper, root: wrapper.element as HTMLElement }
}

async function typeQuery(root: HTMLElement, value: string) {
  const input = root.querySelector<WebUiInput>('web-ui-input')!
  Object.defineProperty(input, 'value', { value, writable: true, configurable: true })
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}

describe('dev-kit-demo 全局搜索', () => {
  let unmountCurrent: (() => void) | undefined

  afterEach(() => {
    unmountCurrent?.()
    unmountCurrent = undefined
    document.body.replaceChildren()
  })

  it('同名结果按包名分组展示，并高亮命中的文字片段 (#733)', async () => {
    const { wrapper, root } = await mountOpenSearch([
      {
        path: '/browser-kit/shortcut',
        component: { template: '<div />' },
        meta: { nav: { section: 'browser-kit', order: 80, label: 'shortcut' }, search: {} }
      }
    ])
    unmountCurrent = () => wrapper.unmount()
    await typeQuery(root, 'short')

    const links = [...root.querySelectorAll<HTMLAnchorElement>('a[data-search-link]')]
    expect(links.map(link => new URL(link.href, window.location.origin).pathname)).toEqual([
      '/js-kit/shortcut',
      '/browser-kit/shortcut'
    ])

    for (const link of links) {
      expect(link.querySelector('[data-search-label]')?.textContent).toBe('shortcut')
      const highlights = [...link.querySelectorAll('mark[data-search-highlight]')]
      expect(highlights.map(mark => mark.textContent)).toEqual(['short'])
    }
    expect(links.map(link => link.querySelector('[data-search-group]')?.textContent?.trim())).toEqual([
      '@greypan/js-kit',
      '@greypan/browser-kit'
    ])
  })

  it('唯一名称不额外展示分组行', async () => {
    const { wrapper, root } = await mountOpenSearch()
    unmountCurrent = () => wrapper.unmount()
    await typeQuery(root, 'storage')

    const links = [...root.querySelectorAll<HTMLAnchorElement>('a[data-search-link]')]
    expect(links).toHaveLength(1)
    expect(links[0].querySelector('[data-search-group]')).toBeNull()
  })
})
