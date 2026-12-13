---
'@greypan/js-kit': major
---

Tighten `definePlugin` / `Plugin<C, D>` type contracts and fix edge-case bugs in queue, timer, batch emitter, `andThen`, and `clamp`.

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
