// @vitest-environment jsdom

import { fluentMusicNoteOff220Regular } from '@greypan/icons/fluent'
import { tablerMovieOff } from '@greypan/icons/tabler'
import { vadivamImageOff } from '@greypan/icons/vadivam'
import type { WebUiButton, WebUiDrawer, WebUiDropdown, WebUiIcon } from '@greypan/web-ui'
import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { KeepAlive, createApp, h, nextTick, ref, type App } from 'vue'

import { query } from '@/__tests__/test-utils'
import type { ExtensionsRuntime } from '@/services/extensions'
import type { ResourceSourceView, ResourceView } from '@/stores/library'
import { useMediaMemoryStore } from '@/stores/media-memory'
import { recordLoadedThumbnail, resetThumbnailState } from '@/utils/library/thumbnail-state'

import { ResourceKind } from '../../../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage'
import PreviewDrawer from '../index.vue'

interface MountOptions {
  open?: boolean
  mobile?: boolean
  openExternal?: (target: string) => Promise<void>
  resolveDefaultOpenWith?: (resource: ResourceView) => Promise<string>
  onRecover?: (source: ResourceSourceView) => void
  onDetail?: (resource: ResourceView) => void
  onShowInFileManager?: (source: ResourceSourceView) => void
  onCopy?: (resource: ResourceView) => void
  onCopyLocation?: (source: ResourceSourceView) => void
  extensionsRuntime?: ExtensionsRuntime
}

interface Mounted {
  host: HTMLElement
  app: App
  setResource: (value: ResourceView | null) => Promise<void>
  setOpen: (value: boolean) => Promise<void>
}

const mounted: Mounted[] = []

function fileSource(overrides: Partial<ResourceSourceView> = {}): ResourceSourceView {
  return {
    id: 'source-1',
    type: 'file',
    location: '/tmp/a.png',
    available: true,
    isPreferred: true,
    orderIndex: 0,
    mediaUrl: '/resource-media/source-1',
    thumbnailUrl: null,
    metadata: null,
    ...overrides
  }
}

function resourceOf(preferred: ResourceSourceView, kind: ResourceKind): ResourceView {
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
    available: preferred.available,
    kind,
    sizeBytes: 2048
  }
}

interface MediaStubOptions {
  paused?: boolean
  ended?: boolean
  duration?: number
  currentTime?: number
  volume?: number
  muted?: boolean
  playbackRate?: number
  defaultPlaybackRate?: number
  readyState?: number
}

function stubMediaElement(element: HTMLMediaElement, initial: MediaStubOptions = {}) {
  const state = {
    paused: initial.paused ?? false,
    ended: initial.ended ?? false,
    duration: initial.duration ?? 100,
    currentTime: initial.currentTime ?? 0,
    volume: initial.volume ?? 1,
    muted: initial.muted ?? false,
    playbackRate: initial.playbackRate ?? 1,
    defaultPlaybackRate: initial.defaultPlaybackRate ?? 1,
    readyState: initial.readyState ?? 4
  }
  const play = vi.fn<() => Promise<void>>(() => {
    state.paused = false
    return Promise.resolve()
  })
  const pause = vi.fn<() => void>(() => {
    state.paused = true
  })
  const load = vi.fn<() => void>()
  Object.defineProperties(element, {
    paused: { get: () => state.paused, configurable: true },
    ended: { get: () => state.ended, configurable: true },
    duration: { get: () => state.duration, configurable: true },
    currentTime: {
      get: () => state.currentTime,
      set: (value: number) => {
        state.currentTime = value
      },
      configurable: true
    },
    volume: {
      get: () => state.volume,
      set: (value: number) => {
        state.volume = value
      },
      configurable: true
    },
    muted: {
      get: () => state.muted,
      set: (value: boolean) => {
        state.muted = value
      },
      configurable: true
    },
    playbackRate: {
      get: () => state.playbackRate,
      set: (value: number) => {
        state.playbackRate = value
      },
      configurable: true
    },
    defaultPlaybackRate: {
      get: () => state.defaultPlaybackRate,
      set: (value: number) => {
        state.defaultPlaybackRate = value
      },
      configurable: true
    },
    readyState: { get: () => state.readyState, configurable: true },
    play: { value: play, configurable: true },
    pause: { value: pause, configurable: true },
    load: { value: load, configurable: true }
  })
  return { state, play, pause, load }
}

