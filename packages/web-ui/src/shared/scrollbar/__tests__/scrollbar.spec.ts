import { afterEach, describe, expect, it } from 'vite-plus/test'

import { isApplePlatform, syncRootScrollbarWidth } from '@/shared/scrollbar'

describe('isApplePlatform', () => {
  it('优先依据 userAgentData.platform 判断 Apple 与非 Apple 平台', () => {
    expect(isApplePlatform({ userAgentData: { platform: 'macOS' }, platform: 'Win32' })).toBe(true)
    expect(isApplePlatform({ userAgentData: { platform: 'iOS' }, platform: 'Linux x86_64' })).toBe(true)
    expect(isApplePlatform({ userAgentData: { platform: 'Windows' }, platform: 'MacIntel' })).toBe(false)
    expect(isApplePlatform({ userAgentData: { platform: 'Linux' } })).toBe(false)
  })

  it('无 userAgentData 时回退到 platform 与 userAgent', () => {
    expect(isApplePlatform({ platform: 'MacIntel' })).toBe(true)
    expect(isApplePlatform({ platform: 'iPhone' })).toBe(true)
    expect(isApplePlatform({ platform: 'Win32' })).toBe(false)
    expect(isApplePlatform({ platform: 'Linux x86_64' })).toBe(false)
    expect(isApplePlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' })).toBe(true)
    expect(isApplePlatform({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })).toBe(false)
    expect(isApplePlatform({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })).toBe(false)
  })
})

describe('syncRootScrollbarWidth', () => {
  afterEach(() => {
    document.documentElement.style.removeProperty('--wui-scrollbar-width')
  })

  it('Apple 平台不写入 --wui-scrollbar-width，保持默认 auto', () => {
    document.documentElement.style.removeProperty('--wui-scrollbar-width')
    syncRootScrollbarWidth(document, { userAgentData: { platform: 'macOS' } })
    expect(document.documentElement.style.getPropertyValue('--wui-scrollbar-width')).toBe('')
  })

  it('Windows 与 Linux 平台写入 --wui-scrollbar-width: thin', () => {
    syncRootScrollbarWidth(document, { userAgentData: { platform: 'Windows' } })
    expect(document.documentElement.style.getPropertyValue('--wui-scrollbar-width')).toBe('thin')

    document.documentElement.style.removeProperty('--wui-scrollbar-width')
    syncRootScrollbarWidth(document, { platform: 'Linux x86_64' })
    expect(document.documentElement.style.getPropertyValue('--wui-scrollbar-width')).toBe('thin')
  })

  it('尊重调用方已显式设置的 --wui-scrollbar-width', () => {
    document.documentElement.style.setProperty('--wui-scrollbar-width', 'auto')
    syncRootScrollbarWidth(document, { userAgentData: { platform: 'Windows' } })
    expect(document.documentElement.style.getPropertyValue('--wui-scrollbar-width')).toBe('auto')
  })
})
