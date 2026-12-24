# Environment

`env` exposes lazy boolean getters for inspecting the current runtime, browser engine, operating system, container (WeChat, Alipay, DingTalk, iframe, PWA, WebView), and input capabilities. All getters degrade safely under SSR.

## Inspecting runtime flags

Read properties directly from `env` to branch UI or feature behavior.

```ts sandbox
import { env } from '@greypan/browser-kit'

// --- 1. Core API usage ---
const snapshot = {
  isBrowser: env.isBrowser,
  isSsr: env.isSsr,
  isMobile: env.isMobile,
  isDesktop: env.isDesktop,
  isTouchSupported: env.isTouchSupported,
  isChrome: env.isChrome,
  isSafari: env.isSafari,
  isFirefox: env.isFirefox,
  isIframe: env.isIframe,
  isPWA: env.isPWA
}

// --- 2. Sandbox interactive DOM ---
const out = document.createElement('pre')
out.textContent = Object.entries(snapshot)
  .map(([k, v]) => `${k}: ${v ? '✓' : '·'}`)
  .join('\n')
document.body.append(out)
```

## Properties

- **Runtime**: `isBrowser`, `isSsr`, `isIframe`, `isPWA`, `isWebview`
- **Device & input**: `isMobile`, `isDesktop`, `isTouchSupported`
- **OS**: `isAndroid`, `isIos`, `isIpadOs`
- **Browser**: `isChrome`, `isSafari`, `isFirefox`
- **Super-app containers**: `isWeChat`, `isAlipay`, `isDingTalk`

## Runtime guards

For dynamic checks evaluated on every call (returning `false` in SSR or pure Node, and compatible with `vi.stubGlobal` in tests):

- `canUseDOM()`: returns `typeof window !== 'undefined' && typeof document !== 'undefined'`
- `isBrowserOrWorker()`: returns `typeof window !== 'undefined' || typeof self !== 'undefined'`
