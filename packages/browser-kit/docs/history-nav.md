# History Nav

`defineHistoryNav(options?)` tracks browser session history as a read-only subset of the Navigation API (`canGoBack`, `canGoForward`, `currentEntry`, `entries()`, `onCurrentEntryChange()`). It patches `history.pushState` / `history.replaceState` without mutating `history.state`, persists snapshots to `sessionStorage`, and restores cleanly on `dispose()`.

## Tracking back/forward availability

Initialize once at app startup (idempotent singleton), subscribe to `onCurrentEntryChange`, and call `dispose()` if you need to restore native `history` methods. The interactive demo below runs in an isolated iframe so it never affects the host page history.

```ts sandbox
import { defineHistoryNav } from '@greypan/browser-kit'

// --- 1. Core API usage ---
const nav = defineHistoryNav({ namespace: 'demo-history-nav' })
const logs: string[] = []

// --- 2. Sandbox interactive DOM ---
let step = 0
const status = document.createElement('pre')
const btn = (label: string, onClick: () => void, variant: 'primary' | 'secondary' | 'glass' = 'glass') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: onClick })

function render(tag?: string) {
  if (tag) logs.unshift(`[${tag}] url=${nav.currentEntry?.url ?? '-'}`)
  status.textContent = `canGoBack=${nav.canGoBack} canGoForward=${nav.canGoForward} entries=${nav.entries().length}\n${logs.slice(0, 4).join('\n')}`
}

nav.onCurrentEntryChange(e => render(e.navigationType))
render('init')
document.body.append(
  btn('Push', () => history.pushState({ step: ++step }, '', `?step=${step}`), 'primary'),
  btn('Replace', () => history.replaceState({ step }, '', `?step=${step}&r=1`), 'secondary'),
  btn('Back', () => history.back(), 'glass'),
  btn('Forward', () => history.forward(), 'glass'),
  status
)
```

## API

| Member                     | Type                      | Description                                                                 |
| -------------------------- | ------------------------- | --------------------------------------------------------------------------- |
| `canGoBack`                | `boolean`                 | Whether an earlier entry exists in the tracked stack                        |
| `canGoForward`             | `boolean`                 | Whether a forward entry exists in the tracked stack                         |
| `currentEntry`             | `HistoryNavEntry \| null` | Active entry (`id`, `key`, `index`, `url`, `sameDocument`, `getState()`)    |
| `entries()`                | `() => HistoryNavEntry[]` | Snapshot of all entries in the current document session                     |
| `onCurrentEntryChange(cb)` | `(cb) => () => void`      | Subscribe to `push`, `replace`, and `traverse` transitions                  |
| `dispose()`                | `() => void`              | Unregister listeners, restore native `history` methods, and clear singleton |
