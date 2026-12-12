import '@/assets/global.css'

import { createApp } from 'vue'

import { applyLocale } from '@/i18n'
import { waitForRuntimeConfig } from '@/services/runtime'
import { createSettingsRuntime, type ResolvedLocale } from '@/services/settings'

import WebPreviewApp from './WebPreviewApp.vue'

function detectFallbackLocale(): ResolvedLocale {
  if (typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh')) {
    return 'zh-CN'
  }
  return 'en'
}

export async function mountWebPreview(): Promise<void> {
  await waitForRuntimeConfig()

  const settingsRuntime = createSettingsRuntime()
  let initialLocale: ResolvedLocale = detectFallbackLocale()
  try {
    const snapshot = await settingsRuntime.get()
    initialLocale = snapshot.resolvedLocale
  } catch {
    // 无 Wails 运行时或首次读取失败时回落到浏览器语言
  }

  await applyLocale(initialLocale)
  settingsRuntime.onChanged(snapshot => {
    void applyLocale(snapshot.resolvedLocale)
  })

  createApp(WebPreviewApp).mount('#app')
}
