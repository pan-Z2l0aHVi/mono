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
