# @greypan/browser-kit

## 5.0.0

### Major Changes

- 9cfffed: Rename `batch-track` transport chunk limits from `maxBatchKB` / `maxBatchSize` to `maxChunkKB` / `maxChunkItems` so they are distinct from batch queue sizing.

### Minor Changes

- 6072960: Export dynamic `canUseDOM()` and `isBrowserOrWorker()` runtime environment guards from `@greypan/browser-kit/env` (and the root entry), and converge internal SSR/DOM checks to use them alongside `globalThis` feature detection.
- e5b6239: Add framework-agnostic `section-hash` module (`@greypan/browser-kit/section-hash`) for debounced scroll-spy URL hash synchronization and anchor recovery.

### Patch Changes

- a07d4de: Refactor tracker batch collection to use the shared batch queue scheduler while preserving chunking, persistence shape, retry semantics, and synchronous stop flushing.
- e3c86fe: Harden file and tracker helpers for DOM-less Node.js / SSR environments:
  
  - Guard `downloadFile` and `beaconTransport` to return cleanly without throwing when `window` or `document` is unavailable.
  - Reject `getImageInfo` with a descriptive error when `Image` is unavailable.
  - Switch `isValidBase64` from `window.atob` to `globalThis.atob`.
  - Add `Blob#arrayBuffer()` fallbacks for `fileToBase64` and `isSameFileType` (`getFileHeader`) when `FileReader` is unavailable.
- 9200526: Improve npm package metadata (`description`, `keywords`) and README badges and related-package links for better discoverability.
- 4419053: Add top-level `types` field matching the root export declaration in `package.json`.
- Updated dependencies [9200526]
- Updated dependencies [a07d4de]
- Updated dependencies [9cfffed]
- Updated dependencies [4419053]
  - @greypan/js-kit@6.0.0

## 4.2.0

### Minor Changes

- b70bd56: Add the `@greypan/browser-kit/expanding-field` subpath and root export providing `bindExpandingField` (along with `ExpandingFieldBinding` and `ExpandingFieldHandle`) to coordinate focus restoration, outside-blur dismissal, sibling-control clicks, and Escape handling for expandable toolbar fields.

### Patch Changes

- Updated dependencies [b70bd56]
  - @greypan/js-kit@5.2.0

## 4.1.1

### Patch Changes

- f87abec: Disable JavaScript and declaration sourcemaps during CI publish builds to reduce published package size and avoid dangling source map references.
- Updated dependencies [f87abec]
  - @greypan/js-kit@5.1.1

## 4.1.0

### Minor Changes

- a670267: Export `./package.json` subpath, switch internal `@greypan/js-kit` dependency to a caret range (`workspace:^`), include the MIT `LICENSE` file in published tarballs, and remove stale DOM events wording from READMEs.

### Patch Changes

- Updated dependencies [a670267]
  - @greypan/js-kit@5.1.0

## 4.0.1

### Patch Changes

- Updated dependencies [e057c53]
  - @greypan/js-kit@5.0.0

## 4.0.0

### Major Changes

- f113d53: Tighten the public plugin composition types returned by tracker plugin factories (`defineTracker`, `defineBatchTrack`, `defineLastWords`, `defineOfflineRestore`, `definePageErrors`).
  
  - Composing plugins with `.use()` now enforces capability compatibility, subtracts satisfied requirements, and models overridden members (such as `track` and `flush`) with last-wins types instead of intersections.
  - Calling `.make()` on plugins with required context capabilities now requires passing the matching context argument.
- 8c4d1cf: Deepen `@greypan/browser-kit` architecture for v4.0.0 across `env`, `storage`, `history-nav`, `shortcut`, and `tracker`:
  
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

### Patch Changes

- b8dd477: Complete npm package metadata (`keywords`, `homepage`, `bugs`, `author`, and `repository.directory`) to improve discoverability on npm.
- Updated dependencies [b8dd477]
- Updated dependencies [f113d53]
  - @greypan/js-kit@4.0.0

