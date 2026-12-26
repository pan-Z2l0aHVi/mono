# @greypan/interweave-ext-text-editor

## 0.3.0

### Minor Changes

- ae1eb63: BREAKING: Migrate text-editor preview icon imports and peer dependency from `@greypan/web-ui/icons` to `@greypan/icons`. Requires an Interweave host that exposes `@greypan/icons` (`runtime/icons.js`) in its shared extension runtime.

### Patch Changes

- 08e8436: Bundle tree-shaken `@greypan/icons/<set>` icons directly instead of relying on the removed host runtime icons module.
- fe8800f: Upgrade `@vueuse/core` runtime dependency to `^15.1.0`.
- d9af25b: Expose `./package.json` in `exports` and disable quiet `logLevel` during dev server runs.
- Updated dependencies [8674ec5]
- Updated dependencies [b70cf37]
- Updated dependencies [ae1eb63]
- Updated dependencies [fb835bf]
- Updated dependencies [08e8436]
- Updated dependencies [d9af25b]
- Updated dependencies [cea37db]
- Updated dependencies [ae1eb63]
- Updated dependencies [08e8436]
- Updated dependencies [a12b702]
- Updated dependencies [e3c86fe]
- Updated dependencies [4d5ce8d]
- Updated dependencies [fe8800f]
  - @greypan/web-ui@19.0.0
  - @greypan/interweave-extension-sdk@0.2.0
