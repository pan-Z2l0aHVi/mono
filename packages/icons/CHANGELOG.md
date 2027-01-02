# @greypan/icons

## 0.3.0

### Minor Changes

- 620753c: Update `@iconify-json/lucide` to `^1.2.171`, adding newly published Lucide icons such as `lucideTagCog`.

## 0.2.0

### Minor Changes

- 1ebf19d: Add the `@iconify-json/boxicons` icon set and expose the `@greypan/icons/boxicons` subpath export.
- 08e8436: Retire `icons.used.json` and build full `@iconify-json/*` icon sets directly into `dist/` with per-set subpath exports (`@greypan/icons/<set>`) while preserving the root `@greypan/icons` API and tree-shaking.
- 7510f77: Add the `iconaut` Iconify set as a tree-shakeable `@greypan/icons/iconaut` subpath export.
- cbf053a: Add `icon-park-outline:game-ps`, `icon-park-outline:puzzle`, and `lucide:package-open` icon exports.
- 555ff6d: Add the public `@greypan/icons/vite` dev-only subpath export (`iconsDevPlugin`, default export `iconsDevPlugin`, `withoutIconOptimizeDeps`, `rewriteIconsToVirtualModules`, `VIRTUAL_ICON_PREFIX`, `IconsDevPlugin`, `IconsDevPluginOptions`) with optional `vite >= 6.0.0` peer dependency. Rewrites static named imports into per-icon virtual modules with empty sourcemaps in Vite dev/serve mode to avoid serving full icon set modules and Vite 8 fallback inline sourcemaps, and supports an `include` option to opt specific `node_modules` files into rewriting without bypassing safety filters.
- fb835bf: Add `lucidePuzzle` icon export for stroke-based draw-lines animation.

### Patch Changes

- d9af25b: Align `pack.target` with the package `browserslist` baseline so published bundles target the same browser matrix.
- a6fc6dc: Compact generated per-set `.d.ts` declarations by aliasing `IconifyIcon` as `I` and batching 50 exports per declaration statement (~50% smaller raw `.d.ts`), and remove redundant sort comparator overhead in `build-icons.ts`. In `@greypan/icons/vite`, add a `config` hook excluding `@greypan/icons` from `optimizeDeps` so Vite's dep scanner does not pre-bundle full icon sets, decouple `hotUpdate` cache eviction from per-environment module graph invalidation (with delete/`ENOENT` handling and `this.environment` scoping), fix `IconsDevPlugin` assignability to `vite.Plugin`, tighten `.d.ts` export parsing to `IconifyIcon`/`I`, guard `.vue` query `type=` blocks with a script allowlist, handle Windows drive-letter casing, and fix line/block comment filtering in `transform`.
- 4419053: Add top-level `types` field matching the root export declaration in `package.json`.
