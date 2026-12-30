# @greypan/deps-reload

## 1.5.1

### Patch Changes

- fe8800f: Upgrade `unplugin` runtime dependency to `^3.8.0`.
- 9200526: Improve npm package metadata (`description`, `keywords`) and add related-package links in README for better discoverability.
- Updated dependencies [9200526]
- Updated dependencies [a07d4de]
- Updated dependencies [9cfffed]
- Updated dependencies [4419053]
  - @greypan/js-kit@6.0.0

## 1.5.0

### Minor Changes

- a670267: Export `./package.json` subpath, declare semver `peerDependencies` (`vite: >=6.0.0`, `webpack: ^5.0.0`) instead of workspace catalog aliases, replace the `vite-plus` type import with `vite`, switch internal `@greypan/js-kit` dependency to a caret range (`workspace:^`), include the MIT `LICENSE` file in published tarballs, and update README install commands and Vite examples.

### Patch Changes

- Updated dependencies [a670267]
  - @greypan/js-kit@5.1.0

## 1.4.5

### Patch Changes

- Updated dependencies [e057c53]
  - @greypan/js-kit@5.0.0

## 1.4.4

### Patch Changes

- b8dd477: Complete npm package metadata (`keywords`, `homepage`, `bugs`, `author`, and `repository.directory`) to improve discoverability on npm.
- Updated dependencies [b8dd477]
- Updated dependencies [f113d53]
  - @greypan/js-kit@4.0.0

## 1.4.3

### Patch Changes

- 0024151: Split README install blocks into separate `npm`, `pnpm`, `bun`, and `yarn` fences for segmented switcher rendering.

## 1.4.2

### Patch Changes

- Updated dependencies [c1bd2ea]
  - @greypan/js-kit@3.3.0

## 1.4.1

### Patch Changes

- Updated dependencies [7eefb10]
  - @greypan/js-kit@3.2.0

## 1.4.0

### Minor Changes

- 9787a15: Remove `"./package.json"` from the package `exports` map.

### Patch Changes

- Updated dependencies [9787a15]
  - @greypan/js-kit@3.1.0

## 1.3.6

### Patch Changes

- Updated dependencies [3c81816]
  - @greypan/js-kit@3.0.1

## 1.3.5

### Patch Changes

- Updated dependencies [d0a9f32]
  - @greypan/js-kit@3.0.0

## 1.3.4

### Patch Changes

- Updated dependencies [1e52bc4]
  - @greypan/js-kit@2.0.0

## 1.3.0

### Minor Changes

- 0a50d35: Fix repeated reload loops when watched dependency outputs update.

## 1.1.2

### Patch Changes

- be4008b: Standardize workspace dependency externalization.
- Updated dependencies [be4008b]
  - @greypan/js-kit@1.6.2

## 1.1.0

### Minor Changes

- 4dfde81: Complete package dependency declarations and fix missing dependencies.

### Patch Changes

- Updated dependencies [4dfde81]
  - @greypan/js-kit@1.1.0
