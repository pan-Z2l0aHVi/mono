import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

describe('official-website bootstrap', () => {
  afterEach(() => {
    vi.resetModules()
    vi.restoreAllMocks()
    document.body.replaceChildren()
  })

  it('initializes OverlayScrollbars on document.body before mounting React root', async () => {
    const callOrder: string[] = []
    const root = document.createElement('div')
    root.id = 'root'
    document.body.appendChild(root)

    const fakeOptions = { scrollbars: { autoHide: 'scroll' } }
    const overlayScrollbarsSpy = vi.fn<(target: HTMLElement, options: unknown) => void>((target, options) => {
      callOrder.push('OverlayScrollbars')
      expect(target).toBe(document.body)
      expect(options).toBe(fakeOptions)
    })
    const renderSpy = vi.fn<() => void>(() => {
      callOrder.push('render')
    })
    const createRootSpy = vi.fn<(container: Element) => { render: () => void }>(container => {
      callOrder.push('createRoot')
      expect(container).toBe(root)
      return { render: renderSpy }
    })

    vi.doMock('@/assets/global.css', () => ({}))
    vi.doMock('@/locales/main.loader.js', () => ({}))
    vi.doMock('@greypan/app-scrollbars', () => ({
      default: fakeOptions,
      OverlayScrollbars: overlayScrollbarsSpy
    }))
    vi.doMock('react-dom/client', () => ({
      createRoot: createRootSpy
    }))
    vi.doMock('@/app', () => ({
      default: () => null
    }))
    vi.doMock('@/i18n/locale', () => ({
      detectInitialLocale: () => 'zh-CN',
      loadSiteLocale: vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    }))

    await import('@/main')

    expect(overlayScrollbarsSpy).toHaveBeenCalledTimes(1)
    expect(createRootSpy).toHaveBeenCalledTimes(1)
    expect(renderSpy).toHaveBeenCalledTimes(1)
    expect(callOrder).toEqual(['OverlayScrollbars', 'createRoot', 'render'])
  })
})
