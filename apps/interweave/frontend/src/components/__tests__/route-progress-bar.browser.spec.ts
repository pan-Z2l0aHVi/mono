import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiProgress, WebUiTheme } from '@greypan/web-ui'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick, ref } from 'vue'

import RouteProgressBar from '../RouteProgressBar.vue'

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  document.documentElement.style.removeProperty('--wui-color-page')
  document.documentElement.style.removeProperty('--wui-scrollbar-handle')
})

describe('RouteProgressBar 轨道色跟随页面背景 token', () => {
  it('浅色与深色模式下 .wui-progress-track 计算背景色与同作用域页面底色一致', async () => {
    const appearance = ref<'light' | 'dark'>('light')
    const host = document.createElement('div')
    document.body.append(host)

    const app = createApp({
      render: () =>
        h('web-ui-theme', { appearance: appearance.value, 'no-reveal': true }, [
          h('div', { 'data-page-surface': '', class: 'bg-(--wui-color-page)' }, [h(RouteProgressBar)])
        ])
    })
    app.mount(host)
    cleanups.push(() => {
      app.unmount()
      host.remove()
    })

    await nextTick()

    const theme = host.querySelector<WebUiTheme>('web-ui-theme')!
    const pageSurface = host.querySelector<HTMLElement>('[data-page-surface]')!
    const progress = host.querySelector<WebUiProgress>('web-ui-progress')!
    await theme.updateComplete
    await progress.updateComplete

    const readTrackColor = () => {
      const track = progress.shadowRoot?.querySelector<HTMLElement>('.wui-progress-track')
      if (!track) throw new Error('progress track not rendered')
      return getComputedStyle(track).backgroundColor
    }

    let lightTrackColor = ''
    await vi.waitFor(() => {
      expect(theme.resolvedAppearance).toBe('light')
      const pageColor = getComputedStyle(pageSurface).backgroundColor
      const trackColor = readTrackColor()
      expect(trackColor).toBe(pageColor)
      lightTrackColor = trackColor
    })

    appearance.value = 'dark'
    await nextTick()
    await theme.updateComplete

    let darkTrackColor = ''
    await vi.waitFor(() => {
      expect(theme.resolvedAppearance).toBe('dark')
      const pageColor = getComputedStyle(pageSurface).backgroundColor
      const trackColor = readTrackColor()
      expect(trackColor).toBe(pageColor)
      darkTrackColor = trackColor
    })

    expect(darkTrackColor).not.toBe(lightTrackColor)
  })
})
