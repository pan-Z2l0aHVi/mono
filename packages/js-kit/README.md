# @greypan/js-kit

[![npm version](https://img.shields.io/npm/v/@greypan/js-kit)](https://www.npmjs.com/package/@greypan/js-kit)
[![npm downloads](https://img.shields.io/npm/dm/@greypan/js-kit)](https://www.npmjs.com/package/@greypan/js-kit)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@greypan/js-kit)](https://bundlephobia.com/package/@greypan/js-kit)
[![node version](https://img.shields.io/node/v/@greypan/js-kit)](https://www.npmjs.com/package/@greypan/js-kit)
[![CI](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml/badge.svg)](https://github.com/pan-Z2l0aHVi/mono/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/@greypan/js-kit)](https://www.npmjs.com/package/@greypan/js-kit)

> Framework-free JavaScript/TypeScript utilities and a composable plugin builder for browsers, Node.js, and workers.

English | [简体中文](./README.CN.md)

**Online Docs:** [Dev Kit Demo](https://greypan.com/mono/dev-kit-demo/js-kit/getting-started)

- Works in browsers, Node.js (`>=20.11.0`), and workers with no DOM or UI framework dependency.
- Published as native ES modules with `"sideEffects": false` and per-module subpath exports.
- Full TypeScript inference across plugin chains, `Result` helpers, and compile-time utility types.

## Installation

```npm
npm install @greypan/js-kit
```

```pnpm
pnpm add @greypan/js-kit
```

```bun
bun add @greypan/js-kit
```

```yarn
yarn add @greypan/js-kit
```

## Quick start

### Composing plugins

`definePlugin` creates a lazy builder. Chain `.use()` to layer capabilities. Each plugin receives the previous output as `ctx` and can override earlier methods. Call `.make()` at the end to build the instance.

```ts
import { definePlugin } from '@greypan/js-kit/plugin-system'

const defineLogger = () =>
  definePlugin(() => ({
    log: (message: string) => console.log(`[app] ${message}`)
  }))

const definePrefix = (prefix: string) =>
  definePlugin((ctx: { log: (message: string) => void }) => ({
    log: (message: string) => ctx.log(`${prefix}: ${message}`)
  }))

const app = defineLogger().use(definePrefix('auth')).make()
app.log('token refreshed') // [app] auth: token refreshed
```

### Handling async errors with Result

Use `@greypan/js-kit/rust` to represent failures as values instead of scattering `try/catch` blocks. `to()` wraps any `Promise` into a `Promise<Result<T, E>>`, and `andThen()` chains follow-up steps while short-circuiting on `Err`.

```ts
import { andThen, err, ok, to } from '@greypan/js-kit/rust'

const fetched = await to(Promise.resolve('{"port": 8080}'))
const port = await andThen(fetched, raw => {
  const data = JSON.parse(raw) as { port?: number }
  return typeof data.port === 'number' ? ok(data.port) : err(new Error('Missing port'))
})

if (port.ok) {
  console.log('Listening on', port.value) // Listening on 8080
} else {
  console.error(port.error)
}
```

## Subpath exports

Import everything from `@greypan/js-kit`, or import individual modules by subpath to keep your bundle smaller:

```ts
// Root entry: all modules + `rust` namespace
import { definePlugin, parseUrl, rust } from '@greypan/js-kit'
// Top-level `Result` helpers without the `rust.` prefix
import { andThen, err, ok, to } from '@greypan/js-kit/rust'
import { debounce, defineControllableInterval } from '@greypan/js-kit/timer'
// Individual module subpaths
import { parseUrl, stringifyUrl } from '@greypan/js-kit/url'
```

All module directories (`plugin-system`, `url`, `date`, `number`, `string`, `timer`, `paradigm`, `shortcut`, `utility-types`) are exposed via `@greypan/js-kit/<module>`.

## Modules

| Module                                     | Subpath                         | What it solves                                                              | Core exports                                                                                                                                                                                   |
| ------------------------------------------ | ------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`plugin-system`](./docs/plugin-system.md) | `@greypan/js-kit/plugin-system` | Composable plugin builder, batching, and queued delivery                    | `definePlugin`, `defineBatchQueue`, `defineConsumeQueue`, `defineAckQueue`, `Plugin`, `PluginMade`, `BatchQueueOptions`, `BatchQueueController`, `SingleQueueOptions`, `SingleQueueController` |
| [`paradigm`](./docs/paradigm.md)           | `@greypan/js-kit/paradigm`      | Rust-style `Result<T, E>` error handling (also available at `/rust`)        | `rust` (`ok`, `err`, `isOk`, `isErr`, `to`, `andThen`, `unwrap`, `Ok`, `Err`, `Result`)                                                                                                        |
| [`url`](./docs/url.md)                     | `@greypan/js-kit/url`           | Parsing and serializing absolute, root-relative, and protocol-relative URLs | `parseUrl`, `stringifyUrl`                                                                                                                                                                     |
| [`date`](./docs/date.md)                   | `@greypan/js-kit/date`          | Unix second/millisecond normalization and 12-hour relative time formatting  | `formatRelativeTime`, `timestampMilliseconds`, `FormatRelativeTimeOptions`, `RelativeTimeLocale`                                                                                               |
| [`timer`](./docs/timer.md)                 | `@greypan/js-kit/timer`         | Debouncer, pauseable interval plugin, and anti-flicker delayed visibility   | `debounce`, `defineControllableInterval`, `createDelayedVisibility`                                                                                                                            |
| [`shortcut`](./docs/shortcut.md)           | `@greypan/js-kit/shortcut`      | Fire-and-forget execution that absorbs sync throws and async rejections     | `safeCall`, `SafeCallOptions`                                                                                                                                                                  |
| [`number`](./docs/number.md)               | `@greypan/js-kit/number`        | Numeric range clamping and human-readable byte formatting                   | `clamp`, `formatFileSize`                                                                                                                                                                      |
| [`string`](./docs/string.md)               | `@greypan/js-kit/string`        | Lowercased file extension extraction with edge-case validation              | `getFileExtension`                                                                                                                                                                             |
| [`utility-types`](./docs/utility-types.md) | `@greypan/js-kit/utility-types` | Zero-runtime TypeScript helper types                                        | `DeepPartial`, `DeepRequired`, `ValueOf`, `ArrayItem`, `ArgumentType`, `Equal`, `ClassPropertyTypes`                                                                                           |

## Usage notes

- `defineBatchQueue` supports microtask, macrotask, and delay windows, along with `maxBatchSize`, `maxInFlight`, per-item results, and a void mode with `onBatchError`. `defineConsumeQueue` is a single-item FIFO queue that treats items as done once handed off. `defineAckQueue` only removes an item after `onConsume` resolves; failed items stay queued without blocking later ones and retry on `resume()` or `flush()`. Both single-item queues accept a synchronous `onPersist` hook that persists before updating memory.
- `parseUrl` and `stringifyUrl` handle full URLs, root-relative paths (`/api/items?page=1`), and protocol-relative URLs (`//cdn.example.com/a.js`) without throwing when an origin is missing. `stringifyUrl` drops `null` and `undefined` query values by default (`omitNil = true`).
- `debounce(fn, options)` returns a controller (`{ call, cancel, flush, isPending, cachedValue }`) with `waitMs`, `maxWaitMs`, and `timing` (`'trailing' | 'leading' | 'both'`). `defineControllableInterval` returns a plugin whose instance exposes `start()`, `pause()`, `resume()`, `stop()`, and `tick(delay)`, preserving remaining time across pauses.
- `safeCall(fn, { onError })` catches both sync throws and rejected promises, and suppresses errors thrown inside `onError` itself. It works well in cleanup hooks and event listeners.
- Imports from `@greypan/js-kit/utility-types` emit zero runtime JavaScript.

## Related packages

- [`@greypan/browser-kit`](https://www.npmjs.com/package/@greypan/browser-kit) — Lightweight browser utilities for storage, telemetry, clipboard, files, and history.
- [`@greypan/web-ui`](https://www.npmjs.com/package/@greypan/web-ui) — Cross-framework Lit 3 Web Components for React, Vue 3, and vanilla JS.
- [`@greypan/codeblock-sandbox`](https://www.npmjs.com/package/@greypan/codeblock-sandbox) — Framework-agnostic same-origin iframe codeblock sandbox SDK and Vite plugin.
- [`@greypan/unplugin-web-components`](https://www.npmjs.com/package/@greypan/unplugin-web-components) — Vite and Webpack plugin for on-demand Web Component auto-imports.

## License

MIT
