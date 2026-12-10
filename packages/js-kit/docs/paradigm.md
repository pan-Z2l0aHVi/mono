# paradigm

English | [简体中文](./paradigm.CN.md)

Rust-inspired `Result<T, E>` error handling without throwing exceptions. Available via `rust` from `@greypan/js-kit` or directly from the dedicated `@greypan/js-kit/rust` subpath.

## Examples

### Result chaining and error handling

```ts sandbox
import { andThen, err, isOk, ok, unwrap, type Result } from '@greypan/js-kit/rust'

// --- 1. Core API usage ---
function parsePositive(raw: string): Result<number, string> {
  const num = Number(raw)
  return Number.isFinite(num) && num > 0 ? ok(num) : err('Expected a positive number')
}

// --- 2. Sandbox interactive DOM ---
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

| Export (`@greypan/js-kit/rust` or `rust.*`) | Description                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------- |
| `ok(value)` / `err(error)`                  | Constructs an `Ok<T>` or `Err<E>` value.                                  |
| `isOk(result)` / `isErr(result)`            | Type guards narrowing `Result<T, E>`.                                     |
| `to(promise)`                               | Converts a `Promise<T>` into `Promise<Result<T, E>>` without throwing.    |
| `andThen(result, fn)`                       | Chains a transformation when `result` is `Ok`, short-circuiting on `Err`. |
| `unwrap(result, fallback?)`                 | Extracts the `Ok` value or returns/throws according to fallback behavior. |
