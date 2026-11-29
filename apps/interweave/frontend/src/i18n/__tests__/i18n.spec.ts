// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { formatDate, formatListJoin } from '@/components/library/presentation'
import {
  applyLocale,
  currentLocale,
  formatLocalizedNumber,
  localeReady,
  webUiClearLabel,
  webUiCloseLabel,
  webUiLayoutAriaLabels
} from '@/i18n'

describe('i18n runtime', () => {
  afterEach(async () => {
    vi.restoreAllMocks()
    await applyLocale('zh-CN')
  })

  it('applyLocale 切换语种、同步 documentElement.lang 并更新 web-ui 无障碍标签', async () => {
    await applyLocale('zh-CN')
    expect(localeReady.value).toBe(true)
    expect(currentLocale.value).toBe('zh-CN')
    expect(document.documentElement.lang).toBe('zh-CN')
    expect(webUiCloseLabel()).toBe('关闭')
    expect(webUiClearLabel()).toBe('清空')
    expect(webUiLayoutAriaLabels().mainNavigation).toBe('主导航')

    await applyLocale('en')
    expect(currentLocale.value).toBe('en')
    expect(document.documentElement.lang).toBe('en')
    expect(webUiCloseLabel()).toBe('Close')
    expect(webUiClearLabel()).toBe('Clear')
    expect(webUiLayoutAriaLabels().mainNavigation).toBe('Main navigation')
  })

  it('并发切换语种收敛到最后一次目标', async () => {
    await Promise.all([applyLocale('en'), applyLocale('zh-CN'), applyLocale('en')])
    expect(currentLocale.value).toBe('en')
    expect(document.documentElement.lang).toBe('en')
  })

  it('formatDate 与 formatListJoin 跟随当前生效语种输出中英文格式', async () => {
    const now = Date.now()
    await applyLocale('zh-CN')
    expect(formatDate(now)).toContain('今天')
    expect(formatListJoin(['甲', '乙'])).toBe('甲、乙')

    await applyLocale('en')
    expect(formatDate(now)).toContain('Today')
    expect(formatListJoin(['Exact', 'Name'])).toBe('Exact, Name')
  })

  it('formatLocalizedNumber 按当前生效语种调用 toLocaleString', async () => {
    const spy = vi.spyOn(Number.prototype, 'toLocaleString')

    await applyLocale('en')
    expect(formatLocalizedNumber(12345)).toBe('12,345')
    expect(spy).toHaveBeenLastCalledWith('en')

    await applyLocale('zh-CN')
    expect(formatLocalizedNumber(12345)).toBe('12,345')
    expect(spy).toHaveBeenLastCalledWith('zh-CN')
  })
})
