import { catppuccinTypescriptReact } from '@greypan/icons/catppuccin'
import { thesvgColorVue } from '@greypan/icons/thesvg-color'
import { vscodeIconsFileTypeJsOfficial, vscodeIconsFileTypeTypescriptOfficial } from '@greypan/icons/vscode-icons'
import type { IconifyIcon } from '@iconify/types'

/** 示例页的工具条在 React 与 Vue 两份源码之间切换：`tsx` 围栏属于 React，`vue` 围栏属于 Vue。 */
export const FLAVORS = ['react', 'vue'] as const

export type Flavor = (typeof FLAVORS)[number]

export const FLAVOR_LABELS: Record<Flavor, string> = { react: 'React', vue: 'Vue' }

/** 围栏语言名对应的运行时；`bash`、`html`、`css` 这类纯源码围栏没有 flavor，只显示语言标签。 */
export function flavorOf(lang: string | undefined): Flavor | null {
  if (lang === 'tsx') return 'react'
  if (lang === 'vue') return 'vue'
  return null
}

/**
 * 框架切换器的品牌图标，统一来自 `@greypan/icons` 的 Iconify 资产：
 * - React 使用 `catppuccin:typescript-react`
 * - Vue 使用 `thesvg-color:vue`
 */
export const FLAVOR_ICONS: Readonly<Record<Flavor, IconifyIcon>> = {
  vue: thesvgColorVue,
  react: catppuccinTypescriptReact
}

/** 两个图标都自带完整配色，无需宿主追加文字颜色类。 */
export const FLAVOR_ICON_CLASS: Record<Flavor, string> = { react: '', vue: '' }

/** 纯 JS/TS 工具库文档站使用的源码切换集合：默认 TS，支持切换 JS。 */
export const TS_JS_FLAVORS = ['ts', 'js'] as const

export type TsJsFlavor = (typeof TS_JS_FLAVORS)[number]

export const TS_JS_FLAVOR_LABELS: Record<TsJsFlavor, string> = { ts: 'TS', js: 'JS' }

export function tsJsFlavorOf(lang: string | undefined): TsJsFlavor | null {
  if (lang === 'ts' || lang === 'typescript') return 'ts'
  if (lang === 'js' || lang === 'javascript') return 'js'
  return null
}

export const TS_JS_FLAVOR_ICONS: Readonly<Record<TsJsFlavor, IconifyIcon>> = {
  ts: vscodeIconsFileTypeTypescriptOfficial,
  js: vscodeIconsFileTypeJsOfficial
}

export const TS_JS_FLAVOR_ICON_CLASS: Record<TsJsFlavor, string> = { ts: '', js: '' }
