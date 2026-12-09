# Host SDK

[English](./host.md) | [简体中文](./host.CN.md)

The Host SDK (`@greypan/codeblock-sandbox`) manages the outer `<iframe>` lifecycle, same-origin handshake, theme synchronization, height tracking, load timeout protection, and console forwarding.

## Quick start with createSandboxHost

```ts
import { createSandboxHost } from '@greypan/codeblock-sandbox'

const host = createSandboxHost({
  baseUrl: '/',
  sandboxId: 'counter',
  initialTheme: 'light',
  loadTimeout: { ms: 8000 },
  consoleBridge: {
    onConsole: entry => {
      console.log(`[${entry.level}]`, ...entry.args)
    }
  }
})

const iframe = document.createElement('iframe')
iframe.src = host.getSnapshot().src
document.body.append(iframe)

const detach = host.attach(iframe)

// Switch theme without reloading
host.setTheme('dark')

// Clean up when unmounting
// detach()
// host.dispose()
```

## Single-call attach lifecycle

`host.attach(frame)` binds the `<iframe>` in one call:

- Replaces any previously attached frame cleanly and removes its `load` listener.
- Registers a persistent `load` listener (supporting in-place `reload()` as well as key-based remounts) and immediately dispatches an initial `sync` handshake.
- Passing `null` detaches the current frame; calling `detach()` after frame replacement or `dispose()` is a safe no-op.

When using `createSandboxHost` with `autoHeight: true` (the default), `withAutoHeight` immediately applies `frame.style.height` on attach and on every height update. Set `autoHeight: false` if your framework template binds `:style` / `style` declaratively.

## Built-in Host plugins

### withLoadTimeout

Guards against hung iframe loads or stalled dynamic imports. When `ms` is a finite positive number, the timer starts on `attach(frame)` while `status === 'loading'`. On timeout, `status` transitions to `'error'` and late messages for the timed-out instance are ignored until `reload()`.

### withHostConsoleBridge

Enables `console=1` negotiation in the initial sandbox URL and captures `console.{log,info,warn,error,debug}` entries from the guest in a separate log buffer (`getLogs()`, `clearLogs()`, `subscribeLogs(listener)`) without triggering `subscribe` re-renders on `SandboxSnapshot`.

## Composing custom plugins with defineSandboxHost

```ts
import { defineSandboxHost, type HostPluginContext, withAutoHeight } from '@greypan/codeblock-sandbox'
import { definePlugin } from '@greypan/js-kit'

const withPing = definePlugin<{ ping: () => string }, HostPluginContext>(ctx => ({
  ping: () => `instance:${ctx.getInstance()}`
}))

const host = defineSandboxHost({ sandboxId: 'counter' }).use(withAutoHeight()).use(withPing).make()

host.ping()
```
