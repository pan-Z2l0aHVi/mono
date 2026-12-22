import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiButton, WebUiDropdown, WebUiTooltip } from '@greypan/web-ui'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref } from 'vue'

import { query } from '@/__tests__/test-utils'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import PreviewDrawer from '../index.vue'

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function imageSource(overrides: Partial<ResourceSourceView> = {}): ResourceSourceView {
  return {
    id: 'source-1',
    type: 'file',
    location: '/tmp/a.png',
    available: true,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: PIXEL,
    thumbnailUrl: null,
    metadata: null,
    ...overrides
  }
}

function imageResource(): ResourceView {
  const preferred = imageSource()
  return {
    id: 'resource-1',
    title: '预览目标',
    note: '',
    createdAt: 0,
    updatedAt: 0,
    sources: [preferred],
    preferred,
    tags: [],
    tagNames: [],
    available: true,
    kind: ResourceKind.ResourceKindImage,
    sizeBytes: 2048
  }
}

const hosts: HTMLElement[] = []
const apps: { unmount: () => void }[] = []

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  for (const host of hosts.splice(0)) host.remove()
})

async function mountOpenDrawer(options: { mobile?: boolean; resource?: ResourceView } = {}) {
  const host = document.createElement('div')
  document.body.append(host)
  hosts.push(host)
  const open = ref(true)
  const app = createApp({
    setup() {
      return () =>
        h(PreviewDrawer, {
          open: open.value,
          resource: options.resource ?? imageResource(),
          mobile: options.mobile ?? false,
          openExternal: async () => {},
          'onUpdate:open': (value: boolean) => {
            open.value = value
          }
        })
    }
  })
  apps.push(app)
  app.mount(host)
  await nextTick()
  const drawer = host.querySelector('web-ui-drawer')!
  const dialog = () => query<HTMLDialogElement>(drawer.shadowRoot, 'dialog')
  await vi.waitFor(() => expect(dialog().open).toBe(true))
  if (!options.resource) {
    await vi.waitFor(() => {
      if (!host.querySelector('[data-preview-controls]')) throw new Error('preview controls not ready')
    })
  }
  return { host, dialog, open }
}

