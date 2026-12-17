# copy

English | [简体中文](./copy.CN.md)

Cross-browser clipboard copy helper supporting plain strings and `Blob` inputs with automatic fallback.

## Examples

### Copy text or Blob

```ts sandbox
import { copyToClipboard } from '@greypan/browser-kit'

// --- 1. Core API usage ---
async function copyText(text: string) {
  await copyToClipboard(text)
}

// --- 2. Sandbox interactive DOM ---
const input = Object.assign(document.createElement('web-ui-input'), {
  value: 'Hello from @greypan/browser-kit',
  placeholder: 'Text to copy',
  clearable: true
})
input.style.setProperty('--wui-input-width', 'min(100%, 300px)')
const btn = Object.assign(document.createElement('web-ui-button'), {
  textContent: 'Copy text',
  variant: 'primary' as const
})
const status = document.createElement('pre')

btn.addEventListener('click', async () => {
  try {
    await copyText(input.value)
    status.textContent = `Copied: "${input.value}"`
  } catch (e) {
    status.textContent = `Failed: ${e instanceof Error ? e.message : String(e)}`
  }
})
document.body.append('text: ', input, ' ', btn, status)
```

## API

| Function          | Signature                                                           | Description                                      |
| ----------------- | ------------------------------------------------------------------- | ------------------------------------------------ |
| `copyToClipboard` | `(content: string \| Blob, options?: CopyOptions) => Promise<void>` | Writes text or a `Blob` to the system clipboard. |

| Option   | Type      | Default        | Description                                                   |
| -------- | --------- | -------------- | ------------------------------------------------------------- |
| `format` | `string`  | `'text/plain'` | Clipboard MIME type (inferred from `Blob.type` when omitted). |
| `debug`  | `boolean` | `false`        | Enables diagnostic console logging when copy fails.           |
