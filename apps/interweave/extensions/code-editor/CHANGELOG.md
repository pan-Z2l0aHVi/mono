# @greypan/interweave-ext-code-editor

## 0.4.0

### Minor Changes

- b290540: BREAKING: upgrade manifest to Manifest v1 (`locales` only, `entry: "dist/index.mjs"`, `fileExtensions`), add self-contained `zh-CN`/`en` i18n driven by `host.context.locale`, and migrate template styles to scoped CSS inlined into the entry bundle.

### Patch Changes

- Updated dependencies [a5a60c1]
- Updated dependencies [b290540]
- Updated dependencies [092e1bd]
- Updated dependencies [3d96a60]
- Updated dependencies [91c964c]
- Updated dependencies [620753c]
  - @greypan/interweave-extension-sdk@0.3.0
  - @greypan/web-ui@19.2.0

## 0.3.0

### Minor Changes

- e7f9a39: Show indentation guides and highlight the active indentation block in the code editor.
- 9d50ed3: Wrap long lines in the code editor without horizontal scrolling.

### Patch Changes

- Updated dependencies [b83ab6c]
- Updated dependencies [4469da5]
- Updated dependencies [20f5f8c]
- Updated dependencies [87cbdcb]
- Updated dependencies [75a75e0]
- Updated dependencies [b37dac1]
- Updated dependencies [fae3272]
  - @greypan/web-ui@19.1.0

## 0.2.0

### Minor Changes

- dbb5ae3: Render the code editor without its top toolbar, keep undo, redo, and save shortcuts inside CodeMirror, and use host app scrollbars with bundled styles.

### Patch Changes

- 1ebf19d: Refine built-in Code Editor extension summary and description copy to remove internal implementation details.
- 08e8436: Bundle tree-shaken `@greypan/icons/<set>` icons directly instead of relying on the removed host runtime icons module.
- 3ba27da: Replace the builtin code editor extension icon with a redesigned borderless full-bleed SVG and add `summary` and `locales` (`zh-CN` / `en`) localized metadata to `manifest.json`.
- e304b0a: Display a persistent read-only status indicator in the code editor when opened in read-only mode.
- Updated dependencies [b2276d6]
- Updated dependencies [9200526]
- Updated dependencies [9200526]
- Updated dependencies [77c764e]
- Updated dependencies [8674ec5]
- Updated dependencies [89124a7]
- Updated dependencies [b70cf37]
- Updated dependencies [dbb5ae3]
- Updated dependencies [ae1eb63]
- Updated dependencies [fb835bf]
- Updated dependencies [e304b0a]
- Updated dependencies [3ba27da]
- Updated dependencies [08e8436]
- Updated dependencies [729bd4d]
- Updated dependencies [b9d2005]
- Updated dependencies [b3e55fa]
- Updated dependencies [d9af25b]
- Updated dependencies [780bed3]
- Updated dependencies [4c453b3]
- Updated dependencies [89124a7]
- Updated dependencies [4419053]
- Updated dependencies [1ebf19d]
- Updated dependencies [b736222]
- Updated dependencies [cea37db]
- Updated dependencies [ae1eb63]
- Updated dependencies [7510f77]
- Updated dependencies [08e8436]
- Updated dependencies [555ff6d]
- Updated dependencies [dbb5ae3]
- Updated dependencies [6a6d7ab]
- Updated dependencies [a12b702]
- Updated dependencies [e3c86fe]
- Updated dependencies [4d5ce8d]
- Updated dependencies [4419053]
- Updated dependencies [fe8800f]
  - @greypan/web-ui@19.0.0
  - @greypan/interweave-extension-sdk@0.2.0
