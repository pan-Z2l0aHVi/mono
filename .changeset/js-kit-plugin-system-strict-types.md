---
'@greypan/js-kit': major
---

Tighten the `plugin-system` TypeScript type system for sound composition and inference: enforce contravariant dependency typing and invariant output checking on `Plugin<C, D>`, reject incompatible upstream outputs and disjoint external dependencies at `.use()`, preserve base unions on optional overrides and overlapping index/template-literal keys via `Overwrite`, subtract only required known keys in `SubtractProvided`, preserve callback contextual typing in `make()`, align `PluginMade<T>` with overwrite semantics, and explicitly export `BatchEmitterOptions` and `BatchEmitterController` for `defineBatchEmitter`.
