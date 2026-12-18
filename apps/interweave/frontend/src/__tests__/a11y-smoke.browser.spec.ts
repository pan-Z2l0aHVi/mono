import '@/assets/global.css'
import '@greypan/web-ui'

import { assertNoA11yViolations, flushWebComponents } from '@greypan/monorepo-kit/a11y'
import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { createApp, defineComponent, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import AppLayout from '@/app/components/app-layout/index.vue'
import GalleryCard from '@/pages/gallery/-components/gallery-masonry/components/gallery-card/index.vue'
import type { ResourceView } from '@/stores/library'

import type { ResourceKind } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'

const defaultViewport = { width: window.innerWidth, height: window.innerHeight }
const mountedCleanup: Array<() => void> = []

afterEach(async () => {
  while (mountedCleanup.length > 0) {
    mountedCleanup.pop()?.()
  }
  await page.viewport(defaultViewport.width, defaultViewport.height)
})

const DummyContentPage = defineComponent({
  render: () =>
    h('div', { class: 'p-4' }, [
      h('h1', { class: 'text-base font-semibold' }, '资源库'),
      h('button', { type: 'button' }, '新增资源')
    ])
})

describe('Interweave a11y smoke (axe-core)', () => {
  it('AppLayout 页面级外壳通过 axe-core 检查且仅存在单层 main 地标', async () => {
    await page.viewport(1280, 800)
    const host = document.createElement('div')
    host.id = 'app'
    document.body.append(host)

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', redirect: '/library' },
        { path: '/library', component: DummyContentPage },
        { path: '/gallery', component: DummyContentPage },
        { path: '/map', component: DummyContentPage }
      ]
    })
    await router.push('/library')
    await router.isReady()

    const app = createApp({
      render: () => h('web-ui-theme', { appearance: 'light' }, [h(AppLayout)])
    })
    app.use(createPinia())
    app.use(router)
    app.mount(host)
    mountedCleanup.push(() => {
      app.unmount()
      host.remove()
    })

    await nextTick()
    await flushWebComponents(host)

    // 不应出现嵌套 main 地标
    const nestedMains = host.querySelectorAll('main main')
    expect(nestedMains.length).toBe(0)

    await assertNoA11yViolations(host, {
      profile: 'page'
    })
  })

  it('GalleryCard 音频卡片（含触发按钮、播放按钮与滑块进度条）无 nested-interactive 或 ARIA 违规', async () => {
    await page.viewport(1280, 800)
    const host = document.createElement('div')
    document.body.append(host)

    const audioResource = fromPartial<ResourceView>({
      id: 'res-audio-a11y',
      title: '雨夜白噪音',
      note: '',
      kind: 'audio' as ResourceKind,
      available: true,
      preferred: {
        id: 'src-audio-a11y',
        type: 'file',
        location: '/tmp/rain.mp3',
        available: true,
        isPreferred: true,
        mediaUrl: 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=',
        thumbnailUrl: '',
        durationMs: 95_000,
        width: 0,
        height: 0
      },
      tags: []
    })

    const app = createApp({
      render: () =>
        h('web-ui-theme', { appearance: 'light' }, [
          h('div', { style: 'width: 320px; padding: 16px;' }, [
            h(GalleryCard, {
              resource: audioResource,
              cardSize: 'medium',
              selectionMode: false,
              checked: false,
              hoverVideoActive: false,
              audioActive: true,
              audioPlaying: true,
              audioProgress: 0.35,
              audioCurrentTimeMs: 33_250
            })
          ])
        ])
    })
    app.mount(host)
    mountedCleanup.push(() => {
      app.unmount()
      host.remove()
    })

    await nextTick()
    await flushWebComponents(host)

    const trigger = host.querySelector<HTMLButtonElement>('[data-gallery-card-trigger]')
    const slider = host.querySelector<HTMLElement>('[data-audio-progress-bar]')
    expect(trigger).toBeTruthy()
    expect(slider?.getAttribute('role')).toBe('slider')

    await assertNoA11yViolations(host, {
      profile: 'component'
    })
  })
})
