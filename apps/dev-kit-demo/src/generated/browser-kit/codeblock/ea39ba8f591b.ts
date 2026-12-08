import { defineHistoryNav } from '@greypan/browser-kit'

// --- 1. Core API usage ---
const nav = defineHistoryNav({ namespace: 'demo-history-nav' })
const logs: string[] = []

// --- 2. Sandbox interactive DOM ---
let step = 0
const status = document.createElement('pre')
const btn = (label: string, onClick: () => void) =>
  Object.assign(document.createElement('button'), { type: 'button', textContent: label, onclick: onClick })

function render(tag?: string) {
  if (tag) logs.unshift(`[${tag}] url=${nav.currentEntry?.url ?? '-'}`)
  status.textContent = `canGoBack=${nav.canGoBack} canGoForward=${nav.canGoForward} entries=${nav.entries().length}\n${logs.slice(0, 4).join('\n')}`
}

nav.onCurrentEntryChange(e => render(e.navigationType))
render('init')
document.body.append(
  btn('Push', () => history.pushState({ step: ++step }, '', `?step=${step}`)),
  btn('Replace', () => history.replaceState({ step }, '', `?step=${step}&r=1`)),
  btn('Back', () => history.back()),
  btn('Forward', () => history.forward()),
  status
)
