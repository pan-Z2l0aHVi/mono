# @greypan/interweave-extension-sdk

## 0.2.0

### Minor Changes

- dbb5ae3: Add an optional `sizeBytes` field to `ExtensionState` so hosts can report installed extension package sizes.
- ae1eb63: BREAKING: Replace `@greypan/web-ui/icons` (`runtime/web-ui-icons.js`) with `@greypan/icons` (`runtime/icons.js`) in `HOST_SHARED_RUNTIME_MODULES`.
- fb835bf: Add optional `logo` field to `ExtensionManifest` supporting relative asset paths or URLs.
- e304b0a: Add optional `readOnly` flag to `ResourceTextDocument` and widen `@greypan/interweave-extension-sdk` shared runtime peer range to `>=0.1.0 <1.0.0`.
- 3ba27da: BREAKING: Add required `installed: boolean` field to `ExtensionState`, plus optional `summary` and `locales` (`ExtensionManifestLocale`) fields on `ExtensionManifest` with the `resolveExtensionManifestText(manifest, locale)` BCP-47 fallback helper.
- 08e8436: BREAKING: Remove `@greypan/icons` (`runtime/icons.js`) from `HOST_SHARED_RUNTIME_MODULES` so extensions bundle and tree-shake only the icons they use.

### Patch Changes

- 9200526: Improve npm package metadata (`description`, `keywords`, `homepage`) and expand bilingual README with badges, quick start, and related-package links.
- d9af25b: Align `pack.target` with the package `browserslist` baseline so published bundles target the same browser matrix.
- 4419053: Add top-level `types` field matching the root export declaration in `package.json`.
