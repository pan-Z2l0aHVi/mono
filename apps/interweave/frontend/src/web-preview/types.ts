import {
  NoticeKind,
  TabStatus,
  type BrowserSnapshot,
  type Notice,
  type TabError,
  type TabState
} from '../../bindings/github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/webbrowser/models'

export { NoticeKind, TabStatus }
export type { BrowserSnapshot, Notice, TabError, TabState }

export type WebPreviewWindowAction = 'minimize' | 'toggle_maximize' | 'close'

export interface WebPreviewBridge {
  getState(): Promise<BrowserSnapshot>
  subscribeState(handler: (snapshot: BrowserSnapshot) => void): () => void
  setPinned(pinned: boolean): Promise<BrowserSnapshot>
  activateTab(tabId: string): Promise<BrowserSnapshot>
  closeTab(tabId: string): Promise<BrowserSnapshot>
  closeOtherTabs(tabId: string): Promise<BrowserSnapshot>
  goBack(tabId: string): Promise<void>
  goForward(tabId: string): Promise<void>
  reload(tabId: string): Promise<void>
  stop(tabId: string): Promise<void>
  retryTab(tabId: string): Promise<void>
  openTabExternal(tabId: string): Promise<void>
  openExternalUrl(url: string): Promise<void>
  copyText(text: string): Promise<void>
  dismissNotice(): Promise<BrowserSnapshot>
  setTheme(dark: boolean): Promise<void>
  windowAction(action: WebPreviewWindowAction): Promise<void>
}

export function createEmptySnapshot(): BrowserSnapshot {
  return {
    visible: false,
    pinned: false,
    sourceResourceId: '',
    activeTabId: '',
    tabs: [],
    maxTabs: 12,
    notice: null
  }
}
