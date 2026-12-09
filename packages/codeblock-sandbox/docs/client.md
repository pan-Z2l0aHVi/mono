# Client Runtime

[English](./client.md) | [简体中文](./client.CN.md)

The Client Runtime (`@greypan/codeblock-sandbox/client`) runs inside the isolated `<iframe>` page. It snapshots startup query parameters once, dynamically imports the target module, tracks layout height via `ResizeObserver`, captures uncaught errors, and optionally forwards `console` calls to the Host.

## Bootstrapping with mountSandboxClient

The Vite plugin automatically generates a default entry that calls `mountSandboxClient(manifest)`. To customize styles, container mounting, or module execution, point `clientEntry` in your Vite config to your own module:

```ts
import { mountSandboxClient, type SandboxManifest } from '@greypan/codeblock-sandbox/client'
// In a Vite app, use: import manifest from 'virtual:codeblock-sandbox/manifest'
const manifest: SandboxManifest = {
  counter: () => Promise.resolve({})
}

const handle = await mountSandboxClient(manifest, {
  extraStyle: 'body { font-family: Inter, sans-serif; }',
  execute: async (mod, ctx) => {
    const entry = (mod as { default?: (el: HTMLElement) => void | Promise<void> }).default
    if (typeof entry === 'function') {
      await entry(ctx.container)
    }
  }
})
```

## Key guarantees

- **One-time parameter snapshot**: Query parameters (`id`, `instance`, `theme`, `console`, and custom params) are captured once at startup, so examples calling `history.pushState` never break host communication.
- **Deferred ready handshake**: `codeblock-sandbox:ready` is emitted only after `await loader()` and `execute()` complete without error, keeping `withLoadTimeout` accurate for async chunks.
- **Prototype-safe manifest lookup**: Module IDs are verified with `Object.hasOwn(manifest, id)` before invocation.

## Console bridge negotiation

By default, `mountSandboxClient` activates `withClientConsoleBridge` automatically whenever the Host attaches `console=1` to the iframe URL:

- Re-entrant `console.*` calls inside getters or `toJSON()` bypass serialization and forward directly to the original `console` method.
- Serialization uses character budgets and cycle detection (`serializeConsoleArgs`) so large or circular objects never crash the sandbox.
- Pass `consoleBridge: false` to forcefully disable bridging on the client side, or `consoleBridge: { levels: ['warn', 'error'] }` to override defaults.

## Composing plugins with defineSandboxClient

```ts
import {
  type ClientPluginContext,
  defineSandboxClient,
  type SandboxManifest,
  withClientConsoleBridge
} from '@greypan/codeblock-sandbox/client'
import { definePlugin } from '@greypan/js-kit'

const manifest: SandboxManifest = {
  counter: () => Promise.resolve({})
}

const withCustomRpc = definePlugin<{ ping: () => string }, ClientPluginContext>(ctx => ({
  ping: () => ctx.getId()
}))

const client = await defineSandboxClient(manifest)
  .use(withClientConsoleBridge({ onlyIfRequested: true }))
  .use(withCustomRpc)
  .start()
```
