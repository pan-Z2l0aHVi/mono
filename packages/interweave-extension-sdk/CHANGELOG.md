# @greypan/interweave-extension-sdk

## 0.2.0

### Minor Changes

- ae1eb63: BREAKING: Replace `@greypan/web-ui/icons` (`runtime/web-ui-icons.js`) with `@greypan/icons` (`runtime/icons.js`) in `HOST_SHARED_RUNTIME_MODULES`.
- fb835bf: Add optional `logo` field to `ExtensionManifest` supporting relative asset paths or URLs.
- 08e8436: BREAKING: Remove `@greypan/icons` (`runtime/icons.js`) from `HOST_SHARED_RUNTIME_MODULES` so extensions bundle and tree-shake only the icons they use.

### Patch Changes

- d9af25b: Align `pack.target` with the package `browserslist` baseline so published bundles target the same browser matrix.
