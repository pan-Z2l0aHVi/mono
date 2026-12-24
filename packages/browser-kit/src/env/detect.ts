export interface EnvNavigatorLike {
  userAgent?: string
  platform?: string
  vendor?: string
  maxTouchPoints?: number
}

export interface EnvWindowLike {
  self?: unknown
  top?: unknown
  matchMedia?: (query: string) => { matches: boolean }
  ontouchstart?: unknown
  navigator?: EnvNavigatorLike
}

export interface EnvHost {
  window?: EnvWindowLike
  document?: unknown
  navigator?: EnvNavigatorLike
}

/**
 * 运行时判断是否处于具备 `window` 与 `document` 的 DOM 环境。
 * 每次调用动态求值，兼容测试中动态 stub / unstub 全局变量。
 */
export function canUseDOM(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined'
}

/**
 * 运行时判断是否处于浏览器主线程或 Web Worker（存在 `window` 或 `self`），用于排除纯 Node/SSR。
 */
export function isBrowserOrWorker(): boolean {
  return typeof window !== 'undefined' || typeof self !== 'undefined'
}

export function createEnv(host: EnvHost = globalThis as unknown as EnvHost) {
  const isBrowser = typeof host.window !== 'undefined' && typeof host.document !== 'undefined'
  const startupNav = isBrowser ? (host.window?.navigator ?? host.navigator) : undefined
  const ua = startupNav?.userAgent ?? ''
  const platform = startupNav?.platform ?? ''
  const vendor = startupNav?.vendor ?? ''
  const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)

  const getMaxTouchPoints = () => {
    if (!isBrowser) return 0
    const nav = host.window?.navigator ?? host.navigator
    return nav?.maxTouchPoints ?? 0
  }

  return {
    get isAndroid() {
      return /Android/i.test(ua)
    },
    get isIos() {
      return /iPad|iPhone|iPod/i.test(ua)
    },
    get isIpadOs() {
      return /iPad/i.test(ua) || (isBrowser && platform === 'MacIntel' && getMaxTouchPoints() > 1)
    },

    get isWeChat() {
      return /MicroMessenger/i.test(ua)
    },
    get isAlipay() {
      return /AlipayClient/i.test(ua)
    },
    get isDingTalk() {
      return /DingTalk/i.test(ua)
    },
    get isIframe() {
      if (!isBrowser) return false
      try {
        return host.window!.self !== host.window!.top
      } catch {
        // 跨域受限 iframe 读取 window.top 会抛 SecurityError，此时必处于 iframe 内
        return true
      }
    },
    get isPWA() {
      return (
        isBrowser &&
        typeof host.window?.matchMedia === 'function' &&
        host.window.matchMedia('(display-mode: standalone)').matches
      )
    },
    get isWebview() {
      return /WebView|wv|u7/i.test(ua) || (isMobile && /AppleWebKit/i.test(ua) && !/Safari/i.test(ua))
    },
    get isSsr() {
      return !isBrowser
    },
    get isBrowser() {
      return isBrowser
    },

    get isMobile() {
      return isMobile
    },
    get isDesktop() {
      return !isMobile
    },
    get isTouchSupported() {
      return isBrowser && ('ontouchstart' in host.window! || getMaxTouchPoints() > 0)
    },

    get isChrome() {
      return /Chrome/i.test(ua) && /Google Inc/.test(vendor)
    },
    get isSafari() {
      return /Safari/i.test(ua) && /Apple Computer/.test(vendor)
    },
    get isFirefox() {
      return /Firefox/i.test(ua)
    }
  }
}
