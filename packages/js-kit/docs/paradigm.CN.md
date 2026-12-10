# paradigm

[English](./paradigm.md) | 简体中文

受 Rust 启发的无异常 `Result<T, E>` 错误处理范式。既可通过 `@greypan/js-kit` 的 `rust` 命名空间引入，也可通过独立子路径 `@greypan/js-kit/rust` 按需导入。

## 示例

### Result 链式错误处理

```ts sandbox
import { andThen, err, isOk, ok, unwrap, type Result } from '@greypan/js-kit/rust'

// --- 1. 核心 API 用法 ---
function parsePositive(raw: string): Result<number, string> {
  const num = Number(raw)
  return Number.isFinite(num) && num > 0 ? ok(num) : err('Expected a positive number')
}

// --- 2. 沙箱交互 DOM ---
const input = Object.assign(document.createElement('web-ui-input'), { value: '42' })
const output = document.createElement('pre')

async function render() {
  const doubled = await andThen(parsePositive(input.value), n => ok(n * 2))
  output.textContent = isOk(doubled) ? `Ok(${unwrap(doubled)})` : `Err(${doubled.error})`
}

input.addEventListener('input', () => void render())
void render()
document.body.append('value: ', input, output)
```

## API

| 导出（`@greypan/js-kit/rust` 或 `rust.*`） | 说明                                                           |
| ------------------------------------------ | -------------------------------------------------------------- |
| `ok(value)` / `err(error)`                 | 构造 `Ok<T>` 或 `Err<E>` 结果值。                              |
| `isOk(result)` / `isErr(result)`           | 收窄 `Result<T, E>` 类型的类型守卫。                           |
| `to(promise)`                              | 将 `Promise<T>` 安全转换为 `Promise<Result<T, E>>`，不抛异常。 |
| `andThen(result, fn)`                      | 在 `Ok` 分支继续链式转换，`Err` 分支自动短路透传。             |
| `unwrap(result, fallback?)`                | 取出 `Ok` 值，或在 `Err` 时按兜底策略返回/抛出。               |
