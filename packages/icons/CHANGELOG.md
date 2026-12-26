# @greypan/icons

## 0.2.0

### Minor Changes

- 08e8436: Retire `icons.used.json` and build full `@iconify-json/*` icon sets directly into `dist/` with per-set subpath exports (`@greypan/icons/<set>`) while preserving the root `@greypan/icons` API and tree-shaking.
- cbf053a: Add `icon-park-outline:game-ps`, `icon-park-outline:puzzle`, and `lucide:package-open` icon exports.
- fb835bf: Add `lucidePuzzle` icon export for stroke-based draw-lines animation.

### Patch Changes

- d9af25b: Align `pack.target` with the package `browserslist` baseline so published bundles target the same browser matrix.
