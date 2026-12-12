// cspell:ignore IsMaximised

import { Events, Window as WailsWindow } from '@wailsio/runtime'

import * as OSService from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service/osservice'
import { BrowserSnapshot } from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/webbrowser/models'

import { createEmptySnapshot, type WebPreviewBridge, type WindowAction } from './types'

const WEB_PREVIEW_STATE_EVENT = 'web-preview:state'

export function createWailsWebPreviewBridge(): WebPreviewBridge {
  return {
    getState() {
      return OSService.GetWebPreviewState()
    },
    subscribeState(handler) {
      return Events.On(WEB_PREVIEW_STATE_EVENT, event => {
        const payload = Array.isArray(event.data) ? event.data[0] : event.data
        handler(payload && typeof payload === 'object' ? BrowserSnapshot.createFrom(payload) : createEmptySnapshot())
      })
    },
    setPinned(pinned: boolean) {
      return OSService.SetWebPreviewPinned(pinned)
    },
    activateTab(tabId: string) {
      return OSService.ActivateWebPreviewTab(tabId)
    },
    closeTab(tabId: string) {
      return OSService.CloseWebPreviewTab(tabId)
    },
    closeOtherTabs(tabId: string) {
      return OSService.CloseOtherWebPreviewTabs(tabId)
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
    dismissNotice() {
      return OSService.DismissWebPreviewNotice()
    },
    async setTheme(dark: boolean) {
      await OSService.SetWebPreviewTheme(dark)
    },
    async windowAction(action: WindowAction) {
      await OSService.WebPreviewWindowAction(action)
    },
    async isWindowMaximized() {
      try {
        return await WailsWindow.IsMaximised()
      } catch {
        return false
      }
    }
  }
}
