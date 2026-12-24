import { describe, expect, it } from 'vite-plus/test'

import { canUseDOM, env, isBrowserOrWorker } from '..'
import { createEnv, type EnvHost } from '../detect'

function makeBrowserHost(overrides: {
  userAgent?: string
  platform?: string
  vendor?: string
  maxTouchPoints?: number
  ontouchstart?: unknown
  inIframe?: boolean
  throwOnTop?: boolean
  standalone?: boolean
  omitMatchMedia?: boolean
}): EnvHost {
  const nav = {
    userAgent: overrides.userAgent ?? '',
    platform: overrides.platform ?? '',
    vendor: overrides.vendor ?? '',
    maxTouchPoints: overrides.maxTouchPoints ?? 0
  }

  const win: NonNullable<EnvHost['window']> & { ontouchstart?: unknown } = {
    navigator: nav
  }
  win.self = win
  if (overrides.throwOnTop) {
    Object.defineProperty(win, 'top', {
      get() {
        throw new DOMException('Blocked a frame with origin', 'SecurityError')
      }
    })
  } else {
    win.top = overrides.inIframe ? {} : win
  }

  if (!overrides.omitMatchMedia) {
    win.matchMedia = (query: string) => ({
      matches: Boolean(overrides.standalone) && /display-mode:\s*standalone/.test(query)
    })
  }

  if ('ontouchstart' in overrides) {
    win.ontouchstart = overrides.ontouchstart
  }

  return {
    window: win,
    document: {},
    navigator: nav
  }
}

describe('env 测试', () => {
  it('浏览器环境下 isBrowser 为真、isSsr 为假，两者互补', () => {
    expect(env.isBrowser).toBe(true)
    expect(env.isSsr).toBe(false)
  })

  it('桌面 Chromium 环境走桌面分支：isMobile 假、isDesktop 真', () => {
    expect(navigator.userAgent).toMatch(/Chrome\/\d+/)
    expect(env.isMobile).toBe(false)
    expect(env.isDesktop).toBe(true)
  })

  it('getter 被解构后仍能求值，不依赖 this', () => {
    const { isDesktop, isWebview, isIos, isPWA } = env
    expect(typeof isDesktop).toBe('boolean')
    expect(typeof isWebview).toBe('boolean')
    expect(typeof isIos).toBe('boolean')
    expect(typeof isPWA).toBe('boolean')
  })

  it('UA 派生的判断在模块加载时快照，之后改 userAgent 不影响结果', () => {
    const before = env.isWeChat
    const original = navigator.userAgent

    try {
      Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 MicroMessenger/8.0', configurable: true })
      expect(env.isWeChat).toBe(before)
      expect(env.isWeChat).toBe(/MicroMessenger/i.test(original))
    } finally {
      Object.defineProperty(navigator, 'userAgent', { value: original, configurable: true })
    }
  })

  it('isPWA 按当前 display-mode 实时求值', () => {
    const original = window.matchMedia
    let standalone = false
    window.matchMedia = ((query: string) => ({
      matches: standalone && /display-mode:\s*standalone/.test(query),
      media: query
    })) as typeof window.matchMedia

    try {
      expect(env.isPWA).toBe(false)
      standalone = true
      expect(env.isPWA).toBe(true)
    } finally {
      window.matchMedia = original
    }
  })

  describe('createEnv 全平台与 SSR 矩阵', () => {
    it('SSR 宿主（无 window/document/navigator，模拟 Node 20）全部 17 项安全求值不抛错', () => {
      const ssr = createEnv({})
      expect(ssr.isBrowser).toBe(false)
      expect(ssr.isSsr).toBe(true)
      expect(ssr.isDesktop).toBe(true)
      expect(ssr.isMobile).toBe(false)
      expect(ssr.isAndroid).toBe(false)
      expect(ssr.isIos).toBe(false)
      expect(ssr.isIpadOs).toBe(false)
      expect(ssr.isWeChat).toBe(false)
      expect(ssr.isAlipay).toBe(false)
      expect(ssr.isDingTalk).toBe(false)
      expect(ssr.isIframe).toBe(false)
      expect(ssr.isPWA).toBe(false)
      expect(ssr.isWebview).toBe(false)
      expect(ssr.isTouchSupported).toBe(false)
      expect(ssr.isChrome).toBe(false)
      expect(ssr.isSafari).toBe(false)
      expect(ssr.isFirefox).toBe(false)
    })

    it('准确识别 Android / iOS / iPadOS（含 MacIntel + maxTouchPoints > 1）', () => {
      const android = createEnv(
        makeBrowserHost({
          userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
          vendor: 'Google Inc.'
        })
      )
      expect(android.isAndroid).toBe(true)
      expect(android.isIos).toBe(false)
      expect(android.isMobile).toBe(true)
      expect(android.isDesktop).toBe(false)
      expect(android.isChrome).toBe(true)
      expect(android.isSafari).toBe(false)

      const iphone = createEnv(
        makeBrowserHost({
          userAgent:
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
          vendor: 'Apple Computer, Inc.'
        })
      )
      expect(iphone.isIos).toBe(true)
      expect(iphone.isIpadOs).toBe(false)
      expect(iphone.isSafari).toBe(true)
      expect(iphone.isChrome).toBe(false)

      const ipadDesktopUa = createEnv(
        makeBrowserHost({
          userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
          platform: 'MacIntel',
          maxTouchPoints: 5,
          vendor: 'Apple Computer, Inc.'
        })
      )
      expect(ipadDesktopUa.isIpadOs).toBe(true)
      expect(ipadDesktopUa.isTouchSupported).toBe(true)
    })

    it('准确识别微信、支付宝、钉钉、WebView 与 Firefox', () => {
      const wechat = createEnv(
        makeBrowserHost({
          userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1.15 Mobile/15E148 MicroMessenger/8.0.40'
        })
      )
      expect(wechat.isWeChat).toBe(true)
      expect(wechat.isWebview).toBe(true)
      expect(wechat.isAlipay).toBe(false)

      const alipay = createEnv(makeBrowserHost({ userAgent: 'Mozilla/5.0 (Linux; Android 13; wv) AlipayClient/10.5' }))
      expect(alipay.isAlipay).toBe(true)
      expect(alipay.isWebview).toBe(true)

      const dingtalk = createEnv(makeBrowserHost({ userAgent: 'Mozilla/5.0 DingTalk/7.0' }))
      expect(dingtalk.isDingTalk).toBe(true)

      const firefox = createEnv(
        makeBrowserHost({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0' })
      )
      expect(firefox.isFirefox).toBe(true)
      expect(firefox.isChrome).toBe(false)
    })

    it('isIframe 处理同源、非 iframe 与跨域 SecurityError（返回 true）', () => {
      expect(createEnv(makeBrowserHost({ inIframe: false })).isIframe).toBe(false)
      expect(createEnv(makeBrowserHost({ inIframe: true })).isIframe).toBe(true)
      expect(createEnv(makeBrowserHost({ throwOnTop: true })).isIframe).toBe(true)
    })

    it('isPWA 在缺失 window.matchMedia 时安全返回 false，且支持 ontouchstart 实时检测', () => {
      const noMatchMedia = createEnv(makeBrowserHost({ omitMatchMedia: true, ontouchstart: null }))
      expect(noMatchMedia.isPWA).toBe(false)
      expect(noMatchMedia.isTouchSupported).toBe(true)
    })
  })

  describe('canUseDOM 与 isBrowserOrWorker', () => {
    it('在浏览器环境下均返回 true', () => {
      expect(canUseDOM()).toBe(true)
      expect(isBrowserOrWorker()).toBe(true)
    })
  })
})
