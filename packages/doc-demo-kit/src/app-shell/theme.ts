export type ThemeAppearance = 'light' | 'dark' | 'system'
export type ThemeMotion = 'full' | 'reduced' | 'system'

/*
 * shell 状态持久化共用的存储键与校验器（`state.ts` 内部实现细节，不从包根入口导出）。
 * 落盘统一由 `state.ts` 经 `@greypan/browser-kit` 的 `local` 完成，并兼容早期 JSON 编码的旧数据。
 */
export const THEME_APPEARANCE_STORAGE_KEY = 'theme-appearance'
export const THEME_MOTION_STORAGE_KEY = 'theme-motion'
export const SIDEBAR_WIDTH_STORAGE_KEY = 'sidebar-width'

/** 侧栏默认宽度（px）。 */
const DEFAULT_SIDEBAR_WIDTH = 240
/** 直接写进 layout `sidebar-width` 的 CSS 长度。 */
export const DEFAULT_SIDEBAR_WIDTH_PX = `${DEFAULT_SIDEBAR_WIDTH}px`

const THEME_APPEARANCES: ReadonlySet<string> = new Set(['light', 'dark', 'system'])
const THEME_MOTIONS: ReadonlySet<string> = new Set(['full', 'reduced', 'system'])
const SIDEBAR_WIDTH_PATTERN = /^\d+(\.\d+)?px$/

export function isThemeAppearance(value: unknown): value is ThemeAppearance {
  return typeof value === 'string' && THEME_APPEARANCES.has(value)
}

export function isThemeMotion(value: unknown): value is ThemeMotion {
  return typeof value === 'string' && THEME_MOTIONS.has(value)
}

/** 只接受 `px` 长度（`240px`、`12.5px`）：layout 的受控值与拖拽回写都用这个形态。 */
export function isSidebarWidth(value: unknown): value is string {
  return typeof value === 'string' && SIDEBAR_WIDTH_PATTERN.test(value)
}
