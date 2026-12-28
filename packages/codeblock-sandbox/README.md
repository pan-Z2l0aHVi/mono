# @greypan/codeblock-sandbox

[![npm version](https://img.shields.io/npm/v/@greypan/codeblock-sandbox)](https://www.npmjs.com/package/@greypan/codeblock-sandbox)
[![npm downloads](https://img.shields.io/npm/dm/@greypan/codeblock-sandbox)](https://www.npmjs.com/package/@greypan/codeblock-sandbox)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@greypan/codeblock-sandbox)](https://bundlephobia.com/package/@greypan/codeblock-sandbox)
[![node version](https://img.shields.io/node/v/@greypan/codeblock-sandbox)](https://www.npmjs.com/package/@greypan/codeblock-sandbox)
[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/@greypan/codeblock-sandbox)](https://www.npmjs.com/package/@greypan/codeblock-sandbox)

> Framework-free same-origin iframe code sandbox with a shared protocol, host SDK, iframe client runtime, and Vite code-splitting plugin.

English | [简体中文](./README.CN.md)

**Online Docs:** [Dev Kit Demo](https://greypan.com/mono/dev-kit-demo/codeblock-sandbox/getting-started)

## Features

- Four focused entry points:
  - `@greypan/codeblock-sandbox/core`: Shared protocol types and guards, URL helpers, height clamping, and safe console serialization.
  - `@greypan/codeblock-sandbox`: Headless host SDK (`createSandboxHost` and `defineSandboxHost`) with single-call `attach(frame)`, auto-height, load timeouts, and console bridging.
  - `@greypan/codeblock-sandbox/client`: Iframe client runtime (`mountSandboxClient` and `defineSandboxClient`) with one-time URL param snapshotting, `ResizeObserver`, error capture, and `withClientConsoleBridge`.
  - `@greypan/codeblock-sandbox/vite`: Vite plugin (`codeblockSandbox`) for on-demand chunk splitting and sandbox HTML generation.
- Composable with `definePlugin` from `@greypan/js-kit`. Use `createSandboxHost` and `mountSandboxClient` for standard setups, or switch to `defineSandboxHost` and `defineSandboxClient` to add custom plugins.
- Opt-in console bridging. Enabling `consoleBridge: true` (or `{ onConsole }`) on the host appends `console=1` so the iframe only intercepts logs when requested, with no Vite config changes.

## Install

```npm
npm install @greypan/codeblock-sandbox lit
```

```pnpm
pnpm add @greypan/codeblock-sandbox lit
```

```bun
bun add @greypan/codeblock-sandbox lit
```

```yarn
yarn add @greypan/codeblock-sandbox lit
```

`lit` (`^3.0.0`) is a required peer dependency. `vite` (`>= 5.0.0`) is an optional peer dependency when using `@greypan/codeblock-sandbox/vite`.

## Quick start

### 1. Register the Vite plugin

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
      ]
    })
  ]
})
```

For generated `*.meta.js` manifests (e.g. `@greypan/md-to-meta`), omit `entries` and point `generatedDir` to the generated directory (defaults to `src/generated`).

> Non-Vite bundlers (such as Webpack): `.`, `./core`, and `./client` are bundler-agnostic. Configure a separate HTML entry for the sandbox page and call `mountSandboxClient(manifest)` from `@greypan/codeblock-sandbox/client` directly.

### 2. Mount the Host SDK

```ts
import { createSandboxHost } from '@greypan/codeblock-sandbox'

const host = createSandboxHost({
  baseUrl: import.meta.env.BASE_URL,
  sandboxId: 'counter',
  initialTheme: 'light',
  loadTimeout: { ms: 8000 },
  consoleBridge: {
    onConsole: entry => console.log(`[sandbox:${entry.level}]`, ...entry.args)
  }
})

const iframe = document.createElement('iframe')
iframe.src = host.getSnapshot().src
document.body.append(iframe)

const detach = host.attach(iframe)

// Switch theme without reloading the iframe
host.setTheme('dark')

// Clean up when unmounting
// detach()
// host.dispose()
```

> Note: `createSandboxHost` enables `autoHeight` by default (writing `frame.style.height` automatically). If your framework template binds declarative `:style` / `style` for height, pass `autoHeight: false` and bind `host.getSnapshot().height`.

### 3. Composable plugins (defineSandboxHost / defineSandboxClient)

```ts
import { defineSandboxHost, type HostPluginContext, withAutoHeight, withLoadTimeout } from '@greypan/codeblock-sandbox'
import { definePlugin } from '@greypan/js-kit'

const withPing = definePlugin<{ ping: () => string }, HostPluginContext>(ctx => ({
  ping: () => `instance:${ctx.getInstance()}`
}))

const host = defineSandboxHost({ sandboxId: 'counter' })
  .use(withAutoHeight())
  .use(withLoadTimeout(5000))
  .use(withPing)
  .make()

host.ping()
```

## Entry points

| Subpath                             | Environment | Exports                                                                                                                                            |
| ----------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@greypan/codeblock-sandbox`        | Browser     | `createSandboxHost`, `defineSandboxHost`, `withAutoHeight`, `withLoadTimeout`, `withHostConsoleBridge`, core helpers                               |
| `@greypan/codeblock-sandbox/core`   | Universal   | Protocol types/guards, `buildSandboxSrc`, `parseSandboxParams`, `clampSandboxHeight`, `serializeConsoleArgs`, `hasSandboxFlag`, `resolveSandboxId` |
| `@greypan/codeblock-sandbox/client` | Browser     | `mountSandboxClient`, `defineSandboxClient`, `withClientConsoleBridge`                                                                             |
| `@greypan/codeblock-sandbox/vite`   | Node / Vite | `codeblockSandbox` (default), `extractSandboxEntriesFromMetaSource`, `SANDBOX_MANIFEST_ID`                                                         |

## Documentation

- [Host SDK](./docs/host.md): `createSandboxHost`, single-call `attach`, `withLoadTimeout`, and `withHostConsoleBridge`
- [Client runtime](./docs/client.md): `mountSandboxClient`, deferred `ready` handshake, and `withClientConsoleBridge`
- [Vite plugin](./docs/vite.md): Custom `entries`, `*.meta.js` scanning, and `clientEntry` normalization

## Related packages

- [`@greypan/web-ui`](https://www.npmjs.com/package/@greypan/web-ui) — Cross-framework Lit 3 Web Components for React, Vue 3, and vanilla JS.
- [`@greypan/js-kit`](https://www.npmjs.com/package/@greypan/js-kit) — Framework-free TypeScript utilities and composable plugin builder.
- [`@greypan/browser-kit`](https://www.npmjs.com/package/@greypan/browser-kit) — Lightweight browser utilities for storage, telemetry, clipboard, files, and history.
- [`@greypan/unplugin-web-components`](https://www.npmjs.com/package/@greypan/unplugin-web-components) — Vite and Webpack plugin for on-demand Web Component auto-imports.

## License

MIT
