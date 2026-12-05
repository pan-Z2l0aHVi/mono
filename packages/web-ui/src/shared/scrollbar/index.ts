import scrollbarStyle from '@/assets/scrollbar.css?inline'

export { scrollbarStyle }

export interface PlatformNavigatorLike {
  platform?: string
  userAgent?: string
  userAgentData?: {
    platform?: string
  }
}

const APPLE_UA_DATA_PLATFORM_RE = /^(macOS|iOS|iPadOS)$/i
const APPLE_PLATFORM_RE = /Mac|iPhone|iPad|iPod/i
const APPLE_USER_AGENT_RE = /Macintosh|Mac OS X|iPhone|iPad|iPod/i

/**
 * 判断运行环境是否为 Apple 平台（macOS / iOS / iPadOS）。
 *
 * Apple 平台默认使用系统级覆盖式（overlay）滚动条，保持 `scrollbar-width: auto` 即可拥有
 * 原生粗细与淡入淡出质感，设成 `thin` 反而显得过细；Windows 与 Linux 桌面端默认是占布局
 * 宽度的经典滚动条，需要通过 `--wui-scrollbar-width: thin` 收窄。
 */
export function isApplePlatform(
  nav: PlatformNavigatorLike | undefined = typeof navigator !== 'undefined' ? navigator : undefined
): boolean {
  if (!nav) return false

  const uaPlatform = nav.userAgentData?.platform?.trim()
  if (uaPlatform) return APPLE_UA_DATA_PLATFORM_RE.test(uaPlatform)

  const platform = nav.platform?.trim()
  if (platform) return APPLE_PLATFORM_RE.test(platform)

  const userAgent = nav.userAgent?.trim()
  if (userAgent) return APPLE_USER_AGENT_RE.test(userAgent)

  return false
}

/**
 * 按当前运行平台向 `document.documentElement` 同步 `--wui-scrollbar-width`。
 *
 * - 非 Apple 桌面端（Windows / Linux 等）：写入 `thin`；
 * - Apple 平台：保持未设置，使 `.wui-scroll` 回退到 `auto`；
 * - 若调用方已显式在 `documentElement.style` 设置 `--wui-scrollbar-width`，则尊重既有值不覆盖。
 */
export function syncRootScrollbarWidth(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
  nav: PlatformNavigatorLike | undefined = typeof navigator !== 'undefined' ? navigator : undefined
): void {
  const rootStyle = doc?.documentElement?.style
  if (!rootStyle) return
  if (isApplePlatform(nav)) return
  if (rootStyle.getPropertyValue('--wui-scrollbar-width').trim()) return
  rootStyle.setProperty('--wui-scrollbar-width', 'thin')
}

syncRootScrollbarWidth()
