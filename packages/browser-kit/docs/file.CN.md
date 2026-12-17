# 文件工具

浏览器端文件处理工具，涵盖 Base64 校验与转换、文件头魔数类型比对、图片尺寸读取以及带进度回调的文件下载。

## Base64 互转、图片尺寸与魔数校验

校验 Base64 字符串、在 `File` 与 `data:` URL 之间互转、读取图片宽高，以及用 `isSameFileType` 比对真实文件头。

```ts sandbox
import { base64ToFile, fileToBase64, getImageInfo, isSameFileType, isValidBase64 } from '@greypan/browser-kit'

// --- 1. 核心 API 用法 ---
const samplePng =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

async function inspectFile(file: File) {
  const [b64, same] = await Promise.all([fileToBase64(file), isSameFileType(file, base64ToFile(samplePng, 'ref'))])
  const info = file.type.startsWith('image/') ? await getImageInfo(file) : null
  return { name: file.name, validB64: isValidBase64(b64), sameAsPng: same, info }
}

// --- 2. 沙箱交互 DOM ---
const input = Object.assign(document.createElement('input'), { type: 'file', hidden: true })
const pickBtn = Object.assign(document.createElement('web-ui-button'), {
  textContent: '选择文件',
  variant: 'secondary' as const
})
const btn = Object.assign(document.createElement('web-ui-button'), {
  textContent: '检测内置 1x1 PNG',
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

| 函数                                        | 说明                                                  |
| ------------------------------------------- | ----------------------------------------------------- |
| `downloadFile(arg, filename?, onProgress?)` | 下载 `File`、`Blob` 或远程 URL，支持流式进度回调      |
| `getImageInfo(source)`                      | 读取 `File`、`Blob` 或图片 URL 的 `{ width, height }` |
| `isValidBase64(str)`                        | 校验裸 Base64 字符串或 `data:` URL 是否合法           |
| `base64ToFile(base64, filename?)`           | 将 Base64 / `data:` URL 转为 `File` 对象              |
| `fileToBase64(file)`                        | 将 `File` 或 `Blob` 转为 Base64 `data:` URL           |
| `isSameFileType(...files)`                  | 基于前 8 字节文件头魔数判断多个文件真实类型是否一致   |