async function mountDrawer(initial: ResourceView | null, options: MountOptions = {}): Promise<Mounted> {
  const host = document.createElement('div')
  document.body.append(host)
  const current = ref<ResourceView | null>(initial)
  const open = ref(options.open ?? true)
  const app = createApp({
    setup() {
      return () =>
        h(PreviewDrawer, {
          open: open.value,
          resource: current.value,
          mobile: options.mobile ?? false,
          openExternal: options.openExternal ?? (async () => {}),
          resolveDefaultOpenWith: options.resolveDefaultOpenWith,
          onRecover: options.onRecover,
          onDetail: options.onDetail,
          onShowInFileManager: options.onShowInFileManager,
          onCopy: options.onCopy,
          onCopyLocation: options.onCopyLocation,
          extensionsRuntime: options.extensionsRuntime
        })
    }
  })
  app.mount(host)
  await nextTick()
  const entry: Mounted = {
    host,
    app,
    setResource: async value => {
      current.value = value
      await nextTick()
      await nextTick()
    },
    setOpen: async value => {
      open.value = value
      await nextTick()
      await nextTick()
    }
  }
  mounted.push(entry)
  return entry
}

async function flush(): Promise<void> {
  await new Promise<void>(resolve => setImmediate(resolve))
  await nextTick()
}

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
  vi.stubGlobal(
    'fetch',
    vi.fn<() => Promise<Response>>(async () => new Response('内容', { status: 200 }))
  )
})

afterEach(() => {
  for (const entry of mounted.splice(0)) {
    entry.app.unmount()
    entry.host.remove()
  }
  vi.unstubAllGlobals()
})

