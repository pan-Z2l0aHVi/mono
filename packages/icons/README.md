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

## Vite Dev Performance (`@greypan/icons/vite`)

In Vite dev mode, unbundled ESM serves the entire icon set module to the browser (large sets such as `fluent` or `iconmind` are 10–15 MB). On Vite 8, responses without an explicit empty sourcemap also trigger a fallback inline `MagicString` sourcemap that inflates payload size by 5–6.5×.

Enable the optional zero-runtime-dependency dev plugin from `@greypan/icons/vite` (requires `vite >= 6.0.0`, `apply: 'serve'` only — production builds rely on Rolldown/Rollup native tree-shaking):

```ts
import { iconsDevPlugin, withoutIconOptimizeDeps } from '@greypan/icons/vite'
import { webUiOptimizeDeps } from '@greypan/web-ui/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  optimizeDeps: {
    // Strip @greypan/icons entries so Vite does not pre-bundle full icon sets
    include: [...withoutIconOptimizeDeps(webUiOptimizeDeps)]
  },
  plugins: [iconsDevPlugin()]
})
```

- `iconsDevPlugin({ setsDir?, root?, include? })` rewrites static named imports from `@greypan/icons` and `@greypan/icons/<set>` into per-icon virtual modules with `{ map: { mappings: '' } }`.
- `withoutIconOptimizeDeps(entries)` removes `@greypan/icons` and `@greypan/icons/*` entries from `optimizeDeps.include`.
- `include` only overrides the default `node_modules` skip rule (it never bypasses virtual `\0`, `?raw`/`?url`/`?worker`, extension, package `dist/`, or `setsDir` guards).
- Webpack bundles in development and does not need this plugin.

## Adding Icon Sets

1. Add `@iconify-json/<set>` to `packages/icons/package.json` `devDependencies` (via the workspace `catalog:`).
2. Run `pnpm exec turbo build --filter=@greypan/icons` to build `dist/sets/<set>.{js,d.ts}` and `dist/index.{js,d.ts}`.

## Related packages

- [`@greypan/web-ui`](https://www.npmjs.com/package/@greypan/web-ui) — Cross-framework Lit 3 Web Components for React, Vue 3, and vanilla JS.
- [`@greypan/unplugin-web-components`](https://www.npmjs.com/package/@greypan/unplugin-web-components) — Vite and Webpack plugin for on-demand Web Component auto-imports.
- [`@greypan/interweave-extension-sdk`](https://www.npmjs.com/package/@greypan/interweave-extension-sdk) — TypeScript SDK, host contracts, and theme CSS tokens for Interweave extensions.
- [`@greypan/js-kit`](https://www.npmjs.com/package/@greypan/js-kit) — Framework-free TypeScript utilities and composable plugin builder.

## License

MIT
