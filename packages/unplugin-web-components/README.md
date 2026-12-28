# @greypan/unplugin-web-components

[![npm version](https://img.shields.io/npm/v/@greypan/unplugin-web-components)](https://www.npmjs.com/package/@greypan/unplugin-web-components)
[![npm downloads](https://img.shields.io/npm/dm/@greypan/unplugin-web-components)](https://www.npmjs.com/package/@greypan/unplugin-web-components)
[![node version](https://img.shields.io/node/v/@greypan/unplugin-web-components)](https://www.npmjs.com/package/@greypan/unplugin-web-components)
[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/@greypan/unplugin-web-components)](https://www.npmjs.com/package/@greypan/unplugin-web-components)

> Vite and Webpack plugin that imports web components when their tags appear.

English | [简体中文](./README.CN.md)

**Online Docs:** [Dev Kit Demo](https://greypan.com/mono/dev-kit-demo/unplugin-web-components/getting-started)

## Install

```npm
npm install -D @greypan/unplugin-web-components
```

```pnpm
pnpm add -D @greypan/unplugin-web-components
```

```bun
bun add -D @greypan/unplugin-web-components
```

```yarn
yarn add -D @greypan/unplugin-web-components
```

## Quick start

### Vite

```ts
// vite.config.ts
import unpluginWebComponents from '@greypan/unplugin-web-components/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    unpluginWebComponents({
      tagPrefix: 'web-ui',
      packageName: '@greypan/web-ui',
      sideEffects: true
    })
  ]
})
```

### Webpack

```ts
// webpack.config.ts
import unpluginWebComponents from '@greypan/unplugin-web-components/webpack'

export default {
  plugins: [
    unpluginWebComponents({
      tagPrefix: 'web-ui',
      packageName: '@greypan/web-ui',
      sideEffects: true
    })
  ]
}
```

When you use `<web-ui-button>` in a Vue template, React JSX/TSX, or a Vite HTML entry, the matching import is injected automatically:

```vue
<!-- Vue -->
<template>
  <web-ui-button>Click me</web-ui-button>
</template>
```

```tsx
// React
function App() {
  return <web-ui-button>Click me</web-ui-button>
}
```

## API

### `unpluginWebComponents(options)`

| Parameter             | Type      | Default | Description                                                                                 |
| --------------------- | --------- | ------- | ------------------------------------------------------------------------------------------- |
| `options.tagPrefix`   | `string`  | -       | Component tag prefix, for example `'web-ui'` (regex metacharacters are safely escaped).     |
| `options.packageName` | `string`  | -       | Target npm package name, for example `'@greypan/web-ui'`.                                   |
| `options.sideEffects` | `boolean` | `false` | Emit side-effect imports (`import 'pkg/components/x'`) instead of named imports.            |
| `options.withStyle`   | `string`  | -       | Optional stylesheet filename imported alongside each component (`pkg/components/x/<file>`). |
| `options.ssr`         | `boolean` | `true`  | Keep injecting component imports during SSR builds. Set to `false` to skip server builds.   |

### SSR

By default (`ssr: true`), component imports are injected in both client and server builds so PascalCase tags in React/Vue SSR do not lose identifier bindings.

If you are using a third-party Web Components library that is not yet SSR-safe, set `ssr: false` to skip module transform injection during server builds:

- Vite 6+ skips when `environment.config.consumer === 'server'`.
- Vite 5 skips when `transform` receives `options.ssr === true`.
- Webpack skips pure Node targets (`'node'`, `'async-node'`, and versioned variants like `'node18.12'` or `'async-node20'`, including array targets), while browser and hybrid targets (`'web'`, `false`, `'node-webkit'`) still receive injection.

### Supported bundlers

Only `/vite` and `/webpack` subpath exports are published:

| Entry      | Module transforms                   | HTML injection                 |
| ---------- | ----------------------------------- | ------------------------------ |
| `/vite`    | Vue (`.vue`), React (`.tsx`/`.jsx`) | Vite HTML entry (`index.html`) |
| `/webpack` | Vue (`.vue`), React (`.tsx`/`.jsx`) | -                              |

## Documentation

- [Module transforms](./docs/module-transforms.md): Vue SFC & React JSX/TSX injection, directive prologues, and import modes
- [HTML injection](./docs/html-injection.md): Vite `transformIndexHtml` rules, ignored regions, and boundaries

## Related packages

- [`@greypan/web-ui`](https://www.npmjs.com/package/@greypan/web-ui) — Cross-framework Lit 3 Web Components for React, Vue 3, and vanilla JS.
- [`@greypan/deps-reload`](https://www.npmjs.com/package/@greypan/deps-reload) — Vite and Webpack dev-server plugin for auto-reloading local dependency builds.
- [`@greypan/codeblock-sandbox`](https://www.npmjs.com/package/@greypan/codeblock-sandbox) — Framework-agnostic same-origin iframe codeblock sandbox SDK and Vite plugin.
- [`@greypan/js-kit`](https://www.npmjs.com/package/@greypan/js-kit) — Framework-free TypeScript utilities and composable plugin builder.

## License

MIT
