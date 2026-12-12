import '@/assets/global.css'

import { createApp } from 'vue'

import { waitForRuntimeConfig } from '@/services/runtime'

import WebPreviewApp from './WebPreviewApp.vue'

export async function mountWebPreview(): Promise<void> {
  await waitForRuntimeConfig()
  createApp(WebPreviewApp).mount('#app')
}
