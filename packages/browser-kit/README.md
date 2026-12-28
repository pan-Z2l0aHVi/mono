# @greypan/browser-kit

[![npm version](https://img.shields.io/npm/v/@greypan/browser-kit)](https://www.npmjs.com/package/@greypan/browser-kit)
[![npm downloads](https://img.shields.io/npm/dm/@greypan/browser-kit)](https://www.npmjs.com/package/@greypan/browser-kit)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@greypan/browser-kit)](https://bundlephobia.com/package/@greypan/browser-kit)
[![node version](https://img.shields.io/node/v/@greypan/browser-kit)](https://www.npmjs.com/package/@greypan/browser-kit)
[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/@greypan/browser-kit)](https://www.npmjs.com/package/@greypan/browser-kit)

> Framework-free browser utilities for namespaced storage, composable telemetry tracking, environment detection, DOM metrics, file handling, clipboard, and same-document history navigation.

English | [简体中文](./README.CN.md)

**Online Docs:** [Dev Kit Demo](https://greypan.com/mono/dev-kit-demo/browser-kit/getting-started)

- Targets modern browsers (`Chrome >= 111`, `Edge >= 111`, `Safari / iOS >= 16.4`, `Firefox >= 128`).
- Works without React, Vue, or Angular.
- Published as native ES modules with `"sideEffects": false` and subpath exports (`@greypan/browser-kit/<module>`).
- Ships `.d.ts` declarations for the root entry and every subpath.

## Install

```npm
npm install @greypan/browser-kit
```

```pnpm
pnpm add @greypan/browser-kit
```

```bun
bun add @greypan/browser-kit
```

```yarn
yarn add @greypan/browser-kit
```

Import from `@greypan/browser-kit` or directly from a module subpath such as `@greypan/browser-kit/storage`.

## Quick start

### Namespaced storage with TTL

`defineLocal(namespace?)` and `defineSession(namespace?)` return a cached singleton per namespace. Values are stored with metadata so expired keys return the default value and are removed on read.

```ts
import { defineLocal } from '@greypan/browser-kit/storage'

const storage = defineLocal('my-app')

storage.set('user', { name: 'Alice' })
storage.get<{ name: string }>('user') // { name: 'Alice' }

// Expire after one hour (ms)
storage.set('token', 'abc123', 3_600_000)

// Listen for changes made in other tabs on the same origin
const unwatch = storage.watch<{ name: string }>('user', (next, prev) => {
  console.log('user changed in another tab', next, prev)
})
unwatch()
```

### Composable telemetry tracker

Start with `defineTracker()` and layer capabilities with `.use()`. Register `defineBatchTrack()` before `defineLastWords()` and `definePageErrors()` so page exit flushes drain the batch buffer and captured page errors go through batching.

```ts
import {
  defineBatchTrack,
  defineLastWords,
  defineOfflineRestore,
  definePageErrors,
  defineTracker
} from '@greypan/browser-kit/tracker'

const tracker = defineTracker({
  url: '/api/track',
  persistenceKey: 'main-app'
})
  .use(defineBatchTrack({ defaultBatchDelay: 500, maxChunkKB: 64 }))
  .use(defineOfflineRestore())
  .use(defineLastWords())
  .use(definePageErrors({ maxErrors: 20, dedupeWindowMs: 5_000 }))
  .make()

tracker.track({ event: 'page_view', path: '/' })

// Detach global listeners on teardown (does not clear the outbox)
tracker.stop()
```

### Clipboard and history navigation

```ts
import { copyToClipboard } from '@greypan/browser-kit/copy'
import { defineHistoryNav } from '@greypan/browser-kit/history-nav'

await copyToClipboard('https://example.com/share')
await copyToClipboard(new Blob(['<b>Copied</b>'], { type: 'text/html' }))

const nav = defineHistoryNav({ namespace: 'my-app' })
const stop = nav.onCurrentEntryChange(({ from, navigationType }) => {
  console.log(navigationType, from?.url, '->', nav.currentEntry?.url)
})

if (nav.canGoBack) {
  history.back()
}

stop()
```

## Modules

| Subpath                                | Key exports                                                                                        | Use case                                                                                             | Docs                                             |
| -------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `@greypan/browser-kit/storage`         | `defineStorage`, `defineLocal`, `defineSession`, `local`, `session`                                | Composable `localStorage` / `sessionStorage` with TTL, quota cleanup, and cross-tab `watch()`        | [`docs/storage.md`](./docs/storage.md)           |
| `@greypan/browser-kit/tracker`         | `defineTracker`, `defineBatchTrack`, `defineOfflineRestore`, `defineLastWords`, `definePageErrors` | Composable telemetry queue with batching, 64 KB splitting, offline resume, exit flush, page errors   | [`docs/tracker.md`](./docs/tracker.md)           |
| `@greypan/browser-kit/env`             | `env`, `canUseDOM`, `isBrowserOrWorker`                                                            | Dynamic DOM/worker runtime guards and lazy UA/feature flags (OS, browser, WebView, iframe, PWA, SSR) | [`docs/env.md`](./docs/env.md)                   |
| `@greypan/browser-kit/dom`             | `getViewportSize`, `getRootScrollTop`, `getRootScrollLeft`                                         | Viewport size and root scroll offsets with SSR fallbacks                                             | [`docs/dom.md`](./docs/dom.md)                   |
| `@greypan/browser-kit/expanding-field` | `bindExpandingField` (`ExpandingFieldBinding`, `ExpandingFieldHandle`)                             | Focus, outside-blur, sibling-control click, and Escape dismissal for expandable toolbar fields       | -                                                |
| `@greypan/browser-kit/file`            | `downloadFile`, `getImageInfo`, `isValidBase64`, `base64ToFile`, `fileToBase64`, `isSameFileType`  | Streamed file download with progress, image size, Base64 conversion, and magic-number type checks    | [`docs/file.md`](./docs/file.md)                 |
| `@greypan/browser-kit/copy`            | `copyToClipboard`                                                                                  | Clipboard writes for strings and `Blob`s with MIME support and fallback                              | [`docs/copy.md`](./docs/copy.md)                 |
| `@greypan/browser-kit/history-nav`     | `defineHistoryNav`                                                                                 | Read-only same-document navigation stack (`canGoBack`, `canGoForward`, `entries()`)                  | [`docs/history-nav.md`](./docs/history-nav.md)   |
| `@greypan/browser-kit/section-hash`    | `createSectionHashController`, `resolveActiveSectionId`, `decodeHashId`, `encodeHashFragment`      | Debounced scroll-spy URL hash sync and anchor recovery with async mount/layout compensation          | [`docs/section-hash.md`](./docs/section-hash.md) |

## Compatibility and boundaries

- In SSR, `dom` helpers return `0` or `{ width: 0, height: 0 }`, `defineHistoryNav()` returns a no-op instance, and `env` getters read safely without throwing (`env.isSsr` and `env.isDesktop` return `true`, all other flags return `false`). `storage` reads, writes, and `watch()` fail silently, and tracker lifecycle plugins (`defineLastWords`, `defineOfflineRestore`, `definePageErrors`) do nothing while keeping `stop()`. Browser-only modules (`file`, `copy`) require a browser environment.
- In private browsing or sandboxed iframes where `localStorage` or `sessionStorage` throws `SecurityError`, `storage.set()` returns `false` and `storage.get()` returns the default value. On `QuotaExceededError`, `storage.set()` clears expired keys in the current namespace and retries once. `defineTracker()` falls back to an in-memory outbox if persistence fails (at-least-once delivery).
- Native `storage` events only fire in other tabs on the same origin, never in the tab that called `set()`. Use `BroadcastChannel` or app state for same-tab updates.
- The default tracker transport tries `navigator.sendBeacon()` first, then falls back to `fetch(url, { method: 'POST', keepalive: true, mode: 'no-cors' })`. Both send JSON as `text/plain` to skip CORS preflight. Pass a custom `transport` to `defineTracker()` to override this.
- When running multiple trackers on one origin, give each `defineTracker()` call a distinct `persistenceKey` so their `localStorage` keys (`tracker:queue:<persistenceKey>`) do not collide.
- `copyToClipboard()` delegates to `copy-to-clipboard`, using `navigator.clipboard` in secure contexts and falling back to `document.execCommand('copy')`. For a `Blob`, it reads the text and picks the MIME type from `options.format || blob.type || 'text/plain'`.
- `defineHistoryNav()` is an idempotent singleton that tracks same-document navigation (`pushState`, `replaceState`, `popstate`, `hashchange`) in its own stack saved to `sessionStorage` (or memory if blocked), without touching `history.state`. Cross-document loads and `'reload'` detection are out of scope. Call `dispose()` to restore native `history.pushState` and `history.replaceState`.

## Related packages

- [`@greypan/js-kit`](https://www.npmjs.com/package/@greypan/js-kit) — Framework-free TypeScript utilities and composable plugin builder.
- [`@greypan/web-ui`](https://www.npmjs.com/package/@greypan/web-ui) — Cross-framework Lit 3 Web Components for React, Vue 3, and vanilla JS.
- [`@greypan/codeblock-sandbox`](https://www.npmjs.com/package/@greypan/codeblock-sandbox) — Framework-agnostic same-origin iframe codeblock sandbox SDK and Vite plugin.
- [`@greypan/deps-reload`](https://www.npmjs.com/package/@greypan/deps-reload) — Vite and Webpack dev-server plugin for auto-reloading local dependency builds.

## License

MIT