## 3.1.3

### Patch Changes

- Updated dependencies [c1bd2ea]
  - @greypan/js-kit@3.3.0

## 3.1.2

### Patch Changes

- f966cdc: Remove the unused `remeda` dependency.

## 3.1.1

### Patch Changes

- Updated dependencies [7eefb10]
  - @greypan/js-kit@3.2.0

## 3.1.0

### Minor Changes

- 9787a15: Remove `"./package.json"` from the package `exports` map.

### Patch Changes

- 8cb3f56: Release offline, page-exit, and page-error listeners through a composable, idempotent tracker `stop()` method.
- Updated dependencies [9787a15]
  - @greypan/js-kit@3.1.0

## 3.0.1

### Patch Changes

- Updated dependencies [3c81816]
  - @greypan/js-kit@3.0.1

## 3.0.0

### Major Changes

- d0a9f32: Clean up duplicated and transport-specific public utilities:
  - Rename `maxBeaconSize` to `maxBatchKB`.
  - Remove `sleep`, `sleepSync`, and `defer`.
  - Move `getFileExtension` and `formatFileSize` to `@greypan/js-kit`.

### Minor Changes

- d0a9f32: Expose narrow tracker capability interfaces (`TrackCapability`, `FlushCapability`, and `PauseCapability`) so plugins depend only on the tracker methods they use.
- d0a9f32: Add a `definePageErrors()` plugin to the Tracker that collects uncaught errors and unhandled promise rejections with error-count limits, signature deduplication, and message/stack truncation.

### Patch Changes

- Updated dependencies [d0a9f32]
  - @greypan/js-kit@3.0.0

## 2.2.0

### Minor Changes

- c310d9f: Add the `transport` option to `defineTracker` for custom single-entry delivery functions `(item: object) => Promise<void> | void` replacing the default `sendBeacon()` / `fetch(keepalive)` adapter.

## 2.1.0

### Minor Changes

- ab8dfb7: Add the `history-nav` module (`defineHistoryNav`) to track real browser history navigation (`canGoBack`, `canGoForward`, `currentEntry`, `entries()`, `currententrychange`) with `sessionStorage` persistence and an idempotent `dispose()` hook.

## 2.0.0

### Major Changes

- 1e52bc4: Overhaul Tracker persistence and retry behavior: preserve duplicate event payloads independently, serialize normal delivery, retain failed events until `resume()`, reconnect, or next initialization, and avoid flushing restored `localStorage` entries while offline on startup. The `localStorage` persistence adapter degrades best-effort to memory-only when storage is unavailable, and `persistenceKey` defaults to the current URL.

### Patch Changes

- Updated dependencies [1e52bc4]
  - @greypan/js-kit@2.0.0

## 1.7.6

### Patch Changes

- 32d3366: Stabilize browser tracker tests under MSW request interception.

## 1.7.2

### Patch Changes

- be4008b: Move `msw` from `peerDependencies` to `devDependencies` and standardize workspace dependency externalization.
- Updated dependencies [be4008b]
  - @greypan/js-kit@1.6.2

## 1.6.1

### Patch Changes

- 8f4643d: Audit and reorganize package dependencies.
- Updated dependencies [8f4643d]
  - @greypan/js-kit@1.5.1

## 1.5.0

### Minor Changes

- 874638d: Refactor the tracker and storage modules.

## 1.4.0

### Minor Changes

- 13802c0: Fix runtime bugs and TypeScript type definitions.
- Updated dependencies [13802c0]
  - @greypan/js-kit@1.3.0

## 1.2.0

### Minor Changes

- 4dfde81: Complete package dependency declarations and fix missing dependencies.

### Patch Changes

- Updated dependencies [4dfde81]
  - @greypan/js-kit@1.1.0

## 1.1.0

### Minor Changes

- Add `getViewportSize` to read the current viewport dimensions.
