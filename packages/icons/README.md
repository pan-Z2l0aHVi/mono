# @greypan/icons

English | [简体中文](./README.CN.md)

Tree-shakeable `IconifyIcon` data modules generated from `@iconify-json/*` packages for use with `@greypan/web-ui` `<web-ui-icon>` and other Iconify-compatible renderers.

## Installation

```bash
pnpm add @greypan/icons
```

## Usage

Import only the icons you need—each icon is emitted as an individual ESM module with `"sideEffects": false` so bundlers tree-shake unused icons automatically:

```ts
import { lucideFolderOpen, lucideSearch, lucideSettings } from '@greypan/icons'
```

Pass the imported `IconifyIcon` data object directly to `<web-ui-icon>`:

```tsx
<web-ui-icon icon={lucideSearch}></web-ui-icon>
```

## Adding Icons

1. Add the `<set>:<name>` entry to `icons.used.json` (and add `@iconify-json/<set>` to `devDependencies` if using a new icon set).
2. Run `pnpm --filter @greypan/icons run generate-icons` to regenerate `src/generated/` and `src/index.ts`.

## License

MIT