describe('PreviewDrawer', () => {
  it('失效文件可从预览进入当前来源的找回流程', async () => {
    const source = fileSource({ available: false })
    const onRecover = vi.fn<(source: ResourceSourceView) => void>()
    const { host, setResource } = await mountDrawer(resourceOf(source, ResourceKind.ResourceKindImage), { onRecover })
    const button = host.querySelector<WebUiButton>('web-ui-button[slot="action"]')
    expect(button?.textContent).toContain('找回资源')
    expect(button).toBeTruthy()
    button!.click()
    expect(onRecover).toHaveBeenCalledWith(source)
    await setResource(resourceOf(fileSource(), ResourceKind.ResourceKindImage))
    expect(host.querySelector('web-ui-button[slot="action"]')).toBeNull()
  })

  it('图片支持滚轮缩放，关闭再打开后恢复初始缩放', async () => {
    const { host, setOpen } = await mountDrawer(resourceOf(fileSource(), ResourceKind.ResourceKindImage))
    const image = host.querySelector('img')!
    const stage = image.parentElement!
    stage.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, bubbles: true, cancelable: true }))
    await nextTick()
    expect(image.style.transform).not.toContain('scale(1)')
    await setOpen(false)
    await setOpen(true)
    expect(host.querySelector('img')?.style.transform).toContain('scale(1)')
  })

  it('双指张开时放大图片，松开一指后仍可拖动', async () => {
    const { host } = await mountDrawer(resourceOf(fileSource(), ResourceKind.ResourceKindImage))
    const image = host.querySelector('img')!
    const stage = image.parentElement!
    stage.setPointerCapture = () => {}
    Object.defineProperties(stage, { clientWidth: { value: 100 }, clientHeight: { value: 100 } })
    Object.defineProperties(image, { offsetWidth: { value: 100 }, offsetHeight: { value: 100 } })
    const pointer = (type: string, id: number, clientX: number) => {
      const event = new MouseEvent(type, { bubbles: true, clientX })
      Object.defineProperties(event, { pointerId: { value: id }, pointerType: { value: 'touch' } })
      stage.dispatchEvent(event)
    }
    pointer('pointerdown', 1, 25)
    pointer('pointerdown', 2, 75)
    pointer('pointermove', 2, 125)
    await nextTick()
    expect(image.style.transform).toContain('scale(2)')
    pointer('pointerup', 2, 125)
    pointer('pointermove', 1, 35)
    await nextTick()
    expect(image.style.transform).not.toMatch(/translate\(0px(?:, 0px)?\)/)
  })

  it('放大图片后拖动受图片边界限制', async () => {
    const { host } = await mountDrawer(resourceOf(fileSource(), ResourceKind.ResourceKindImage))
    const image = host.querySelector('img')!
    const stage = image.parentElement!
    stage.setPointerCapture = () => {}
    Object.defineProperties(stage, { clientWidth: { value: 100 }, clientHeight: { value: 100 } })
    Object.defineProperties(image, { offsetWidth: { value: 100 }, offsetHeight: { value: 100 } })
    stage.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await nextTick()
    const pointer = (type: string, clientX: number) => {
      const event = new MouseEvent(type, { bubbles: true, clientX })
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'mouse' } })
      stage.dispatchEvent(event)
    }
    pointer('pointerdown', 0)
    pointer('pointermove', 1000)
    await nextTick()
    expect(image.style.transform).toMatch(/translate\(75px(?:, 0px)?\)/)
  })

  it('图片、视频、音频、文本与 URL 预览正确接线并响应失败空态', async () => {
    const img = await mountDrawer(resourceOf(fileSource(), ResourceKind.ResourceKindImage))
    expect(img.host.querySelector('img')?.getAttribute('src')).toBe('/resource-media/source-1')
    query(img.host, 'img').dispatchEvent(new Event('error'))
    await nextTick()
    expect(img.host.querySelector('web-ui-empty')?.getAttribute('title')).toBe('无法显示这张图像')

    const original = 'https://cdn.greypan.com/interweave/samples/alpine-lake.webp'
    const cloudflareThumb =
      'https://cdn.greypan.com/cdn-cgi/image/width=800,quality=95,format=webp/interweave/samples/alpine-lake.webp'
    const cloudflareSmall =
      'https://cdn.greypan.com/cdn-cgi/image/width=160,quality=95,format=webp/interweave/samples/alpine-lake.webp'
    recordLoadedThumbnail('source-1', '/tmp/a.png', cloudflareSmall, 160, 0)
    try {
      const cfImage = await mountDrawer(
        resourceOf(fileSource({ mediaUrl: original, thumbnailUrl: cloudflareThumb }), ResourceKind.ResourceKindImage)
      )
      await nextTick()
      const cfLayers = [...cfImage.host.querySelectorAll('img')]
      expect(cfLayers.map(el => el.getAttribute('data-preview-image-thumbnail'))).toEqual(['cached', 'fit', null])
      expect(cfLayers[0]?.getAttribute('src')).toBe(cloudflareSmall)
      expect(cfLayers[0]?.getAttribute('crossorigin')).toBe('anonymous')
      expect(cfLayers[0]?.getAttribute('referrerpolicy')).toBe('no-referrer')
      expect(cfLayers[1]?.getAttribute('crossorigin')).toBe('anonymous')
      expect(cfLayers[2]?.getAttribute('data-preview-image-main')).toBe('')
      expect(cfLayers[2]?.getAttribute('src')).toBe(original)
      expect(cfLayers[2]?.hasAttribute('crossorigin')).toBe(false)
      query(cfImage.host, 'img[data-preview-image-main]').dispatchEvent(new Event('load'))
      await nextTick()
      expect(cfImage.host.querySelector('img[data-preview-image-thumbnail]')).toBeNull()
    } finally {
      resetThumbnailState()
    }

    const video = await mountDrawer(resourceOf(fileSource({ location: '/tmp/a.mp4' }), ResourceKind.ResourceKindVideo))
    expect(video.host.querySelector('video')?.hasAttribute('controls')).toBe(true)
    expect(video.host.querySelector('video')?.getAttribute('controlslist')).toBe('nodownload nofullscreen')

    const audioWithCover = await mountDrawer(
      resourceOf(
        fileSource({ location: '/tmp/a.mp3', thumbnailUrl: '/resource-thumbnail/audio-cover' }),
        ResourceKind.ResourceKindAudio
      )
    )
    expect(audioWithCover.host.querySelector('img[src="/resource-thumbnail/audio-cover?size=160"]')).not.toBeNull()

    const audio = await mountDrawer(resourceOf(fileSource({ location: '/tmp/a.mp3' }), ResourceKind.ResourceKindAudio))
    query(audio.host, 'audio').dispatchEvent(new Event('error'))
    await nextTick()
    expect(audio.host.querySelector('web-ui-empty')?.getAttribute('title')).toBe('无法播放这段音频')

    const text = await mountDrawer(
      resourceOf(fileSource({ location: '/tmp/a.txt' }), ResourceKind.ResourceKindDocument)
    )
    await flush()
    expect((text.host.querySelector('textarea') as HTMLTextAreaElement | null)?.value).toBe('内容')

    // 网页 iframe 已退役，抽屉不再挂载 iframe。
    const url = await mountDrawer(
      resourceOf(
        fileSource({ id: 'source-url', type: 'url', location: 'https://example.com/x', mediaUrl: null }),
        ResourceKind.ResourceKindWeb
      )
    )
    expect(url.host.querySelector('iframe')).toBeNull()
  })

  it('shows the truncation notice above the raw editor for oversized local text', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<() => Promise<Response>>(async () => new Response('a'.repeat(512 * 1024 + 64), { status: 200 }))
    )
    const text = await mountDrawer(
      resourceOf(fileSource({ location: '/tmp/big.txt' }), ResourceKind.ResourceKindDocument)
    )
    await vi.waitFor(() => {
      expect(text.host.querySelector('[data-preview-raw-editor]')).not.toBeNull()
      expect(text.host.querySelector('[data-raw-notice]')?.textContent).toContain('文件过大')
    })
  })

  it('reads local text once through the runtime without fetching the media URL', async () => {
    const fetchMock = vi.fn<() => Promise<Response>>(async () => new Response('should not be fetched', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const readResourceText = vi.fn<ExtensionsRuntime['readResourceText']>(async () => ({
      content: 'Editable content',
      revision: 'rev-1',
      lineEnding: '\n',
      hasBOM: false
    }))
    const runtime = fromPartial<ExtensionsRuntime>({ isAvailable: true, readResourceText })
    const text = await mountDrawer(
      resourceOf(fileSource({ location: '/tmp/a.txt' }), ResourceKind.ResourceKindDocument),
      { extensionsRuntime: runtime }
    )
    await vi.waitFor(() => {
      expect(text.host.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('Editable content')
    })
    expect(readResourceText).toHaveBeenCalledTimes(1)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(text.host.querySelector<HTMLTextAreaElement>('textarea')?.readOnly).toBe(false)
  })

  it('shows the raw editor failure view and resets load state when switching to a healthy resource', async () => {
    const readResourceText = vi.fn<ExtensionsRuntime['readResourceText']>(async resourceId => {
      if (resourceId === 'resource-1') throw new Error('file is not valid UTF-8 text')
      return { content: 'healthy content', revision: 'rev-2', lineEnding: '\n', hasBOM: false }
    })
    const runtime = fromPartial<ExtensionsRuntime>({ isAvailable: true, readResourceText })
    const bad = resourceOf(fileSource({ location: '/tmp/bad.txt' }), ResourceKind.ResourceKindDocument)
    const good = {
      ...resourceOf(fileSource({ location: '/tmp/good.txt' }), ResourceKind.ResourceKindDocument),
      id: 'resource-2',
      title: '健康文件'
    }
    const drawer = await mountDrawer(bad, { extensionsRuntime: runtime })
    await vi.waitFor(() => {
      expect(drawer.host.querySelector('web-ui-empty')?.getAttribute('title')).toBe('无法解析文本编码')
    })
    expect(drawer.host.querySelector('[data-preview-raw-editor]')).toBeNull()

    await drawer.setResource(good)
    await vi.waitFor(() => {
      expect(drawer.host.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('healthy content')
    })
    expect(drawer.host.querySelector('web-ui-empty')).toBeNull()
  })

  it('预览未打开时不挂载媒体节点', async () => {
    const video = await mountDrawer(
      resourceOf(fileSource({ location: '/tmp/a.mp4' }), ResourceKind.ResourceKindVideo),
      { open: false }
    )
    expect(video.host.querySelector('video')).toBeNull()
  })

  it('视频预览打开后不强制聚焦播放器容器，并支持快捷键控制播放暂停与进度跳转', async () => {
    const { host, setOpen } = await mountDrawer(
      resourceOf(fileSource({ location: '/tmp/clip.mp4' }), ResourceKind.ResourceKindVideo)
    )
    const videoBox = host.querySelector<HTMLElement>('[data-video-focus-box]')!
    const video = host.querySelector('video')!
    expect(videoBox.getAttribute('tabindex')).toBe('0')
    expect(videoBox.getAttribute('aria-label')).toBe('预览目标')
    expect(videoBox.getAttribute('aria-keyshortcuts')).toContain('Space')
    expect(video.getAttribute('aria-label')).toBe('预览目标')

    const { state: videoState, play, pause } = stubMediaElement(video, { duration: 100, currentTime: 20 })

    const focusSpy = vi.spyOn(videoBox, 'focus')
    video.dispatchEvent(new Event('loadeddata'))
    await nextTick()
    await nextTick()
    expect(focusSpy).not.toHaveBeenCalled()

    // Space 暂停，长按 repeat 不反复切换，k 恢复播放
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }))
    expect(pause).toHaveBeenCalledTimes(1)
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', code: 'Space', repeat: true, bubbles: true, cancelable: true })
    )
    expect(play).not.toHaveBeenCalled()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true }))
    expect(play).toHaveBeenCalledTimes(1)

    // 左右方向键 ±5s，j/l ±10s，Home/End 跳到首尾且自动钳位
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    expect(videoState.currentTime).toBe(25)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))
    expect(videoState.currentTime).toBe(20)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true, cancelable: true }))
    expect(videoState.currentTime).toBe(30)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true }))
    expect(videoState.currentTime).toBe(20)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }))
    expect(videoState.currentTime).toBe(0)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))
    expect(videoState.currentTime).toBe(0)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }))
    expect(videoState.currentTime).toBe(100)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    expect(videoState.currentTime).toBe(100)

    // 组合键不拦截
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', ctrlKey: true, bubbles: true, cancelable: true })
    )
    expect(videoState.currentTime).toBe(100)

    // 焦点在按钮上时不拦截 Space
    const btn = document.createElement('button')
    host.append(btn)
    btn.focus()
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }))
    expect(pause).toHaveBeenCalledTimes(1)
    btn.remove()

    // 关闭 drawer 时主动停止播放，且之后不再响应快捷键
    await setOpen(false)
    const pauseCallsAfterClose = pause.mock.calls.length
    expect(pauseCallsAfterClose).toBeGreaterThanOrEqual(2)
    const playCallsAfterClose = play.mock.calls.length
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true }))
    expect(pause).toHaveBeenCalledTimes(pauseCallsAfterClose)
    expect(play).toHaveBeenCalledTimes(playCallsAfterClose)
  })

  it('音频预览打开后不强制聚焦外层容器，并支持播放暂停、进度跳转、音量调节与静音快捷键', async () => {
    const { host, setOpen } = await mountDrawer(
      resourceOf(fileSource({ location: '/tmp/track.mp3' }), ResourceKind.ResourceKindAudio)
    )
    const card = host.querySelector<HTMLElement>('[data-audio-focus-card]')!
    const audio = host.querySelector('audio')!
    expect(card).toBeTruthy()
    expect(card.getAttribute('tabindex')).toBe('0')
    expect(card.getAttribute('aria-label')).toBe('预览目标')
    expect(card.getAttribute('aria-keyshortcuts')).toContain('ArrowUp')
    expect(card.getAttribute('aria-keyshortcuts')).toContain('m')

    const {
      state: audioState,
      play,
      pause
    } = stubMediaElement(audio, {
      duration: 90,
      currentTime: 15,
      volume: 0.5,
      muted: false
    })

    const focusSpy = vi.spyOn(card, 'focus')
    audio.dispatchEvent(new Event('loadeddata'))
    await nextTick()
    await nextTick()
    expect(focusSpy).not.toHaveBeenCalled()

    // Space / k 播放暂停
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }))
    expect(pause).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true }))
    expect(play).toHaveBeenCalledTimes(1)

    // 进度跳转 ±5s / ±10s / Home / End
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    expect(audioState.currentTime).toBe(20)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))
    expect(audioState.currentTime).toBe(15)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true, cancelable: true }))
    expect(audioState.currentTime).toBe(25)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true }))
    expect(audioState.currentTime).toBe(15)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }))
    expect(audioState.currentTime).toBe(0)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }))
    expect(audioState.currentTime).toBe(90)

    // m 静音切换，ArrowUp 增音量并自动解除静音，ArrowDown 降音量
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true, cancelable: true }))
    expect(audioState.muted).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', repeat: true, bubbles: true, cancelable: true }))
    expect(audioState.muted).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }))
    expect(audioState.volume).toBeCloseTo(0.55, 5)
    expect(audioState.muted).toBe(false)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    expect(audioState.volume).toBeCloseTo(0.5, 5)

    // 关闭 drawer 后不再响应快捷键
    await setOpen(false)
    const pauseCallsAfterClose = pause.mock.calls.length
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }))
    expect(pause).toHaveBeenCalledTimes(pauseCallsAfterClose)
  })

  it('暂不支持应用内预览的空态展示默认应用打开按钮，并按需渲染右下角 more 菜单', async () => {
    const openExternal = vi.fn<(target: string) => Promise<void>>(async () => {})
    const onDetail = vi.fn<(resource: ResourceView) => void>()
    const onShowInFileManager = vi.fn<(source: ResourceSourceView) => void>()
    const onCopy = vi.fn<(resource: ResourceView) => void>()
    const onCopyLocation = vi.fn<(source: ResourceSourceView) => void>()

    const archive = resourceOf(
      fileSource({ id: 'src-zip', location: '/tmp/skills.zip', available: true, mediaUrl: null }),
      ResourceKind.ResourceKindArchive
    )
    const { host, setResource } = await mountDrawer(archive, {
      openExternal,
      resolveDefaultOpenWith: async () => '归档实用工具',
      onDetail,
      onShowInFileManager,
      onCopy,
      onCopyLocation
    })
    await Promise.resolve()
    await nextTick()

    const emptyAction = host.querySelector<HTMLElement>('web-ui-empty converge-button, web-ui-empty web-ui-button')
    expect(emptyAction?.textContent).toContain('归档实用工具')
    expect(emptyAction).toBeTruthy()
    emptyAction!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(openExternal).toHaveBeenCalledWith('/tmp/skills.zip')

    const more = host.querySelector<HTMLElement>('[data-preview-more]')
    expect(more).not.toBeNull()
    expect(more?.className).toContain('fixed')
    expect(more?.className).toContain('right-4')
    expect(more?.className).toContain('bottom-4')

    const dropdown = more?.querySelector<WebUiDropdown>('web-ui-dropdown') ?? null
    const hideSpy = vi.fn<(opts?: unknown) => void>()
    if (dropdown) dropdown.hide = hideSpy

    const items = [...(more?.querySelectorAll('web-ui-dropdown-item') ?? [])]
    const findItem = (label: string) =>
      items.find(node =>
        [...node.childNodes]
          .filter(child => child.nodeType === Node.TEXT_NODE)
          .some(child => child.textContent?.includes(label))
      )

    expect(findItem('详情')).toBeTruthy()
    findItem('详情')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onDetail).toHaveBeenCalledTimes(1)
    expect(hideSpy).toHaveBeenCalledWith({ instant: true })

    expect(findItem('归档实用工具')).toBeTruthy()
    findItem('归档实用工具')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(openExternal).toHaveBeenCalledWith('/tmp/skills.zip')
    expect(hideSpy).toHaveBeenCalledTimes(2)

    expect(findItem('拷贝文件路径')).toBeTruthy()
    findItem('拷贝文件路径')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onCopyLocation).toHaveBeenCalledWith(expect.objectContaining({ id: 'src-zip', location: '/tmp/skills.zip' }))
    expect(hideSpy).toHaveBeenCalledTimes(3)

    expect(findItem('拷贝')).toBeTruthy()
    findItem('拷贝')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onCopy).toHaveBeenCalledTimes(1)
    expect(hideSpy).toHaveBeenCalledTimes(4)

    const unavailable = resourceOf(
      fileSource({ id: 'src-missing', location: '/tmp/gone.zip', available: false, mediaUrl: null }),
      ResourceKind.ResourceKindArchive
    )
    await setResource(unavailable)
    expect(host.querySelector('[data-preview-more]')).toBeNull()
  })

  it('媒体加载失败空态也渲染引导主按钮并在可用时打开默认应用', async () => {
    const openExternal = vi.fn<(target: string) => Promise<void>>(async () => {})
    const video = resourceOf(
      fileSource({ id: 'src-vid', location: '/tmp/bad.mp4', available: true, mediaUrl: '/resource-media/src-vid' }),
      ResourceKind.ResourceKindVideo
    )
    const { host } = await mountDrawer(video, {
      openExternal,
      resolveDefaultOpenWith: async () => 'IINA'
    })
    await Promise.resolve()
    await nextTick()

    const videoEl = host.querySelector('video')
    expect(videoEl).toBeTruthy()
    videoEl!.dispatchEvent(new Event('error'))
    await nextTick()

    const failAction = host.querySelector<WebUiButton>('web-ui-empty web-ui-button')
    expect(failAction?.textContent).toContain('IINA')
    expect(failAction).toBeTruthy()
    failAction!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(openExternal).toHaveBeenCalledWith('/tmp/bad.mp4')
  })

  it('网络链接的图像/视频/音频预览失败时按资源类型展示对应 no-* 图标与网络链接副标题', async () => {
    const cases = [
      {
        kind: ResourceKind.ResourceKindImage,
        selector: 'img',
        location: 'https://example.com/demo.jpg',
        expectedTitle: '无法显示这张图像',
        expectedDescription: '链接可能已失效、受访问限制或格式不受支持，可在默认应用中打开。',
        expectedIcon: vadivamImageOff
      },
      {
        kind: ResourceKind.ResourceKindVideo,
        selector: 'video',
        location: 'https://example.com/clip.mp4',
        expectedTitle: '无法播放这个视频',
        expectedDescription: '链接可能已失效、受访问限制或编码不受支持，可在默认应用中播放。',
        expectedIcon: tablerMovieOff
      },
      {
        kind: ResourceKind.ResourceKindAudio,
        selector: 'audio',
        location: 'https://example.com/track.mp3',
        expectedTitle: '无法播放这段音频',
        expectedDescription: '链接可能已失效、受访问限制或编码不受支持，可在默认应用中播放。',
        expectedIcon: fluentMusicNoteOff220Regular
      }
    ] as const

    for (const item of cases) {
      const source = fileSource({
        id: `url-${item.kind}`,
        type: 'url',
        location: item.location,
        available: true,
        mediaUrl: null
      })
      const { host } = await mountDrawer(resourceOf(source, item.kind))
      query(host, item.selector).dispatchEvent(new Event('error'))
      await nextTick()

      const empty = query(host, 'web-ui-empty')
      expect(empty.getAttribute('title')).toBe(item.expectedTitle)
      expect(empty.getAttribute('description')).toBe(item.expectedDescription)
      const iconEl = query<WebUiIcon>(host, 'web-ui-empty web-ui-icon[slot="icon"]')
      expect(iconEl.icon).toBe(item.expectedIcon)
    }

    // 本地文件失败时仍保留本地文件找回口径
    const localImg = await mountDrawer(resourceOf(fileSource(), ResourceKind.ResourceKindImage))
    query(localImg.host, 'img').dispatchEvent(new Event('error'))
    await nextTick()
    expect(query(localImg.host, 'web-ui-empty').getAttribute('description')).toBe(
      '文件可能已被移动、损坏或格式不受支持，可尝试找回或在默认应用中打开。'
    )
  })

  it('图片渐进加载期间保留主图可见、展示缩略图底层与防闪烁去遮罩居中 spinner，加载完成后卸载缩略图并显示控制栏', async () => {
    vi.useFakeTimers()
    try {
      const image = resourceOf(
        fileSource({
          id: 'src-img-load',
          location: '/tmp/photo.png',
          available: true,
          mediaUrl: '/resource-media/src-img-load',
          thumbnailUrl: '/resource-thumbnail/src-img-load'
        }),
        ResourceKind.ResourceKindImage
      )
      const { host } = await mountDrawer(image)
      await nextTick()

      const videoLoading = await mountDrawer(
        resourceOf(fileSource({ id: 'src-vid-load', location: '/tmp/clip.mp4' }), ResourceKind.ResourceKindVideo)
      )

      // 250ms 内不展示 spinner（防闪烁），缩略图与主图均立即可见
      expect(host.querySelector('web-ui-spinner')).toBeNull()
      expect(videoLoading.host.querySelector('web-ui-spinner')).toBeNull()
      const thumb = host.querySelector('img[data-preview-image-thumbnail="cached"]')
      expect(thumb?.getAttribute('src')).toBe('/resource-thumbnail/src-img-load')

      // 超过 250ms 后展示 box 变体 spinner
      vi.advanceTimersByTime(250)
      await nextTick()

      const videoSpinner = videoLoading.host.querySelector('web-ui-spinner')
      const videoSpinnerSize = Number(videoSpinner?.getAttribute('size'))
      expect(videoSpinner?.getAttribute('variant')).toBe('box')

      const spinner = host.querySelector('web-ui-spinner')
      expect(spinner).not.toBeNull()
      expect(spinner?.getAttribute('variant')).toBe('box')
      expect(Number(spinner?.getAttribute('size'))).toBeGreaterThan(0)
      expect(Number(spinner?.getAttribute('size'))).toBeLessThan(videoSpinnerSize)
      expect(spinner?.parentElement?.className).toContain('z-[5]')
      expect(spinner?.parentElement?.className).toContain('pointer-events-none')
      expect(spinner?.parentElement?.className).not.toContain('backdrop-blur')
      expect(host.querySelector('[data-preview-controls]')).toBeNull()

      const img = host.querySelector('img[data-preview-image-main]')
      expect(img).not.toBeNull()
      expect(img?.closest('.invisible')).toBeNull()
      img!.dispatchEvent(new Event('load'))
      await nextTick()

      expect(host.querySelector('web-ui-spinner')).toBeNull()
      expect(host.querySelector('img[data-preview-image-thumbnail]')).toBeNull()
      expect(host.querySelector('[data-preview-controls]')).not.toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('音频预览加载态 spinner 使用 box 变体并支持防闪烁延迟', async () => {
    vi.useFakeTimers()
    try {
      const audioLoading = await mountDrawer(
        resourceOf(fileSource({ id: 'src-aud-load', location: '/tmp/track.mp3' }), ResourceKind.ResourceKindAudio)
      )
      expect(audioLoading.host.querySelector('web-ui-spinner')).toBeNull()

      vi.advanceTimersByTime(250)
      await nextTick()

      expect(audioLoading.host.querySelector('web-ui-spinner')?.getAttribute('variant')).toBe('box')
    } finally {
      vi.useRealTimers()
    }
  })

  it('关闭抽屉、切换媒体或卸载时立即停止 video 与 audio 播放并清空 src', async () => {
    const firstVideo = resourceOf(
      fileSource({ id: 'src-v1', location: '/tmp/v1.mp4', mediaUrl: '/resource-media/src-v1' }),
      ResourceKind.ResourceKindVideo
    )
    const { host, setResource, setOpen } = await mountDrawer(firstVideo)
    const videoEl = host.querySelector('video')!
    const { pause: videoPause, load: videoLoad } = stubMediaElement(videoEl)

    // 切换资源到音频时立即停止旧视频
    const audioRes = resourceOf(
      fileSource({ id: 'src-a1', location: '/tmp/a1.mp3', mediaUrl: '/resource-media/src-a1' }),
      ResourceKind.ResourceKindAudio
    )
    await setResource(audioRes)
    expect(videoPause).toHaveBeenCalledTimes(1)
    expect(videoLoad).toHaveBeenCalledTimes(1)
    expect(videoEl.getAttribute('src')).toBeNull()

    // 关闭抽屉时立即停止音频
    const audioEl = host.querySelector('audio')!
    const { pause: audioPause, load: audioLoad } = stubMediaElement(audioEl)
    await setOpen(false)
    expect(audioPause).toHaveBeenCalledTimes(1)
    expect(audioLoad).toHaveBeenCalledTimes(1)
    expect(audioEl.getAttribute('src')).toBeNull()
  })

  it('KeepAlive 失活时停播媒体，重新激活后恢复 src 并响应 loadeddata', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const active = ref(true)
    const videoRes = resourceOf(
      fileSource({ id: 'src-ka-v1', location: '/tmp/ka.mp4', mediaUrl: '/resource-media/src-ka-v1' }),
      ResourceKind.ResourceKindVideo
    )
    const app = createApp({
      setup() {
        return () =>
          h(KeepAlive, null, {
            default: () =>
              active.value
                ? h(PreviewDrawer, {
                    open: true,
                    resource: videoRes,
                    mobile: false,
                    openExternal: async () => {}
                  })
                : null
          })
      }
    })
    app.mount(host)
    mounted.push({
      host,
      app,
      setResource: async () => {},
      setOpen: async () => {}
    })
    await nextTick()

    const firstVideo = host.querySelector('video')!
    expect(firstVideo.getAttribute('src')).toBe('/resource-media/src-ka-v1')
    const { pause: pauseSpy, load: loadSpy } = stubMediaElement(firstVideo)

    // KeepAlive 失活时立即停播并清空 src
    active.value = false
    await nextTick()
    await nextTick()
    expect(pauseSpy).toHaveBeenCalledTimes(1)
    expect(loadSpy).toHaveBeenCalledTimes(1)
    expect(firstVideo.getAttribute('src')).toBeNull()

    // 重新激活后恢复 src，且 loadeddata 正常触发自动播放
    active.value = true
    await nextTick()
    await nextTick()
    const reactivatedVideo = host.querySelector('video')!
    expect(reactivatedVideo.getAttribute('src')).toBe('/resource-media/src-ka-v1')
    const { play: playSpy } = stubMediaElement(reactivatedVideo, { paused: true })
    reactivatedVideo.dispatchEvent(new Event('loadeddata'))
    await nextTick()
    expect(playSpy).toHaveBeenCalledTimes(1)
  })

  it('存在打开的顶层对话框或焦点位于交互控件时不劫持媒体快捷键', async () => {
    const { host } = await mountDrawer(
      resourceOf(fileSource({ location: '/tmp/guard.mp3' }), ResourceKind.ResourceKindAudio)
    )
    const audio = host.querySelector('audio')!
    const { pause } = stubMediaElement(audio, { duration: 60, currentTime: 10, paused: false })
    audio.dispatchEvent(new Event('loadeddata'))
    await nextTick()

    // 1. 外部顶层 web-ui-dialog 打开时，即使 activeElement 退回 body 也不触发媒体快捷键
    const externalDialog = document.createElement('web-ui-dialog')
    externalDialog.setAttribute('open', '')
    document.body.append(externalDialog)
    try {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }))
      expect(pause).not.toHaveBeenCalled()
    } finally {
      externalDialog.remove()
    }

    // 2. 焦点在 role="slider" 交互控件上时不触发媒体快捷键
    const slider = document.createElement('div')
    slider.setAttribute('role', 'slider')
    slider.tabIndex = 0
    host.append(slider)
    slider.focus()
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    expect(audio.currentTime).toBe(10)
    slider.remove()
  })

  it('桌面端启用 dragHandleOnly，移动端关闭以允许整条边缘拖拽', async () => {
    const desktop = await mountDrawer(null, { mobile: false })
    const mobile = await mountDrawer(null, { mobile: true })
    expect(desktop.host.querySelector<WebUiDrawer>('web-ui-drawer')!.dragHandleOnly).toBe(true)
    expect(mobile.host.querySelector<WebUiDrawer>('web-ui-drawer')!.dragHandleOnly).toBe(false)
  })

  it('视频预览恢复并记住音量、倍速与进度，ended 归零进度且保留倍速', async () => {
    const store = useMediaMemoryStore()
    store.setVolumePreferences('video', 0.3, true)
    store.setPlaybackRate('src-mem-v|/tmp/mem.mp4', 1.5)
    store.setCurrentTime('src-mem-v|/tmp/mem.mp4', 25)

    const videoRes = resourceOf(
      fileSource({ id: 'src-mem-v', location: '/tmp/mem.mp4', mediaUrl: '/resource-media/src-mem-v' }),
      ResourceKind.ResourceKindVideo
    )
    const { host, setOpen } = await mountDrawer(videoRes)
    const videoEl = host.querySelector('video')!
    expect(videoEl.volume).toBe(0.3)
    expect(videoEl.muted).toBe(true)
    expect(videoEl.defaultPlaybackRate).toBe(1.5)
    expect(videoEl.playbackRate).toBe(1.5)
    const { state } = stubMediaElement(videoEl, {
      duration: 100,
      currentTime: 0,
      volume: videoEl.volume,
      muted: videoEl.muted,
      playbackRate: videoEl.playbackRate,
      defaultPlaybackRate: videoEl.defaultPlaybackRate,
      readyState: 4
    })

    videoEl.dispatchEvent(new Event('loadedmetadata'))
    expect(state.volume).toBe(0.3)
    expect(state.muted).toBe(true)
    expect(state.defaultPlaybackRate).toBe(1.5)
    expect(state.playbackRate).toBe(1.5)
    expect(state.currentTime).toBe(25)

    // 更新进度后关闭抽屉，应保存最新进度。
    state.currentTime = 48
    await setOpen(false)
    expect(store.getCurrentTime('src-mem-v|/tmp/mem.mp4')).toBe(48)

    // 重新打开后触发 ended，仅归零进度，倍速仍保留。
    await setOpen(true)
    const reopened = host.querySelector('video')!
    const { state: s2 } = stubMediaElement(reopened, { duration: 100, currentTime: 48, readyState: 4 })
    reopened.dispatchEvent(new Event('loadedmetadata'))
    s2.ended = true
    reopened.dispatchEvent(new Event('ended'))
    expect(store.getCurrentTime('src-mem-v|/tmp/mem.mp4')).toBe(0)
    expect(store.getPlaybackRate('src-mem-v|/tmp/mem.mp4')).toBe(1.5)
  })
})
