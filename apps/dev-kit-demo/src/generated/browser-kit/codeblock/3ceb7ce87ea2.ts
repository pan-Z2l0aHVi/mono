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
