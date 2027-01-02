# @greypan/interweave-ext-rich-text-editor

## 0.3.0

### Minor Changes

- b290540: BREAKING: upgrade manifest to Manifest v1 (`locales` only, `entry: "dist/index.mjs"`, `fileExtensions`), add self-contained `zh-CN`/`en` i18n driven by `host.context.locale`, and store `ImageNode` toolbar locale per editor instance via `WeakMap` for live locale switching.

### Patch Changes

- 3d96a60: Remove `background-color` transition on table row/column control bars (`.iw-rte-table-bar`) so hover and expanded background states switch instantaneously.
- b67d5e3: Fix non-navigation editor controls (color swatch, callout toggle, and retry button) incorrectly showing a pointer cursor instead of the default cursor.
- Updated dependencies [a5a60c1]
- Updated dependencies [b290540]
- Updated dependencies [092e1bd]
- Updated dependencies [3d96a60]
- Updated dependencies [91c964c]
- Updated dependencies [620753c]
  - @greypan/interweave-extension-sdk@0.3.0
  - @greypan/web-ui@19.2.0

## 0.2.1

### Patch Changes

- c485ecb: Prepend the bundled digit font to the rich-text preview font stack and remove the local numeric segment splitter and monospace overrides.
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

- dbb5ae3: Add image blocks with Markdown round-trip and resize controls, table row/column drag handles with menus, web-ui dropdown block menus and checkboxes, slash-menu icons, and a refreshed logo.
- 4af1dad: Add the built-in Lexical Core 0.54.0 rich-text Markdown editor extension (`builtin.rich-text-editor`) for `.md` files with zero-top-bar floating editing UI, GFM round-trip support, load-time lossy fidelity protection, and a generic custom Web Component block registry with the built-in `<iw-callout>` widget.

### Patch Changes

- 9721d53: Refine built-in Rich Text Editor extension summary and description copy to remove internal implementation details.
- 1ebf19d: Use `--interweave-text-font-size` (fallback `14px`) for editor body/placeholder typography and `--interweave-code-font-size` (fallback `12px`) for code blocks so font sizes follow appearance settings.
- 3ba27da: Convert the builtin rich text editor icon to a full-bleed borderless SVG and add localized `summary` and `locales` (`zh-CN` / `en`) metadata in `manifest.json`.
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
