import type { SiteLocale } from '@/i18n/locale'
import type { SiteTheme } from '@/utils/theme'

export const DEMO_SETTINGS_MESSAGE_TYPE = 'interweave-demo:settings'

/**
 * Resolve the base URL of `@greypan/interweave-demo`.
 *
 * Priority:
 * 1. Explicit `VITE_INTERWEAVE_DEMO_URL` override (useful for local dual-server dev).
 * 2. Sibling `/interweave-demo/` derived from current `BASE_URL` (e.g. `/mono/official-website/` -> `/mono/interweave-demo/`).
 */
export function resolveInterweaveDemoBaseUrl(
  baseUrl: string = import.meta.env.BASE_URL || '/',
  envOverride: string | undefined = import.meta.env.VITE_INTERWEAVE_DEMO_URL
): string {
  const trimmedOverride = envOverride?.trim()
  if (trimmedOverride) {
    return trimmedOverride.endsWith('/') ? trimmedOverride : `${trimmedOverride}/`
  }

  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  if (normalizedBase.endsWith('/official-website/')) {
    return `${normalizedBase.slice(0, -'official-website/'.length)}interweave-demo/`
  }
  return '/mono/interweave-demo/'
}

export interface BuildDemoUrlOptions {
  chrome?: 'macos'
  baseUrl?: string
  envOverride?: string
}

export function buildInterweaveDemoUrl(
  theme: SiteTheme,
  locale: SiteLocale,
  options: BuildDemoUrlOptions = {}
): string {
  const demoBase = resolveInterweaveDemoBaseUrl(options.baseUrl, options.envOverride)
  const params = new URLSearchParams({
    theme,
    lang: locale
  })
  if (options.chrome) {
    params.set('chrome', options.chrome)
  }
  return `${demoBase}?${params.toString()}`
}

export function postInterweaveDemoSettings(
  iframe: HTMLIFrameElement | null,
  theme: SiteTheme,
  locale: SiteLocale
): void {
  const targetWindow = iframe?.contentWindow
  if (!targetWindow) return
  try {
    targetWindow.postMessage(
      {
        type: DEMO_SETTINGS_MESSAGE_TYPE,
        theme,
        lang: locale
      },
      '*'
    )
  } catch {
    // Ignore cross-origin postMessage edge cases while iframe is navigating.
  }
}
