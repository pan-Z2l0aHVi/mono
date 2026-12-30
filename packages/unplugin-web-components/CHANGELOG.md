# @greypan/unplugin-web-components

## 1.7.0

### Minor Changes

- e3c86fe: Add an optional `ssr?: boolean` option (defaulting to `true` to preserve existing behavior). When set to `false`, component auto-import injection is skipped for Vite SSR environments (both Vite 6+ `environment.config.consumer === 'server'` and Vite 5 `options.ssr === true`) and Webpack pure-Node targets (`node`, `async-node`, and versioned variants, while preserving injection for `web`, `false`, and `node-webkit`).

### Patch Changes

- 9200526: Improve npm package metadata (`description`, `keywords`) and add related-package links in README for better discoverability.
- fe8800f: Upgrade `unplugin` runtime dependency to `^3.8.0`.
- Updated dependencies [9200526]
- Updated dependencies [a07d4de]
- Updated dependencies [9cfffed]
- Updated dependencies [4419053]
  - @greypan/js-kit@6.0.0

## 1.6.0

### Minor Changes

- a670267: Export `./package.json` subpath, declare semver `peerDependencies` (`vite: >=5.0.0`, `webpack: ^5.0.0`) instead of workspace catalog aliases, switch internal `@greypan/js-kit` dependency to a caret range (`workspace:^`), include the MIT `LICENSE` file in published tarballs, and update README install commands and Vite examples.

### Patch Changes

- Updated dependencies [a670267]
  - @greypan/js-kit@5.1.0

## 1.5.5

### Patch Changes

- Updated dependencies [e057c53]
  - @greypan/js-kit@5.0.0

## 1.5.4

### Patch Changes

- b8dd477: Complete npm package metadata (`keywords`, `homepage`, `bugs`, `author`, and `repository.directory`) to improve discoverability on npm.
- Updated dependencies [b8dd477]
- Updated dependencies [f113d53]
  - @greypan/js-kit@4.0.0

## 1.5.3

### Patch Changes

- 0024151: Split README install blocks into separate `npm`, `pnpm`, `bun`, and `yarn` fences for segmented switcher rendering.

## 1.5.2

### Patch Changes

- Updated dependencies [c1bd2ea]
  - @greypan/js-kit@3.3.0

## 1.5.1

### Patch Changes

- Updated dependencies [7eefb10]
  - @greypan/js-kit@3.2.0

## 1.5.0

### Minor Changes

- 9787a15: Remove `"./package.json"` from the package `exports` map.

### Patch Changes

- Updated dependencies [9787a15]
  - @greypan/js-kit@3.1.0

## 1.4.4

### Patch Changes

- 3c81816: Fix uppercase and mixed-case kebab web component tags in `.vue`, `.jsx`, and `.tsx` sources not being auto-imported by aligning the fast-path pre-filter with the case-insensitive tag matching regexes.
- Updated dependencies [3c81816]
  - @greypan/js-kit@3.0.1

## 1.4.3

### Patch Changes

- Updated dependencies [d0a9f32]
  - @greypan/js-kit@3.0.0

## 1.4.2

### Patch Changes

- Updated dependencies [1e52bc4]
  - @greypan/js-kit@2.0.0

## 1.4.0

### Minor Changes

- 28a8dc5: Add `transformIndexHtml` auto-import support to the `/vite` entry for Vite HTML entry points, scanning case-insensitive kebab-case custom elements and injecting deduplicated static module imports into `<head>` while skipping quoted attributes, RAWTEXT/RCDATA regions, and HTML comments.
- 28a8dc5: Fix React directive prologue handling (preserving full module-top directive prologues) and Vue `<script>` / `<script setup>` injection boundaries (skipping `<script setup src>`). Clarify that only `/vite` and `/webpack` entries are published, with HTML injection exclusive to Vite.

## 1.3.2

### Patch Changes

- be4008b: Fix `/vite` subpath import examples in the README and standardize workspace dependency externalization.
- Updated dependencies [be4008b]
  - @greypan/js-kit@1.6.2

## 1.2.4

### Patch Changes

- 8f4643d: Audit and reorganize package dependencies.
- Updated dependencies [8f4643d]
  - @greypan/js-kit@1.5.1

## 1.1.0

### Minor Changes

- 4dfde81: Complete package dependency declarations and fix missing dependencies.

### Patch Changes

- Updated dependencies [4dfde81]
  - @greypan/js-kit@1.1.0
