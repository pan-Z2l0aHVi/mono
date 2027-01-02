// @vitest-environment jsdom

import '@greypan/web-ui'

import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createApp, h, nextTick } from 'vue'

import type { ExtensionState } from '@/services/extensions'

import ExtensionDetailDrawer from '../index.vue'

function makeExtension(options: { installed: boolean; enabled: boolean; hasSettings: boolean }): ExtensionState {
  return {
    manifest: {
      schemaVersion: 1,
      id: 'builtin.rss-ext',
      version: '0.1.0',
      locales: {
        'zh-CN': {
          name: 'RSS 订阅扩展',
          summary: '自动拉取订阅',
          description: '支持 RSS / Atom / JSON Feed 订阅'
        }
      },
      connectivity: 'online',
      frontend: options.hasSettings
        ? {
            settings: {
              entry: 'dist/settings.mjs',
              section: 'library'
            }
          }
        : undefined
    },
    source: 'builtin',
    installed: options.installed,
    enabled: options.enabled
  }
}

function mountDrawer(ext: ExtensionState, onOpenSettings = vi.fn<(extension: ExtensionState) => void>()) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({
    render: () =>
      h(ExtensionDetailDrawer, {
        open: true,
        extension: ext,
        mobile: false,
        logoUrl: null,
        sizeText: '1.2 MB',
        installing: false,
        updating: false,
        hasUpdate: false,
        installProgress: { id: ext.manifest.id, downloaded: 0, total: 0, percent: 0 },
        installProgressText: '',
        uninstalling: false,
        onOpenSettings
      })
  })
  app.mount(host)
  return {
    host,
    onOpenSettings,
    close: () => {
      app.unmount()
      host.remove()
    }
  }
}

describe('ExtensionDetailDrawer open-settings', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('shows open-settings button only when installed, enabled, and declaring frontend.settings, and emits open-settings', async () => {
    const enabledExt = makeExtension({ installed: true, enabled: true, hasSettings: true })
    const mounted = mountDrawer(enabledExt)
    try {
      await nextTick()
      const btn = mounted.host.querySelector<HTMLButtonElement>('[data-extension-detail-open-settings-button]')
      expect(btn).not.toBeNull()
      expect(btn?.textContent?.trim()).toBe('打开设置')

      btn?.click()
      expect(mounted.onOpenSettings).toHaveBeenCalledTimes(1)
      expect(mounted.onOpenSettings).toHaveBeenCalledWith(enabledExt)
    } finally {
      mounted.close()
    }

    for (const variant of [
      makeExtension({ installed: true, enabled: false, hasSettings: true }),
      makeExtension({ installed: false, enabled: false, hasSettings: true }),
      makeExtension({ installed: true, enabled: true, hasSettings: false })
    ]) {
      const hiddenMounted = mountDrawer(variant)
      try {
        await nextTick()
        expect(hiddenMounted.host.querySelector('[data-extension-detail-open-settings-button]')).toBeNull()
      } finally {
        hiddenMounted.close()
      }
    }
  })
})
