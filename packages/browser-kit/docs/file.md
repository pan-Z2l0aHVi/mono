# File

Browser file helpers for base64 conversion and validation, magic-number file type checks, image dimension reading, and file downloads with progress callbacks.

## Base64 conversion, image info & magic-number check

Validate base64 strings, convert between `File` and `data:` URLs, read image dimensions, and compare real file headers with `isSameFileType`.

```ts sandbox
import { base64ToFile, fileToBase64, getImageInfo, isSameFileType, isValidBase64 } from '@greypan/browser-kit'

// --- 1. Core API usage ---
const samplePng =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

async function inspectFile(file: File) {
  const [b64, same] = await Promise.all([fileToBase64(file), isSameFileType(file, base64ToFile(samplePng, 'ref'))])
  const info = file.type.startsWith('image/') ? await getImageInfo(file) : null
  return { name: file.name, validB64: isValidBase64(b64), sameAsPng: same, info }
}

// --- 2. Sandbox interactive DOM ---
const input = Object.assign(document.createElement('input'), { type: 'file', hidden: true })
const pickBtn = Object.assign(document.createElement('web-ui-button'), {
  textContent: 'Choose file',
  variant: 'secondary' as const
})
const btn = Object.assign(document.createElement('web-ui-button'), {
  textContent: 'Inspect 1x1 PNG',
  variant: 'primary' as const
})
const out = document.createElement('pre')

const show = async (file: File) => {
  out.textContent = JSON.stringify(await inspectFile(file), null, 2)
}
pickBtn.addEventListener('click', () => input.click())
btn.addEventListener('click', () => void show(base64ToFile(samplePng, 'pixel.png')))
input.addEventListener('change', () => {
  if (input.files?.[0]) void show(input.files[0])
})
document.body.append(btn, pickBtn, input, out)
```

## API

| Function                                    | Description                                                                  |
| ------------------------------------------- | ---------------------------------------------------------------------------- |
| `downloadFile(arg, filename?, onProgress?)` | Trigger download from a `File`, `Blob`, or absolute URL with stream progress |
| `getImageInfo(source)`                      | Resolve `{ width, height }` for a `File`, `Blob`, or image URL               |
| `isValidBase64(str)`                        | Validate raw base64 strings or `data:` URLs                                  |
| `base64ToFile(base64, filename?)`           | Convert base64 / `data:` URL into a `File`                                   |
| `fileToBase64(file)`                        | Convert a `File` or `Blob` into a base64 `data:` URL                         |
| `isSameFileType(...files)`                  | Compare leading 8-byte magic numbers across files                            |
