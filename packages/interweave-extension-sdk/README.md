# @greypan/interweave-extension-sdk

[![npm version](https://img.shields.io/npm/v/@greypan/interweave-extension-sdk)](https://www.npmjs.com/package/@greypan/interweave-extension-sdk)
[![npm downloads](https://img.shields.io/npm/dm/@greypan/interweave-extension-sdk)](https://www.npmjs.com/package/@greypan/interweave-extension-sdk)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@greypan/interweave-extension-sdk)](https://bundlephobia.com/package/@greypan/interweave-extension-sdk)
[![node version](https://img.shields.io/node/v/@greypan/interweave-extension-sdk)](https://www.npmjs.com/package/@greypan/interweave-extension-sdk)
[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/@greypan/interweave-extension-sdk)](https://www.npmjs.com/package/@greypan/interweave-extension-sdk)

> TypeScript contracts, theme CSS tokens, and shared importmap runtime constants for building Interweave extensions.

English | [简体中文](./README.CN.md)

## Features

- **Full framework freedom**: Export a native Vue component (`export default`) to reuse the host's Vue runtime via `peerDependencies`, or export an imperative `mount(container, host)` function for React, Preact, Svelte, Web Components, or vanilla JS.
- **Host theme & layout tokens**: `EXTENSION_THEME_TOKENS` exposes CSS custom properties (`--wui-color-*`, `--interweave-divider`) that stay in sync with Interweave's light/dark/accent preferences.
- **Shared runtime allowlist**: `HOST_SHARED_RUNTIME_MODULES` lists the bare specifiers exposed by Interweave's host `<script type="importmap">` (`vue`, `@greypan/web-ui`, `@greypan/interweave-extension-sdk`). Externalize these in your extension build and bundle any other third-party dependencies into your own entry.
- **File size contract**: `MAX_TEXT_FILE_BYTES` (`512 * 1024`) mirrors Interweave's Go host text read/write limit.

## Installation

```bash
pnpm add @greypan/interweave-extension-sdk
```

## Quick start

```ts
import {
  EXTENSION_THEME_TOKENS,
  HOST_SHARED_RUNTIME_MODULES,
  MAX_TEXT_FILE_BYTES,
  type ExtensionMountFn
} from '@greypan/interweave-extension-sdk'

export const mount: ExtensionMountFn = (container, host) => {
  container.style.color = EXTENSION_THEME_TOKENS.text
  container.textContent = `Slot: ${host.context.slot} (limit: ${MAX_TEXT_FILE_BYTES} B)`

  return () => {
    container.textContent = ''
  }
}

// Externalize host-shared modules in your bundler config
export const externalSpecifiers = HOST_SHARED_RUNTIME_MODULES.map(item => item.specifier)
```

## Style Isolation

Style scoping is owned entirely by each extension—use Vue `<style scoped>`, Shadow DOM, CSS Modules, CSS-in-JS, or prefixed classes as appropriate for your framework.

## Related packages

- [`@greypan/web-ui`](https://www.npmjs.com/package/@greypan/web-ui) — Cross-framework Lit 3 Web Components for React, Vue 3, and vanilla JS.
- [`@greypan/js-kit`](https://www.npmjs.com/package/@greypan/js-kit) — Framework-free TypeScript utilities and composable plugin builder.
- [`@greypan/browser-kit`](https://www.npmjs.com/package/@greypan/browser-kit) — Lightweight browser utilities for storage, telemetry, clipboard, files, and history.
- [`@greypan/unplugin-web-components`](https://www.npmjs.com/package/@greypan/unplugin-web-components) — Vite and Webpack plugin for on-demand Web Component auto-imports.

## License

MIT
