import '@/assets/global.css'
import '@greypan/web-ui'

import type { WebUiTooltip, WebUiButton } from '@greypan/web-ui'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'
import { createApp, h, nextTick, ref } from 'vue'

import { query } from '@/__tests__/test-utils'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import type { ResourceSourceView, ResourceView } from '../../../stores/library'
import PreviewDrawer from '../PreviewDrawer.vue'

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

function urlResource(): ResourceView {
  const preferred = imageSource({
    id: 'source-url',
    type: 'url',
    location: 'data:text/html,<p>example</p>',
    mediaUrl: null
  })
  return {
    id: 'resource-url',
    title: '网页目标',
    note: '',
    createdAt: 0,
    updatedAt: 0,
    sources: [preferred],
    preferred,
    tags: [],
    tagNames: [],
    available: true,
    kind: ResourceKind.ResourceKindWeb,
    sizeBytes: null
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

  /*
   * 网页预览的外跳入口与图像控制组同一套放置逻辑：桌面贴右下（16px），移动端水平居中贴底。
   */
  it('网页预览外跳按钮：桌面右下、移动端居中', async () => {
    const desktop = await mountOpenDrawer({ resource: urlResource() })
    const desktopControls = desktop.host.querySelector<HTMLElement>('[data-preview-link]')
    const desktopMore = desktop.host.querySelector<HTMLElement>('[data-preview-more]')
    const desktopArea = desktopControls?.parentElement
    if (!desktopControls || !desktopMore || !desktopArea) throw new Error('缺少网页预览控制组')
    const desktopBox = desktopControls.getBoundingClientRect()
    const desktopMoreBox = desktopMore.getBoundingClientRect()
    const desktopBounds = desktopArea.getBoundingClientRect()
    expect(Math.abs(desktopBounds.right - desktopMoreBox.right - 16)).toBeLessThan(1.5)
    expect(Math.abs(desktopBounds.bottom - desktopMoreBox.bottom - 16)).toBeLessThan(1.5)
    expect(Math.abs(desktopBounds.right - desktopBox.right - 60)).toBeLessThan(1.5)
    expect(Math.abs(desktopBounds.bottom - desktopBox.bottom - 16)).toBeLessThan(1.5)

    const mobile = await mountOpenDrawer({ resource: urlResource(), mobile: true })
    const mobileControls = mobile.host.querySelector<HTMLElement>('[data-preview-link]')
    const mobileArea = mobileControls?.parentElement
    if (!mobileControls || !mobileArea) throw new Error('缺少网页预览外跳入口')
    const mobileBox = mobileControls.getBoundingClientRect()
    const mobileBounds = mobileArea.getBoundingClientRect()
    expect(
      Math.abs((mobileBox.left + mobileBox.right) / 2 - (mobileBounds.left + mobileBounds.right) / 2)
    ).toBeLessThan(1.5)
    expect(Math.abs(mobileBounds.bottom - mobileBox.bottom - 16)).toBeLessThan(1.5)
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
