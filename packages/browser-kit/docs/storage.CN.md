# 存储

`defineStorage(type, options?)` 是基于 `definePlugin` 的可扩展存储核心工厂。`defineLocal(namespace?)` 与 `defineSession(namespace?)` 为零配置缓存预设，内置命名空间隔离、TTL 过期、配额溢出自动清理、受限存储静默降级以及跨标签页 `watch()`。`local` 与 `session` 为无前缀默认实例。

## 带命名空间与 TTL 的存储

使用 `set(key, value, ttl?)` 持久化结构化数据并设置可选的毫秒级 TTL；过期条目在读取时会自动删除并返回默认值。

```ts sandbox
import { defineLocal } from '@greypan/browser-kit'

// --- 1. 核心 API 用法 ---
const store = defineLocal('demo:storage-ttl')

function saveEntry(key: string, val: string, ttlMs: number) {
  store.set(key, val, ttlMs > 0 ? ttlMs : undefined)
  return store.get<string>(key)
}

// --- 2. 沙箱交互 DOM ---
const keyInput = Object.assign(document.createElement('web-ui-input'), {
  value: 'otp',
  placeholder: '键名',
  clearable: true
})
const valInput = Object.assign(document.createElement('web-ui-input'), {
  value: '482910',
  placeholder: '键值',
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
  '键: ',
  keyInput,
  ' 值: ',
  valInput,
  ' ',
  btn(
    '写入(5s TTL)',
    () => {
      saveEntry(keyInput.value, valInput.value, 5000)
      refresh()
    },
    'primary'
  ),
  btn('读取', refresh, 'secondary'),
  btn(
    '删除',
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

| 方法                            | 签名                                                                             | 说明                                                          |
| ------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `defineStorage`                 | `(type: 'local' \| 'session', options?: StorageOptions) => Plugin<StorageInst>`  | 可组合的存储插件工厂（支持 `.use(...)` 扩展与 `.make()`）     |
| `defineLocal` / `defineSession` | `(namespace?: string) => StorageInst`                                            | 按命名空间返回缓存单例预设                                    |
| `local` / `session`             | `StorageInst`                                                                    | 无命名空间前缀的默认实例                                      |
| `set`                           | `<T>(key: string, val: T, ttl?: number) => boolean`                              | 写入数据与可选毫秒级 TTL；受限或配额满降级时返回 `false`      |
| `get`                           | `<T>(key: string, def?: T \| null) => T \| null`                                 | 读取数据，不存在或过期时返回 `def`                            |
| `has`                           | `(key: string) => boolean`                                                       | 检查键是否存在且未过期（包含显式存入的 `null`）               |
| `remove`                        | `(key: string) => boolean`                                                       | 删除指定键                                                    |
| `clear`                         | `() => void`                                                                     | 清空当前命名空间（无前缀时清空整个存储）                      |
| `watch`                         | `<T>(key: string, cb: (next: T \| null, prev: T \| null) => void) => () => void` | 监听跨标签页 `storage` 变更（SSR 或受限存储下安全返回空函数） |
