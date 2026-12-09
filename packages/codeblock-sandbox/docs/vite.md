# Vite Plugin

[English](./vite.md) | [简体中文](./vite.CN.md)

The Vite plugin (`@greypan/codeblock-sandbox/vite`) generates an isolated sandbox HTML entry and splits each sandbox module into an on-demand dynamic import chunk.

## Custom entries mode

Pass `entries` (a static array or an async resolver) to expose any modules in your Vite project:

```ts
// vite.config.ts
import codeblockSandbox from '@greypan/codeblock-sandbox/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    codeblockSandbox({
      entries: [
        { id: 'counter', importPath: '/src/sandboxes/counter.ts' },
        { id: 'timer', importPath: '/src/sandboxes/timer.ts' }
      ],
      sandboxHtmlFile: 'sandbox/index.html',
      title: 'Interactive Sandbox',
      lang: 'en'
    })
  ]
})
```

## Meta scanning mode

When using `@greypan/md-to-meta` (or compatible `*.meta.js` output), omit `entries` and point `generatedDir` to the generated root (defaults to `src/generated`). The plugin statically scans non-derived codeblocks carrying the `sandbox` fence flag (customizable via `flag`).

## Custom clientEntry normalization

Relative paths (e.g. `./src/sandbox-client.ts`), project-internal absolute paths, root-relative paths (`/src/...`), bare package specifiers (`@scope/pkg/client`), and `virtual:*` IDs are all normalized consistently across `vite dev` and `vite build` after `configResolved`.