describe('图像预览抽屉的控制组', () => {
  it('点击放大按钮后抽屉保持打开，且图像被放大', async () => {
    const { host, dialog, open } = await mountOpenDrawer()
    const zoomIn = host.querySelector<WebUiButton>('web-ui-button[aria-label="放大"]')
    expect(zoomIn).not.toBeNull()

    await userEvent.click(zoomIn!)
    await nextTick()

    expect(open.value).toBe(true)
    expect(dialog().open).toBe(true)
    const reset = host.querySelector<WebUiButton>('web-ui-button[aria-label="复原"]')
    expect(reset?.hasAttribute('disabled')).toBe(false)
  })

  it('点击旋转按钮后抽屉保持打开', async () => {
    const { host, dialog, open } = await mountOpenDrawer()
    const rotate = host.querySelector<WebUiButton>('web-ui-button[aria-label="顺时针旋转"]')
    expect(rotate).not.toBeNull()

    await userEvent.click(rotate!)
    await nextTick()

    expect(open.value).toBe(true)
    expect(dialog().open).toBe(true)
  })

  /*
   * 回归：控制组按钮的 tooltip 是 drawer 的 slot 内容，而 web-ui 的 `open-change`
   * 契约是 bubbles + composed。tooltip 收起时派发的 open-change(false) 会冒泡经过
   * drawer 宿主，被当成「关闭抽屉」的请求——表现就是点一下按钮、鼠标移开后抽屉自己关掉。
   * 消费端必须按 event.target === currentTarget 只认 drawer 自己那份。
   */
  it('tooltip 收起时冒泡的 open-change 不会关闭抽屉', async () => {
    const { host, dialog, open } = await mountOpenDrawer()
    const zoomIn = host.querySelector<WebUiButton>('web-ui-button[aria-label="放大"]')
    const tooltip = [...host.querySelectorAll<WebUiTooltip>('web-ui-tooltip')].find(element =>
      element.querySelector('web-ui-button[aria-label="放大"]')
    )
    if (!zoomIn) throw new Error('缺少放大按钮')
    if (!tooltip) throw new Error('缺少放大按钮的 tooltip')

    await userEvent.hover(zoomIn)
    await vi.waitFor(() => expect(tooltip.open).toBe(true))

    await userEvent.hover(dialog())
    await vi.waitFor(() => expect(tooltip.open).toBe(false))

    await nextTick()
    expect(open.value).toBe(true)
    expect(dialog().open).toBe(true)
  })

  /*
   * 移动端是底部抽屉，控制组要水平居中贴底（桌面仍是右下角）。
   */
  it('移动端模式控制组在舞台内水平居中', async () => {
    const { host } = await mountOpenDrawer({ mobile: true })
    const controls = host.querySelector<HTMLElement>('[data-preview-controls]')
    if (!controls) throw new Error('缺少图像控制组')
    const stage = controls.parentElement
    if (!stage) throw new Error('缺少舞台容器')

    const box = controls.getBoundingClientRect()
    const area = stage.getBoundingClientRect()
    expect(Math.abs((box.left + box.right) / 2 - (area.left + area.right) / 2)).toBeLessThan(1.5)
    expect(Math.abs(box.left - area.left - (area.right - box.right))).toBeLessThan(1.5)
  })

  it('视频预览禁用原生全屏（controlsList 包含 nodownload 与 nofullscreen）', async () => {
    const preferred = imageSource({
      id: 'source-video',
      location: '/tmp/sample.mp4',
      mediaUrl: 'data:video/mp4;base64,'
    })
    const videoRes: ResourceView = {
      id: 'resource-video',
      title: '视频目标',
      note: '',
      createdAt: 0,
      updatedAt: 0,
      sources: [preferred],
      preferred,
      tags: [],
      tagNames: [],
      available: true,
      kind: ResourceKind.ResourceKindVideo,
      sizeBytes: 4096
    }
    const { host } = await mountOpenDrawer({ resource: videoRes })
    const video = await vi.waitFor(() => {
      const el = host.querySelector<HTMLVideoElement>('video')
      expect(el).not.toBeNull()
      return el!
    })
    expect(video.getAttribute('controlslist')).toBe('nodownload nofullscreen')
    const controlsList = (video as HTMLVideoElement & { controlsList?: DOMTokenList }).controlsList
    expect(controlsList?.contains('nofullscreen')).toBe(true)
  })
})

function createSilentWavUrl(durationSeconds = 20, sampleRate = 8000): string {
  const numSamples = durationSeconds * sampleRate
  const buffer = new ArrayBuffer(44 + numSamples)
  const view = new DataView(buffer)
  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i))
  }
  writeString(0, 'RIFF')
  view.setUint32(4, 36 + numSamples, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate, true)
  view.setUint16(32, 1, true)
  view.setUint16(34, 8, true)
  writeString(36, 'data')
  view.setUint32(40, numSamples, true)
  new Uint8Array(buffer, 44).fill(128)
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }))
}

