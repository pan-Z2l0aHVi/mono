# string

English | [简体中文](./string.CN.md)

String helpers including file extension extraction.

## Examples

### Extract file extension

```ts sandbox
import { getFileExtension } from '@greypan/js-kit'

// --- 1. Core API usage ---
function resolveExt(filename: string): string {
  return getFileExtension(filename)
}

// --- 2. Sandbox interactive DOM ---
const input = Object.assign(document.createElement('web-ui-input'), {
  value: 'archive.tar.gz',
  placeholder: 'Filename',
  clearable: true
})
const output = document.createElement('pre')

function render() {
  try {
    output.textContent = `ext => "${resolveExt(input.value)}"`
  } catch (e) {
    output.textContent = `Error: ${e instanceof Error ? e.message : String(e)}`
  }
}

input.addEventListener('input', render)
render()
document.body.append('filename: ', input, output)
```

## API

| Function           | Signature                      | Description                                                                                                                                                                                                                                    |
| ------------------ | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getFileExtension` | `(filename: string) => string` | Returns the lowercase file extension without leading dot. Throws `Error('Filename is invalid.')` for empty/non-string input, or `Error('Filename has no extension.')` when no extension exists (e.g. `'README'`, `'.gitignore'`, `'report.'`). |
