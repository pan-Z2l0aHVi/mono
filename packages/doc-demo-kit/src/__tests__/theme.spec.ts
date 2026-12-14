import { describe, expect, it } from 'vite-plus/test'

import {
  DEFAULT_THEME_ACCENT,
  isSidebarWidth,
  isThemeAccent,
  isThemeAppearance,
  isThemeMotion,
  normalizeThemeAccent,
  onAccentFor,
  SIDEBAR_WIDTH_STORAGE_KEY,
  THEME_ACCENT_PRESETS,
  THEME_ACCENT_STORAGE_KEY,
  THEME_APPEARANCE_STORAGE_KEY,
  THEME_MOTION_STORAGE_KEY
} from '../app-shell/theme'

describe('主题存储键', () => {
  it('键名是两端共同的落盘键，改动等于丢掉已有偏好', () => {
    expect(THEME_APPEARANCE_STORAGE_KEY).toBe('theme-appearance')
    expect(THEME_MOTION_STORAGE_KEY).toBe('theme-motion')
    expect(THEME_ACCENT_STORAGE_KEY).toBe('theme-accent')
    expect(SIDEBAR_WIDTH_STORAGE_KEY).toBe('sidebar-width')
  })
})

describe('外观校验', () => {
  it('接受三档外观', () => {
    for (const value of ['light', 'dark', 'system']) expect(isThemeAppearance(value)).toBe(true)
  })

  it('拒绝大小写不符、空值与非字符串', () => {
    for (const value of ['Light', 'auto', '', null, undefined, 1, {}, ['dark']]) {
      expect(isThemeAppearance(value)).toBe(false)
    }
  })
})

describe('动效校验', () => {
  it('接受三档动效', () => {
    for (const value of ['full', 'reduced', 'system']) expect(isThemeMotion(value)).toBe(true)
  })

  it('拒绝外观值与非法输入', () => {
    for (const value of ['light', 'none', '', null, undefined, 0, {}]) expect(isThemeMotion(value)).toBe(false)
  })
})

describe('强调色预设与校验', () => {
  it('包含 8 个预设且首项为默认蓝，前景色覆盖黑白两档对比度', () => {
    expect(THEME_ACCENT_PRESETS).toHaveLength(8)
    expect(DEFAULT_THEME_ACCENT).toBe(THEME_ACCENT_PRESETS[0].value)
    for (const preset of THEME_ACCENT_PRESETS) {
      expect(isThemeAccent(preset.value)).toBe(true)
      expect(onAccentFor(preset.value)).toBe(preset.onAccent)
    }
    expect(onAccentFor('#0088fe')).toBe('#ffffff')
    expect(onAccentFor('#ffbe00')).toBe('#000000')
  })

  it('归一化接受大小写与前后空白，拒绝白名单外的非法值', () => {
    expect(normalizeThemeAccent(' #A54CA4 ')).toBe('#a54ca4')
    expect(normalizeThemeAccent('#0088FE')).toBe('#0088fe')
    for (const value of ['#123456', 'blue', '', null, undefined, 42, {}]) {
      expect(normalizeThemeAccent(value)).toBeNull()
    }
  })
})

describe('侧栏宽度校验', () => {
  it('接受整数与小数 px 长度', () => {
    for (const value of ['240px', '0px', '120px', '12.5px']) expect(isSidebarWidth(value)).toBe(true)
  })

  it('拒绝无单位、其他单位、负数、空白与非字符串', () => {
    for (const value of ['240', '240 px', '240em', '240%', '-1px', ' 240px', 'px', '', null, 240, {}]) {
      expect(isSidebarWidth(value)).toBe(false)
    }
  })
})
