# @greypan/js-kit

## 6.0.0

### Major Changes

- 9cfffed: Rename the single-item queue API for clarity: `defineQueue` becomes `defineConsumeQueue`, `QueueOptions` / `QueueController` / `QueueConsumeResult` become `SingleQueueOptions` / `SingleQueueController` / `SingleQueueConsumeResult`, and the legacy `defineBatchEmitter` API (including `BatchEmitterOptions` and `BatchEmitterController`) is removed. `BatchSchedule` now uses `kind` instead of `mode` (`{ kind: 'microtask' }`, `{ kind: 'delay', ms }`).

### Minor Changes

- a07d4de: Add `defineBatchQueue` with immediate, microtask, macrotask, and delay batching, batch and in-flight limits, pause/resume/flush controls, per-item result promises, and void mode with `onBatchError`.

### Patch Changes

- 9200526: Improve npm package metadata (`description`, `keywords`) and README badges and related-package links for better discoverability.
- 4419053: Add top-level `types` field matching the root export declaration in `package.json`.

## 5.2.0

### Minor Changes

- b70bd56: Add `createDelayedVisibility` (along with `DelayedVisibilityPhase`, `DelayedVisibilitySnapshot`, `DelayedVisibilityClock`, `DelayedVisibilityOptions`, and `DelayedVisibilityCore`) to `@greypan/js-kit/timer` and the root entry for anti-flicker delayed visibility state management with idempotent `dispose()` and safe delay clamping.

## 5.1.1

### Patch Changes

- f87abec: Disable JavaScript and declaration sourcemaps during CI publish builds to reduce published package size and avoid dangling source map references.

## 5.1.0

### Minor Changes

- a670267: Add explicit `./utility-types` type-only export and `./package.json` subpath export, and include the MIT `LICENSE` file in published tarballs.

## 5.0.0

### Major Changes

- e057c53: Tighten the `plugin-system` TypeScript type system for sound composition and inference: enforce contravariant dependency typing and invariant output checking on `Plugin<C, D>`, reject incompatible upstream outputs and disjoint external dependencies at `.use()`, preserve base unions on optional overrides and overlapping index/template-literal keys via `Overwrite`, subtract only required known keys in `SubtractProvided`, preserve callback contextual typing in `make()`, align `PluginMade<T>` with overwrite semantics, and explicitly export `BatchEmitterOptions` and `BatchEmitterController` for `defineBatchEmitter`.

## 4.0.0

### Major Changes

- f113d53: Tighten `definePlugin` / `Plugin<C, D>` type contracts and fix edge-case bugs in queue, timer, batch emitter, `andThen`, and `clamp`.
  
  - **Breaking (`Plugin<C, D>` / `definePlugin` / `PluginMade<T>`)**:
    - `.use()` now verifies that upstream capabilities (`C`) satisfy downstream requirements (`E`), subtracts satisfied keys from remaining requirements, and rejects conflicting external requirements (`D` vs `Omit<E, keyof C>`).
    - `.use()`, `make()`, and `PluginMade<T>` now model last-wins property overrides (`Overwrite`) instead of intersections (`C & U`), and guard `Omit` against index-signature types.
    - `make()` now requires the `ctx` argument when `D` has required keys, while keeping `ctx` optional when `D` has no required keys.
  - **Fixes**:
    - `defineQueue` / `defineAckQueue`: prevent synchronous `onConsume` re-entrancy via `enqueue()` from spawning a parallel drain, and prevent synchronous `resume()` inside `onConsume` from triggering an infinite microtask retry spin.
    - `defineControllableInterval`: preserve accurate remaining time across repeated `pause()`/`resume()` cycles, clear the timer handle before invoking `callback()` so `pause()` inside a callback works reliably, and lazily read `globalThis.setTimeout`/`clearTimeout`.
    - `defineBatchEmitter`: lazily read `globalThis.setTimeout`/`clearTimeout` and check timer handles with `!== null`.
    - `andThen` (`@greypan/js-kit/rust`): widen error inference to `Result<U, E1 | E2>` while preserving 3-type-argument compatibility, and document `unwrap()` non-throwing semantics.
    - `clamp`: normalize `-0` results to `0`.

### Patch Changes

- b8dd477: Complete npm package metadata (`keywords`, `homepage`, `bugs`, `author`, and `repository.directory`) to improve discoverability on npm.

## 3.3.0

### Minor Changes

- c1bd2ea: Add a bilingual (`zh-CN` / `en`) 12-hour relative time formatter (`formatRelativeTime`) supporting today, yesterday, two days ago, and absolute date fallbacks.

## 3.2.0

### Minor Changes

- 7eefb10: Add `rust.andThen(result, next)` for chaining `Result` and `Promise<Result>` values without manual `await` boilerplate at each step.

## 3.1.0

### Minor Changes

- 9787a15: Remove `"./package.json"` from the package `exports` map.

## 3.0.1

### Patch Changes

- 3c81816: Fix `defineControllableInterval` so calling `stop()` from inside the timer callback permanently stops rescheduling.

## 3.0.0

### Major Changes

- d0a9f32: Remove unused public APIs and simplify `safeCall`:
  - Remove `asyncCompose`, the event-emitter plugin, the Go paradigm helper, random utilities, the `./go` subpath export, and the `nanoid` dependency.
  - Change `safeCall(fn, options?)` to accept a zero-argument thunk with an optional `onError` handler.

### Minor Changes

- d0a9f32: Add string and number utilities for file extension detection and human-readable file size formatting.

## 2.0.0

### Major Changes

- 1e52bc4: Replace `defineLoopQueue` (removed without an alias) with `defineQueue` (removes items after `onConsume`) and `defineAckQueue` (removes items after the `onConsume` Promise fulfills). Both require `onConsume` and support optional synchronous `onPersist` snapshots (persist-before-commit, fail-closed on persistence errors) and `onConsumeError` observers.

## 1.6.2

### Patch Changes

- be4008b: Standardize workspace dependency externalization patterns in the package build configuration.

## 1.5.1

### Patch Changes

- 8f4643d: Audit and reorganize package dependencies.

## 1.3.0

### Minor Changes

- 13802c0: Fix runtime bugs and TypeScript type definitions.

## 1.1.0

### Minor Changes

- 4dfde81: Complete package dependency declarations and fix missing dependencies.
