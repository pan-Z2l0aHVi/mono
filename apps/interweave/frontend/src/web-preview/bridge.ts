import { Events } from '@wailsio/runtime'

import * as OSService from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service/osservice'
import { BrowserSnapshot } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/webbrowser/models'

import { createEmptySnapshot, type WebPreviewBridge, type WebPreviewWindowAction } from './types'

const WEB_PREVIEW_STATE_EVENT = 'web-preview:state'

function normalizeSnapshot(raw: unknown): BrowserSnapshot {
  if (!raw || typeof raw !== 'object') {
    return createEmptySnapshot()
  }
  const snap = BrowserSnapshot.createFrom(raw)
  snap.tabs = Array.isArray(snap.tabs) ? snap.tabs : []
  return snap
}

export function createWailsWebPreviewBridge(): WebPreviewBridge {
  return {
    async getState() {
      const state = await OSService.GetWebPreviewState()
      return normalizeSnapshot(state)
    },
    subscribeState(handler) {
      return Events.On(WEB_PREVIEW_STATE_EVENT, event => {
        const payload = Array.isArray(event.data) ? event.data[0] : event.data
        handler(normalizeSnapshot(payload))
      })
    },
    async setPinned(pinned: boolean) {
      return normalizeSnapshot(await OSService.SetWebPreviewPinned(pinned))
    },
    async activateTab(tabId: string) {
      return normalizeSnapshot(await OSService.ActivateWebPreviewTab(tabId))
    },
    async closeTab(tabId: string) {
      return normalizeSnapshot(await OSService.CloseWebPreviewTab(tabId))
    },
    async closeOtherTabs(tabId: string) {
      return normalizeSnapshot(await OSService.CloseOtherWebPreviewTabs(tabId))
    },
    async goBack(tabId: string) {
      await OSService.WebPreviewGoBack(tabId)
    },
    async goForward(tabId: string) {
      await OSService.WebPreviewGoForward(tabId)
    },
    async reload(tabId: string) {
      await OSService.WebPreviewReload(tabId)
    },
    async stop(tabId: string) {
      await OSService.WebPreviewStop(tabId)
    },
    async retryTab(tabId: string) {
      await OSService.WebPreviewRetryTab(tabId)
    },
    async openTabExternal(tabId: string) {
      await OSService.OpenWebPreviewTabExternal(tabId)
    },
    async openExternalUrl(url: string) {
      await OSService.OpenExternal(url)
    },
    async copyText(text: string) {
      try {
        await OSService.WriteClipboardText(text)
      } catch {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text)
        }
      }
    },
    async dismissNotice() {
      return normalizeSnapshot(await OSService.DismissWebPreviewNotice())
    },
    async setTheme(dark: boolean) {
      await OSService.SetWebPreviewTheme(dark)
    },
    async windowAction(action: WebPreviewWindowAction) {
      await OSService.WebPreviewWindowAction(action)
    }
  }
}
