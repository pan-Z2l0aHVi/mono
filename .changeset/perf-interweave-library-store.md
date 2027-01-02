---
'@greypan/interweave': patch
---

Optimize shared library and gallery store reactivity, indexing, and search debouncing for 100k-scale collections (shallow-reactive resource store, lazy WeakMap search/sort key cache with shared `Intl.Collator`, single-pass derived facets, and 120ms debounced search input).
