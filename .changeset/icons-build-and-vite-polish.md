---
'@greypan/icons': patch
---

Compact generated per-set `.d.ts` declarations by aliasing `IconifyIcon` as `I` and batching 50 exports per declaration statement (~50% smaller raw `.d.ts`), and remove redundant sort comparator overhead in `build-icons.ts`. In `@greypan/icons/vite`, add a `config` hook excluding `@greypan/icons` from `optimizeDeps` so Vite's dep scanner does not pre-bundle full icon sets, decouple `hotUpdate` cache eviction from per-environment module graph invalidation (with delete/`ENOENT` handling and `this.environment` scoping), fix `IconsDevPlugin` assignability to `vite.Plugin`, tighten `.d.ts` export parsing to `IconifyIcon`/`I`, guard `.vue` query `type=` blocks with a script allowlist, handle Windows drive-letter casing, and fix line/block comment filtering in `transform`.
