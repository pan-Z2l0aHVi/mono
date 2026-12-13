---
'@greypan/browser-kit': major
---

Deepen `@greypan/browser-kit` architecture for v4.0.0 across `env`, `storage`, `history-nav`, `shortcut`, and `tracker`:

- **Breaking (`shortcut`)**: Remove `@greypan/browser-kit/shortcut` (`on`/`off`) and migrate all internal callers to native `addEventListener`.
- **Breaking (`storage`)**: Export composable deep core `defineStorage(type, options)` (built on `definePlugin`) with `defineLocal`/`defineSession`/`local`/`session` as cached presets; remove public `clearUseless()` (expired entries remain auto-swept on `QuotaExceededError`); fix `has(null) === true`, `watch()` `storageArea` / `e.key === null` / SSR safety, and `clear()` fast path.
- **Breaking (`tracker`)**:
  - Remove `computeDataSize` from public `TrackCapability` / `Tracker`.
  - Align `definePageErrors` event envelope to `{ event: 'page_error', timestamp, payload: { ...metadata, error } }` and add synchronous re-entrancy protection.
  - Introduce 3-state `stop()` lifecycle (`active -> stopping -> stopped`) with `stop(): void` (pauses queue, flushes batch buffers to persisted outbox with zero network, freezes persistence) and `stop({ flush: true }): Promise<void>`.
  - Make `.use()` plugin registration order completely order-independent via private `WeakMap` internal hooks (`wrapTrack`, `wrapFlush`, `onStop`).
  - Upgrade `defineBatchTrack` to O(N) pre-serialization with dirty-item isolation (`onDrop`), linear chunking by `maxBatchSize` (default `2000`) and `maxBatchKB` (default `64`), and opt-in `dropOversized` (default `false`).
- **Improvements (`env`, `history-nav`)**:
  - Make all 17 `env` flags SSR/Node 20-safe (optional chaining when `navigator` is undefined, `SecurityError`-safe `isIframe`, `typeof matchMedia === 'function'` guard in `isPWA`) with a dual-track static/live contract.
  - Refactor `history-nav` into a private pure stack state machine + closure factory with chained-safe `dispose()`, `init -> dispose -> re-init` support, and `namespace` mismatch warning.
