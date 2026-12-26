# @greypan/icons

English | [简体中文](./README.CN.md)

Tree-shakeable `IconifyIcon` data modules converted from all installed `@iconify-json/*` packages for use with `@greypan/web-ui` `<web-ui-icon>` and other Iconify-compatible renderers.

## Installation

```bash
pnpm add @greypan/icons
```

## Usage

Import icons from the root entrypoint or directly from a per-set subpath (`@greypan/icons/<set>`). Both entrypoints declare `"sideEffects": false` and export pure static objects so bundlers tree-shake unused icons automatically; prefer subpath imports in large projects to reduce IDE/typecheck and dev pre-bundling overhead:

```ts
// Root entrypoint (all sets)
import { lucideFolderOpen, lucideSearch, lucideSettings } from '@greypan/icons'
// Per-set subpath (recommended)
import { lucideSearch } from '@greypan/icons/lucide'
```

Pass the imported `IconifyIcon` data object directly to `<web-ui-icon>`:

```tsx
<web-ui-icon icon={lucideSearch}></web-ui-icon>
```

## Adding Icon Sets

1. Add `@iconify-json/<set>` to `packages/icons/package.json` `devDependencies` (via the workspace `catalog:`).
2. Run `pnpm exec turbo build --filter=@greypan/icons` to build `dist/sets/<set>.{js,d.ts}` and `dist/index.{js,d.ts}`.

## License

MIT
