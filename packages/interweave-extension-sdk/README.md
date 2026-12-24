# @greypan/interweave-extension-sdk

[中文文档](./README.CN.md)

TypeScript contracts, theme tokens, and shared runtime constants for building Interweave extensions.

## Features

- **Full framework freedom**: Export a native Vue component (`export default`) to reuse the host's Vue runtime via `peerDependencies`, or export an imperative `mount(container, host)` function for React, Preact, Svelte, Web Components, or vanilla JS.
- **Host theme & layout tokens**: `EXTENSION_THEME_TOKENS` exposes CSS custom properties (`--wui-color-*`, `--interweave-divider`) that stay in sync with Interweave's light/dark/accent preferences.
- **Shared runtime allowlist**: `HOST_SHARED_RUNTIME_MODULES` lists the bare specifiers exposed by Interweave's host `<script type="importmap">` (`vue`, `@greypan/web-ui`, `@greypan/web-ui/icons`, `@greypan/interweave-extension-sdk`). Externalize these in your extension build and bundle any other third-party dependencies into your own entry.
- **File size contract**: `MAX_TEXT_FILE_BYTES` (`512 * 1024`) mirrors Interweave's Go host text read/write limit.

## Style Isolation

Style scoping is owned entirely by each extension—use Vue `<style scoped>`, Shadow DOM, CSS Modules, CSS-in-JS, or prefixed classes as appropriate for your framework.
