# url

English | [简体中文](./url.CN.md)

Parse and build absolute, relative, and protocol-relative URLs with structured query parameters and hash.

## Examples

### Parse and stringify URLs

```ts sandbox
import { parseUrl, stringifyUrl } from '@greypan/js-kit'

// --- 1. Core API usage ---
function inspectUrl(raw: string) {
  const parsed = parseUrl(raw)
  const rebuilt = stringifyUrl({ base: parsed.base, query: { ...parsed.query, page: '2' }, hash: parsed.hash }, true)
  return { parsed, rebuilt }
}

// --- 2. Sandbox interactive DOM ---
const input = Object.assign(document.createElement('input'), {
  value: 'https://example.com/search?q=mono&tag=a&tag=b#top',
  style: 'width:100%;box-sizing:border-box'
})
const output = document.createElement('pre')

function render() {
  try {
    output.textContent = JSON.stringify(inspectUrl(input.value), null, 2)
  } catch (e) {
    output.textContent = `Error: ${e instanceof Error ? e.message : String(e)}`
  }
}

input.addEventListener('input', render)
render()
document.body.append(input, output)
```

## API

| Function       | Signature                                                 | Description                                                                             |
| -------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `parseUrl`     | `(url?: string) => URLObject`                             | Splits a URL string into `{ base, query, hash }`.                                       |
| `stringifyUrl` | `(opts: Partial<URLObject>, omitNil?: boolean) => string` | Builds a URL string from `{ base, query, hash }` (omits `null`/`undefined` by default). |
