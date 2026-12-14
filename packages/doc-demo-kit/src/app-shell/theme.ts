export type ThemeAppearance = 'light' | 'dark' | 'system'
export type ThemeMotion = 'full' | 'reduced' | 'system'

export type ThemeAccentId = 'blue' | 'purple' | 'pink' | 'red' | 'orange' | 'yellow' | 'green' | 'gray'

export interface ThemeAccentPreset {
  readonly id: ThemeAccentId
  readonly value: ThemeAccent
  readonly onAccent: '#ffffff' | '#000000'
}

/**
 * 8 个预设强调色，对齐 `apps/interweave/backend/settings/settings.go` 的色板与 Apple 3:1
 * 前景对比度规则（橙/黄/绿配 `#000000`，其余配 `#ffffff`）。
 * 仅导出稳定标识与色值数据，不含自然语言文案（wuchale 只扫描各宿主 demo 的源码）。
 */
export const THEME_ACCENT_PRESETS = [
  { id: 'blue', value: '#0088fe', onAccent: '#ffffff' },
  { id: 'purple', value: '#a54ca4', onAccent: '#ffffff' },
  { id: 'pink', value: '#f54096', onAccent: '#ffffff' },
  { id: 'red', value: '#ff4b53', onAccent: '#ffffff' },
  { id: 'orange', value: '#ff8616', onAccent: '#000000' },
  { id: 'yellow', value: '#ffbe00', onAccent: '#000000' },
  { id: 'green', value: '#61bf45', onAccent: '#000000' },
  { id: 'gray', value: '#8c8c8c', onAccent: '#ffffff' }
] as const

export type ThemeAccent = (typeof THEME_ACCENT_PRESETS)[number]['value']

export const DEFAULT_THEME_ACCENT: ThemeAccent = THEME_ACCENT_PRESETS[0].value

/*
 * shell 状态持久化共用的存储键与校验器（`state.ts` 内部实现细节，不从包根入口导出）。
 * 落盘统一由 `state.ts` 经 `@greypan/browser-kit` 的 `local` 完成，并兼容早期 JSON 编码的旧数据。
 */
export const THEME_APPEARANCE_STORAGE_KEY = 'theme-appearance'
export const THEME_MOTION_STORAGE_KEY = 'theme-motion'
export const THEME_ACCENT_STORAGE_KEY = 'theme-accent'
export const SIDEBAR_WIDTH_STORAGE_KEY = 'sidebar-width'

/** 侧栏默认宽度（px）。 */
const DEFAULT_SIDEBAR_WIDTH = 240
/** 直接写进 layout `sidebar-width` 的 CSS 长度。 */
export const DEFAULT_SIDEBAR_WIDTH_PX = `${DEFAULT_SIDEBAR_WIDTH}px`

const THEME_APPEARANCES: ReadonlySet<string> = new Set(['light', 'dark', 'system'])
const THEME_MOTIONS: ReadonlySet<string> = new Set(['full', 'reduced', 'system'])
const THEME_ACCENT_MAP: ReadonlyMap<string, ThemeAccentPreset> = new Map(
  THEME_ACCENT_PRESETS.map(preset => [preset.value, preset])
)
const SIDEBAR_WIDTH_PATTERN = /^\d+(\.\d+)?px$/

export function isThemeAppearance(value: unknown): value is ThemeAppearance {
  return typeof value === 'string' && THEME_APPEARANCES.has(value)
}

export function isThemeMotion(value: unknown): value is ThemeMotion {
  return typeof value === 'string' && THEME_MOTIONS.has(value)
}

/** 归一化强调色输入（去空白 + 小写）并匹配预设白名单；非法返回 `null`。 */
export function normalizeThemeAccent(value: unknown): ThemeAccent | null {
  if (typeof value !== 'string') return null
  const normalized = value.trim().toLowerCase()
  const preset = THEME_ACCENT_MAP.get(normalized)
  return preset ? preset.value : null
}

export function isThemeAccent(value: unknown): value is ThemeAccent {
  return typeof value === 'string' && THEME_ACCENT_MAP.has(value)
}

export function onAccentFor(accent: ThemeAccent): '#ffffff' | '#000000' {
  return THEME_ACCENT_MAP.get(accent)?.onAccent ?? '#ffffff'
}

/** 只接受 `px` 长度（`240px`、`12.5px`）：layout 的受控值与拖拽回写都用这个形态。 */
export function isSidebarWidth(value: unknown): value is string {
  return typeof value === 'string' && SIDEBAR_WIDTH_PATTERN.test(value)
}
