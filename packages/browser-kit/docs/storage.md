# Storage

`defineStorage(type, options?)` is the composable storage plugin factory built with `definePlugin`. `defineLocal(namespace?)` and `defineSession(namespace?)` are cached zero-config presets with TTL expiration, automatic quota cleanup, graceful degradation on restricted storage, and cross-tab `watch()`. `local` and `session` are default unprefixed instances.

## Namespaced storage with TTL

Use `set(key, value, ttl?)` to persist structured JSON values with an optional millisecond TTL. Expired entries return the default value and are removed automatically on read.

```ts sandbox
import { defineLocal } from '@greypan/browser-kit'

// --- 1. Core API usage ---
const store = defineLocal('demo:storage-ttl')

function saveEntry(key: string, val: string, ttlMs: number) {
  store.set(key, val, ttlMs > 0 ? ttlMs : undefined)
  return store.get<string>(key)
}

// --- 2. Sandbox interactive DOM ---
const keyInput = Object.assign(document.createElement('web-ui-input'), {
  value: 'otp',
  placeholder: 'Key',
  clearable: true
})
const valInput = Object.assign(document.createElement('web-ui-input'), {
  value: '482910',
  placeholder: 'Value',
  clearable: true
})
const out = document.createElement('pre')
const btn = (label: string, fn: () => void, variant: 'primary' | 'secondary' | 'danger' = 'secondary') =>
  Object.assign(document.createElement('web-ui-button'), { textContent: label, variant, onclick: fn })

const refresh = () => {
  out.textContent = `has=${store.has(keyInput.value)} value=${JSON.stringify(store.get<string>(keyInput.value))}`
}
refresh()
document.body.append(
  'key: ',
  keyInput,
  ' value: ',
  valInput,
  ' ',
  btn(
    'Save (5s TTL)',
    () => {
      saveEntry(keyInput.value, valInput.value, 5000)
      refresh()
    },
    'primary'
  ),
  btn('Read', refresh, 'secondary'),
  btn(
    'Remove',
    () => {
      store.remove(keyInput.value)
      refresh()
    },
    'danger'
  ),
  out
)
```

## API

| Method                          | Signature                                                                        | Description                                                                        |
| ------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `defineStorage`                 | `(type: 'local' \| 'session', options?: StorageOptions) => Plugin<StorageInst>`  | Composable storage plugin builder (`.use(...)` / `.make()`)                        |
| `defineLocal` / `defineSession` | `(namespace?: string) => StorageInst`                                            | Return a cached singleton storage preset for the given namespace                   |
| `local` / `session`             | `StorageInst`                                                                    | Default instances without a namespace prefix                                       |
| `set`                           | `<T>(key: string, val: T, ttl?: number) => boolean`                              | Store a value with optional TTL in ms; returns `false` on restricted/full storage  |
| `get`                           | `<T>(key: string, def?: T \| null) => T \| null`                                 | Read value or return `def` when missing/expired                                    |
| `has`                           | `(key: string) => boolean`                                                       | Check whether a non-expired value exists (including stored `null`)                 |
| `remove`                        | `(key: string) => boolean`                                                       | Remove a single key                                                                |
| `clear`                         | `() => void`                                                                     | Clear all keys in the current namespace (or entire store when unprefixed)          |
| `watch`                         | `<T>(key: string, cb: (next: T \| null, prev: T \| null) => void) => () => void` | Listen for cross-tab `storage` events on the key (no-op in SSR/restricted storage) |
