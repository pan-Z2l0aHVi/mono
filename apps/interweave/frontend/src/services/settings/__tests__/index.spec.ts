import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { applyLocale } from '@/i18n'
import { useSettingsStore } from '@/stores/settings'

import { createSettingsRuntime, PLACEHOLDER_SNAPSHOT } from '../index'

describe('settings placeholder & preview runtime i18n', () => {
  afterEach(async () => {
    await applyLocale('zh-CN')
  })

  it('PLACEHOLDER_SNAPSHOT 的 presets 与 zoomPresets 随当前语种实时翻译，不固化 [i18n-404:*]', async () => {
    await applyLocale('zh-CN')
    expect(PLACEHOLDER_SNAPSHOT.zoomPresets.map(item => item.label)).toEqual(['高效', '标准', '舒适', '关怀'])
    expect(PLACEHOLDER_SNAPSHOT.presets.every(item => !item.label.includes('i18n-404'))).toBe(true)

    await applyLocale('en')
    expect(PLACEHOLDER_SNAPSHOT.zoomPresets.map(item => item.label)).toEqual([
      'Compact',
      'Standard',
      'Comfortable',
      'Large'
    ])
    expect(PLACEHOLDER_SNAPSHOT.presets.map(item => item.label)).toEqual([
      'Blue',
      'Purple',
      'Pink',
      'Red',
      'Orange',
      'Yellow',
      'Green',
      'Gray'
    ])
  })

  it('PreviewSettingsRuntime 切换语种后 get/update 返回的快照均按当前语种输出刻度与色板名称', async () => {
    const runtime = createSettingsRuntime()
    await applyLocale('zh-CN')
    const zhSnap = await runtime.get()
    expect(zhSnap.zoomPresets.map(item => item.label)).toEqual(['高效', '标准', '舒适', '关怀'])

    const enSnap = await runtime.update({ locale: 'en' })
    await applyLocale('en')
    expect(enSnap.resolvedLocale).toBe('en')
    expect(enSnap.zoomPresets.map(item => item.label)).toEqual(['Compact', 'Standard', 'Comfortable', 'Large'])
    expect(enSnap.zoomPresets.every(item => !item.label.includes('i18n-404'))).toBe(true)
  })

  it('PreviewSettingsRuntime.resetSettings 恢复指定/多个/全部分区默认值', async () => {
    const runtime = createSettingsRuntime()
    await runtime.update({
      locale: 'en',
      appearance: 'dark',
      accent: '#ffbe00',
      reducedMotion: true,
      videoThumbnailRandomFrame: true,
      minimizeToTrayOnClose: true,
      autoLaunch: true,
      autoCheckUpdates: true,
      zoom: 120,
      uiFontSize: 18,
      codeFontSize: 16,
      mcpEnabled: true,
      mcpPort: 39000
    })

    const generalReset = await runtime.resetSettings(['general'])
    expect(generalReset.locale).toBe('system')
    expect(generalReset.minimizeToTrayOnClose).toBe(false)
    expect(generalReset.autoLaunch).toBe(false)
    expect(generalReset.autoCheckUpdates).toBe(false)
    expect(generalReset.mcpEnabled).toBe(false)
    expect(generalReset.mcpPort).toBe(38416)
    expect(generalReset.appearance).toBe('dark')
    expect(generalReset.accent).toBe('#ffbe00')
    expect(generalReset.reducedMotion).toBe(true)
    expect(generalReset.videoThumbnailRandomFrame).toBe(true)
    expect(generalReset.zoom).toBe(120)
    expect(generalReset.uiFontSize).toBe(18)
    expect(generalReset.codeFontSize).toBe(16)

    await runtime.update({
      locale: 'en',
      minimizeToTrayOnClose: true,
      autoLaunch: true,
      autoCheckUpdates: true,
      mcpEnabled: true,
      mcpPort: 39001
    })
    const appearanceReset = await runtime.resetSettings(['appearance'])
    expect(appearanceReset.appearance).toBe('system')
    expect(appearanceReset.accent).toBe('#0088fe')
    expect(appearanceReset.reducedMotion).toBe(false)
    expect(appearanceReset.videoThumbnailRandomFrame).toBe(false)
    expect(appearanceReset.zoom).toBe(100)
    expect(appearanceReset.uiFontSize).toBe(14)
    expect(appearanceReset.codeFontSize).toBe(12)
    expect(appearanceReset.locale).toBe('en')
    expect(appearanceReset.minimizeToTrayOnClose).toBe(true)
    expect(appearanceReset.autoLaunch).toBe(true)
    expect(appearanceReset.autoCheckUpdates).toBe(true)
    expect(appearanceReset.mcpEnabled).toBe(true)
    expect(appearanceReset.mcpPort).toBe(39001)
  })

  it('PreviewSettingsRuntime.resetSettings 支持多分区与空数组恢复全部默认值', async () => {
    const runtime = createSettingsRuntime()
    await runtime.update({
      locale: 'en',
      appearance: 'dark',
      accent: '#ffbe00',
      reducedMotion: true,
      videoThumbnailRandomFrame: true,
      minimizeToTrayOnClose: true,
      autoLaunch: true,
      autoCheckUpdates: true,
      zoom: 120,
      uiFontSize: 18,
      codeFontSize: 16,
      mcpEnabled: true,
      mcpPort: 39000
    })

    const bothReset = await runtime.resetSettings(['general', 'appearance', 'general'])
    expect(bothReset.locale).toBe('system')
    expect(bothReset.mcpPort).toBe(38416)
    expect(bothReset.appearance).toBe('system')
    expect(bothReset.zoom).toBe(100)

    await runtime.update({ locale: 'en', appearance: 'dark', accent: '#ffbe00', mcpPort: 39002, zoom: 120 })
    const allReset = await runtime.resetSettings([])
    expect(allReset.locale).toBe('system')
    expect(allReset.appearance).toBe('system')
    expect(allReset.accent).toBe('#0088fe')
    expect(allReset.mcpPort).toBe(38416)
    expect(allReset.zoom).toBe(100)
  })

  it('经 Pinia settings store 缓存读取 zoomPresets/presets 时，applyLocale 切换语种后响应式失效并刷新', async () => {
    setActivePinia(createPinia())
    const store = useSettingsStore()

    await applyLocale('zh-CN')
    expect(store.zoomPresets.map(item => item.label)).toEqual(['高效', '标准', '舒适', '关怀'])

    await applyLocale('en')
    expect(store.zoomPresets.map(item => item.label)).toEqual(['Compact', 'Standard', 'Comfortable', 'Large'])
    expect(store.presets.map(item => item.label)).toEqual([
      'Blue',
      'Purple',
      'Pink',
      'Red',
      'Orange',
      'Yellow',
      'Green',
      'Gray'
    ])
  })
})