describe('媒体预览抽屉的焦点态、快捷键与视频画幅贴合', () => {
  it('原生媒体元素聚焦时，Space / ArrowRight / ArrowUp 只触发一次，不与 Chromium 原生控件双重触发', async () => {
    const wavUrl = createSilentWavUrl(20)
    try {
      const preferred = imageSource({
        id: 'source-audio',
        location: '/tmp/sample.wav',
        mediaUrl: wavUrl
      })
      const audioRes: ResourceView = {
        id: 'resource-audio',
        title: '音频目标',
        note: '',
        createdAt: 0,
        updatedAt: 0,
        sources: [preferred],
        preferred,
        tags: [],
        tagNames: [],
        available: true,
        kind: ResourceKind.ResourceKindAudio,
        sizeBytes: 16000
      }
      const { host } = await mountOpenDrawer({ resource: audioRes })
      const audio = await vi.waitFor(() => {
        const el = host.querySelector<HTMLAudioElement>('audio')
        expect(el).not.toBeNull()
        expect(el!.readyState).toBeGreaterThanOrEqual(2)
        return el!
      })

      // 显式将焦点移入原生 <audio controls> 本身，复现 Chromium 原生 MediaControlsImpl 冲突路径
      audio.pause()
      audio.currentTime = 5
      audio.volume = 0.5
      audio.focus()
      expect(document.activeElement).toBe(audio)

      await userEvent.keyboard(' ')
      await vi.waitFor(() => expect(audio.paused).toBe(false))

      await userEvent.keyboard(' ')
      await vi.waitFor(() => expect(audio.paused).toBe(true))

      const beforeSeek = audio.currentTime
      await userEvent.keyboard('{ArrowRight}')
      expect(audio.currentTime - beforeSeek).toBeCloseTo(5, 1)

      await userEvent.keyboard('{ArrowUp}')
      expect(audio.volume).toBeCloseTo(0.55, 2)
    } finally {
      URL.revokeObjectURL(wavUrl)
    }
  })

  it('画幅受纵轴约束时，视频外框与内发光焦点层严格贴合视频真实比例而不出现黑边分离', async () => {
    const preferred = imageSource({
      id: 'source-video-ar',
      location: '/tmp/square.mp4',
      mediaUrl: 'data:video/mp4;base64,'
    })
    const videoRes: ResourceView = {
      id: 'resource-video-ar',
      title: '方形视频',
      note: '',
      createdAt: 0,
      updatedAt: 0,
      sources: [preferred],
      preferred,
      tags: [],
      tagNames: [],
      available: true,
      kind: ResourceKind.ResourceKindVideo,
      sizeBytes: 4096
    }
    const { host } = await mountOpenDrawer({ resource: videoRes, mobile: true })
    const video = await vi.waitFor(() => {
      const el = host.querySelector<HTMLVideoElement>('video')
      expect(el).not.toBeNull()
      return el!
    })
    const box = host.querySelector<HTMLElement>('[data-video-focus-box]')!
    const stage = host.querySelector<HTMLElement>('[data-media-focus-stage="video"]')!

    Object.defineProperty(video, 'videoWidth', { value: 600, configurable: true })
    Object.defineProperty(video, 'videoHeight', { value: 800, configurable: true })
    video.dispatchEvent(new Event('loadedmetadata'))
    video.dispatchEvent(new Event('loadeddata'))
    await nextTick()

    const boxRect = box.getBoundingClientRect()
    const videoRect = video.getBoundingClientRect()
    const stageRect = stage.getBoundingClientRect()

    expect(boxRect.width).toBeGreaterThan(0)
    expect(boxRect.height).toBeGreaterThan(0)
    expect(Math.abs(boxRect.width - videoRect.width)).toBeLessThan(1)
    expect(Math.abs(boxRect.height - videoRect.height)).toBeLessThan(1)
    expect(boxRect.width / boxRect.height).toBeCloseTo(600 / 800, 2)
    expect(boxRect.width).toBeLessThanOrEqual(stageRect.width + 1)
    expect(boxRect.height).toBeLessThanOrEqual(stageRect.height + 1)
  })

  it('Space 键打开预览抽屉时焦点落到预览舞台容器，松开 Space 不会误展开更多操作下拉', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    hosts.push(host)
    const open = ref(false)
    const onKeydown = (event: KeyboardEvent) => {
      if (event.code === 'Space' && !open.value) {
        event.preventDefault()
        open.value = true
      }
    }
    window.addEventListener('keydown', onKeydown)
    const app = createApp({
      setup() {
        return () =>
          h(PreviewDrawer, {
            open: open.value,
            resource: imageResource(),
            mobile: false,
            openExternal: async () => {},
            'onUpdate:open': (value: boolean) => {
              open.value = value
            }
          })
      }
    })
    apps.push(app)
    app.mount(host)
    await nextTick()

    try {
      await userEvent.keyboard(' ')
      await vi.waitFor(() => {
        const stage = host.querySelector<HTMLElement>('[tabindex="-1"][autofocus]')
        expect(stage).not.toBeNull()
        expect(document.activeElement).toBe(stage)
      })
      const dropdown = host.querySelector<WebUiDropdown>('web-ui-dropdown')
      expect(dropdown?.open ?? false).toBe(false)
    } finally {
      window.removeEventListener('keydown', onKeydown)
    }
  })
})
